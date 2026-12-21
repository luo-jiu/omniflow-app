import { isLocalFileUrl } from '@/shared/local-file-preview';
import { setPendingActivation } from '@/contexts/file-viewer-pending-activation';
import type { SystemVideoWindowStatePayload, SystemVideoPresentation } from '../../../../electron/service/systemVideoWindowTypes';
import { resolveLibraryMediaCover } from './library-media-cover';
import { watchVideoFrame } from './video-media-artwork';
import { moveWorkspaceSurface } from './move-workspace-surface';
import { mediaRegistry } from '@/contexts/media-registry.singleton';
import { systemArtworkUrl } from '@/contexts/system-media-session';
import { type MediaRegistryRegistration } from '@/contexts/media-registry.context';
import {
  getGlobalVideoElement,
  idleParkedVideoKeys,
  parkGlobalVideoElement,
  releaseGlobalVideoElement,
  releaseGlobalVideoElementsForTab,
} from './global-video-elements';
import { createDocumentPipShell, type DocumentPipShell } from './document-pip-shell';

// 单例 entryId：同一时刻最多一条 video 记录在 MediaHub 中。详见 docs/media-hub-contract.md。
const VIDEO_REGISTRY_ENTRY_ID = 'video:active';

const DEBUG_TAG = '[floating-video]';
function dbg(...args: unknown[]) {
  // 临时定位用：浮窗保活异常时的事件追踪。稳定后移除。
  console.log(DEBUG_TAG, ...args);
}

type FloatingVideoHostMode = 'inline' | 'app-floating' | 'document-pip' | 'system-window';

type DocumentPictureInPictureController = {
  requestWindow(options?: { width?: number; height?: number }): Promise<Window>;
};

type WindowWithDocumentPictureInPicture = Window & {
  documentPictureInPicture?: DocumentPictureInPictureController;
};

type FloatingWindowRequest = {
  signal: AbortSignal;
  key: string;
  tabId: string | null;
  element: HTMLVideoElement | null;
};

type VideoPresentation = {
  fileName: string;
  thumbnailUrl?: string;
  album?: string;
  coverNodeId?: number;
  previousTrack?: () => void;
  nextTrack?: () => void;
};

export interface FloatingVideoState {
  hasStarted?: boolean;
  visible: boolean;
  hostMode: FloatingVideoHostMode;
  key: string | null;
  libraryId: number | null;
  tabId: string | null;
  nodeId: number | null;
  fileName: string;
  isPlaying: boolean;
  currentTime: number;
  duration: number;
  thumbnailUrl?: string;
}

export interface BindInlineMeta extends VideoPresentation {
  key: string;
  libraryId: number | null;
  tabId: string;
  nodeId: number | null;
  fileName: string;
  thumbnailUrl?: string;
  forceInline?: boolean;
  claim?: boolean;
}

type StateListener = (state: FloatingVideoState) => void;

const INITIAL_STATE: FloatingVideoState = {
  visible: false,
  hostMode: 'inline',
  key: null,
  libraryId: null,
  tabId: null,
  nodeId: null,
  fileName: '',
  isPlaying: false,
  currentTime: 0,
  duration: 0,
  thumbnailUrl: undefined,
};

class FloatingVideoService {
  private state: FloatingVideoState = INITIAL_STATE;
  private listeners = new Set<StateListener>();
  private floatingHostEl: HTMLDivElement | null = null;
  private boundElement: HTMLVideoElement | null = null;
  private pendingOpen: { controller: AbortController; result: Promise<boolean> } | null = null;
  // 自动续播"单发"开关：handoff 进入浮窗时上膛一次；用户手动操作或一次续播尝试后立即卸膛。
  // 这样路由切换造成 Chromium 自发暂停时能补一次 play()，但不会跟用户后续的手动 pause 抢节奏。
  private autoResumeArmed = false;
  private autoResumeTimer: number | null = null;
  private registration: MediaRegistryRegistration | null = null;
  private registeredTabId: string | null = null;
  // 一旦视频被用户触发过 play()，就持续在 MediaHub 中显示，直到 dismiss。匹配旧 useRegisterMediaEntry 的 hasStartedPlaying 语义。
  private hasStarted = false;
  private documentPipWindow: Window | null = null;
  private documentPipHostEl: HTMLDivElement | null = null;
  private documentPipShell: DocumentPipShell | null = null;
  private closingDocumentPipForInline = false;
  private systemWindowUnsubscribers: Array<() => void> = [];

  private presentation: VideoPresentation = { fileName: '' };
  private frameUrl?: string;
  private cover?: { id: number; libraryId: number; key: string; url?: string; failed?: boolean };
  private syncCover() {
    const { key, libraryId } = this.state;
    const id = this.presentation.coverNodeId;
    if (!key || !libraryId || !id) {
      this.cover = undefined;
      return;
    }
    if (this.cover?.id === id && this.cover.libraryId === libraryId && this.cover.key === key) return;
    const request = this.cover = { id, libraryId, key };
    void resolveLibraryMediaCover(libraryId, id).then(url => {
      if (this.cover !== request || !url) return;
      this.cover.url = url;
      this.stopFrameWatch?.();
      this.setState({ thumbnailUrl: url });
      this.sendSystemPresentation();
    }).catch(() => {
      if (this.cover !== request) return;
      this.cover.failed = true;
      this.startFrameWatch();
    });
  }
  private stopFrameWatch?: () => void;
  private systemPlaybackRate = 1;
  private deferredTrack?: { key: string; libraryId: number; direction: 'previous' | 'next'; floating: boolean };
  private reopenForKey?: { key: string; libraryId: number };
  private switchedFromFloatingKey?: string;
  private retainedWindow = false;

  private releaseRetainedWindow(close: boolean) {
    if (!this.retainedWindow) return;
    this.retainedWindow = false;
    if (close) this.closeSystemVideoWindow();
  }

  private retainWindowForTrack() {
    if (this.retainedWindow) return;
    this.retainedWindow = true;
    void window.electronSystemVideo?.pause();
  }

  cancelTrackChange = (key: string) => {
    if (this.state.key !== key) return;
    this.switchedFromFloatingKey = undefined;
    this.reopenForKey = undefined;
    this.releaseRetainedWindow(true);
  };

  private onMediaError = () => {
    if (this.state.key && this.reopenForKey?.key === this.state.key) this.cancelTrackChange(this.state.key);
  };

  private startFrameWatch = () => {
    this.stopFrameWatch?.();
    this.frameUrl = undefined;
    const video = this.boundElement;
    if (!video || this.presentation.thumbnailUrl || (this.cover && !this.cover.failed)) return;
    this.setState({ thumbnailUrl: undefined });
    this.stopFrameWatch = watchVideoFrame(video, url => {
      if (this.boundElement !== video || this.presentation.thumbnailUrl) return;
      this.frameUrl = url;
      this.setState({ thumbnailUrl: url });
      this.sendSystemPresentation();
    });
  };

  updatePresentation = (key: string, presentation: VideoPresentation) => {
    if (key !== this.state.key) return;
    const pending = this.deferredTrack;
    if (pending && pending.key === key && pending.libraryId === this.state.libraryId) {
      this.deferredTrack = undefined;
      this.switchedFromFloatingKey = pending.floating ? key : undefined;
      const action = pending.direction === 'previous' ? presentation.previousTrack : presentation.nextTrack;
      action?.();
    }
    const old = this.presentation;
    this.presentation = presentation;
    this.syncCover();
    if (presentation.thumbnailUrl || (this.cover && !this.cover.failed)) this.stopFrameWatch?.();
    else if ((old.thumbnailUrl || old.coverNodeId) && !this.frameUrl) this.startFrameWatch();
    this.setState({ fileName: presentation.fileName, thumbnailUrl: this.cover?.url || presentation.thumbnailUrl || this.frameUrl });
    this.sendSystemPresentation();
  };

  detachTrackActions = (key: string) => {
    const { libraryId, tabId } = this.state;
    if (key !== this.state.key || !libraryId || !tabId) return;
    const restore = (direction: 'previous' | 'next') => {
      if (key !== this.state.key || libraryId !== this.state.libraryId) return;
      this.deferredTrack = { key, libraryId, direction, floating: this.state.hostMode !== 'inline' };
      setPendingActivation(libraryId, tabId);
      if (window.location.hash !== `#/libraries/${libraryId}`) window.location.hash = `/libraries/${libraryId}`;
    };
    // The viewer may unmount while its media keeps playing. Drop the callbacks
    // that close over that library's component and reacquire them on restore.
    this.presentation = {
      ...this.presentation,
      previousTrack: this.presentation.previousTrack ? () => restore('previous') : undefined,
      nextTrack: this.presentation.nextTrack ? () => restore('next') : undefined,
    };
    this.syncMediaRegistry();
  };

  continueFloatingForTrack = (from: string, to: string) => {
    const { key, libraryId, hostMode } = this.state;
    if (key !== from || !libraryId) return;
    if (hostMode !== 'inline' || this.switchedFromFloatingKey === from) this.reopenForKey = { key: to, libraryId };
    this.switchedFromFloatingKey = undefined;
  };

  private reopenAfterTrackChange() {
    if (!this.reopenForKey || this.reopenForKey.key !== this.state.key || this.reopenForKey.libraryId !== this.state.libraryId) return;
    const target = this.reopenForKey;
    void this.requestSystemFloating().finally(() => {
      if (this.reopenForKey === target) this.reopenForKey = undefined;
    });
  }

  private getSystemPresentation(): SystemVideoPresentation {
    return {
      title: this.state.fileName, album: this.presentation.album, artwork: systemArtworkUrl(this.state.thumbnailUrl),
      hasPreviousTrack: Boolean(this.presentation.previousTrack), hasNextTrack: Boolean(this.presentation.nextTrack),
    };
  }

  private sendSystemPresentation() {
    if (this.state.hostMode === 'system-window') void window.electronSystemVideo?.setPresentation?.(this.getSystemPresentation());
  }

  private onRateChange = () => this.syncMediaRegistry();

  private onPlay = () => {
    if (this.state.hostMode === 'system-window') return;
    dbg('video.event play', { key: this.state.key, paused: this.boundElement?.paused, ct: this.boundElement?.currentTime });
    this.hasStarted = true;
    this.setState({ isPlaying: true });
    this.reopenAfterTrackChange();
  };
  private onPause = () => {
    if (this.state.hostMode === 'system-window') return;
    const el = this.boundElement;
    dbg('video.event pause', { key: this.state.key, paused: el?.paused, ended: el?.ended, ct: el?.currentTime, armed: this.autoResumeArmed });
    this.setState({ isPlaying: false });
    if (this.autoResumeArmed && el && !el.ended) {
      this.autoResumeArmed = false;
      this.scheduleAutoResume();
    }
  };
  private onSuspend = () => dbg('video.event suspend', { connected: this.boundElement?.isConnected, paused: this.boundElement?.paused });
  private onAbort = () => dbg('video.event abort', { connected: this.boundElement?.isConnected, paused: this.boundElement?.paused });
  private onEmptied = () => dbg('video.event emptied', { connected: this.boundElement?.isConnected, paused: this.boundElement?.paused });
  private onStalled = () => dbg('video.event stalled', { connected: this.boundElement?.isConnected, paused: this.boundElement?.paused });
  private onWaiting = () => dbg('video.event waiting', { connected: this.boundElement?.isConnected, paused: this.boundElement?.paused });
  private onTimeUpdate = () => {
    if (this.state.hostMode === 'system-window') return;
    const el = this.boundElement;
    if (!el) return;
    this.setState({
      currentTime: Number.isFinite(el.currentTime) ? el.currentTime : 0,
    });
  };
  private onLoadedMetadata = () => {
    if (this.state.hostMode === 'system-window') return;
    const el = this.boundElement;
    if (!el) return;
    this.setState({
      duration: Number.isFinite(el.duration) ? el.duration : 0,
      currentTime: Number.isFinite(el.currentTime) ? el.currentTime : 0,
    });
  };

  subscribe = (listener: StateListener) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getState = (): FloatingVideoState => this.state;

  // The inline element also backs a detached player. A renewed URL would reload
  // that element just after bindInline restored the native window's timeline.
  retainsPlaybackSource = (tabId: string, libraryId: number | null, url: string) => {
    const { key, tabId: owner, libraryId: library, hostMode, isPlaying } = this.state;
    return (libraryId !== null || isLocalFileUrl(url)) && library === libraryId && owner === tabId && key === `video:${tabId}`
      && (this.hasStarted || isPlaying || hostMode !== 'inline' || !!this.pendingOpen)
      && !this.boundElement?.error && this.boundElement?.getAttribute('src') === url;
  };

  bindInline = (meta: BindInlineMeta) => {
    dbg('bindInline', { meta, prevKey: this.state.key, prevVisible: this.state.visible });
    const isNewKey = this.state.key !== meta.key;
    // Mounting a paused viewer in a different tab/library must not interrupt
    // the currently playing or detached video. Play and PiP explicitly claim it.
    if (isNewKey && this.state.key && !meta.claim && (this.hasStarted || this.state.hostMode !== 'inline')) return;
    // React can mount the same warmed tab twice while its native host is
    // opening. Only an explicit return-to-viewer action cancels that handoff.
    if (!isNewKey && !meta.claim && this.pendingOpen && this.reopenForKey?.key === meta.key) return;
    const shouldForceInline = meta.forceInline || isNewKey;
    const shouldRestoreFromSystemWindow = !isNewKey && this.state.hostMode === 'system-window';
    const restoringForTrack = shouldRestoreFromSystemWindow && this.deferredTrack?.key === meta.key;
    const systemWindowTime = this.state.currentTime;
    const systemWindowWasPlaying = this.state.isPlaying;

    if (!shouldForceInline) {
      this.updatePresentation(meta.key, meta);
      return;
    }

    this.cancelPendingOpen();
    this.closeDocumentPipForInlineRestore();
    if (restoringForTrack) this.retainWindowForTrack();
    else if (this.state.hostMode === 'system-window') this.closeSystemVideoWindow();
    // 切到新视频时，若浮窗里还有旧视频，释放旧元素，避免双实例。
    if (this.state.key && isNewKey && this.state.hostMode !== 'inline') {
      releaseGlobalVideoElement(this.state.key);
    }
    if (isNewKey) {
      if (this.reopenForKey && (this.reopenForKey.key !== meta.key || this.reopenForKey.libraryId !== meta.libraryId)) {
        this.reopenForKey = undefined;
        this.releaseRetainedWindow(true);
      }
      this.deferredTrack = undefined;
      this.hasStarted = false;
      if (this.boundElement && !this.boundElement.paused) this.boundElement.pause();
      this.frameUrl = undefined;
      this.cover = undefined;
      this.presentation = meta;
    }
    this.attachVideoListeners(meta.key);
    const el = this.boundElement;
    if (el && !el.paused && !el.ended) this.hasStarted = true;
    // 回到 inline：卸膛 + 清掉残留 timer，浮窗逻辑完全交还给 inline 模式。
    this.autoResumeArmed = false;
    this.clearAutoResumeTimer();
    if (shouldRestoreFromSystemWindow && el && Number.isFinite(systemWindowTime)) {
      el.currentTime = systemWindowTime;
    }
    this.setState({
      visible: false,
      hostMode: 'inline',
      key: meta.key,
      libraryId: meta.libraryId,
      tabId: meta.tabId,
      nodeId: meta.nodeId,
      fileName: meta.fileName,
      thumbnailUrl: this.cover?.url || this.presentation.thumbnailUrl || this.frameUrl,
      isPlaying: el ? !el.paused && !el.ended : false,
      currentTime: el && Number.isFinite(el.currentTime) ? el.currentTime : 0,
      duration: el && Number.isFinite(el.duration) ? el.duration : 0,
    });
    this.syncCover();
    if (isNewKey) this.startFrameWatch();
    if (el && !el.paused && !el.ended) this.reopenAfterTrackChange();
    if (shouldRestoreFromSystemWindow && !restoringForTrack && systemWindowWasPlaying && el && !el.ended) {
      void el.play().catch(() => {
        /* swallow restore autoplay rejection */
      });
    }
  };

  requestSystemFloating = async () => {
    const key = this.state.key;
    if (!key) {
      dbg('requestSystemFloating.skip no key');
      return false;
    }
    if (this.state.hostMode === 'document-pip') {
      try {
        this.documentPipWindow?.focus();
      } catch {
        // ignore focus failure; the existing PiP window still owns the video.
      }
      dbg('requestSystemFloating.keep document-pip', { key });
      return true;
    }
    if (this.state.hostMode === 'system-window') {
      dbg('requestSystemFloating.keep system-window', { key });
      return true;
    }
    if (this.pendingOpen) return this.pendingOpen.result;
    const controller = new AbortController();
    const result = this.openFloatingWindow({
      key,
      tabId: this.state.tabId,
      element: this.boundElement,
      signal: controller.signal,
    });
    this.pendingOpen = { controller, result };
    try {
      return await result;
    } finally {
      if (this.pendingOpen?.controller === controller) this.pendingOpen = null;
    }
  };

  private async openFloatingWindow(request: FloatingWindowRequest) {
    const el = request.element;
    const wasPlaying = !!(el && !el.paused && !el.ended) || this.state.isPlaying;
    this.autoResumeArmed = wasPlaying && this.state.hostMode === 'app-floating';
    if (window.electronSystemVideo && await this.openSystemVideoWindow(request, wasPlaying)) return true;
    if (!this.isSameVideoRequest(request)) return false;

    // Moving the original element to a fallback host can make Chromium pause it.
    // Only arm recovery for that move and honor any pause while the window opened.
    this.autoResumeArmed ||= !!el && !el.paused && !el.ended;
    if (this.canUseDocumentPictureInPicture()) {
      try {
        if (await this.openDocumentPictureInPicture(request)) return true;
      } catch (error) {
        dbg('document-pip.open failed', { error: String(error) });
      }
    }

    if (this.isSameVideoRequest(request)) {
      this.showAppFloating();
      if (this.autoResumeArmed && el?.paused && !el.ended) {
        this.autoResumeArmed = false;
        this.scheduleAutoResume();
      }
    }
    return false;
  }

  private cancelPendingOpen() {
    this.pendingOpen?.controller.abort();
    this.pendingOpen = null;
  }

  // Called only after a confirmed viewer eviction. Never drop a MediaHub owner or a handoff.
  trimIdleDecoders = (tabId: string) => {
    for (const key of idleParkedVideoKeys(tabId)) {
      if (this.state.key !== key) {
        releaseGlobalVideoElement(key);
      } else if (!this.hasStarted && !this.pendingOpen && !this.retainedWindow && !this.reopenForKey
        && this.state.hostMode === 'inline' && !this.state.isPlaying) {
        this.reset(false);
      }
    }
  };

  // 关闭某个 tab 时由 FileViewerContext 调用：若当前视频归属于该 tab，整体释放。
  releaseForTab = (tabId: string) => {
    if (this.state.tabId === tabId) {
      // Replacing a collection episode releases its old tab before mounting the
      // next. Keep this physical window alive so close() cannot race the new init.
      const retain = !!this.reopenForKey && this.reopenForKey.key !== this.state.key
        && (this.state.hostMode === 'system-window' || this.retainedWindow);
      if (!retain) this.reopenForKey = undefined;
      this.reset(retain);
    }
    releaseGlobalVideoElementsForTab(tabId);
  };

  releaseForLibrary = (libraryId: number) => {
    if (this.reopenForKey?.libraryId === libraryId) {
      this.reopenForKey = undefined;
      this.releaseRetainedWindow(true);
    }
    if (this.state.libraryId !== libraryId) return;
    this.dismiss();
  };

  handoffToFloating = (key: string, mountToken: number) => {
    if (this.state.key !== key || this.state.hostMode !== 'inline') return;
    // 路由卸载时立即接住原元素；独立小窗就绪前继续保有画面和播放进度。
    if (!parkGlobalVideoElement(key, mountToken)) return;
    const { tabId, libraryId } = this.state;
    const src = this.boundElement?.getAttribute('src');
    if (tabId && isLocalFileUrl(src) && !this.retainsPlaybackSource(tabId, libraryId, src)) {
      // An idle local preview loses its grant on unmount. Never hand a revoked
      // source to a new window. Allow an immediate remount to reclaim it.
      queueMicrotask(() => this.trimIdleDecoders(tabId));
      return;
    }
    this.setState({ visible: false, hostMode: 'app-floating' });
    void this.requestSystemFloating();
  };

  attachFloatingHost = (el: HTMLDivElement | null) => {
    this.floatingHostEl = el;
    if (el && this.state.hostMode === 'app-floating') this.moveElementToFloatingHost();
  };

  play = () => {
    this.autoResumeArmed = false;
    this.clearAutoResumeTimer();
    if (this.state.hostMode === 'system-window') {
      void window.electronSystemVideo?.play();
      this.setState({ isPlaying: true });
      return;
    }
    const el = this.boundElement;
    if (!el) return;
    void el.play().catch(() => {
      /* swallow autoplay rejection */
    });
  };

  pause = () => {
    this.autoResumeArmed = false;
    this.clearAutoResumeTimer();
    if (this.state.hostMode === 'system-window') {
      void window.electronSystemVideo?.pause();
      this.setState({ isPlaying: false });
      return;
    }
    const el = this.boundElement;
    if (!el) return;
    if (!el.paused) el.pause();
  };

  seek = (time: number) => {
    if (this.state.hostMode === 'system-window') {
      const duration = Number.isFinite(this.state.duration) ? this.state.duration : 0;
      const next = duration > 0 ? Math.min(Math.max(time, 0), duration) : Math.max(time, 0);
      void window.electronSystemVideo?.seek(next);
      this.setState({ currentTime: next });
      return;
    }
    const el = this.boundElement;
    if (!el || !Number.isFinite(time)) return;
    const duration = Number.isFinite(el.duration) ? el.duration : 0;
    const next = duration > 0 ? Math.min(Math.max(time, 0), duration) : Math.max(time, 0);
    el.currentTime = next;
    this.setState({ currentTime: next });
  };

  // 软关闭：暂停 + 收起浮窗 UI；不释放元素，不动 hasStarted，不取消 hub 注册。
  // 元素留在 floating host（transform 移到屏外），保持 connected document。
  // 用户回到 library tab 时 mountGlobalVideoElement 把元素搬回 inline。
  // 详见 docs/media-hub-contract.md。
  softClose = () => {
    this.cancelPendingOpen();
    this.autoResumeArmed = false;
    this.clearAutoResumeTimer();
    const el = this.boundElement;
    if (el && !el.paused) el.pause();
    if (this.state.hostMode === 'system-window') {
      void window.electronSystemVideo?.pause();
      this.closeSystemVideoWindow();
      this.setState({ visible: false, hostMode: 'inline', isPlaying: false });
      return;
    }
    if (this.state.hostMode === 'document-pip') {
      this.closeDocumentPipToAppFloating({ pause: true, visible: false });
      return;
    }
    this.setState({ visible: false, hostMode: 'app-floating' });
  };

  // 收起：仅收起浮窗 UI，不暂停。tab/元素/hub entry 全保留。
  hide = () => {
    this.cancelPendingOpen();
    this.autoResumeArmed = false;
    this.clearAutoResumeTimer();
    if (this.state.hostMode === 'system-window') {
      return;
    }
    if (this.state.hostMode === 'document-pip') {
      this.closeDocumentPipToAppFloating({ pause: false, visible: false });
      return;
    }
    this.setState({ visible: false, hostMode: 'app-floating' });
  };

  dismiss = () => {
    this.reopenForKey = undefined;
    this.reset(false);
  };

  private reset(retainSystemWindow: boolean) {
    const key = this.state.key;
    // The owning document must still be live when its system session is cleared.
    this.hasStarted = false;
    this.unregisterMedia();
    this.autoResumeArmed = false;
    this.clearAutoResumeTimer();
    this.cancelPendingOpen();
    this.cleanupDocumentPipWindow({ close: true });
    if (!retainSystemWindow) this.releaseRetainedWindow(true);
    if (retainSystemWindow) {
      this.retainWindowForTrack();
    } else if (this.state.hostMode === 'system-window') {
      this.closeSystemVideoWindow();
    }
    this.detachVideoListeners();
    if (key) {
      releaseGlobalVideoElement(key);
    }
    this.boundElement = null;
    this.presentation = { fileName: '' };
    this.frameUrl = undefined;
    this.cover = undefined;
    this.deferredTrack = undefined;
    this.switchedFromFloatingKey = undefined;
    this.state = { ...INITIAL_STATE };
    this.emit();
  }

  private canUseDocumentPictureInPicture() {
    const controller = (window as WindowWithDocumentPictureInPicture).documentPictureInPicture;
    return typeof controller?.requestWindow === 'function';
  }

  private async openSystemVideoWindow(requestSnapshot: FloatingWindowRequest, wasPlaying: boolean) {
    const el = requestSnapshot.element;
    const api = window.electronSystemVideo;
    const src = el?.currentSrc || el?.src || '';
    if (!api || !requestSnapshot.key || !el || !src) {
      dbg('system-window.skip unavailable', { hasApi: !!api, hasElement: !!el, hasSrc: !!src });
      return false;
    }
    this.ensureSystemWindowListeners();
    const currentTime = Number.isFinite(el.currentTime) ? el.currentTime : 0;
    const duration = Number.isFinite(el.duration) ? el.duration : 0;
    const volume = Number.isFinite(el.volume) ? el.volume : 1;
    const cancelOpen = () => { void api.close(); };
    requestSnapshot.signal.addEventListener('abort', cancelOpen, { once: true });
    try {
      const opened = await api.open({
        src,
        ...this.getSystemPresentation(),
        currentTime,
        duration,
        playbackRate: el.playbackRate,
        deferPlayback: true,
        isPlaying: wasPlaying,
        volume,
        muted: el.muted,
      });
      dbg('system-window.open.result', { opened });
      if (!opened || !this.isSameVideoRequest(requestSnapshot)) {
        return false;
      }
      // The original player owns the timeline until the native host is ready.
      const handoffTime = Number.isFinite(el.currentTime) ? el.currentTime : currentTime;
      const handoffPlaying = !el.ended && (!el.paused || this.autoResumeArmed || this.autoResumeTimer !== null);
      this.autoResumeArmed = false;
      this.clearAutoResumeTimer();
      this.releaseRetainedWindow(false);
      this.systemPlaybackRate = el.playbackRate;
      if (!el.paused) el.pause();
      this.setState({
        visible: false,
        hostMode: 'system-window',
        isPlaying: handoffPlaying,
        currentTime: handoffTime,
        duration,
      });
      if (handoffTime !== currentTime) void api.seek(handoffTime);
      if (handoffPlaying) void api.play();
      this.sendSystemPresentation();
      return true;
    } catch (error) {
      dbg('system-window.open failed', { error: String(error) });
      return false;
    } finally {
      requestSnapshot.signal.removeEventListener('abort', cancelOpen);
    }
  }

  private ensureSystemWindowListeners() {
    if (this.systemWindowUnsubscribers.length > 0) return;
    const api = window.electronSystemVideo;
    if (!api) return;
    this.systemWindowUnsubscribers = [
      api.onState((payload) => this.handleSystemWindowState(payload)),
      api.onClosed((payload) => this.handleSystemWindowClosed(payload)),
    ];
    if (api.onTrack) this.systemWindowUnsubscribers.push(api.onTrack(direction => {
      if (this.state.hostMode !== 'system-window') return;
      if (direction === 'previous') this.presentation.previousTrack?.();
      else if (direction === 'next') this.presentation.nextTrack?.();
    }));
  }

  private handleSystemWindowState(payload: SystemVideoWindowStatePayload) {
    if (this.state.hostMode !== 'system-window') return;
    if (payload.isPlaying) this.hasStarted = true;
    this.systemPlaybackRate = payload.playbackRate ?? this.systemPlaybackRate;
    this.setState({
      currentTime: Number.isFinite(payload.currentTime) ? payload.currentTime : 0,
      duration: Number.isFinite(payload.duration) ? payload.duration : 0,
      isPlaying: payload.isPlaying,
    });
  }

  private handleSystemWindowClosed(payload: SystemVideoWindowStatePayload | null) {
    if (this.retainedWindow) {
      this.releaseRetainedWindow(false);
      this.reopenForKey = undefined;
      this.switchedFromFloatingKey = undefined;
      this.deferredTrack = undefined;
      this.cancelPendingOpen();
    }
    if (this.state.hostMode !== 'system-window') return;
    const el = this.boundElement;
    const nextTime = payload && Number.isFinite(payload.currentTime) ? payload.currentTime : this.state.currentTime;
    if (el && Number.isFinite(nextTime)) {
      el.currentTime = nextTime;
    }
    this.setState({
      visible: false,
      hostMode: 'inline',
      isPlaying: false,
      currentTime: Number.isFinite(nextTime) ? nextTime : 0,
      duration: payload && Number.isFinite(payload.duration) ? payload.duration : this.state.duration,
    });
  }

  private closeSystemVideoWindow() {
    void window.electronSystemVideo?.close();
  }

  private async openDocumentPictureInPicture(requestSnapshot: FloatingWindowRequest) {
    if (!requestSnapshot.key || !requestSnapshot.element) throw new Error('No active video');
    const controller = (window as WindowWithDocumentPictureInPicture).documentPictureInPicture;
    if (!controller) throw new Error('Document Picture-in-Picture is not available');

    this.cleanupDocumentPipWindow({ close: true });
    const pipWindow = await controller.requestWindow({ width: 480, height: 320 });
    if (!this.isSameVideoRequest(requestSnapshot)) {
      closePipWindow(pipWindow);
      return false;
    }
    const isReady = await this.waitForDocumentPipWindowReady(pipWindow);
    if (!isReady) {
      dbg('document-pip.unusable, fallback app-floating', this.getDocumentPipWindowSnapshot(pipWindow));
      closePipWindow(pipWindow);
      return false;
    }
    if (!this.isSameVideoRequest(requestSnapshot)) {
      closePipWindow(pipWindow);
      return false;
    }

    this.documentPipWindow = pipWindow;
    this.closingDocumentPipForInline = false;
    this.renderDocumentPipShell(pipWindow);
    this.moveElementToDocumentPipHost();
    try {
      pipWindow.focus();
    } catch (error) {
      dbg('document-pip.focus failed', { error: String(error) });
    }
    dbg('document-pip.opened', {
      closed: pipWindow.closed,
      innerWidth: pipWindow.innerWidth,
      innerHeight: pipWindow.innerHeight,
      outerWidth: pipWindow.outerWidth,
      outerHeight: pipWindow.outerHeight,
      screenX: pipWindow.screenX,
      screenY: pipWindow.screenY,
      visibilityState: pipWindow.document.visibilityState,
      activeElement: pipWindow.document.activeElement?.tagName,
    });
    pipWindow.addEventListener('pagehide', this.handleDocumentPipPageHide);
    this.setState({ visible: false, hostMode: 'document-pip' });

    const elAfter = this.boundElement;
    if (this.autoResumeArmed && elAfter && elAfter.paused && !elAfter.ended) {
      this.autoResumeArmed = false;
      this.scheduleAutoResume();
    }
    return true;
  }

  private renderDocumentPipShell(pipWindow: Window) {
    const shell = createDocumentPipShell(
      pipWindow,
      {
        hide: () => this.hide(),
        softClose: () => this.softClose(),
        togglePlay: () => {
          if (this.state.isPlaying) {
            this.pause();
          } else {
            this.play();
          }
        },
      },
      this.getDocumentPipShellState(),
    );
    this.documentPipHostEl = shell.host;
    this.documentPipShell = shell;
    this.updateDocumentPipShell();
  }

  private handleDocumentPipPageHide = () => {
    const returningInline = this.closingDocumentPipForInline;
    dbg('document-pip.pagehide', { returningInline, key: this.state.key });
    if (returningInline) {
      this.cleanupDocumentPipWindow({ close: false });
      this.closingDocumentPipForInline = false;
      return;
    }
    this.closeDocumentPipToAppFloating({ pause: true, visible: false, closeWindow: false });
  };

  private closeDocumentPipForInlineRestore() {
    const pipWindow = this.documentPipWindow;
    if (!pipWindow) return;
    this.closingDocumentPipForInline = true;
    this.cleanupDocumentPipWindow({ close: false });
    try {
      if (!pipWindow.closed) pipWindow.close();
    } catch (error) {
      dbg('document-pip.close for inline failed', { error: String(error) });
    } finally {
      this.closingDocumentPipForInline = false;
    }
  }

  private closeDocumentPipToAppFloating(options: { pause: boolean; visible: boolean; closeWindow?: boolean }) {
    const el = this.boundElement;
    if (options.pause && el && !el.paused) el.pause();
    this.moveElementToFloatingHost();
    this.cleanupDocumentPipWindow({ close: options.closeWindow ?? true });
    this.setState({
      hostMode: 'app-floating',
      visible: options.visible,
      isPlaying: el ? !el.paused && !el.ended : false,
    });
  }

  private cleanupDocumentPipWindow(options: { close: boolean }) {
    const pipWindow = this.documentPipWindow;
    if (pipWindow) {
      pipWindow.removeEventListener('pagehide', this.handleDocumentPipPageHide);
      if (options.close) {
        try {
          if (!pipWindow.closed) pipWindow.close();
        } catch (error) {
          dbg('document-pip.close failed', { error: String(error) });
        }
      }
    }
    this.documentPipWindow = null;
    this.documentPipHostEl = null;
    this.documentPipShell = null;
  }

  private updateDocumentPipShell() {
    this.documentPipShell?.update(this.getDocumentPipShellState());
  }

  private getDocumentPipShellState() {
    return {
      title: this.state.fileName || '视频',
      isPlaying: this.state.isPlaying,
      currentTime: this.state.currentTime,
      duration: this.state.duration,
    };
  }

  private isSameVideoRequest(requestSnapshot: FloatingWindowRequest) {
    return !requestSnapshot.signal.aborted
      && this.state.key === requestSnapshot.key
      && this.state.tabId === requestSnapshot.tabId
      && this.boundElement === requestSnapshot.element;
  }

  private async waitForDocumentPipWindowReady(pipWindow: Window) {
    const start = window.performance.now();
    while (window.performance.now() - start < 320) {
      if (this.isDocumentPipWindowUsable(pipWindow)) return true;
      if (pipWindow.closed) return false;
      await new Promise<void>((resolve) => {
        window.requestAnimationFrame(() => resolve());
      });
    }
    return this.isDocumentPipWindowUsable(pipWindow);
  }

  private isDocumentPipWindowUsable(pipWindow: Window) {
    if (pipWindow.closed) return false;
    const { innerWidth, innerHeight, outerWidth, outerHeight } = pipWindow;
    const width = Math.max(innerWidth || 0, outerWidth || 0);
    const height = Math.max(innerHeight || 0, outerHeight || 0);
    return width > 0 && height > 0;
  }

  private getDocumentPipWindowSnapshot(pipWindow: Window) {
    return {
      closed: pipWindow.closed,
      innerWidth: pipWindow.innerWidth,
      innerHeight: pipWindow.innerHeight,
      outerWidth: pipWindow.outerWidth,
      outerHeight: pipWindow.outerHeight,
      screenX: pipWindow.screenX,
      screenY: pipWindow.screenY,
      visibilityState: pipWindow.document.visibilityState,
    };
  }

  private moveElementToDocumentPipHost() {
    const key = this.state.key;
    const host = this.documentPipHostEl;
    if (!key || !host) return;
    const el = getGlobalVideoElement(key);
    if (el.parentElement !== host) {
      moveWorkspaceSurface(host, el);
    }
  }

  private showAppFloating() {
    dbg('showAppFloating.start', {
      key: this.state.key,
      hasFloatingHost: !!this.floatingHostEl,
      currentHostMode: this.state.hostMode,
    });
    this.cleanupDocumentPipWindow({ close: true });
    this.setState({ visible: true, hostMode: 'app-floating' });
    this.moveElementToFloatingHost();
    dbg('showAppFloating.end', {
      visible: this.state.visible,
      hostMode: this.state.hostMode,
      hostConnected: this.floatingHostEl?.isConnected,
      parentClass: this.boundElement?.parentElement?.className,
    });
  }

  private scheduleAutoResume() {
    if (this.autoResumeTimer != null) return;
    // 导航期间主线程繁忙，让出一帧再 play()，避免与 Chromium 的暂停决定撞车。
    this.autoResumeTimer = window.setTimeout(() => {
      this.autoResumeTimer = null;
      const el = this.boundElement;
      if (!el || el.ended || !el.paused) return;
      dbg('auto-resume.try', { ct: el.currentTime, connected: el.isConnected });
      void el.play().catch((err) => {
        dbg('auto-resume.rejected', { err: String(err) });
      });
    }, 80);
  }

  private clearAutoResumeTimer() {
    if (this.autoResumeTimer != null) {
      window.clearTimeout(this.autoResumeTimer);
      this.autoResumeTimer = null;
    }
  }

  private moveElementToFloatingHost() {
    const key = this.state.key;
    const host = this.floatingHostEl;
    if (!key || !host) return;
    const el = getGlobalVideoElement(key);
    dbg('moveElementToFloatingHost.before', {
      key,
      pausedBefore: el.paused,
      ctBefore: el.currentTime,
      connectedBefore: el.isConnected,
      hostConnected: host.isConnected,
      sameParent: el.parentElement === host,
      currentParentClass: el.parentElement?.className,
    });
    if (el.parentElement !== host) {
      moveWorkspaceSurface(host, el);
    }
    dbg('moveElementToFloatingHost.after', {
      pausedAfter: el.paused,
      ctAfter: el.currentTime,
      connectedAfter: el.isConnected,
      newParentClass: el.parentElement?.className,
    });
  }

  private attachVideoListeners(key: string) {
    const nextEl = getGlobalVideoElement(key);
    if (this.boundElement === nextEl) return;
    this.detachVideoListeners();
    this.boundElement = nextEl;
    nextEl.addEventListener('error', this.onMediaError);
    nextEl.addEventListener('ratechange', this.onRateChange);
    nextEl.addEventListener('loadstart', this.startFrameWatch);
    nextEl.addEventListener('play', this.onPlay);
    nextEl.addEventListener('pause', this.onPause);
    nextEl.addEventListener('timeupdate', this.onTimeUpdate);
    nextEl.addEventListener('loadedmetadata', this.onLoadedMetadata);
    nextEl.addEventListener('suspend', this.onSuspend);
    nextEl.addEventListener('abort', this.onAbort);
    nextEl.addEventListener('emptied', this.onEmptied);
    nextEl.addEventListener('stalled', this.onStalled);
    nextEl.addEventListener('waiting', this.onWaiting);
  }

  private detachVideoListeners() {
    const el = this.boundElement;
    if (!el) return;
    this.stopFrameWatch?.();
    this.stopFrameWatch = undefined;
    el.removeEventListener('error', this.onMediaError);
    el.removeEventListener('ratechange', this.onRateChange);
    el.removeEventListener('loadstart', this.startFrameWatch);
    el.removeEventListener('play', this.onPlay);
    el.removeEventListener('pause', this.onPause);
    el.removeEventListener('timeupdate', this.onTimeUpdate);
    el.removeEventListener('loadedmetadata', this.onLoadedMetadata);
    el.removeEventListener('suspend', this.onSuspend);
    el.removeEventListener('abort', this.onAbort);
    el.removeEventListener('emptied', this.onEmptied);
    el.removeEventListener('stalled', this.onStalled);
    el.removeEventListener('waiting', this.onWaiting);
  }

  private setState(patch: Partial<FloatingVideoState>) {
    this.state = { ...this.state, ...patch, hasStarted: this.hasStarted };
    this.emit();
  }

  private emit() {
    this.syncMediaRegistry();
    this.updateDocumentPipShell();
    this.listeners.forEach((listener) => listener(this.state));
  }

  private unregisterMedia() {
    this.registration?.unregister();
    this.registration = null;
    this.registeredTabId = null;
  }

  // 服务层自注册：只要视频被 play 过且当前有 tab 归属，就在 MediaHub 出现；dismiss 时取消注册。
  // 不依赖 React 组件生命周期，避免"切走资料库后视频消失/被卸载"。
  private syncMediaRegistry() {
    const { key, tabId, libraryId, fileName, thumbnailUrl, isPlaying, currentTime, duration } = this.state;
    if (!key || !tabId || !this.hasStarted) {
      if (this.registration) this.unregisterMedia();
      return;
    }
    if (this.registration && this.registeredTabId !== tabId) this.unregisterMedia();
    const title = fileName || '视频';
    const externalMediaSession = this.state.hostMode === 'system-window';
    const details = {
      title, libraryId, isPlaying, thumbnailUrl,
      previewUrl: this.boundElement?.currentSrc || this.boundElement?.src,
      album: this.presentation.album,
      previousTrack: this.presentation.previousTrack,
      nextTrack: this.presentation.nextTrack,
      playbackRate: externalMediaSession ? this.systemPlaybackRate : this.boundElement?.playbackRate,
      currentTime: Number.isFinite(currentTime) ? currentTime : 0,
      duration: Number.isFinite(duration) && duration > 0 ? duration : undefined,
      externalMediaSession,
      mediaSessionWindow: this.boundElement?.ownerDocument?.defaultView,
    };
    if (!this.registration) {
      this.registration = mediaRegistry.register({
        entryId: VIDEO_REGISTRY_ENTRY_ID, kind: 'video', tabId, ...details,
        play: () => this.play(),
        pause: () => this.pause(),
        seek: (time: number) => this.seek(time),
        dismiss: () => this.dismiss(),
      });
      this.registeredTabId = tabId;
      return;
    }
    this.registration.update(details);
  }
}

function closePipWindow(pipWindow: Window) {
  try {
    if (!pipWindow.closed) pipWindow.close();
  } catch (error) {
    dbg('document-pip.close stale window failed', { error: String(error) });
  }
}

export const floatingVideoService = new FloatingVideoService();

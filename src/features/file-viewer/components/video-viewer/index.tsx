import { useWorkspaceViewerInput } from '@/contexts/viewer-input.context';
import { useI18n } from '@/shared/i18n/react';
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { Button, Spin, Toast } from '@douyinfe/semi-ui';
import OutlineIcon from '@/components/ui/outline-icon';
import { ViewerContextMenu } from '@/components/ui/context-menu/viewer-context-menu';
import { isLocalFileUrl } from '@/shared/local-file-preview';
import { AdjustmentSlider } from '@/components/ui/adjustment-slider';
import { API_CONFIG } from '@/config/api';
import { VideoViewerWrapper } from './style';
import { useLibraryWorkspaceControls } from '@/contexts/library-workspace-controls.context';
import { useVideoAmbience } from '@/features/file-viewer/hooks/use-video-ambience';
import {
  getFileLink,
} from '@/features/file-explorer/services/file.api';
import { extendVideoCollectionPlaylist } from '@/features/file-viewer/services/video-collection-playlist';
import { runtimeLogger } from '@/utils/runtimeLogger';
import {
  isTextEditingKeyboardTarget,
  keyboardTargetElement,
  isViewerInteractiveKeyboardTarget,
  releaseExternalKeyboardFocus,
} from '@/features/file-viewer/utils/media-keyboard-target';
import { resolveFileTabId } from '@/contexts/file-viewer.context';
import type {
  FileViewerReturnTarget,
  FileViewerSubtitleSource,
  FileViewerVideoPlaylist,
  FileViewerVideoPlaylistItem,
  FileViewerVideoTransition,
} from '@/contexts/file-viewer.context';
import VideoSubtitlePanel from './VideoSubtitlePanel';
import { VideoInformation } from './VideoInformation';
import { useVideoMetadata } from './use-video-metadata';
import { useVideoDownloadMenu } from './use-video-download-menu';
import { useVideoSubtitles } from './use-video-subtitles';
import { useVideoTracks } from './use-video-tracks';
import { useCompatibleVideoAudio } from './use-compatible-video-audio';
import { changeVideoNode, readVideoNode, readVideoPlayerState, videoNodeOwner } from './video-node-preferences';
import { AudioDockMeteor } from '@/features/audio-viewer/components/unified-audio-viewer/AudioDockMeteor';
import { AudioDockProgress } from '@/features/audio-viewer/components/unified-audio-viewer/audio-dock-progress';
import { MediaPlaybackControls } from '@/features/file-viewer/components/media-playback-controls';
import { useVideoDockMeteor } from './use-video-dock-meteor';
import { useFileViewer } from '@/hooks/useFileViewer';
import { loadVideoPlaylistItemSubtitleSources } from '@/features/file-viewer/services/video-subtitle-sources';
import {
  getGlobalVideoElement,
  mountGlobalVideoElement,
  parkGlobalVideoElement,
} from '@/features/file-viewer/services/global-video-elements';
import { floatingVideoService } from '@/features/file-viewer/services/floating-video.service';
import { subscribeLibraryFileContentChanged } from '@/features/file-viewer/services/file-content-events';
import { beginLibraryVideoResumeObservation, recordLibraryVideoDuration } from '@/features/file-viewer/services/video-duration-observations';
import {
  FLOATING_VIDEO_RETENTION_PIP_MASK,
  FLOATING_VIDEO_RETENTION_PLAYING_MASK,
  FLOATING_VIDEO_RETENTION_SESSION_MASK,
  readOwnedFloatingVideoRetentionPinMask,
} from '@/features/file-viewer/services/floating-video-retention';
import { isLibraryWorkspaceRoute } from '@/features/file-viewer/utils/media-route';
import {
  VIDEO_VIEWER_SESSION_ESTIMATED_BYTES,
  VIDEO_VIEWER_SESSION_SCHEMA_VERSION,
  parseVideoViewerSessionSnapshot,
  type VideoPlaybackProgress,
  type VideoViewerSessionSnapshot,
} from './video-viewer-session';
import {
  acknowledgeLatestPendingValue,
  useViewerSession,
  type ViewerSessionAdapter,
} from '@/features/file-viewer/session';

interface VideoViewerProps {
  accountScope: string | null;
  contentRevision: string | null;
  libraryId: number | null;
  nodeId?: number | null;
  mediaNodeId?: number;
  coverNodeId?: number;
  url: string;
  fileName?: string | null;
  active?: boolean;
  tabId: string;
  returnTarget?: FileViewerReturnTarget | null;
  subtitleSources?: FileViewerSubtitleSource[];
  playlist?: FileViewerVideoPlaylist | null;
  autoPlay?: boolean;
  transition?: FileViewerVideoTransition;
  reloadToken?: number;
}

const SEEK_SECONDS = 5;
const PLAYBACK_RATES = [0.75, 1, 1.25, 1.5, 2];
const VIDEO_PROGRESS_REMOTE_SYNC_INTERVAL_MS = 8000;
const RESTORE_MIN_SECONDS = 2;
const RESTORE_END_GUARD_SECONDS = 5;
const RESTORE_END_GUARD_RATIO = 0.98;
const KEYBOARD_SEEK_SECONDS = 10;
const KEYBOARD_FAST_SEEK_SECONDS = 30;
const KEYBOARD_VOLUME_STEP = 0.05;
const PLAYLIST_LINK_EXPIRY_MINUTES = 120;
const VIDEO_CONTROLS_HIDE_DELAY_MS = 3200;
const VIDEO_CONTROLS_LEAVE_DELAY_MS = 220;
const VIDEO_SINGLE_CLICK_DELAY_MS = 230;

function parseFiniteNumber(value: unknown): number | null {
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : null;
}

function parseVideoRemoteProgress(viewMetaRaw: string | null | undefined): VideoPlaybackProgress | null {
  const videoState = readVideoPlayerState(viewMetaRaw);
  const currentTime = parseFiniteNumber(videoState.currentTime);
  const duration = parseFiniteNumber(videoState.duration);
  if (currentTime === null || duration === null || currentTime < 0 || duration <= 0) {
    return null;
  }

  return {
    currentTime,
    duration,
    updatedAt: String(videoState.updatedAt || ''),
  };
}

function resolveRestorableTime(progress: VideoPlaybackProgress | null | undefined): number | null {
  if (!progress) return null;
  const currentTime = parseFiniteNumber(progress.currentTime);
  const duration = parseFiniteNumber(progress.duration);
  if (currentTime === null || duration === null || duration <= 0) return null;
  if (currentTime < RESTORE_MIN_SECONDS) return null;
  if (currentTime >= duration - RESTORE_END_GUARD_SECONDS) return null;
  if (currentTime / duration >= RESTORE_END_GUARD_RATIO) return null;
  return Math.min(Math.max(currentTime, 0), duration);
}

function isProgressNewer(
  candidate: VideoPlaybackProgress,
  current: VideoPlaybackProgress | null | undefined,
): boolean {
  if (!current) return true;
  const candidateTime = Date.parse(candidate.updatedAt || '');
  const currentTime = Date.parse(current.updatedAt || '');
  if (!Number.isFinite(candidateTime)) return false;
  if (!Number.isFinite(currentTime)) return true;
  return candidateTime > currentTime;
}

const VideoViewer: React.FC<VideoViewerProps> = ({
  accountScope,
  contentRevision,
  libraryId,
  nodeId,
  mediaNodeId,
  coverNodeId: routeCoverNodeId,
  url,
  fileName,
  active = true,
  tabId,
  returnTarget,
  subtitleSources,
  playlist,
  autoPlay = false,
  transition,
  reloadToken = 0,
}) => {
  const { t } = useI18n();
  const { window: inputWindow, focused: inputFocused } = useWorkspaceViewerInput();
  const { setFileUrl, consumeVideoTransition } = useFileViewer();
  const { open: openDownloadMenu, closeMenu, fallback } = useVideoDownloadMenu({
    active, libraryId, tabId, nodeId, mediaNodeId, contentRevision, reloadToken,
  });
  const containerRef = useRef<HTMLDivElement>(null);
  const videoHostRef = useRef<HTMLDivElement>(null);
  const viewerRootRef = useRef<HTMLDivElement>(null);
  const videoElementKey = useMemo(() => `video:${tabId}`, [tabId]);
  const videoRef = useRef<HTMLVideoElement>(getGlobalVideoElement(videoElementKey));
  const videoMountTokenRef = useRef<number | null>(null);
  const [retainedSource] = useState(() => (
    floatingVideoService.retainsPlaybackSource(tabId, libraryId, url) ? url : null
  ));
  const resumingPlayer = retainedSource === url;
  const pendingPlaybackTasks = useRef(0);
  const floatingVideoState = useSyncExternalStore(
    floatingVideoService.subscribe,
    floatingVideoService.getState,
    floatingVideoService.getState,
  );
  const volumeControlRef = useRef<HTMLDivElement>(null);
  const rateControlRef = useRef<HTMLDivElement>(null);
  const playlistControlRef = useRef<HTMLDivElement>(null);
  const remoteProgressRequestIdRef = useRef(0);
  const remoteProgressSyncTimerRef = useRef<number>(0);
  const remoteProgressSyncInFlightRef = useRef(false);
  const viewMetaBaseReadyRef = useRef(false);
  // Folder tabs keep their existing resume history; subtitle settings belong to the actual video file.
  const progressOwner = useMemo(() => videoNodeOwner(accountScope, libraryId, nodeId), [accountScope, libraryId, nodeId]);
  const subtitleOwner = useMemo(() => videoNodeOwner(accountScope, libraryId, mediaNodeId ?? nodeId),
    [accountScope, libraryId, mediaNodeId, nodeId]);
  const [configuredCover, setConfiguredCover] = useState<{ owner: typeof progressOwner; id: number }>();
  const coverNodeId = configuredCover && configuredCover.owner === progressOwner ? configuredCover.id : routeCoverNodeId;
  const pendingRemoteProgressRef = useRef<VideoPlaybackProgress | null>(null);
  const pendingRestoreTimeRef = useRef<number | null>(null);
  const playbackInteractedRef = useRef(false);
  const pendingRestoreNodeIdRef = useRef<number | null>(null);
  const restoredWarmProgressRef = useRef<VideoPlaybackProgress | null>(null);
  const lastPlaybackProgressRef = useRef<VideoPlaybackProgress | null>(null);
  const lastSyncedRemoteProgressSignatureRef = useRef('');
  const isMountedRef = useRef(true);
  const activeRef = useRef(active);
  const persistVideoProgressRef = useRef<(forceRemoteSync?: boolean) => void>(() => {});
  const pendingSeekTimeRef = useRef<number | null>(null);
  const consoleOpenRef = useRef(false);
  const consoleOpenBeforeWideModeRef = useRef<boolean | null>(null);
  const wideModeAppliedRef = useRef(false);
  const playbackRateRef = useRef(1);
  const subtitleEnabledRef = useRef(true);
  const subtitleSourceIdRef = useRef<string | null>(null);
  const hasLocalSubtitleRef = useRef(false);
  const subtitleFontSizeRef = useRef(44);
  const subtitleBottomOffsetRef = useRef(72);
  const sessionCaptureRafRef = useRef(0);
  const controlsHideTimerRef = useRef<number>(0);
  const controlsFocusedRef = useRef(false);
  const controlsLockedRef = useRef(false);
  const { setVideoWideMode } = useLibraryWorkspaceControls();

  const [isPlaying, setIsPlaying] = useState(false);
  const [loadingPhase, setLoadingPhase] = useState<'opening' | 'buffering' | 'failed' | null>('opening');
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [seekingTime, setSeekingTime] = useState<number | null>(null);
  const [volume, setVolume] = useState(0.75);
  const [isMuted, setIsMuted] = useState(false);
  const [playbackRate, setPlaybackRate] = useState(1);
  const [isConsoleOpen, setIsConsoleOpen] = useState(false);
  const [isWideMode, setIsWideMode] = useState(false);
  const [isVolumePanelOpen, setIsVolumePanelOpen] = useState(false);
  const [isRatePanelOpen, setIsRatePanelOpen] = useState(false);
  const [isPlaylistPanelOpen, setIsPlaylistPanelOpen] = useState(false);
  const [isLoadingPlaylistMore, setIsLoadingPlaylistMore] = useState(false);
  const [areControlsVisible, setAreControlsVisible] = useState(true);

  const isVideoHostedOutsideInline = floatingVideoState.key === videoElementKey
    && floatingVideoState.hostMode !== 'inline';
  const { meteor, start: startMeteor, cancel: cancelMeteor, finish: finishMeteor } = useVideoDockMeteor({
    transition,
    tabId,
    url,
    enabled: active && !isVideoHostedOutsideInline,
    consumeTransition: consumeVideoTransition,
  });
  controlsLockedRef.current = isVolumePanelOpen || isRatePanelOpen || isPlaylistPanelOpen || Boolean(fallback);

  const clearControlsHideTimer = useCallback(() => {
    if (!controlsHideTimerRef.current) return;
    window.clearTimeout(controlsHideTimerRef.current);
    controlsHideTimerRef.current = 0;
  }, []);

  const scheduleControlsHide = useCallback((delay = VIDEO_CONTROLS_HIDE_DELAY_MS) => {
    clearControlsHideTimer();
    if (!active || isVideoHostedOutsideInline) {
      setAreControlsVisible(false);
      return;
    }
    controlsHideTimerRef.current = window.setTimeout(() => {
      controlsHideTimerRef.current = 0;
      if (
        pendingSeekTimeRef.current !== null
        || controlsFocusedRef.current
        || controlsLockedRef.current
      ) {
        return;
      }
      setAreControlsVisible(false);
    }, delay);
  }, [active, clearControlsHideTimer, isVideoHostedOutsideInline]);

  const revealControls = useCallback(() => {
    if (!active || isVideoHostedOutsideInline) return;
    setAreControlsVisible(true);
    scheduleControlsHide();
  }, [active, isVideoHostedOutsideInline, scheduleControlsHide]);

  useEffect(() => {
    if (!active || isVideoHostedOutsideInline) {
      clearControlsHideTimer();
      setAreControlsVisible(false);
      return;
    }
    setAreControlsVisible(true);
    scheduleControlsHide();
    return clearControlsHideTimer;
  }, [active, clearControlsHideTimer, isVideoHostedOutsideInline, scheduleControlsHide]);

  useEffect(() => {
    if (controlsLockedRef.current) {
      clearControlsHideTimer();
      setAreControlsVisible(true);
      return;
    }
    scheduleControlsHide();
  }, [
    clearControlsHideTimer,
    fallback,
    isPlaylistPanelOpen,
    isRatePanelOpen,
    isVolumePanelOpen,
    scheduleControlsHide,
  ]);

  const playlistItems = useMemo(() => playlist?.items ?? [], [playlist]);
  const hasPlaylist = playlistItems.length > 0;
  const playlistCountText = useMemo(() => {
    const total = Number(playlist?.total);
    if (Number.isFinite(total) && total > playlistItems.length) {
      return `${playlistItems.length}/${total} 集`;
    }
    return `${playlistItems.length} 集`;
  }, [playlist?.total, playlistItems.length]);
  const canLoadPlaylistMore = Boolean(
    playlist?.source?.kind === 'video_archive_collection'
    && playlist.hasMore
    && playlist.source.nodeId > 0
    && playlist.source.libraryId > 0,
  );
  const { videoCodec, frameRate, audioCodec, audioChannels, openStream, embeddedTracks, embeddedLoading, embeddedError } =
    useVideoTracks(url, fileName, libraryId);
  const {
    activeSubtitleCue,
    embeddedPanel,
    clearSubtitle,
    commitSubtitleAppearance,
    restoreWarmSubtitles,
    handleSubtitleFileChange,
    hasLocalSubtitle,
    librarySubtitleSources,
    loadLibrarySubtitle,
    loadedSubtitleSourceId,
    openSubtitlePicker,
    setSubtitleBottomOffset,
    setSubtitleFontSize,
    subtitleBottomOffset,
    subtitleCues,
    subtitleEnabled,
    subtitleError,
    subtitleFileName,
    subtitleFontSize,
    subtitleInputRef,
  } = useVideoSubtitles({
    owner: subtitleOwner,
    embeddedTracks,
    embeddedLoading,
    embeddedError,
    currentTime,
    subtitleSources,
    url,
  });

  playbackRateRef.current = playbackRate;
  hasLocalSubtitleRef.current = hasLocalSubtitle;
  subtitleEnabledRef.current = subtitleEnabled;
  subtitleSourceIdRef.current = loadedSubtitleSourceId;
  subtitleFontSizeRef.current = subtitleFontSize;
  subtitleBottomOffsetRef.current = subtitleBottomOffset;

  const readPlaybackClock = useCallback(() => {
    const state = floatingVideoService.getState();
    if (state.hostMode === 'system-window' && state.key === videoElementKey
      && state.libraryId === libraryId && state.tabId === tabId) {
      return { currentTime: state.currentTime, duration: state.duration, ended: false };
    }
    return videoRef.current;
  }, [libraryId, tabId, videoElementKey]);

  const captureVideoSession = useCallback((): VideoViewerSessionSnapshot => {
    const video = readPlaybackClock();
    const pendingProgress = pendingRestoreTimeRef.current == null
      ? null
      : lastPlaybackProgressRef.current;
    const durationValue = pendingProgress?.duration ?? (
      video && Number.isFinite(video.duration) && video.duration > 0
        ? video.duration
        : lastPlaybackProgressRef.current?.duration ?? 0
    );
    const currentValue = pendingProgress
      ? pendingRestoreTimeRef.current ?? pendingProgress.currentTime
      : video && Number.isFinite(video.currentTime) && durationValue > 0
      ? Math.min(Math.max(video.ended ? 0 : video.currentTime, 0), durationValue)
      : lastPlaybackProgressRef.current?.currentTime ?? 0;
    return {
      currentTime: currentValue,
      duration: durationValue,
      updatedAt: lastPlaybackProgressRef.current?.updatedAt ?? '',
      playbackRate: playbackRateRef.current,
      subtitleEnabled: subtitleEnabledRef.current,
      subtitleSourceId: subtitleSourceIdRef.current,
      subtitleFontSize: subtitleFontSizeRef.current,
      subtitleBottomOffset: subtitleBottomOffsetRef.current,
      consoleOpen: consoleOpenRef.current,
    };
  }, [readPlaybackClock]);

  // Either metadata or the device snapshot can arrive first. A pooled element
  // may still describe the old source when the session adapter first runs.
  const applyPendingRestoreTime = useCallback(() => {
    const video = videoRef.current;
    const pendingTime = pendingRestoreTimeRef.current;
    if (resumingPlayer || !video || pendingTime === null || video.getAttribute('src') !== url
      || video.readyState < HTMLMediaElement.HAVE_METADATA || !Number.isFinite(video.duration) || video.duration <= 0) return;
    const nextTime = resolveRestorableTime({ currentTime: pendingTime, duration: video.duration, updatedAt: '' });
    pendingRestoreTimeRef.current = null;
    if (nextTime === null) return;
    // Discard any timeupdate queued before the restore gate settled.
    pendingRemoteProgressRef.current = null;
    video.currentTime = nextTime;
    setCurrentTime(nextTime);
  }, [resumingPlayer, url]);

  const restoreVideoSession = useCallback((payload: VideoViewerSessionSnapshot) => {
    const snapshot = parseVideoViewerSessionSnapshot(payload);
    if (!snapshot) return;
    // A live player may have advanced or been paused while the viewer was gone.
    // Keep its timeline even if metadata or the Cold snapshot arrives later.
    if (!resumingPlayer) {
      const progress: VideoPlaybackProgress = {
        currentTime: snapshot.currentTime,
        duration: snapshot.duration,
        updatedAt: snapshot.updatedAt,
      };
      restoredWarmProgressRef.current = progress;
      lastPlaybackProgressRef.current = progress;
      pendingRestoreTimeRef.current = resolveRestorableTime(progress);
      pendingRestoreNodeIdRef.current = nodeId ?? null;
      applyPendingRestoreTime();
    }
    setPlaybackRate(snapshot.playbackRate);
    restoreWarmSubtitles(snapshot);
    setIsConsoleOpen(snapshot.consoleOpen);
  }, [applyPendingRestoreTime, nodeId, restoreWarmSubtitles, resumingPlayer]);

  const sessionAdapter = useMemo<ViewerSessionAdapter<VideoViewerSessionSnapshot>>(() => ({
    capture: captureVideoSession,
    restore: restoreVideoSession,
    suspend: () => undefined,
    resume: () => undefined,
    estimateSnapshotBytes: () => VIDEO_VIEWER_SESSION_ESTIMATED_BYTES,
    getPinReasons: () => {
      const reasons: Array<'active' | 'playing' | 'pip' | 'busy'> = [];
      if (activeRef.current) reasons.push('active');
      const pinMask = readOwnedFloatingVideoRetentionPinMask(
        floatingVideoService.getState(),
        tabId,
        libraryId,
      );
      const video = videoRef.current;
      if ((pinMask & FLOATING_VIDEO_RETENTION_PLAYING_MASK) || (video && !video.paused && !video.ended)) reasons.push('playing');
      if ((pinMask & FLOATING_VIDEO_RETENTION_SESSION_MASK) || pendingPlaybackTasks.current || hasLocalSubtitleRef.current) {
        reasons.push('busy');
      }
      if (pinMask & FLOATING_VIDEO_RETENTION_PIP_MASK) reasons.push('pip');
      return reasons;
    },
  }), [captureVideoSession, libraryId, restoreVideoSession, tabId]);

  const {
    capture: flushVideoSession,
    markInteracted: markVideoSessionInteracted,
    notifyRetentionChanged,
    waitForInitialRestore,
  } = useViewerSession({
    accountScope,
    active,
    adapter: sessionAdapter,
    contentRevision,
    libraryId,
    nodeId: nodeId ?? null,
    reloadToken,
    schemaVersion: VIDEO_VIEWER_SESSION_SCHEMA_VERSION,
    tabId,
    viewerKind: 'video',
  });

  // Paging, switching episodes and opening a window can overlap. Only the last
  // completion makes an otherwise idle viewer eligible for reclamation.
  const beginPlaybackTask = useCallback(() => {
    if (++pendingPlaybackTasks.current === 1) notifyRetentionChanged();
    let finished = false;
    return () => {
      if (finished) return;
      finished = true;
      if (--pendingPlaybackTasks.current === 0) notifyRetentionChanged();
    };
  }, [notifyRetentionChanged]);

  useEffect(() => {
    let pinMask = readOwnedFloatingVideoRetentionPinMask(
      floatingVideoService.getState(),
      tabId,
      libraryId,
    );
    return floatingVideoService.subscribe((state) => {
      const nextPinMask = readOwnedFloatingVideoRetentionPinMask(state, tabId, libraryId);
      if (nextPinMask === pinMask) return;
      pinMask = nextPinMask;
      notifyRetentionChanged();
    });
  }, [libraryId, notifyRetentionChanged, tabId]);

  const scheduleVideoSessionCapture = useCallback(() => {
    if (sessionCaptureRafRef.current) return;
    sessionCaptureRafRef.current = window.requestAnimationFrame(() => {
      sessionCaptureRafRef.current = 0;
      flushVideoSession();
    });
  }, [flushVideoSession]);

  // MediaHub 注册由 floatingVideoService 服务层完成；详见 docs/media-hub-contract.md。
  // 关闭视频 tab 时由 FileViewerContext.releaseForTab 释放，不依赖组件卸载。

  const formatTime = (value: number) => {
    if (!Number.isFinite(value) || value < 0) return '00:00';
    const hours = Math.floor(value / 3600);
    const minutes = Math.floor((value % 3600) / 60);
    const seconds = Math.floor(value % 60);
    if (hours > 0) {
      return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
    }
    return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
  };

  useEffect(() => {
    activeRef.current = active;
  }, [active]);

  useEffect(() => {
    notifyRetentionChanged();
  }, [hasLocalSubtitle, isPlaying, notifyRetentionChanged]);

  useEffect(() => {
    consoleOpenRef.current = isConsoleOpen;
  }, [isConsoleOpen]);

  useEffect(() => {
    scheduleVideoSessionCapture();
  }, [
    isConsoleOpen,
    loadedSubtitleSourceId,
    playbackRate,
    scheduleVideoSessionCapture,
    subtitleBottomOffset,
    subtitleEnabled,
    subtitleFontSize,
  ]);

  const flushRemoteVideoProgress = useCallback(async (force = false) => {
    if (!progressOwner) {
      pendingRemoteProgressRef.current = null;
      return;
    }
    if (!activeRef.current && !force) {
      return;
    }
    if (!viewMetaBaseReadyRef.current || remoteProgressSyncInFlightRef.current) {
      return;
    }

    const pending = pendingRemoteProgressRef.current;
    if (!pending) return;
    const requestId = remoteProgressRequestIdRef.current;

    const signature = [
      pending.currentTime.toFixed(1),
      pending.duration.toFixed(1),
    ].join('|');
    if (signature === lastSyncedRemoteProgressSignatureRef.current) {
      acknowledgeLatestPendingValue(pendingRemoteProgressRef, pending);
      return;
    }

    let shouldFlushLatest = false;
    remoteProgressSyncInFlightRef.current = true;
    const finishResumeObservation = beginLibraryVideoResumeObservation({ accountScope, libraryId, nodeId });
    try {
      await changeVideoNode(progressOwner, { progress: pending });
      finishResumeObservation?.({
        positionSeconds: resolveRestorableTime(pending),
        updatedAt: Date.parse(pending.updatedAt),
      });
      if (requestId !== remoteProgressRequestIdRef.current) return;
      lastSyncedRemoteProgressSignatureRef.current = signature;
      shouldFlushLatest = acknowledgeLatestPendingValue(pendingRemoteProgressRef, pending);
    } catch (error) {
      runtimeLogger.warn('同步视频观看进度失败:', error);
    } finally {
      finishResumeObservation?.();
      if (requestId === remoteProgressRequestIdRef.current) {
        remoteProgressSyncInFlightRef.current = false;
        if (shouldFlushLatest && !isMountedRef.current) {
          // The last seek may have arrived during an earlier write. Drain it
          // once through the normal signature check without reviving a timer.
          void flushRemoteVideoProgress(true);
        } else if (shouldFlushLatest && pendingRemoteProgressRef.current && (activeRef.current || force)) {
          if (remoteProgressSyncTimerRef.current) {
            window.clearTimeout(remoteProgressSyncTimerRef.current);
          }
          remoteProgressSyncTimerRef.current = window.setTimeout(() => {
            remoteProgressSyncTimerRef.current = 0;
            void flushRemoteVideoProgress(force);
          }, VIDEO_PROGRESS_REMOTE_SYNC_INTERVAL_MS);
        }
      }
    }
  }, [accountScope, libraryId, nodeId, progressOwner]);

  const queueRemoteVideoProgressSync = useCallback((progress: VideoPlaybackProgress, force = false) => {
    pendingRemoteProgressRef.current = progress;
    if (force) {
      if (remoteProgressSyncTimerRef.current) {
        window.clearTimeout(remoteProgressSyncTimerRef.current);
        remoteProgressSyncTimerRef.current = 0;
      }
      void flushRemoteVideoProgress(true);
      return;
    }
    if (!activeRef.current || remoteProgressSyncTimerRef.current || remoteProgressSyncInFlightRef.current) {
      return;
    }
    remoteProgressSyncTimerRef.current = window.setTimeout(() => {
      remoteProgressSyncTimerRef.current = 0;
      void flushRemoteVideoProgress();
    }, VIDEO_PROGRESS_REMOTE_SYNC_INTERVAL_MS);
  }, [flushRemoteVideoProgress]);

  const persistVideoProgress = useCallback((forceRemoteSync = false) => {
    const video = readPlaybackClock();
    if (!video) return;
    const durationValue = Number.isFinite(video.duration) ? video.duration : 0;
    if (durationValue <= 0) return;

    const currentValue = video.ended ? 0 : (Number.isFinite(video.currentTime) ? video.currentTime : 0);
    const progress: VideoPlaybackProgress = {
      currentTime: Math.min(Math.max(currentValue, 0), durationValue),
      duration: durationValue,
      updatedAt: new Date().toISOString(),
    };
    lastPlaybackProgressRef.current = progress;
    scheduleVideoSessionCapture();
    queueRemoteVideoProgressSync(progress, forceRemoteSync);
  }, [queueRemoteVideoProgressSync, readPlaybackClock, scheduleVideoSessionCapture]);

  useEffect(() => {
    persistVideoProgressRef.current = persistVideoProgress;
  }, [persistVideoProgress]);

  useEffect(() => {
    const host = videoHostRef.current;
    if (!host) return undefined;
    const mounted = mountGlobalVideoElement(videoElementKey, host);
    videoMountTokenRef.current = mounted.mountToken;
    videoRef.current = mounted.element;
    floatingVideoService.bindInline({
      key: videoElementKey,
      libraryId,
      tabId,
      nodeId: nodeId ?? null,
      fileName: fileName ?? '',
      coverNodeId,
      forceInline: true,
    });

    return () => {
      const elBefore = videoRef.current;
      const inLibrary = isLibraryWorkspaceRoute(window.location.hash, libraryId);
      console.log('[video-viewer] cleanup.start', {
        key: videoElementKey,
        hash: window.location.hash,
        isLibrary: inLibrary,
        paused: elBefore?.paused,
        ct: elBefore?.currentTime,
        connected: elBefore?.isConnected,
      });
      persistVideoProgressRef.current(true);
      const mountToken = videoMountTokenRef.current ?? mounted.mountToken;
      if (inLibrary) {
        const floatingState = floatingVideoService.getState();
        const isHostedOutsideInline = floatingState.key === videoElementKey
          && floatingState.hostMode !== 'inline';
        if (isHostedOutsideInline) {
          console.log('[video-viewer] cleanup.keep-external-host', {
            key: videoElementKey,
            hostMode: floatingState.hostMode,
            paused: elBefore?.paused,
            connected: elBefore?.isConnected,
          });
          return;
        }
        parkGlobalVideoElement(videoElementKey, mountToken);
        console.log('[video-viewer] cleanup.parked', { key: videoElementKey, paused: elBefore?.paused, connected: elBefore?.isConnected });
        return;
      }
      floatingVideoService.handoffToFloating(videoElementKey, mountToken);
      console.log('[video-viewer] cleanup.handed-off', { key: videoElementKey, paused: elBefore?.paused, connected: elBefore?.isConnected });
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [videoElementKey]);

  const { duration, width, height } = useVideoMetadata(videoRef, url);

  // The local restore gate may already have settled with no snapshot while
  // remote progress is still in flight. Keep manual playback authoritative.
  const markPlaybackInteracted = useCallback(() => {
    if (!markVideoSessionInteracted()) return;
    playbackInteractedRef.current = true;
    pendingRestoreTimeRef.current = null;
  }, [markVideoSessionInteracted]);

  const updatePendingSeek = useCallback((nextTime: number) => {
    const normalizedTime = Math.min(Math.max(nextTime, 0), Math.max(duration, 0));
    markPlaybackInteracted();
    cancelMeteor();
    pendingSeekTimeRef.current = normalizedTime;
    setSeekingTime(normalizedTime);
  }, [cancelMeteor, duration, markPlaybackInteracted]);

  const commitPendingSeek = useCallback(() => {
    const targetTime = pendingSeekTimeRef.current;
    pendingSeekTimeRef.current = null;
    setSeekingTime(null);
    if (targetTime === null || duration <= 0) {
      scheduleControlsHide();
      return;
    }
    const video = videoRef.current;
    if (!video) return;
    video.currentTime = targetTime;
    setCurrentTime(targetTime);
    markPlaybackInteracted();
    persistVideoProgress(true);
    scheduleControlsHide();
  }, [duration, markPlaybackInteracted, persistVideoProgress, scheduleControlsHide]);

  const cancelPendingSeek = useCallback(() => {
    pendingSeekTimeRef.current = null;
    setSeekingTime(null);
    scheduleControlsHide();
  }, [scheduleControlsHide]);

  useEffect(() => {
    cancelPendingSeek();
  }, [cancelPendingSeek, url]);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    return () => {
      if (sessionCaptureRafRef.current) {
        window.cancelAnimationFrame(sessionCaptureRafRef.current);
        sessionCaptureRafRef.current = 0;
      }
      if (remoteProgressSyncTimerRef.current) {
        window.clearTimeout(remoteProgressSyncTimerRef.current);
        remoteProgressSyncTimerRef.current = 0;
      }
      clearControlsHideTimer();
    };
  }, [clearControlsHideTimer]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;

    const onLoadedMetadata = () => {
      applyPendingRestoreTime();
      setCurrentTime(video.currentTime || 0);
      setLoadingPhase(null);
      startMeteor();
    };
    const onTimeUpdate = () => {
      setCurrentTime(video.currentTime || 0);
      persistVideoProgress(false);
    };
    const onPlay = () => {
      setIsPlaying(true);
    };
    const onPause = () => {
      setIsPlaying(false);
      cancelMeteor();
    };
    const onEnded = () => {
      setIsPlaying(false);
      persistVideoProgress(true);
    };
    const onWaiting = () => setLoadingPhase(video.played.length > 0 ? 'buffering' : 'opening');
    const onCanPlay = () => {
      setLoadingPhase(null);
    };
    const onError = () => {
      if (isLocalFileUrl(video.getAttribute('src'))) setLoadingPhase('failed');
    };

    video.addEventListener('error', onError);
    video.addEventListener('loadedmetadata', onLoadedMetadata);
    video.addEventListener('durationchange', applyPendingRestoreTime);
    video.addEventListener('timeupdate', onTimeUpdate);
    video.addEventListener('play', onPlay);
    video.addEventListener('pause', onPause);
    video.addEventListener('ended', onEnded);
    video.addEventListener('waiting', onWaiting);
    video.addEventListener('canplay', onCanPlay);
    video.addEventListener('playing', onCanPlay);

    return () => {
      video.removeEventListener('error', onError);
      video.removeEventListener('loadedmetadata', onLoadedMetadata);
      video.removeEventListener('durationchange', applyPendingRestoreTime);
      video.removeEventListener('timeupdate', onTimeUpdate);
      video.removeEventListener('play', onPlay);
      video.removeEventListener('pause', onPause);
      video.removeEventListener('ended', onEnded);
      video.removeEventListener('waiting', onWaiting);
      video.removeEventListener('canplay', onCanPlay);
      video.removeEventListener('playing', onCanPlay);
    };
  }, [applyPendingRestoreTime, cancelMeteor, persistVideoProgress, startMeteor]);

  useEffect(() => {
    const doc = inputWindow?.document;
    if (!doc) return;
    const onFullscreenChange = () => {
      setIsFullscreen(doc.fullscreenElement === containerRef.current && Boolean(containerRef.current));
    };
    onFullscreenChange();
    doc.addEventListener('fullscreenchange', onFullscreenChange);
    return () => doc.removeEventListener('fullscreenchange', onFullscreenChange);
  }, [inputWindow]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    const isSameSource = video.getAttribute('src') === url;
    playbackInteractedRef.current = false;
    remoteProgressRequestIdRef.current += 1;
    viewMetaBaseReadyRef.current = false;
    pendingRemoteProgressRef.current = null;
    remoteProgressSyncInFlightRef.current = false;
    lastSyncedRemoteProgressSignatureRef.current = '';

    if (isSameSource) {
      setCurrentTime(Number.isFinite(video.currentTime) ? video.currentTime : 0);
      setIsPlaying(!video.paused && !video.ended);
      const waitingForData = !video.paused && video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA;
      setLoadingPhase(waitingForData ? (video.played.length > 0 ? 'buffering' : 'opening') : null);
      return;
    }

    if (pendingRestoreNodeIdRef.current !== (nodeId ?? null)) {
      pendingRestoreTimeRef.current = null;
      restoredWarmProgressRef.current = null;
      lastPlaybackProgressRef.current = null;
    }
    pendingRestoreNodeIdRef.current = nodeId ?? null;
    video.src = url;
    video.load();
    setCurrentTime(0);
    setIsPlaying(false);
    setLoadingPhase('opening');
  }, [nodeId, url]);

  const audioFailed = useCompatibleVideoAudio(videoRef, url, audioCodec, openStream, videoElementKey);
  useEffect(() => {
    if (audioFailed) Toast.warning(t('viewer.video.audioFallbackFailed'));
  }, [audioFailed, t]);
  useVideoAmbience(videoRef, active && !isFullscreen && !isVideoHostedOutsideInline ? url : null);

  useEffect(() => {
    const video = videoRef.current;
    if (!video || !accountScope || !libraryId || !nodeId) return;
    const backendScope = API_CONFIG.BASE_URL;
    let stale = false;
    const unsubscribe = subscribeLibraryFileContentChanged(change => {
      if (change.accountScope === accountScope && change.backendScope === backendScope
        && change.libraryId === libraryId && change.nodeId === nodeId) stale = true;
    });
    const observeDuration = () => {
      if (stale || API_CONFIG.BASE_URL !== backendScope || video.getAttribute('src') !== url
        || video.readyState < HTMLMediaElement.HAVE_METADATA) return;
      recordLibraryVideoDuration({ accountScope, libraryId, nodeId, durationSeconds: video.duration });
    };
    observeDuration();
    video.addEventListener('loadedmetadata', observeDuration);
    video.addEventListener('durationchange', observeDuration);
    return () => {
      unsubscribe();
      video.removeEventListener('loadedmetadata', observeDuration);
      video.removeEventListener('durationchange', observeDuration);
    };
  }, [accountScope, libraryId, nodeId, url]);

  useEffect(() => {
    // A retained playlist target can already have metadata; it need not emit
    // loadedmetadata again merely because a transition hint arrived.
    if ((videoRef.current?.readyState ?? 0) >= HTMLMediaElement.HAVE_METADATA) startMeteor();
  }, [startMeteor, transition?.id]);

  useEffect(() => {
    if (!autoPlay || resumingPlayer) return;
    const video = videoRef.current;
    if (!video || video.error) return;
    const finish = beginPlaybackTask();
    let timer: number | undefined;
    const removeReadyListeners = () => {
      video.removeEventListener('loadedmetadata', play);
      video.removeEventListener('canplay', play);
    };
    const stop = () => {
      if (timer !== undefined) window.clearTimeout(timer);
      removeReadyListeners();
      video.removeEventListener('error', stop);
      video.removeEventListener('abort', onAbort);
      video.removeEventListener('pause', stop);
      finish();
    };
    const onAbort = () => {
      // Replacing src can queue an abort from the old request after load().
      if (video.networkState !== HTMLMediaElement.NETWORK_LOADING || video.error) stop();
    };
    const play = async () => {
      removeReadyListeners();
      try {
        await video.play();
      } catch (error) {
        runtimeLogger.warn('自动播放合集视频失败:', error);
      } finally {
        stop();
      }
    };

    video.addEventListener('error', stop);
    video.addEventListener('abort', onAbort);
    video.addEventListener('pause', stop);
    if (video.readyState >= HTMLMediaElement.HAVE_METADATA) {
      timer = window.setTimeout(play, 0);
    } else {
      // A metadata-only preload may never reach canplay until play() runs.
      video.addEventListener('loadedmetadata', play);
      video.addEventListener('canplay', play);
    }
    return stop;
  }, [autoPlay, beginPlaybackTask, resumingPlayer, url]);

  useEffect(() => {
    remoteProgressRequestIdRef.current += 1;
    const requestId = remoteProgressRequestIdRef.current;

    if (!progressOwner) {
      viewMetaBaseReadyRef.current = true;
      return;
    }

    readVideoNode(progressOwner)
      .then(async (detail) => {
        if (!isMountedRef.current || requestId !== remoteProgressRequestIdRef.current) return;

        if (detail.viewMeta) {
          try {
            const id = Number(JSON.parse(detail.viewMeta)?.coverNodeId);
            if (Number.isSafeInteger(id) && id > 0) setConfiguredCover({ owner: progressOwner, id });
          } catch { /* Earlier nodes can have empty or unstructured metadata. */ }
        }
        const initialRestoreSource = await waitForInitialRestore();
        if (!isMountedRef.current || requestId !== remoteProgressRequestIdRef.current) return;
        viewMetaBaseReadyRef.current = true;
        const remoteProgress = parseVideoRemoteProgress(detail.viewMeta);
        if (remoteProgress) {
          const localProgress = restoredWarmProgressRef.current ?? lastPlaybackProgressRef.current;
          const shouldUseRemoteProgress = !resumingPlayer && !playbackInteractedRef.current && initialRestoreSource === 'none'
            && isProgressNewer(remoteProgress, localProgress);
          if (shouldUseRemoteProgress) {
            lastPlaybackProgressRef.current = remoteProgress;
            const pendingTime = resolveRestorableTime(remoteProgress);
            if (pendingTime !== null) {
              pendingRestoreTimeRef.current = pendingTime;
              applyPendingRestoreTime();
            }
          }
          lastSyncedRemoteProgressSignatureRef.current = [
            remoteProgress.currentTime.toFixed(1),
            remoteProgress.duration.toFixed(1),
          ].join('|');
        }

        if (pendingRemoteProgressRef.current) {
          void flushRemoteVideoProgress();
        }
      })
      .catch((error) => {
        if (!isMountedRef.current || requestId !== remoteProgressRequestIdRef.current) return;
        runtimeLogger.warn('加载视频观看进度失败:', error);
      });
  }, [applyPendingRestoreTime, flushRemoteVideoProgress, progressOwner, resumingPlayer, url, waitForInitialRestore]);

  useEffect(() => {
    if (active) return;
    persistVideoProgress(true);
  }, [active, persistVideoProgress]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    video.playbackRate = playbackRate;
  }, [playbackRate, url]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    video.volume = volume;
  }, [volume, url]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    video.muted = isMuted;
  }, [isMuted, url]);

  useEffect(() => {
    const handlePointerDown = (event: MouseEvent) => {
      const target = event.target as Node | null;
      if (volumeControlRef.current && !volumeControlRef.current.contains(target)) {
        setIsVolumePanelOpen(false);
      }
      if (rateControlRef.current && !rateControlRef.current.contains(target)) {
        setIsRatePanelOpen(false);
      }
      if (playlistControlRef.current && !playlistControlRef.current.contains(target)) {
        setIsPlaylistPanelOpen(false);
      }
    };

    inputWindow?.document?.addEventListener('mousedown', handlePointerDown);
    return () => inputWindow?.document?.removeEventListener('mousedown', handlePointerDown);
  }, [inputWindow]);

  // The first click of a double-click must not briefly start or interrupt playback.
  const pictureClickTimer = useRef<number | null>(null);
  const cancelPictureClick = useCallback(() => {
    if (pictureClickTimer.current === null) return;
    window.clearTimeout(pictureClickTimer.current);
    pictureClickTimer.current = null;
  }, []);

  useLayoutEffect(() => cancelPictureClick, [
    active, inputWindow, isVideoHostedOutsideInline, videoElementKey, url, mediaNodeId, reloadToken, cancelPictureClick,
  ]);

  const togglePlay = useCallback(() => {
    cancelPictureClick();
    const video = videoRef.current;
    if (!video) return;
    markPlaybackInteracted();
    if (video.paused) {
      video.play().catch((error) => {
        runtimeLogger.error('failed to start video playback:', error);
      });
    } else {
      video.pause();
    }
  }, [cancelPictureClick, markPlaybackInteracted]);

  const restoreVideoInline = useCallback(() => {
    const host = videoHostRef.current;
    if (!host) return;
    const mounted = mountGlobalVideoElement(videoElementKey, host);
    videoMountTokenRef.current = mounted.mountToken;
    videoRef.current = mounted.element;
    floatingVideoService.bindInline({
      key: videoElementKey,
      libraryId,
      tabId,
      nodeId: nodeId ?? null,
      fileName: fileName ?? '',
      coverNodeId,
      forceInline: true,
      claim: true,
    });
  }, [fileName, libraryId, nodeId, tabId, coverNodeId, videoElementKey]);

  const requestFloatingVideo = useCallback(() => {
    markPlaybackInteracted();
    const floatingState = floatingVideoService.getState();
    if (floatingState.key !== videoElementKey) {
      restoreVideoInline();
    } else if (floatingState.hostMode !== 'inline') {
      restoreVideoInline();
      return;
    }
    const finish = beginPlaybackTask();
    void floatingVideoService.requestSystemFloating().finally(finish);
  }, [beginPlaybackTask, markPlaybackInteracted, restoreVideoInline, videoElementKey]);

  const seekBy = useCallback((delta: number) => {
    const video = videoRef.current;
    if (!video) return;
    markPlaybackInteracted();
    const next = Math.min(Math.max((video.currentTime || 0) + delta, 0), duration || 0);
    video.currentTime = next;
    setCurrentTime(next);
    persistVideoProgress(true);
  }, [duration, markPlaybackInteracted, persistVideoProgress]);

  const adjustVolumeBy = useCallback((delta: number) => {
    setVolume((current) => {
      const next = Math.min(Math.max(current + delta, 0), 1);
      setIsMuted(next === 0);
      return next;
    });
  }, []);

  const handleVolumeChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const next = Number(event.target.value);
    setVolume(next);
    setIsMuted(next === 0);
  };

  const toggleVolumePanel = useCallback(() => {
    setIsVolumePanelOpen(prev => !prev);
    setIsRatePanelOpen(false);
  }, []);

  const toggleRatePanel = useCallback(() => {
    setIsRatePanelOpen(prev => !prev);
    setIsVolumePanelOpen(false);
    setIsPlaylistPanelOpen(false);
  }, []);

  const togglePlaylistPanel = useCallback(() => {
    setIsPlaylistPanelOpen(prev => !prev);
    setIsVolumePanelOpen(false);
    setIsRatePanelOpen(false);
  }, []);

  const openPlaylistItem = useCallback(async (item: FileViewerVideoPlaylistItem, fromMediaControl = false, sourcePlaylist = playlist) => {
    if (!sourcePlaylist) return;
    if (item.nodeId === (mediaNodeId ?? nodeId)) {
      setIsPlaylistPanelOpen(false);
      return;
    }
    const finish = beginPlaybackTask();
    try {
      persistVideoProgress(true);
      const [nextUrl, nextSubtitleSources] = await Promise.all([
        getFileLink(item.nodeId, item.libraryId, PLAYLIST_LINK_EXPIRY_MINUTES),
        loadVideoPlaylistItemSubtitleSources(item),
      ]);
      if (!nextUrl) {
        throw new Error('未获取到视频访问链接');
      }
      if (!isMountedRef.current || (fromMediaControl && floatingVideoService.getState().key !== videoElementKey)) return;
      floatingVideoService.continueFloatingForTrack(videoElementKey, `video:${resolveFileTabId(nextUrl, item.nodeId)}`);
      const nextPlaylist = nextSubtitleSources.length
        ? {
          ...sourcePlaylist,
          items: sourcePlaylist.items.map(playlistItem => (
            playlistItem.nodeId === item.nodeId && playlistItem.libraryId === item.libraryId
              ? { ...playlistItem, subtitleSources: nextSubtitleSources }
              : playlistItem
          )),
        }
        : sourcePlaylist;
      setIsPlaylistPanelOpen(false);
      const previousVideo = videoRef.current;
      const previousDuration = previousVideo?.duration ?? 0;
      const videoTransitionRatio = previousVideo && Number.isFinite(previousDuration) && previousDuration > 0
        ? Math.min(Math.max(previousVideo.currentTime / previousDuration, 0), 1)
        : undefined;
      setFileUrl(
        nextUrl,
        item.title,
        'video',
        item.nodeId,
        {
          tabTypeLabel: 'VIDEO',
          returnTarget,
          replaceTabId: tabId,
          videoCoverNodeId: item.coverNodeId ?? sourcePlaylist.coverNodeId,
          videoSubtitleSources: nextSubtitleSources,
          videoPlaylist: nextPlaylist,
          videoAutoPlay: true,
          videoTransitionRatio,
        },
      );
    } catch (error: any) {
      floatingVideoService.cancelTrackChange(videoElementKey);
      runtimeLogger.error('切换合集视频失败:', error);
      Toast.error(error?.message || '切换视频失败');
    } finally {
      finish();
    }
  }, [beginPlaybackTask, mediaNodeId, nodeId, persistVideoProgress, playlist, returnTarget, setFileUrl, tabId, videoElementKey]);

  const playlistPagePending = useRef(false);
  const loadMorePlaylistItems = useCallback(async (playFirstAdded = false) => {
    const source = playlist?.source;
    if (
      !playlist
      || source?.kind !== 'video_archive_collection'
      || !playlist.hasMore
      || playlistPagePending.current
    ) {
      return;
    }

    playlistPagePending.current = true;
    const finish = beginPlaybackTask();
    setIsLoadingPlaylistMore(true);
    try {
      const isCurrent = () => isMountedRef.current && (!playFirstAdded || floatingVideoService.getState().key === videoElementKey);
      const nextPlaylist = await extendVideoCollectionPlaylist(playlist, isCurrent);
      if (!isCurrent()) return;
      const nextItem = nextPlaylist.items[playlist.items.length];
      if (playFirstAdded && nextItem) {
        await openPlaylistItem(nextItem, true, nextPlaylist);
        return;
      }
      setFileUrl(
        url,
        fileName ?? null,
        'video',
        nodeId,
        {
          tabTypeLabel: 'VIDEO',
          returnTarget,
          replaceTabId: tabId,
          videoCoverNodeId: coverNodeId,
          videoMediaNodeId: mediaNodeId,
          videoSubtitleSources: subtitleSources,
          videoPlaylist: nextPlaylist,
          videoAutoPlay: false,
        },
      );
    } catch (error: any) {
      if (playFirstAdded) floatingVideoService.cancelTrackChange(videoElementKey);
      runtimeLogger.error('加载更多合集视频失败:', error);
      Toast.error(error?.message || '加载更多失败');
    } finally {
      playlistPagePending.current = false;
      if (isMountedRef.current) setIsLoadingPlaylistMore(false);
      finish();
    }
  }, [
    beginPlaybackTask,
    coverNodeId,
    mediaNodeId,
    fileName,
    openPlaylistItem,
    videoElementKey,
    nodeId,
    playlist,
    returnTarget,
    setFileUrl,
    subtitleSources,
    tabId,
    url,
  ]);

  useEffect(() => {
    const index = playlistItems.findIndex(item => item.nodeId === (mediaNodeId ?? nodeId) && item.libraryId === libraryId);
    const previous = index > 0 ? playlistItems[index - 1] : undefined;
    const next = index >= 0 ? playlistItems[index + 1] : undefined;
    const presentation = {
      fileName: fileName ?? '', coverNodeId, album: playlist?.title || returnTarget?.fileName || undefined,
      previousTrack: previous ? () => { void openPlaylistItem(previous, true); } : undefined,
      nextTrack: next ? () => { void openPlaylistItem(next, true); } :
        (index >= 0 && canLoadPlaylistMore ? () => { void loadMorePlaylistItems(true); } : undefined),
    };
    const video = videoRef.current;
    const claim = () => {
      if (floatingVideoService.getState().key !== videoElementKey) {
        floatingVideoService.bindInline({ key: videoElementKey, libraryId, tabId, claim: true, nodeId: nodeId ?? null, ...presentation });
      }
      floatingVideoService.updatePresentation(videoElementKey, presentation);
    };
    floatingVideoService.updatePresentation(videoElementKey, presentation);
    video?.addEventListener('play', claim);
    return () => {
      video?.removeEventListener('play', claim);
      floatingVideoService.detachTrackActions(videoElementKey);
    };
  }, [canLoadPlaylistMore, fileName, libraryId, loadMorePlaylistItems, mediaNodeId, nodeId, openPlaylistItem, playlist?.title, playlistItems, returnTarget?.fileName, tabId, coverNodeId, videoElementKey]);

  const toggleConsole = useCallback(async () => {
    if (inputWindow?.document.fullscreenElement) {
      try {
        await inputWindow.document.exitFullscreen();
      } catch (error) {
        runtimeLogger.warn('打开视频工具台前退出全屏失败:', error);
        return;
      }
      if (isWideMode) {
        consoleOpenBeforeWideModeRef.current = true;
        setIsWideMode(false);
      } else {
        setIsConsoleOpen(true);
      }
      return;
    }
    if (isWideMode) {
      setIsWideMode(false);
      return;
    }
    setIsConsoleOpen(prev => !prev);
  }, [inputWindow, isWideMode]);

  const toggleFullscreen = useCallback(async () => {
    cancelPictureClick();
    try {
      if (inputWindow?.document.fullscreenElement) {
        await inputWindow.document.exitFullscreen();
        return;
      }
      await containerRef.current?.requestFullscreen();
    } catch (error) {
      runtimeLogger.warn('切换全屏失败:', error);
    }
  }, [cancelPictureClick, inputWindow]);

  const handlePictureClick = (event: React.MouseEvent<HTMLDivElement>) => {
    const video = videoRef.current;
    if (!active || isVideoHostedOutsideInline || fallback || !video || event.defaultPrevented || event.button !== 0) return;
    revealControls();
    // Chromium can still count a second click after pause has taken effect.
    // Once committed, the next click is a new playback command.
    if (event.detail === 2 && pictureClickTimer.current !== null) {
      void toggleFullscreen();
      return;
    }
    cancelPictureClick();
    const host = event.currentTarget;
    const paused = video.paused;
    pictureClickTimer.current = window.setTimeout(() => {
      pictureClickTimer.current = null;
      if (video.parentElement === host && video.paused === paused && !video.error) togglePlay();
    }, VIDEO_SINGLE_CLICK_DELAY_MS);
  };

  const toggleWideMode = useCallback(() => {
    setIsWideMode(prev => !prev);
  }, []);

  useEffect(() => {
    if (isWideMode) {
      if (consoleOpenBeforeWideModeRef.current === null) {
        consoleOpenBeforeWideModeRef.current = consoleOpenRef.current;
      }
      setIsConsoleOpen(false);
      wideModeAppliedRef.current = true;
      setVideoWideMode?.(true);
      return;
    }

    if (!wideModeAppliedRef.current) {
      return;
    }
    wideModeAppliedRef.current = false;
    setVideoWideMode?.(false);
    const restoreConsoleOpen = consoleOpenBeforeWideModeRef.current;
    consoleOpenBeforeWideModeRef.current = null;
    if (restoreConsoleOpen !== null) {
      setIsConsoleOpen(restoreConsoleOpen);
    }
  }, [isWideMode, setVideoWideMode]);

  useEffect(() => {
    if (active || !isWideMode) return;
    setIsWideMode(false);
  }, [active, isWideMode]);

  useEffect(() => () => {
    if (wideModeAppliedRef.current) {
      setVideoWideMode?.(false);
    }
  }, [setVideoWideMode]);

  useEffect(() => {
    if (!active || !inputFocused || !inputWindow || fallback) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return;
      if (isTextEditingKeyboardTarget(event.target)) return;
      if (isViewerInteractiveKeyboardTarget(event.target, viewerRootRef.current)) return;
      let handled = true;

      switch (event.key) {
        case ' ':
        case 'k':
        case 'K':
          event.preventDefault();
          if (!event.repeat) {
            togglePlay();
          }
          break;
        case 'ArrowLeft':
          event.preventDefault();
          seekBy(event.shiftKey ? -KEYBOARD_FAST_SEEK_SECONDS : -KEYBOARD_SEEK_SECONDS);
          break;
        case 'ArrowRight':
          event.preventDefault();
          seekBy(event.shiftKey ? KEYBOARD_FAST_SEEK_SECONDS : KEYBOARD_SEEK_SECONDS);
          break;
        case 'j':
        case 'J':
          event.preventDefault();
          seekBy(-KEYBOARD_SEEK_SECONDS);
          break;
        case 'l':
        case 'L':
          event.preventDefault();
          seekBy(KEYBOARD_SEEK_SECONDS);
          break;
        case 'ArrowUp':
          event.preventDefault();
          adjustVolumeBy(KEYBOARD_VOLUME_STEP);
          break;
        case 'ArrowDown':
          event.preventDefault();
          adjustVolumeBy(-KEYBOARD_VOLUME_STEP);
          break;
        case 'm':
        case 'M':
          event.preventDefault();
          if (!event.repeat) {
            setIsMuted(prev => !prev);
          }
          break;
        case 'f':
        case 'F':
          event.preventDefault();
          if (!event.repeat) {
            void toggleFullscreen();
          }
          break;
        default:
          handled = false;
          break;
      }
      if (handled) {
        markVideoSessionInteracted();
        event.stopPropagation();
        releaseExternalKeyboardFocus(event.target, viewerRootRef.current);
      }
    };

    inputWindow.addEventListener('keydown', handleKeyDown, true);
    return () => inputWindow.removeEventListener('keydown', handleKeyDown, true);
  }, [active, inputWindow, inputFocused, fallback, adjustVolumeBy, markVideoSessionInteracted, seekBy, toggleFullscreen, togglePlay]);

  const visibleCurrentTime = seekingTime ?? currentTime;
  const controlsVisible = active && (areControlsVisible || Boolean(meteor));
  const panelLabel = t(isFullscreen ? 'viewer.video.exitFullscreenForSubtitles' : isConsoleOpen ? 'viewer.video.hideSubtitlePanel' : 'viewer.video.showSubtitlePanel');
  const displayedVolume = Math.round((isMuted ? 0 : volume) * 100);
  const detachedPosterUrl = floatingVideoState.key === videoElementKey ? floatingVideoState.thumbnailUrl : undefined;
  const detachedPosterStyle = useMemo<React.CSSProperties | undefined>(() => (
    detachedPosterUrl
      ? { backgroundImage: `url(${JSON.stringify(detachedPosterUrl)})` }
      : undefined
  ), [detachedPosterUrl]);

  return (
    <VideoViewerWrapper ref={viewerRootRef}>
      <div className="viewer-layout">
        <div className={`viewer-main ${isConsoleOpen ? 'console-open' : ''}`}>
          <input
            ref={subtitleInputRef}
            className="subtitle-file-input"
            type="file"
            accept=".srt,.vtt,.ass,.ssa,.lrc,text/vtt,application/x-subrip"
            onChange={handleSubtitleFileChange}
          />

          <div className="video-stage">
            <div
              className={`video-shell ${areControlsVisible || isVideoHostedOutsideInline ? 'controls-visible' : 'controls-hidden'}`}
              ref={containerRef}
              onPointerMove={revealControls}
              onPointerLeave={() => scheduleControlsHide(VIDEO_CONTROLS_LEAVE_DELAY_MS)}
            >
              <div
                ref={videoHostRef}
                className={`video-element-host ${isVideoHostedOutsideInline ? 'detached' : ''}`}
                aria-busy={!isVideoHostedOutsideInline && (loadingPhase === 'opening' || loadingPhase === 'buffering')}
                onClick={handlePictureClick}
                onContextMenu={openDownloadMenu}
              />
              {isVideoHostedOutsideInline && (
                <div className="video-detached-placeholder">
                  {detachedPosterUrl && (
                    <div
                      className="video-detached-poster"
                      style={detachedPosterStyle}
                    />
                  )}
                  <div className="video-detached-card">
                    <span className="video-detached-title">{t('media.video.detached')}</span>
                    <span className="video-detached-desc">{t('media.video.description')}</span>
                    <Button
                      icon={<OutlineIcon name="minimize" inheritColor />}
                      type="primary"
                      theme="solid"
                      onClick={restoreVideoInline}
                    >
                      {t('media.video.restoreWindow')}
                    </Button>
                  </div>
                </div>
              )}
              {!isVideoHostedOutsideInline && activeSubtitleCue && (
                <div
                  className="subtitle-overlay"
                  style={{
                    '--picture-ratio': width && height ? width / height : undefined,
                    '--subtitle-offset': `${subtitleBottomOffset}px`,
                    '--subtitle-size': `${subtitleFontSize}px`,
                  } as React.CSSProperties}
                >
                  {activeSubtitleCue.lines.map((line, index) => (
                    <span key={`${activeSubtitleCue.id}-${index}`} className="subtitle-line">
                      {line}
                    </span>
                  ))}
                </div>
              )}
              {!isVideoHostedOutsideInline && loadingPhase === 'failed' && (
                <div className="buffering-overlay" role="alert">{t('viewer.dispatcher.localFailed')}</div>
              )}
              {!isVideoHostedOutsideInline && loadingPhase === 'buffering' && (
                <div className="buffering-overlay">
                  <Spin size="large" tip="视频缓冲中..." />
                </div>
              )}

              <div
                className={`controls-panel ${controlsVisible ? 'visible' : 'hidden'}`}
                data-meteor-active={Boolean(meteor)}
                aria-hidden={!controlsVisible}
                onPointerEnter={() => {
                  setAreControlsVisible(true);
                  scheduleControlsHide();
                }}
                onPointerLeave={() => {
                  scheduleControlsHide();
                }}
                onFocusCapture={(event) => {
                  controlsFocusedRef.current = Boolean(keyboardTargetElement(event.target)?.matches(':focus-visible'));
                  setAreControlsVisible(true);
                  if (controlsFocusedRef.current) {
                    clearControlsHideTimer();
                  } else {
                    scheduleControlsHide();
                  }
                }}
                onBlurCapture={(event) => {
                  const nextTarget = event.relatedTarget as Node | null;
                  if (nextTarget && event.currentTarget.contains(nextTarget)) return;
                  controlsFocusedRef.current = false;
                  scheduleControlsHide();
                }}
              >
                {meteor && (
                  <AudioDockMeteor
                    key={meteor.id}
                    event={meteor}
                    color="var(--app-accent)"
                    onFinish={() => {
                      finishMeteor(meteor.id);
                      scheduleControlsHide();
                    }}
                  />
                )}
                <AudioDockProgress
                  visible={controlsVisible}
                  disabled={duration <= 0}
                  duration={duration}
                  value={visibleCurrentTime}
                  startColor="var(--app-accent-active)"
                  endColor="var(--app-accent)"
                  smooth={isPlaying && seekingTime === null && !meteor}
                  readTime={() => videoRef.current?.currentTime ?? null}
                  onPreview={updatePendingSeek}
                  onCommit={commitPendingSeek}
                  onCancel={cancelPendingSeek}
                />

                <div className="controls-row">
                  <div className="left-controls">
                    <span className="time-text">{formatTime(visibleCurrentTime)} / {formatTime(duration)}</span>
                  </div>

                  <MediaPlaybackControls
                    className="center-controls"
                    playing={isPlaying}
                    onToggle={togglePlay}
                    onBack={() => seekBy(-SEEK_SECONDS)}
                    onForward={() => seekBy(SEEK_SECONDS)}
                    seekSeconds={SEEK_SECONDS}
                  />

                  <div className="right-controls">
                {hasPlaylist && (
                  <div className="control-popover-box playlist-control-box" ref={playlistControlRef}>
                    <Button
                      className="video-icon-button"
                      icon={<OutlineIcon name="video-list" inheritColor />}
                      theme="borderless"
                      type="tertiary"
                      onClick={togglePlaylistPanel}
                      aria-expanded={isPlaylistPanelOpen}
                      title="播放列表"
                      aria-label="播放列表"
                    />
                    {isPlaylistPanelOpen && (
                      <div className="floating-control-panel playlist-panel">
                        <div className="playlist-panel-header">
                          <span className="playlist-panel-title" title={playlist?.title || ''}>
                            {playlist?.title || t('archive.card.collection')}
                          </span>
                          <span className="playlist-panel-count">{playlistCountText}</span>
                        </div>
                        <div className="playlist-panel-list">
                          {playlistItems.map((item, index) => {
                            const current = item.nodeId === (mediaNodeId ?? nodeId);
                            return (
                              <button
                                key={`${item.libraryId}:${item.nodeId}`}
                                type="button"
                                className={`playlist-panel-item ${current ? 'active' : ''}`}
                                onContextMenu={event => openDownloadMenu(event, item)}
                                onClick={() => {
                                  void openPlaylistItem(item);
                                }}
                                title={item.title}
                              >
                                <span className="playlist-panel-index">{index + 1}</span>
                                <span className="playlist-panel-name">{item.title}</span>
                                <span className="playlist-panel-duration">
                                  {item.durationSeconds ? formatTime(item.durationSeconds) : '--:--'}
                                </span>
                              </button>
                            );
                          })}
                          {canLoadPlaylistMore && (
                            <button
                              type="button"
                              className="playlist-panel-load-more"
                              disabled={isLoadingPlaylistMore}
                              onClick={() => {
                                void loadMorePlaylistItems();
                              }}
                            >
                              {isLoadingPlaylistMore ? '加载中...' : '加载更多'}
                            </button>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                )}

                <div className="control-popover-box" ref={volumeControlRef}>
                  <Button
                    className="video-icon-button"
                    icon={<OutlineIcon name={isMuted || volume === 0 ? 'muted' : volume < 0.5 ? 'volume-low' : 'volume-high'} variant="rounded" inheritColor />}
                    theme="borderless"
                    onClick={toggleVolumePanel}
                    title={t('media.playback.volume')}
                    aria-label={t('media.playback.volume')}
                    aria-expanded={isVolumePanelOpen}
                  />
                  {isVolumePanelOpen && (
                    <div className="floating-control-panel volume-panel">
                      <AdjustmentSlider
                        orientation="vertical"
                        min={0}
                        max={1}
                        step={0.01}
                        aria-label={t('media.playback.volume')}
                        aria-valuetext={`${displayedVolume}%`}
                        value={isMuted ? 0 : volume}
                        onChange={handleVolumeChange}
                      />
                      <button
                        type="button"
                        className="volume-readout"
                        aria-label={t(isMuted ? 'media.playback.unmute' : 'media.playback.mute')}
                        title={t(isMuted ? 'media.playback.unmute' : 'media.playback.mute')}
                        onClick={() => setIsMuted(prev => !prev)}
                      >
                        {displayedVolume}%
                      </button>
                    </div>
                  )}
                </div>

                <div className="control-popover-box" ref={rateControlRef}>
                  <Button
                    className="rate-control-button"
                    theme="borderless"
                    onClick={toggleRatePanel}
                    title="播放速度"
                    aria-label={`播放速度 ${playbackRate} 倍`}
                  >
                    {playbackRate}x
                  </Button>
                  {isRatePanelOpen && (
                    <div className="floating-control-panel rate-panel">
                      {PLAYBACK_RATES.map(rate => (
                        <button
                          type="button"
                          key={rate}
                          className={`floating-action-chip ${playbackRate === rate ? 'active' : ''}`}
                          onClick={() => {
                            setPlaybackRate(rate);
                            setIsRatePanelOpen(false);
                          }}
                        >
                          {rate}x
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                <Button
                  className="video-icon-button"
                  icon={<OutlineIcon name="panel-right" inheritColor />}
                  theme="borderless"
                  onClick={() => {
                    void toggleConsole();
                  }}
                  title={panelLabel}
                  aria-label={panelLabel}
                  aria-expanded={isConsoleOpen}
                />

                <Button
                  className="video-icon-button"
                  icon={<OutlineIcon name="picture-in-picture" inheritColor />}
                  theme="borderless"
                  type="tertiary"
                  onClick={requestFloatingVideo}
                  aria-pressed={isVideoHostedOutsideInline}
                  title={isVideoHostedOutsideInline ? t('media.video.restoreWindow') : t('media.video.openWindow')}
                  aria-label={isVideoHostedOutsideInline ? t('media.video.restoreWindow') : t('media.video.openWindow')}
                />

                <Button
                  className="video-icon-button"
                  icon={<OutlineIcon name={isWideMode ? 'wide-exit' : 'wide-enter'} inheritColor />}
                  theme="borderless"
                  type="tertiary"
                  onClick={toggleWideMode}
                  aria-pressed={isWideMode}
                  title={isWideMode ? '退出宽屏模式' : '宽屏模式'}
                  aria-label={isWideMode ? '退出宽屏模式' : '宽屏模式'}
                />

                <Button
                  className="video-icon-button"
                  icon={<OutlineIcon name={isFullscreen ? 'minimize' : 'maximize'} inheritColor />}
                  theme="borderless"
                  onClick={toggleFullscreen}
                  title={isFullscreen ? '退出全屏' : '全屏'}
                  aria-label={isFullscreen ? '退出全屏' : '全屏'}
                />
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>

        <aside className={`console-panel ${isConsoleOpen ? 'open' : 'closed'}`} aria-label={t('viewer.video.panel')} {...(isConsoleOpen ? {} : { inert: '' })}>
          <Button className="close-console" theme="borderless" type="tertiary"
            icon={<OutlineIcon name="panel-right" inheritColor />} aria-label={t('viewer.video.hideSubtitlePanel')}
            onClick={() => setIsConsoleOpen(false)} />
          <div className="console-body">
            <VideoSubtitlePanel
              activeSubtitleCue={activeSubtitleCue}
              embeddedPanel={embeddedPanel}
              clearSubtitle={clearSubtitle}
              commitSubtitleAppearance={commitSubtitleAppearance}
              librarySubtitleSources={librarySubtitleSources}
              loadLibrarySubtitle={(source) => {
                void loadLibrarySubtitle(source);
              }}
              loadedSubtitleSourceId={loadedSubtitleSourceId}
              openSubtitlePicker={openSubtitlePicker}
              setSubtitleBottomOffset={setSubtitleBottomOffset}
              setSubtitleEnabled={embeddedPanel.setVisible}
              setSubtitleFontSize={setSubtitleFontSize}
              subtitleBottomOffset={subtitleBottomOffset}
              subtitleCues={subtitleCues}
              subtitleEnabled={subtitleEnabled}
              subtitleError={subtitleError}
              subtitleFileName={subtitleFileName}
              subtitleFontSize={subtitleFontSize}
            />
            <VideoInformation width={width} height={height} duration={duration > 0 ? formatTime(duration) : null}
              videoCodec={videoCodec} frameRate={frameRate} audioCodec={audioCodec} audioChannels={audioChannels} />
          </div>
        </aside>
      </div>
      <ViewerContextMenu
        fallback={fallback}
        onClose={closeMenu}
        className="directory-context-menu"
        getPopupContainer={isFullscreen ? () => containerRef.current ?? inputWindow?.document.body ?? document.body : undefined}
      />
    </VideoViewerWrapper>
  );
};

export default VideoViewer;

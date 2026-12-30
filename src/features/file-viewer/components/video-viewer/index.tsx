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
import { VideoPlaylistPanel } from './VideoPlaylistPanel';
import { VideoInformation } from './VideoInformation';
import { useVideoMetadata } from './use-video-metadata';
import { useVideoDownloadMenu } from './use-video-download-menu';
import { useVideoSubtitles } from './use-video-subtitles';
import { useVideoTracks } from './use-video-tracks';
import { useCompatibleVideoAudio } from './use-compatible-video-audio';
import { ActivityMarkButton, consumeActivityJump } from '@/features/personal-activity';
import { validMediaPosition, waitForMediaDuration } from '../../services/media-resume';
import { readVideoSummary, videoResumeTarget } from '../../services/video-resume';
import { mediaAnchor } from '../../services/media-activity';
import { moveActivityJump } from '@/features/personal-activity/services/jump';
import { subscribeActivity } from '@/features/personal-activity/services/changes';
import { useVideoActivity } from './use-video-activity';
import { useVideoStart } from './use-video-start';
import { ReaderWakeContext } from '../../session/reader-wake';
import { readVideoNode, videoNodeOwner } from './video-node-preferences';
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
import { recordLibraryVideoDuration } from '@/features/file-viewer/services/video-duration-observations';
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
  const { source: activity, mark, episodeMark, setOrigin } = useVideoActivity(libraryId, mediaNodeId ?? nodeId, playlist, active);
  const itemId = activity?.itemId;
  const workId = activity?.workId;
  const fromCollection = Boolean(playlist?.openedFromCollection && workId !== itemId);
  const [mounted] = useState(() => ({ url, itemId, workId }));
  const waking = React.useContext(ReaderWakeContext) && mounted.url === url
    && mounted.itemId === itemId && mounted.workId === workId;
  const inspectingMark = useRef(false);
  const coverOwner = useMemo(() => videoNodeOwner(accountScope, libraryId, nodeId), [accountScope, libraryId, nodeId]);
  const subtitleOwner = useMemo(() => videoNodeOwner(accountScope, libraryId, mediaNodeId ?? nodeId),
    [accountScope, libraryId, mediaNodeId, nodeId]);
  const [configuredCover, setConfiguredCover] = useState<{ owner: typeof coverOwner; id: number }>();
  const coverNodeId = configuredCover && configuredCover.owner === coverOwner ? configuredCover.id : routeCoverNodeId;
  const pendingRestoreTimeRef = useRef<number | null>(null);
  const playbackInteractedRef = useRef(false);
  const resumeRead = useRef<Promise<void> | null>(null);
  const personalTimeline = useRef(false);
  const pendingRestoreNodeIdRef = useRef<number | null>(null);
  const lastPlaybackProgressRef = useRef<VideoPlaybackProgress | null>(null);
  const isMountedRef = useRef(true);
  const activeRef = useRef(active);
  const persistVideoProgressRef = useRef<() => void>(() => {});
  const pendingSeekTimeRef = useRef<number | null>(null);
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
  const [isSubtitlePanelOpen, setIsSubtitlePanelOpen] = useState(false);
  const closeSubtitlePanel = useCallback(() => setIsSubtitlePanelOpen(false), []);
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
  controlsLockedRef.current = isVolumePanelOpen || isRatePanelOpen || isPlaylistPanelOpen || isSubtitlePanelOpen || Boolean(fallback);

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
    isSubtitlePanelOpen,
    isRatePanelOpen,
    isVolumePanelOpen,
    scheduleControlsHide,
  ]);

  const playlistItems = useMemo(() => playlist?.items ?? [], [playlist]);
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
    loadTemporarySubtitle,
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
      mediaNodeId: itemId,
      workId,
      currentTime: inspectingMark.current ? lastPlaybackProgressRef.current?.currentTime ?? 0 : currentValue,
      duration: durationValue,
      updatedAt: lastPlaybackProgressRef.current?.updatedAt ?? '',
      playbackRate: playbackRateRef.current,
      subtitleEnabled: subtitleEnabledRef.current,
      subtitleSourceId: subtitleSourceIdRef.current,
      subtitleFontSize: subtitleFontSizeRef.current,
      subtitleBottomOffset: subtitleBottomOffsetRef.current,
    };
  }, [itemId, readPlaybackClock, workId]);

  // Either metadata or the device snapshot can arrive first. A pooled element
  // may still describe the old source when the session adapter first runs.
  const applyPendingRestoreTime = useCallback(() => {
    const video = videoRef.current;
    const pendingTime = pendingRestoreTimeRef.current;
    if (resumingPlayer || !video || pendingTime === null || resumeRead.current || video.getAttribute('src') !== url
      || video.readyState < HTMLMediaElement.HAVE_METADATA || !Number.isFinite(video.duration) || video.duration <= 0) return;
    pendingRestoreTimeRef.current = null;
    if (inspectingMark.current || playbackInteractedRef.current) return;
    const nextTime = validMediaPosition({ seconds: pendingTime }, video.duration) ? pendingTime : 0;
    if (video.currentTime !== nextTime) video.currentTime = nextTime;
    setCurrentTime(nextTime);
  }, [resumingPlayer, url]);

  const restoreVideoSession = useCallback((payload: VideoViewerSessionSnapshot) => {
    const snapshot = parseVideoViewerSessionSnapshot(payload);
    if (!snapshot) return;
    // A folder can point to a different file and the same file may be watched
    // independently of its collection. A legacy snapshot only identifies the tab.
    if (itemId && ((snapshot.mediaNodeId ?? nodeId) !== itemId || (snapshot.workId ?? nodeId) !== workId)) return;
    // A live player may have advanced or been paused while the viewer was gone.
    // Keep its timeline even if metadata or the Cold snapshot arrives later.
    if (!resumingPlayer && !inspectingMark.current && !personalTimeline.current && !playbackInteractedRef.current) {
      const progress: VideoPlaybackProgress = {
        currentTime: snapshot.currentTime,
        duration: snapshot.duration,
        updatedAt: snapshot.updatedAt,
      };
      lastPlaybackProgressRef.current = progress;
      pendingRestoreTimeRef.current = resolveRestorableTime(progress);
      pendingRestoreNodeIdRef.current = itemId ?? nodeId ?? null;
      applyPendingRestoreTime();
    }
    setPlaybackRate(snapshot.playbackRate);
    restoreWarmSubtitles(snapshot);
  }, [applyPendingRestoreTime, itemId, nodeId, restoreWarmSubtitles, resumingPlayer, workId]);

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
    scheduleVideoSessionCapture();
  }, [
    loadedSubtitleSourceId,
    playbackRate,
    scheduleVideoSessionCapture,
    subtitleBottomOffset,
    subtitleEnabled,
    subtitleFontSize,
  ]);

  // The device snapshot is only for this viewer. Playback history is captured
  // by the service that owns the element, including while this UI is unmounted.
  const persistVideoProgress = useCallback(() => {
    if (inspectingMark.current) return;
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
  }, [readPlaybackClock, scheduleVideoSessionCapture]);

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
      activity,
      libraryId,
      tabId,
      nodeId: nodeId ?? null,
      fileName: fileName ?? '',
      coverNodeId,
      forceInline: true,
    });

    return () => {
      const inLibrary = isLibraryWorkspaceRoute(window.location.hash, libraryId);
      persistVideoProgressRef.current();
      const mountToken = videoMountTokenRef.current ?? mounted.mountToken;
      if (inLibrary) {
        const floatingState = floatingVideoService.getState();
        const isHostedOutsideInline = floatingState.key === videoElementKey
          && floatingState.hostMode !== 'inline';
        if (isHostedOutsideInline) return;
        parkGlobalVideoElement(videoElementKey, mountToken);
        return;
      }
      floatingVideoService.handoffToFloating(videoElementKey, mountToken);
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [videoElementKey]);

  const { duration, width, height } = useVideoMetadata(videoRef, url);

  // The local restore gate may already have settled with no snapshot while
  // remote progress is still in flight. Keep manual playback authoritative.
  const markPlaybackInteracted = useCallback(() => {
    markVideoSessionInteracted();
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
    persistVideoProgress();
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
      persistVideoProgress();
    };
    const onPlay = () => {
      if (video.paused || video.ended) return;
      playbackInteractedRef.current = true;
      inspectingMark.current = false;
      setIsPlaying(true);
    };
    const onPause = () => {
      setIsPlaying(false);
      cancelMeteor();
    };
    const onEnded = () => {
      setIsPlaying(false);
      persistVideoProgress();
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
    personalTimeline.current = false;
    inspectingMark.current = false;

    if (isSameSource) {
      setCurrentTime(Number.isFinite(video.currentTime) ? video.currentTime : 0);
      setIsPlaying(!video.paused && !video.ended);
      const waitingForData = !video.paused && video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA;
      setLoadingPhase(waitingForData ? (video.played.length > 0 ? 'buffering' : 'opening') : null);
      return;
    }

    if (pendingRestoreNodeIdRef.current !== (itemId ?? nodeId ?? null)) {
      pendingRestoreTimeRef.current = null;
      lastPlaybackProgressRef.current = null;
    }
    pendingRestoreNodeIdRef.current = itemId ?? nodeId ?? null;
    video.src = url;
    video.load();
    setCurrentTime(0);
    setIsPlaying(false);
    setLoadingPhase('opening');
  }, [itemId, nodeId, url]);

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
    if (!coverOwner) return;
    let stale = false;
    void readVideoNode(coverOwner).then(detail => {
      if (stale || !detail.viewMeta) return;
      try {
        const id = Number(JSON.parse(detail.viewMeta)?.coverNodeId);
        if (Number.isSafeInteger(id) && id > 0) setConfiguredCover({ owner: coverOwner, id });
      } catch { /* Earlier nodes can have unstructured metadata. */ }
    }).catch(() => {});
    return () => { stale = true; };
  }, [coverOwner]);

  useEffect(() => {
    if (!libraryId || !itemId || !workId || resumingPlayer || mark || episodeMark || inspectingMark.current) return;
    // The archive already refreshed the whole work to choose its first file.
    // A manual switch must instead read that episode under its parent.
    const id = fromCollection ? workId : itemId;
    const parent = id === workId ? undefined : workId;
    const local = waitForInitialRestore();
    // A reclaimed, still-open player owns its exact paused frame. Only the
    // matching session adapter can have restored a warm position at mount.
    const paused = waking ? lastPlaybackProgressRef.current : null;
    const initialPosition = async () => {
      if (paused && validMediaPosition({ seconds: paused.currentTime }, paused.duration)
        && await local === 'warm') return paused.currentTime;
      const row = await readVideoSummary(libraryId, id, parent, !fromCollection, local);
      if (!row) return;
      const target = videoResumeTarget(row, id);
      // Cleared or completed records suppress the device fallback on a new open.
      return target?.itemId === itemId ? target.seconds : 0;
    };
    const read = initialPosition().then(seconds => {
      if (resumeRead.current !== read) return;
      resumeRead.current = null;
      if (playbackInteractedRef.current || inspectingMark.current) return;
      if (seconds !== undefined) {
        personalTimeline.current = true;
        pendingRestoreTimeRef.current = seconds;
      }
      applyPendingRestoreTime();
    });
    resumeRead.current = read;
    const unsubscribe = subscribeActivity(libraryId, change => {
      if (change.type !== 'control' || (change.workId && change.workId !== workId)
        || (change.action !== 'clear' && change.action !== 'complete')
        || playbackInteractedRef.current || inspectingMark.current) return;
      resumeRead.current = null;
      personalTimeline.current = true;
      pendingRestoreTimeRef.current = 0;
      applyPendingRestoreTime();
    });
    return () => {
      unsubscribe();
      resumeRead.current = null;
    };
  }, [applyPendingRestoreTime, episodeMark, fromCollection, itemId, libraryId, mark, resumingPlayer, waitForInitialRestore, waking, workId]);

  const preparePlayback = useCallback((signal: AbortSignal) => {
    const position = () => {
      const video = videoRef.current;
      if (signal.aborted || !video || !pendingRestoreTimeRef.current) return;
      return waitForMediaDuration(video, signal).then(() => {
        if (!signal.aborted) applyPendingRestoreTime();
      });
    };
    return resumeRead.current?.then(position) ?? position();
  }, [applyPendingRestoreTime]);
  const { starting, playOrCancel } = useVideoStart({
    videoRef, url, autoPlay: autoPlay && !resumingPlayer && !inspectingMark.current,
    locating: Boolean(mark || episodeMark), beginPlaybackTask, prepare: preparePlayback, onStart: markPlaybackInteracted,
  });

  useEffect(() => {
    const video = videoRef.current;
    if (!active || !video || !activity || !mark || video.getAttribute('src') !== url) return;
    let consumed = false;
    const locate = () => {
      if (consumed || video.readyState < HTMLMediaElement.HAVE_METADATA || !Number.isFinite(video.duration) || video.duration <= 0) return;
      consumed = true;
      if (mark.invalid || !validMediaPosition(mark.anchor, video.duration)) {
        Toast.error(t('activity-media.unavailable'));
      } else {
        const { seconds } = mark.anchor;
        markPlaybackInteracted();
        inspectingMark.current = true;
        const state = floatingVideoService.getState();
        if (state.key === videoElementKey && state.hostMode === 'system-window') {
          floatingVideoService.pause();
          floatingVideoService.seek(seconds);
        } else {
          video.pause();
          video.currentTime = seconds;
        }
        setCurrentTime(seconds);
        setOrigin(activity);
      }
      consumeActivityJump(mark);
    };
    locate();
    video.addEventListener('loadedmetadata', locate);
    video.addEventListener('durationchange', locate);
    return () => {
      video.removeEventListener('loadedmetadata', locate);
      video.removeEventListener('durationchange', locate);
    };
  }, [active, activity, mark, markPlaybackInteracted, setOrigin, t, url, videoElementKey]);

  useEffect(() => {
    if (active) return;
    persistVideoProgress();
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
    if (video.paused) playOrCancel();
    else {
      markPlaybackInteracted();
      video.pause();
    }
  }, [cancelPictureClick, markPlaybackInteracted, playOrCancel]);

  const restoreVideoInline = useCallback(() => {
    const host = videoHostRef.current;
    if (!host) return;
    const mounted = mountGlobalVideoElement(videoElementKey, host);
    videoMountTokenRef.current = mounted.mountToken;
    videoRef.current = mounted.element;
    floatingVideoService.bindInline({
      key: videoElementKey,
      activity,
      libraryId,
      tabId,
      nodeId: nodeId ?? null,
      fileName: fileName ?? '',
      coverNodeId,
      forceInline: true,
      claim: true,
    });
  }, [activity, fileName, libraryId, nodeId, tabId, coverNodeId, videoElementKey]);

  const floatingRequest = useRef<AbortController | null>(null);
  useEffect(() => () => {
    floatingRequest.current?.abort();
    floatingRequest.current = null;
  }, [url, mark, episodeMark]);

  const requestFloatingVideo = useCallback(async () => {
    if (floatingRequest.current || mark || episodeMark) return;
    const floatingState = floatingVideoService.getState();
    if (floatingState.key === videoElementKey && floatingState.hostMode !== 'inline') {
      restoreVideoInline();
      return;
    }
    const request = new AbortController();
    floatingRequest.current = request;
    const finish = beginPlaybackTask();
    try {
      const waiting = preparePlayback(request.signal);
      if (waiting) await waiting;
      if (request.signal.aborted) return;
      markPlaybackInteracted();
      if (floatingVideoService.getState().key !== videoElementKey) restoreVideoInline();
      await floatingVideoService.requestSystemFloating();
    } finally {
      if (floatingRequest.current === request) floatingRequest.current = null;
      finish();
    }
  }, [beginPlaybackTask, episodeMark, mark, markPlaybackInteracted, preparePlayback, restoreVideoInline, videoElementKey]);

  const seekBy = useCallback((delta: number) => {
    const video = videoRef.current;
    if (!video) return;
    markPlaybackInteracted();
    const next = Math.min(Math.max((video.currentTime || 0) + delta, 0), duration || 0);
    video.currentTime = next;
    setCurrentTime(next);
    persistVideoProgress();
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

  const openPlaylistItem = useCallback(async (
    item: FileViewerVideoPlaylistItem, fromMediaControl = false, sourcePlaylist = playlist, locating?: () => boolean,
  ) => {
    if (!sourcePlaylist && !locating) return;
    if (item.nodeId === (mediaNodeId ?? nodeId)) {
      setIsPlaylistPanelOpen(false);
      return;
    }
    const finish = beginPlaybackTask();
    try {
      persistVideoProgress();
      const [nextUrl, nextSubtitleSources] = await Promise.all([
        getFileLink(item.nodeId, item.libraryId, PLAYLIST_LINK_EXPIRY_MINUTES),
        loadVideoPlaylistItemSubtitleSources(item),
      ]);
      if (!nextUrl) {
        throw new Error('未获取到视频访问链接');
      }
      if (!isMountedRef.current || (locating && !locating())
        || (fromMediaControl && floatingVideoService.getState().key !== videoElementKey)) return;
      if (!locating) floatingVideoService.continueFloatingForTrack(videoElementKey, `video:${resolveFileTabId(nextUrl, item.nodeId)}`);
      const nextPlaylist = sourcePlaylist && nextSubtitleSources.length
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
      if (locating && episodeMark) moveActivityJump(episodeMark, resolveFileTabId(nextUrl, item.nodeId));
      setFileUrl(
        nextUrl,
        item.title,
        'video',
        item.nodeId,
        {
          tabTypeLabel: 'VIDEO',
          returnTarget,
          replaceTabId: tabId,
          videoCoverNodeId: item.coverNodeId ?? sourcePlaylist?.coverNodeId,
          videoSubtitleSources: nextSubtitleSources,
          videoPlaylist: nextPlaylist ? { ...nextPlaylist, openedFromCollection: false } : undefined,
          videoAutoPlay: !locating,
          videoTransitionRatio: locating ? undefined : videoTransitionRatio,
        },
      );
    } catch (error: any) {
      if (locating) throw error;
      floatingVideoService.cancelTrackChange(videoElementKey);
      runtimeLogger.error('切换合集视频失败:', error);
      Toast.error(error?.message || '切换视频失败');
    } finally {
      finish();
    }
  }, [beginPlaybackTask, episodeMark, mediaNodeId, nodeId, persistVideoProgress, playlist, returnTarget, setFileUrl, tabId, videoElementKey]);

  // Keep the jump pending until the target viewer has loaded its metadata.
  // A direct opening from My Marks may have no playlist at all.
  useEffect(() => {
    if (!episodeMark || !libraryId) return;
    let stale = false;
    const current = () => !stale && isMountedRef.current;
    const locate = async () => {
      let queue = playlist?.source?.nodeId === episodeMark.workId ? playlist : null;
      const matches = (item: FileViewerVideoPlaylistItem) => item.nodeId === episodeMark.itemId && item.libraryId === libraryId;
      let item = queue?.items.find(matches);
      while (!item && queue?.hasMore && current()) {
        queue = await extendVideoCollectionPlaylist(queue, current);
        item = queue.items.find(matches);
      }
      if (!current()) return;
      await openPlaylistItem(item ?? {
        nodeId: episodeMark.itemId, libraryId, title: episodeMark.itemName || t('media.video.title'),
      }, false, queue, current);
    };
    void locate().catch(() => {
      if (!current()) return;
      Toast.error(t('activity-media.unavailable'));
      consumeActivityJump(episodeMark);
    });
    return () => { stale = true; };
  }, [episodeMark, libraryId, openPlaylistItem, playlist, t]);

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
      activity,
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
  }, [activity, canLoadPlaylistMore, fileName, libraryId, loadMorePlaylistItems, mediaNodeId, nodeId, openPlaylistItem, playlist?.title, playlistItems, returnTarget?.fileName, tabId, coverNodeId, videoElementKey]);

  useEffect(() => {
    closeSubtitlePanel();
  }, [active, closeSubtitlePanel, isVideoHostedOutsideInline, libraryId, mediaNodeId, url]);

  const toggleSubtitlePanel = () => {
    cancelPictureClick();
    setIsVolumePanelOpen(false);
    setIsRatePanelOpen(false);
    setIsPlaylistPanelOpen(false);
    setIsSubtitlePanelOpen(open => !open);
  };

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
      wideModeAppliedRef.current = true;
      setVideoWideMode?.(true);
      return;
    }

    if (!wideModeAppliedRef.current) {
      return;
    }
    wideModeAppliedRef.current = false;
    setVideoWideMode?.(false);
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
    if (!active || !inputFocused || !inputWindow || fallback || isSubtitlePanelOpen) return;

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
  }, [active, inputWindow, inputFocused, fallback, isSubtitlePanelOpen, adjustVolumeBy, markVideoSessionInteracted, seekBy, toggleFullscreen, togglePlay]);

  const visibleCurrentTime = seekingTime ?? currentTime;
  const controlsVisible = active && (areControlsVisible || Boolean(meteor));
  const panelLabel = t(isSubtitlePanelOpen ? 'viewer.video.hideSubtitlePanel' : 'viewer.video.showSubtitlePanel');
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
        <div className="viewer-main">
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
                    {activity && duration > 0 && (
                      <ActivityMarkButton className="video-icon-button" target={activity}
                        anchor={() => mediaAnchor(activity, readPlaybackClock().currentTime)} />
                    )}
                  </div>

                  <MediaPlaybackControls
                    className="center-controls"
                    playing={isPlaying || starting}
                    onToggle={togglePlay}
                    onBack={() => seekBy(-SEEK_SECONDS)}
                    onForward={() => seekBy(SEEK_SECONDS)}
                    seekSeconds={SEEK_SECONDS}
                  />

                  <div className="right-controls">
                {playlist && playlistItems.length > 0 && (
                  <div className="control-popover-box playlist-control-box" ref={playlistControlRef}>
                    <Button
                      className="video-icon-button"
                      icon={<OutlineIcon name="video-list" inheritColor />}
                      theme="borderless"
                      type="tertiary"
                      onClick={togglePlaylistPanel}
                      aria-expanded={isPlaylistPanelOpen}
                      title={t('media.video.playlist')}
                      aria-label={t('media.video.playlist')}
                    />
                    {isPlaylistPanelOpen && (
                      <VideoPlaylistPanel
                        playlist={playlist}
                        active={active}
                        libraryId={libraryId}
                        currentId={mediaNodeId ?? nodeId}
                        formatTime={formatTime}
                        onSelect={openPlaylistItem}
                        onContextMenu={openDownloadMenu}
                        onLoadMore={canLoadPlaylistMore ? loadMorePlaylistItems : undefined}
                        loadingMore={isLoadingPlaylistMore}
                      />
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
                  className="video-icon-button subtitle-toggle"
                  icon={<OutlineIcon name="captions" variant="rounded" inheritColor />}
                  theme="borderless"
                  onClick={toggleSubtitlePanel}
                  title={panelLabel}
                  aria-label={panelLabel}
                  aria-haspopup="dialog"
                  aria-expanded={isSubtitlePanelOpen}
                />

                <Button
                  className="video-icon-button"
                  icon={<OutlineIcon name="picture-in-picture" inheritColor />}
                  theme="borderless"
                  type="tertiary"
                  onClick={() => { void requestFloatingVideo(); }}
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
              {isSubtitlePanelOpen && <div className="subtitle-dismiss" aria-hidden="true" />}
              <VideoSubtitlePanel
                open={isSubtitlePanelOpen && active && !isVideoHostedOutsideInline}
                onClose={closeSubtitlePanel}
                libraryId={libraryId}
                initialNodeId={mediaNodeId ?? nodeId}
                loadTemporarySubtitle={loadTemporarySubtitle}
                activeSubtitleCue={activeSubtitleCue}
                embeddedPanel={embeddedPanel}
                clearSubtitle={clearSubtitle}
                commitSubtitleAppearance={commitSubtitleAppearance}
                librarySubtitleSources={librarySubtitleSources}
                loadLibrarySubtitle={loadLibrarySubtitle}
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
              >
                <VideoInformation width={width} height={height} duration={duration > 0 ? formatTime(duration) : null}
                  videoCodec={videoCodec} frameRate={frameRate} audioCodec={audioCodec} audioChannels={audioChannels} />
              </VideoSubtitlePanel>
            </div>
          </div>
        </div>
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

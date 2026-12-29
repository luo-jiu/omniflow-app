import {
  ActivityMarkButton, consumeActivityJump, formatMediaProgress, useActivityJump,
} from '@/features/personal-activity';
import { useVisibleActivity } from '@/features/personal-activity/use-visible-activity';
import { nextAudioTrackIndex, previousAudioTrackIndex, type AudioRepeatMode } from '@/features/file-viewer/services/audio-playlist';
import { useWorkspaceIdle } from '@/features/library-workspace/useWorkspaceIdle';
import { AudioArtwork, AudioBackdrop, AudioLighting } from './audio-theme-styles';
import { useWorkspaceViewerInput } from '@/contexts/viewer-input.context';
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { Button, Spin, Toast } from '@douyinfe/semi-ui';
import {
  IconMusic,
  IconPause,
  IconPlay,
  IconSort,
} from '@douyinfe/semi-icons';
import OutlineIcon, { type OutlineIconName } from '@/components/ui/outline-icon';
import { WorkspaceToolbarSearch } from '@/components/ui/workspace-toolbar-search';
import { useLibraryWorkspaceControls } from '@/contexts/library-workspace-controls.context';
import { AppearanceControlContext } from '@/features/appearance/appearance.context';
import { useI18n } from '@/shared/i18n/react';
import {
  type ArchiveCardDTO,
  batchGetFileLinks,
  fetchArchiveCardsPage,
  getChildrenByNodeId,
} from '@/features/file-explorer/services/file.api';
import { runtimeLogger } from '@/utils/runtimeLogger';
import { useGlobalAudioPlayback } from '@/features/file-viewer/hooks/useGlobalAudioPlayback';
import { globalAudioRetentionReason } from '@/features/file-viewer/services/global-audio-retention';
import { isGlobalAudioOwnedBy } from '@/features/file-viewer/services/global-audio-owner';
import type { TimedTextCue } from '@/features/file-viewer/timed-text/subtitle';
import type {
  FileViewerSubtitleSource,
} from '@/contexts/file-viewer.context';
import { ViewerContextMenu } from '@/components/ui/context-menu/viewer-context-menu';
import { FileLabelDots } from '@/features/file-labels/components/FileLabelDots';
import { usePrefetchFileLabelMenu } from '@/features/file-labels/hooks/useFileLabelMenuItems';
import { useViewerFileLabelBadges } from '@/features/file-labels/hooks/useViewerFileLabelBadges';
import {
  AUDIO_ARCHIVE_EMPTY_SIDECARS,
  AUDIO_LINK_EXPIRY_MINUTES,
  audioCardActivity,
  buildBareAudioCard,
  buildSingleAudioFolderContent,
  filterAudioArchiveRows,
  normalizeAudioArchiveMatchName,
  resolveAudioViewerMode,
  type AudioArchiveCard,
  type AudioArchiveChildNode,
  type AudioArchiveSidecarIndex,
} from './audio-viewer-content';
import { useAudioTrackInfo } from './use-audio-track-info';
import { normalizeAudioDuration } from './audio-duration';
import { UnifiedAudioViewerWrapper } from './style';
import { AudioDockMeteor, type AudioDockMeteorEvent } from './AudioDockMeteor';
import {
  ARCHIVE_CARD_SESSION_ESTIMATED_BYTES,
  ARCHIVE_CARD_SESSION_SCHEMA_VERSION,
  parseArchiveCardSessionSnapshot,
  resolveArchiveCardRestoreScrollTop,
  type ArchiveCardSessionSnapshot,
} from '@/features/archive-viewer/session/archive-card-session';
import { useViewerSession, type ViewerSessionAdapter } from '@/features/file-viewer/session';
import { MediaVolumeControl } from '@/features/file-viewer/components/media-volume-control';
import { MediaPlaybackControls } from '@/features/file-viewer/components/media-playback-controls';
import { AudioSpectrumVisualizer } from '@/features/file-viewer/components/audio-spectrum-visualizer';
import { useAudioSpectrumColors } from '@/features/file-viewer/components/audio-spectrum-visualizer/use-audio-spectrum-colors';
import {
  isTextEditingKeyboardTarget,
  isViewerInteractiveKeyboardTarget,
  keyboardTargetElement,
  releaseExternalKeyboardFocus,
} from '@/features/file-viewer/utils/media-keyboard-target';
import { audioActivitySource, useAudioCardPlayback } from './use-audio-card-playback';
import { useAudioCardMenu } from './use-audio-card-menu';
import { useAudioCardSubtitles } from './use-audio-card-subtitles';
import { useAudioExpandedLayout } from './use-audio-expanded-layout';
import { AudioThemePicker } from './audio-theme-picker';
import { useAudioPlayerTheme, useAudioThemeMotion } from './audio-theme-preferences';
import { AudioDockProgress } from './audio-dock-progress';
import {
  AudioCover,
  AudioPlayerBrief,
  ExpandedLyricsRoller,
} from './audio-viewer-presenters';

interface UnifiedAudioViewerProps {
  accountScope: string | null;
  contentRevision: string | null;
  folderNodeId: number | null;
  fileUrl: string;
  fileName?: string | null;
  libraryId: number | null;
  active?: boolean;
  tabId: string;
  reloadToken?: number;
}

type AudioProgressStyle = React.CSSProperties & {
  '--player-progress-end': string;
  '--player-progress-start': string;
};



const REPEAT_MODE_ICONS: Record<AudioRepeatMode, OutlineIconName> = {
  order: 'list',
  'list-loop': 'repeat',
  'single-loop': 'repeat-one',
  random: 'shuffle',
};

const PAGE_SIZE = 60;
const BARE_AUDIO_SEEK_SECONDS = 10;
const BARE_AUDIO_FAST_SEEK_SECONDS = 30;
const AUDIO_VOLUME_STEP = 0.05;

function normalizeArchiveTitle(fileName?: string | null): string {
  const raw = String(fileName || '').trim();
  if (!raw) return '';
  if (raw.startsWith('AUDIO 归档 ·')) {
    const stripped = raw.replace(/^AUDIO 归档 ·\s*/u, '').trim();
    if (stripped) return stripped;
  }
  return raw;
}

function formatAudioDuration(durationSeconds?: number | null): string {
  const duration = Number(durationSeconds);
  if (!Number.isFinite(duration) || duration <= 0) return '--:--';
  const totalSeconds = Math.max(Math.floor(duration), 0);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const paddedSeconds = String(seconds).padStart(2, '0');
  if (hours > 0) {
    return `${hours}:${String(minutes).padStart(2, '0')}:${paddedSeconds}`;
  }
  return `${minutes}:${paddedSeconds}`;
}

const REPEAT_MODE_LABELS = {
  'list-loop': 'activity-cards.repeatList',
  'single-loop': 'activity-cards.repeatTrack',
  random: 'activity-cards.shuffle',
  order: 'activity-cards.inOrder',
} as const;

function getNextRepeatMode(mode: AudioRepeatMode): AudioRepeatMode {
  if (mode === 'order') return 'list-loop';
  if (mode === 'list-loop') return 'single-loop';
  if (mode === 'single-loop') return 'random';
  return 'order';
}

const UnifiedAudioViewer: React.FC<UnifiedAudioViewerProps> = ({
  accountScope,
  contentRevision,
  folderNodeId,
  fileUrl,
  fileName,
  libraryId,
  active = true,
  tabId,
  reloadToken = 0,
}) => {
  const { t, locale } = useI18n();
  const viewerRootRef = useRef<HTMLDivElement | null>(null);
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const searchSnapshotRef = useRef<ArchiveCardSessionSnapshot | null | undefined>(undefined);
  const autoSearchPageStartedRef = useRef(false);
  const sentinelRef = useRef<HTMLDivElement | null>(null);
  const requestIdRef = useRef(0);
  const appendRequestRef = useRef<number | null>(null);
  const persistScrollRafRef = useRef<number>(0);
  const lastHandledEndedSerialRef = useRef(0);
  const coverClickTimerRef = useRef<number>(0);
  const pendingSeekTimeRef = useRef<number | null>(null);

  const sourceTitle = normalizeArchiveTitle(fileName);
  const title = sourceTitle || t('activity-cards.audioTitle');
  const { window: inputWindow, focused: inputFocused } = useWorkspaceViewerInput();
  const viewerMode = resolveAudioViewerMode(fileUrl);
  const archiveMode = viewerMode === 'archive';
  const singleFolderMode = viewerMode === 'folder';
  const bareAudioMode = viewerMode === 'bare';
  const {
    archiveViewToolbarHost, workspaceBackdropHost, setWorkspaceBackground, playbackMeterRef, fileLabelBadges,
  } = useLibraryWorkspaceControls();
  const archiveLabels = archiveMode && fileLabelBadges?.libraryId === libraryId ? fileLabelBadges.store : undefined;
  const followCover = React.useContext(AppearanceControlContext)?.selection.immersiveBackdrop?.followCover ?? true;
  const audioOwnerKey = useMemo(() => {
    if (!folderNodeId) return null;
    if (bareAudioMode) return `audio:node:${folderNodeId}`;
    return libraryId ? `audio-archive:${libraryId}:${folderNodeId}` : null;
  }, [bareAudioMode, folderNodeId, libraryId]);

  const [listLoading, setListLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [loadError, setError] = useState<string | null>(null);
  const error = loadError === 'archive.state.loadFailed' || loadError === 'archive.state.invalid'
    ? t(loadError) : loadError;
  const [hasLoadedList, setHasLoadedList] = useState(false);
  const [sourceCards, setSourceCards] = useState<AudioArchiveCard[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const searchTerm = searchQuery.trim();
  const [total, setTotal] = useState(0);
  const [nextOffset, setNextOffset] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [sessionRestoreRevision, setSessionRestoreRevision] = useState(0);
  const [selectedCardId, setSelectedCardId] = useState<number | null>(null);
  const [currentCardId, setCurrentCardId] = useState<number | null>(null);
  const [currentAudioUrl, setCurrentAudioUrl] = useState<string | null>(null);
  const [repeatMode, setRepeatMode] = useState<AudioRepeatMode>('list-loop');
  const [meteor, setMeteor] = useState<AudioDockMeteorEvent | null>(null);
  const meteorSerialRef = useRef(0);
  const pendingMeteorRef = useRef<Omit<AudioDockMeteorEvent, 'id' | 'src'> | null>(null);
  const [expanded, setExpanded] = useState(singleFolderMode || bareAudioMode);
  const [theme, setTheme] = useAudioPlayerTheme();
  const [motion] = useAudioThemeMotion();
  const canAnimate = useAudioExpandedLayout(viewerRootRef, active && expanded) && motion;
  const { containerRef: fileLabelContainerRef, badgesByNode } = useViewerFileLabelBadges(
    libraryId, active && archiveMode && !expanded && !listLoading && !error,
  );
  const setViewport = useCallback((element: HTMLDivElement | null) => {
    viewportRef.current = element;
    fileLabelContainerRef(element);
  }, [fileLabelContainerRef]);
  const [seekingTime, setSeekingTime] = useState<number | null>(null);
  const [folderSubtitleSources, setFolderSubtitleSources] = useState<FileViewerSubtitleSource[] | undefined>(undefined);

  const sourceCard = useMemo(() => (
    sourceCards.find(card => card.id === currentCardId)
      ?? sourceCards.find(card => card.id === selectedCardId) ?? sourceCards[0]
  ), [currentCardId, selectedCardId, sourceCards]);
  const spectrumColors = useAudioSpectrumColors(sourceCard?.coverUrl);
  const {
    adjustVolumeBy,
    beginPlaybackRequest,
    cancelPlaybackRequest,
    ensureSource,
    updateTrackPresentation,
    getPlayerState,
    isOwnedSource,
    isPlaybackRequestCurrent,
    pause,
    play,
    playerState,
    restorePosition,
    seekTo,
    setMuted,
    setVolume,
    togglePlay: toggleOwnedPlay,
  } = useGlobalAudioPlayback({ ownerType: 'default', ownerKey: audioOwnerKey, tabId, libraryId });
  const retentionReason = globalAudioRetentionReason(playerState, tabId, libraryId);
  const isCurrentAudioSource = Boolean(
    isOwnedSource
    && currentAudioUrl
    && playerState.src === currentAudioUrl,
  );
  const currentTime = isCurrentAudioSource ? playerState.currentTime : 0;
  const playerDuration = isCurrentAudioSource ? normalizeAudioDuration(playerState.duration) : null;
  const resourceKey = JSON.stringify([accountScope, libraryId, folderNodeId, fileUrl, contentRevision, reloadToken]);
  // List selection previews the page data. Playing or expanding a song opens its media and lyrics.
  const detailCard = hasLoadedList && (!archiveMode || expanded || sourceCard?.id === currentCardId)
    ? sourceCard : undefined;
  const {
    lyricsReader, subtitleCues, subtitleError, subtitleFileName, lyricMetadata, mediaFileName,
  } = useAudioCardSubtitles({
    cardNodeId: detailCard?.id ?? null,
    mediaNodeId: detailCard?.mediaNodeId ?? null,
    currentTime, folderSubtitleSources, libraryId, resourceKey, viewerMode,
  });
  const cards = useAudioTrackInfo({
    cards: sourceCards, current: detailCard, active: active || isOwnedSource, scope: resourceKey,
    libraryId, directUrl: bareAudioMode ? fileUrl : isCurrentAudioSource ? playerState.src ?? undefined : undefined,
    lyricMetadata, mediaFileName, subtitleFileName,
  });
  const visibleRows = useMemo(() => filterAudioArchiveRows(cards, searchTerm, title), [cards, searchTerm, title]);
  const activityRows = useMemo(() => visibleRows.map(({ card }) => card), [visibleRows]);
  const summaries = useVisibleActivity(viewportRef, libraryId, active && archiveMode && !expanded && !listLoading && !error, activityRows);
  const effectiveCard = useMemo(() => cards.find(card => card.id === sourceCard?.id), [cards, sourceCard]);
  const currentCard = effectiveCard?.id === currentCardId ? effectiveCard : null;
  const currentActivity = currentCard && audioActivitySource(libraryId, currentCard);
  const markWorkId = archiveMode ? currentCard?.id : folderNodeId;
  const jump = useActivityJump(libraryId, markWorkId);
  const pendingJump = useRef<typeof jump>();
  const cardDuration = normalizeAudioDuration(effectiveCard?.durationSeconds);
  const duration = playerDuration ?? cardDuration ?? 0;
  const visibleCurrentTime = seekingTime ?? currentTime;
  useEffect(() => {
    if (!isCurrentAudioSource || currentCardId === null || playerDuration === null) return;
    setSourceCards((previous) => {
      let changed = false;
      const next = previous.map((card) => {
        if (card.id !== currentCardId || Math.abs(Number(card.durationSeconds || 0) - playerDuration) < 0.1) {
          return card;
        }
        changed = true;
        return { ...card, durationSeconds: playerDuration };
      });
      return changed ? next : previous;
    });
  }, [currentCardId, isCurrentAudioSource, playerDuration]);
  const readLiveProgressTime = useCallback(() => {
    const live = getPlayerState();
    return live.src === currentAudioUrl && isGlobalAudioOwnedBy(live, { ownerType: 'default', ownerKey: audioOwnerKey, tabId, libraryId })
      ? live.currentTime : null;
  }, [audioOwnerKey, currentAudioUrl, getPlayerState, libraryId, tabId]);
  const progressVisualRef = useRef({ fromColor: spectrumColors.primary, ratio: 0 });
  progressVisualRef.current = {
    fromColor: spectrumColors.primary,
    ratio: duration > 0 ? Math.min(Math.max(currentTime / duration, 0), 1) : 1,
  };
  const showMeteor = Boolean(
    (viewerMode === 'archive' || viewerMode === 'folder' || viewerMode === 'bare')
      && meteor
      && active
      && isCurrentAudioSource
      && playerState.isPlaying
      && meteor.src === currentAudioUrl,
  );
  useEffect(() => { if (!showMeteor) setMeteor(null); }, [showMeteor]);
  // The service marks this only after native play() succeeds, and resets it on
  // source release/replacement. Metadata loading must not reveal archive seek.
  const dockProgressMode = viewerMode === 'archive' || viewerMode === 'folder' || viewerMode === 'bare';
  const showPlayerProgress = active
    && (!dockProgressMode || (isCurrentAudioSource && playerState.hasStarted));

  const cardElementMapRef = useRef<Map<number, HTMLElement>>(new Map());
  const cardsRef = useRef(cards);
  const selectedCardIdRef = useRef(selectedCardId);
  const activeRef = useRef(active);
  const hasLoadedListRef = useRef(hasLoadedList);
  const pendingSessionRestoreRef = useRef<ArchiveCardSessionSnapshot | null>(null);
  const pendingSessionResourceNodeIdRef = useRef<number | null>(null);
  const pendingPlaybackRef = useRef(false);
  const retentionReasonRef = useRef(retentionReason);
  const restoreTriggeredLoadMoreRef = useRef(false);
  cardsRef.current = cards;
  selectedCardIdRef.current = selectedCardId;
  activeRef.current = active;
  hasLoadedListRef.current = hasLoadedList;

  const captureSessionSnapshot = useCallback((): ArchiveCardSessionSnapshot | null => {
    const searchSnapshot = searchSnapshotRef.current;
    if (searchSnapshot !== undefined) {
      return searchSnapshot && { ...searchSnapshot, selectedCardId: selectedCardIdRef.current };
    }
    if (pendingSessionRestoreRef.current) return pendingSessionRestoreRef.current;
    if (!hasLoadedListRef.current) return null;
    const viewport = viewportRef.current;
    if (!viewport) return null;
    const scrollTop = Math.max(viewport.scrollTop, 0);
    const maxScrollable = Math.max(viewport.scrollHeight - viewport.clientHeight, 0);
    let anchorCardId: number | null = null;
    let anchorOffsetRatio = 0;
    for (const card of cardsRef.current) {
      const element = cardElementMapRef.current.get(card.id);
      if (!element || element.offsetTop > scrollTop + 1) continue;
      anchorCardId = card.id;
      anchorOffsetRatio = Math.min(
        Math.max((scrollTop - element.offsetTop) / Math.max(element.offsetHeight, 1), 0),
        1,
      );
    }
    if (anchorCardId == null && cardsRef.current.length > 0) anchorCardId = cardsRef.current[0].id;
    return {
      anchorCardId,
      anchorOffsetRatio,
      scrollRatio: maxScrollable > 0 ? scrollTop / maxScrollable : null,
      scrollTop,
      selectedCardId: selectedCardIdRef.current,
    };
  }, []);

  const updateSearchQuery = (value: string) => {
    const nextTerm = value.trim();
    if (nextTerm && !searchTerm) {
      searchSnapshotRef.current = captureSessionSnapshot();
    }
    if (!nextTerm && searchTerm) {
      autoSearchPageStartedRef.current = false;
      if (searchSnapshotRef.current) {
        pendingSessionRestoreRef.current = searchSnapshotRef.current;
        pendingSessionResourceNodeIdRef.current = folderNodeId;
        setSessionRestoreRevision(revision => revision + 1);
      }
      searchSnapshotRef.current = undefined;
    }
    setSearchQuery(value);
  };

  const restoreSessionSnapshot = useCallback((payload: ArchiveCardSessionSnapshot) => {
    const snapshot = parseArchiveCardSessionSnapshot(payload);
    if (!snapshot) return;
    pendingSessionRestoreRef.current = snapshot;
    pendingSessionResourceNodeIdRef.current = folderNodeId;
    setSelectedCardId(snapshot.selectedCardId);
    setSessionRestoreRevision(revision => revision + 1);
  }, [folderNodeId]);

  const sessionAdapter = useMemo<ViewerSessionAdapter<ArchiveCardSessionSnapshot>>(() => ({
    capture: captureSessionSnapshot,
    restore: restoreSessionSnapshot,
    suspend: () => undefined,
    resume: () => undefined,
    estimateSnapshotBytes: () => ARCHIVE_CARD_SESSION_ESTIMATED_BYTES,
    getPinReasons: () => {
      const reasons: Array<'active' | 'playing' | 'busy'> = [];
      if (activeRef.current) reasons.push('active');
      const reason = globalAudioRetentionReason(
        getPlayerState(), tabId, libraryId, pendingPlaybackRef.current,
      );
      if (reason) reasons.push(reason);
      return reasons;
    },
  }), [captureSessionSnapshot, getPlayerState, libraryId, restoreSessionSnapshot, tabId]);

  const {
    capture: flushSessionSnapshot,
    notifyRetentionChanged,
  } = useViewerSession({
    accountScope,
    active,
    adapter: sessionAdapter,
    contentRevision,
    libraryId,
    nodeId: folderNodeId,
    reloadToken,
    schemaVersion: ARCHIVE_CARD_SESSION_SCHEMA_VERSION,
    tabId,
    viewerKind: bareAudioMode ? 'audio' : 'audio_archive',
  });

  useEffect(() => {
    if (retentionReasonRef.current === retentionReason) return;
    retentionReasonRef.current = retentionReason;
    notifyRetentionChanged();
  }, [notifyRetentionChanged, retentionReason]);

  const clearPendingCoverClick = useCallback(() => {
    if (!coverClickTimerRef.current) return;
    window.clearTimeout(coverClickTimerRef.current);
    coverClickTimerRef.current = 0;
  }, []);

  const resolveCardCoverUrls = useCallback(async (inputCards: AudioArchiveCard[]): Promise<AudioArchiveCard[]> => {
    if (!libraryId || inputCards.length === 0) {
      return inputCards;
    }
    const coverNodeIds = Array.from(new Set(inputCards
      .map(card => card.coverNodeId)
      .filter((nodeId): nodeId is number => Boolean(nodeId && nodeId > 0))));
    if (coverNodeIds.length === 0) {
      return inputCards;
    }

    try {
      const linkMap = await batchGetFileLinks({
        libraryId,
        nodeIds: coverNodeIds,
        expiry: AUDIO_LINK_EXPIRY_MINUTES,
      });
      return inputCards.map(card => (
        card.coverNodeId && linkMap.has(card.coverNodeId)
          ? { ...card, coverUrl: linkMap.get(card.coverNodeId) || null }
          : card
      ));
    } catch (coverError) {
      runtimeLogger.warn('批量加载音频归档封面失败:', coverError);
      return inputCards;
    }
  }, [libraryId]);

  const mapArchiveCards = useCallback((
    items: readonly ArchiveCardDTO[],
    sidecarIndex: AudioArchiveSidecarIndex,
  ): AudioArchiveCard[] => items.map((item) => {
    const cardId = Number(item.id);
    const mediaNodeId = Number.isFinite(Number(item.mediaNodeId)) && Number(item.mediaNodeId) > 0
      ? Number(item.mediaNodeId)
      : cardId;
    const matchName = normalizeAudioArchiveMatchName(item.name);
    const explicitCoverNodeId = Number.isFinite(Number(item.coverNodeId)) && Number(item.coverNodeId) > 0
      ? Number(item.coverNodeId)
      : null;
    const sidecarCoverNodeId = matchName ? sidecarIndex.coverNodeIdByName.get(matchName) ?? null : null;
    const subtitleCount = Math.max(
      Number(item.subtitleCount ?? 0),
      matchName ? sidecarIndex.subtitlesByName.get(matchName)?.length ?? 0 : 0,
    );
    return {
      id: cardId,
      mediaNodeId,
      title: String(item.name || ''),
      mediaFileName: item.mediaFileName,
      sortOrder: Number(item.sortOrder ?? 0),
      coverNodeId: explicitCoverNodeId || sidecarCoverNodeId,
      coverUrl: null,
      subtitleCount,
      durationSeconds: Number(item.durationSeconds ?? 0) > 0 ? Number(item.durationSeconds) : null,
    };
  }), []);

  const loadPage = useCallback(async (offset: number, append: boolean) => {
    if (!folderNodeId || !libraryId || !Number.isFinite(folderNodeId)) return;
    const requestId = requestIdRef.current;
    if (append) {
      if (appendRequestRef.current === requestId) return;
      appendRequestRef.current = requestId;
      setLoadingMore(true);
    } else {
      setListLoading(true);
      setError(null);
    }

    try {
      const page = await fetchArchiveCardsPage({
        nodeId: folderNodeId,
        libraryId,
        builtInType: 'AUDIO',
        offset,
        limit: PAGE_SIZE,
      });
      if (requestId !== requestIdRef.current) return;
      const rawCards = mapArchiveCards(page.items, AUDIO_ARCHIVE_EMPTY_SIDECARS);
      // Prime the shared badge cache by page, before scrolling exposes rows one at a time.
      if (activeRef.current) archiveLabels?.ensure(rawCards.map(card => card.id));
      const cardsWithCover = await resolveCardCoverUrls(rawCards);
      if (requestId !== requestIdRef.current) return;

      setSourceCards((prev) => {
        const merged = append ? [...prev, ...cardsWithCover] : cardsWithCover;
        const byId = new Map<number, AudioArchiveCard>();
        merged.forEach((card) => {
          const existing = byId.get(card.id);
          byId.set(card.id, existing ? {
            ...existing,
            ...card,
            coverUrl: card.coverUrl || existing.coverUrl,
            durationSeconds: card.durationSeconds ?? existing.durationSeconds,
          } : card);
        });
        return Array.from(byId.values()).sort((a, b) => {
          if (a.sortOrder !== b.sortOrder) return a.sortOrder - b.sortOrder;
          return a.id - b.id;
        });
      });
      setHasLoadedList(true);
      setTotal(page.total);
      setNextOffset(page.offset + page.items.length);
      setHasMore(page.hasMore);
    } catch (loadError) {
      runtimeLogger.error('加载音频归档分页失败:', loadError);
      if (requestId !== requestIdRef.current) return;
      setError('archive.state.loadFailed');
      if (!append) {
        setSourceCards([]);
      }
    } finally {
      if (append && appendRequestRef.current === requestId) appendRequestRef.current = null;
      if (requestId === requestIdRef.current) {
        setListLoading(false);
        setLoadingMore(false);
      }
    }
  }, [archiveLabels, folderNodeId, libraryId, mapArchiveCards, resolveCardCoverUrls]);

  const loadSingleFolder = useCallback(async () => {
    if (!folderNodeId || !libraryId || !Number.isFinite(folderNodeId)) return;
    const requestId = requestIdRef.current;
    setListLoading(true);
    setError(null);

    try {
      const children = await getChildrenByNodeId(folderNodeId, libraryId) as AudioArchiveChildNode[];
      if (requestId !== requestIdRef.current) return;
      const content = buildSingleAudioFolderContent({
        children,
        folderNodeId,
        libraryId,
        title: sourceTitle,
      });
      if (!content) {
        setSourceCards([]);
        setTotal(0);
        setError('当前音乐文件夹中没有可播放的音频');
        setFolderSubtitleSources(undefined);
        return;
      }

      const [card] = await resolveCardCoverUrls([content.card]);
      if (requestId !== requestIdRef.current) return;
      setSourceCards(card ? [card] : []);
      setTotal(card ? 1 : 0);
      setSelectedCardId(card?.id ?? null);
      setFolderSubtitleSources(content.subtitleSources.length > 0 ? content.subtitleSources : undefined);
    } catch (loadError) {
      runtimeLogger.error('加载音乐文件夹失败:', loadError);
      if (requestId !== requestIdRef.current) return;
      setSourceCards([]);
      setTotal(0);
      setError('加载音乐文件夹失败');
      setFolderSubtitleSources(undefined);
    } finally {
      if (requestId === requestIdRef.current) {
        setHasLoadedList(true);
        setListLoading(false);
        setLoadingMore(false);
        setNextOffset(0);
        setHasMore(false);
      }
    }
  }, [folderNodeId, libraryId, resolveCardCoverUrls, sourceTitle]);

  const loadBareAudio = useCallback(() => {
    const card = buildBareAudioCard(Number(folderNodeId), sourceTitle);
    if (!card) return;
    setSourceCards([card]);
    setTotal(1);
    setSelectedCardId(card.id);
    setFolderSubtitleSources(undefined);
    setHasLoadedList(true);
    setListLoading(false);
    setLoadingMore(false);
    setNextOffset(0);
    setHasMore(false);
  }, [folderNodeId, sourceTitle]);

  const loadMore = useCallback(() => {
    if (listLoading || loadingMore || !hasMore) return;
    void loadPage(nextOffset, true);
  }, [hasMore, listLoading, loadingMore, loadPage, nextOffset]);

  useEffect(() => {
    if (!active || expanded || !searchTerm || visibleRows.length > 0 || listLoading
      || loadingMore || !hasMore || error || autoSearchPageStartedRef.current) return;
    const timer = window.setTimeout(() => {
      autoSearchPageStartedRef.current = true;
      loadMore();
    }, 250);
    return () => window.clearTimeout(timer);
  }, [active, error, expanded, hasMore, listLoading, loadMore, loadingMore, searchTerm, visibleRows.length]);

  const handlePlaybackStarted = useCallback(({
    card,
    endedSerial,
    url,
    automatic,
  }: {
    card: AudioArchiveCard;
    endedSerial: number;
    url: string;
    automatic: boolean;
  }) => {
    setCurrentCardId(card.id);
    setSelectedCardId(card.id);
    setCurrentAudioUrl(url);
    lastHandledEndedSerialRef.current = endedSerial;
    const previous = pendingMeteorRef.current;
    pendingMeteorRef.current = null;
    setMeteor(automatic && activeRef.current && (viewerMode === 'archive' || viewerMode === 'folder' || viewerMode === 'bare') && previous
      ? { ...previous, id: ++meteorSerialRef.current, src: url }
      : null);
  }, [viewerMode]);
  const getEndedSerial = useCallback(
    () => getPlayerState().endedSerial,
    [getPlayerState],
  );

  const presentation = useMemo(() => ({
    album: bareAudioMode ? undefined : title,
    lyricsReader,
    playlist: archiveMode && cards.length > 1 ? {
      mode: repeatMode,
      tracks: cards.map(card => ({
        nodeId: card.mediaNodeId || card.id, cardNodeId: card.id, title: card.title,
        activity: audioActivitySource(libraryId, card),
        artist: card.artist, album: card.album ?? title, thumbnailUrl: card.coverUrl, coverNodeId: card.coverNodeId,
      })),
    } : undefined,
  }), [archiveMode, bareAudioMode, cards, libraryId, lyricsReader, repeatMode, title]);
  useEffect(() => {
    if (currentCard && isCurrentAudioSource) {
      updateTrackPresentation(currentCard.mediaNodeId || currentCard.id, currentCard.title, currentCard.coverUrl, {
        ...presentation, activity: audioActivitySource(libraryId, currentCard),
        artist: currentCard.artist, album: currentCard.album ?? presentation.album,
        cardNodeId: currentCard.id, coverNodeId: currentCard.coverNodeId,
      });
    }
  }, [currentCard, isCurrentAudioSource, libraryId, presentation, updateTrackPresentation]);

  const onPendingChange = useCallback((pending: boolean) => {
    pendingPlaybackRef.current = pending;
    notifyRetentionChanged();
  }, [notifyRetentionChanged]);

  const {
    cancelPendingPlayback,
    playCard,
  } = useAudioCardPlayback({
    presentation,
    audioOwnerKey,
    bareAudioMode,
    beginPlaybackRequest,
    cancelPlaybackRequest,
    ensureSource,
    fileUrl,
    getEndedSerial,
    libraryId,
    isPlaybackRequestCurrent,
    onPendingChange,
    onStarted: handlePlaybackStarted,
    play,
    restorePosition,
    seekTo,
  });

  useEffect(() => {
    if (!active || listLoading || !hasLoadedList || !jump || jump === pendingJump.current
      || jump.anchor.kind !== 'audio' || jump.workId !== markWorkId) return;
    const card = cards.find(item => item.id === jump.workId && (item.mediaNodeId || item.id) === jump.itemId);
    if (!card || jump.invalid || jump.anchor.seconds === undefined) {
      Toast.error(t('activity-media.unavailable'));
      consumeActivityJump(jump);
      return;
    }
    pendingJump.current = jump;
    void playCard(card, { locate: jump.anchor }).finally(() => {
      consumeActivityJump(jump);
      if (pendingJump.current === jump) pendingJump.current = undefined;
    });
  }, [active, cards, hasLoadedList, jump, listLoading, markWorkId, playCard, t]);

  const currentCardIndex = useMemo(
    () => cards.findIndex(card => card.id === currentCardId),
    [cards, currentCardId],
  );

  const playNextCard = useCallback((fromEnded = false) => {
    if (cards.length === 0) return;
    const start = (card: AudioArchiveCard) => {
      pendingMeteorRef.current = fromEnded ? { ...progressVisualRef.current } : null;
      if (!fromEnded) setMeteor(null);
      void playCard(card, { automatic: fromEnded, restart: fromEnded });
    };
    const nextIndex = nextAudioTrackIndex(currentCardIndex, cards.length, repeatMode, fromEnded);
    const nextCard = cards[nextIndex];
    if (nextCard) start(nextCard);
  }, [cards, currentCardIndex, playCard, repeatMode]);

  const playPrevCard = useCallback(() => {
    if (cards.length === 0) return;
    const nextIndex = previousAudioTrackIndex(currentCardIndex, cards.length, repeatMode);
    const prevCard = cards[nextIndex];
    if (prevCard) void playCard(prevCard);
  }, [cards, currentCardIndex, playCard, repeatMode]);

  const seekBareAudioBy = useCallback((deltaSeconds: number) => {
    if (!isCurrentAudioSource || duration <= 0) return;
    seekTo(Math.min(Math.max(currentTime + deltaSeconds, 0), duration));
  }, [currentTime, duration, isCurrentAudioSource, seekTo]);

  const togglePlay = useCallback(() => {
    if (isCurrentAudioSource) {
      void toggleOwnedPlay().catch((playError) => {
        runtimeLogger.error('切换音频播放失败:', playError);
      });
      return;
    }
    if (effectiveCard) {
      void playCard(effectiveCard);
    }
  }, [effectiveCard, isCurrentAudioSource, playCard, toggleOwnedPlay]);

  useEffect(() => {
    if (!active || !inputFocused || !inputWindow || !bareAudioMode) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return;
      if (isTextEditingKeyboardTarget(event.target)) return;
      if (keyboardTargetElement(event.target)?.closest('.audio-theme-tools')) return;
      if (isViewerInteractiveKeyboardTarget(event.target, viewerRootRef.current)) return;
      let handled = true;
      switch (event.key) {
        case ' ':
        case 'k':
        case 'K':
          event.preventDefault();
          if (!event.repeat) togglePlay();
          break;
        case 'ArrowLeft':
          event.preventDefault();
          seekBareAudioBy(event.shiftKey ? -BARE_AUDIO_FAST_SEEK_SECONDS : -BARE_AUDIO_SEEK_SECONDS);
          break;
        case 'ArrowRight':
          event.preventDefault();
          seekBareAudioBy(event.shiftKey ? BARE_AUDIO_FAST_SEEK_SECONDS : BARE_AUDIO_SEEK_SECONDS);
          break;
        case 'ArrowUp':
          event.preventDefault();
          adjustVolumeBy(AUDIO_VOLUME_STEP);
          break;
        case 'ArrowDown':
          event.preventDefault();
          adjustVolumeBy(-AUDIO_VOLUME_STEP);
          break;
        case 'm':
        case 'M':
          event.preventDefault();
          if (!event.repeat) setMuted(!playerState.isMuted);
          break;
        default:
          handled = false;
      }
      if (!handled) return;
      event.stopPropagation();
      releaseExternalKeyboardFocus(event.target, viewerRootRef.current);
    };
    inputWindow.addEventListener('keydown', handleKeyDown, true);
    return () => inputWindow.removeEventListener('keydown', handleKeyDown, true);
  }, [
    active,
    inputWindow,
    inputFocused,
    adjustVolumeBy,
    bareAudioMode,
    playerState.isMuted,
    seekBareAudioBy,
    setMuted,
    togglePlay,
  ]);

  const handleCardPlayButtonClick = useCallback((card: AudioArchiveCard) => {
    cancelPendingPlayback();
    clearPendingCoverClick();
    coverClickTimerRef.current = window.setTimeout(() => {
      coverClickTimerRef.current = 0;
      setSelectedCardId(card.id);
      if (card.id === currentCardId && isCurrentAudioSource) {
        void toggleOwnedPlay().catch((playError) => {
          runtimeLogger.error('切换音频播放失败:', playError);
        });
        return;
      }
      void playCard(card);
    }, 180);
  }, [cancelPendingPlayback, clearPendingCoverClick, currentCardId, isCurrentAudioSource, playCard, toggleOwnedPlay]);

  const handleCardDoubleClick = useCallback((card: AudioArchiveCard) => {
    clearPendingCoverClick();
    setSelectedCardId(card.id);
    void playCard(card, { restart: isCurrentAudioSource && currentCardId === card.id });
  }, [clearPendingCoverClick, currentCardId, isCurrentAudioSource, playCard]);

  const readCardPlayback = useCallback((card: AudioArchiveCard) => {
    const live = getPlayerState();
    return live.sourceNodeId === (card.mediaNodeId || card.id)
      && isGlobalAudioOwnedBy(live, { ownerType: 'default', ownerKey: audioOwnerKey, tabId, libraryId })
      ? live : null;
  }, [audioOwnerKey, getPlayerState, libraryId, tabId]);
  const isCardPlaying = useCallback((card: AudioArchiveCard) => readCardPlayback(card)?.isPlaying === true, [readCardPlayback]);
  const handleMenuPlayback = useCallback(async (card: AudioArchiveCard, playing: boolean) => {
    const live = readCardPlayback(card);
    if (!playing && !live?.isPlaying) return;
    clearPendingCoverClick();
    cancelPendingPlayback();
    setSelectedCardId(card.id);
    if (!playing) {
      pause();
    } else if (!live) {
      await playCard(card);
    } else if (!live.isPlaying) {
      await play();
    }
  }, [cancelPendingPlayback, clearPendingCoverClick, pause, play, playCard, readCardPlayback]);
  const menuMediaId = expanded ? effectiveCard?.mediaNodeId : null;
  const menuResourceScope = useMemo(
    () => ({ accountScope, contentRevision, expanded, fileUrl, folderNodeId, menuMediaId, reloadToken, tabId }),
    [accountScope, contentRevision, expanded, fileUrl, folderNodeId, menuMediaId, reloadToken, tabId],
  );
  const {
    open: openCardContextMenu,
    close: closeContextMenu,
    fallback: fallbackCardMenu,
  } = useAudioCardMenu({
    enabled: active && !listLoading && !error,
    libraryId,
    resourceScope: menuResourceScope,
    summaries: archiveMode ? summaries : undefined,
    isPlaying: isCardPlaying,
    onPlaybackChange: handleMenuPlayback,
  });
  const openPlayerContextMenu = (event: React.MouseEvent) => {
    if (effectiveCard) openCardContextMenu(event, effectiveCard, 'player');
  };
  const prefetchFileLabels = usePrefetchFileLabelMenu(libraryId);

  const handleLyricJump = useCallback((cue: TimedTextCue) => {
    const targetTime = Math.max(cue.start + 0.01, 0);
    if (isCurrentAudioSource) {
      seekTo(targetTime);
      if (!playerState.isPlaying) {
        void play().catch((playError) => {
          runtimeLogger.error('点击歌词播放失败:', playError);
        });
      }
      return;
    }
    if (!effectiveCard) return;
    void playCard(effectiveCard).then((started) => {
      if (started) seekTo(targetTime);
    });
  }, [effectiveCard, isCurrentAudioSource, play, playCard, playerState.isPlaying, seekTo]);

  const updatePendingSeek = useCallback((nextTime: number) => {
    const normalizedTime = Math.min(Math.max(nextTime, 0), Math.max(duration, 0));
    pendingSeekTimeRef.current = normalizedTime;
    setSeekingTime(normalizedTime);
  }, [duration]);

  const commitPendingSeek = useCallback(() => {
    const targetTime = pendingSeekTimeRef.current;
    pendingSeekTimeRef.current = null;
    setSeekingTime(null);
    if (targetTime === null || !isCurrentAudioSource || duration <= 0) return;
    seekTo(targetTime);
  }, [duration, isCurrentAudioSource, seekTo]);

  const cancelPendingSeek = useCallback(() => {
    pendingSeekTimeRef.current = null;
    setSeekingTime(null);
  }, []);

  useEffect(() => {
    cancelPendingSeek();
  }, [cancelPendingSeek, currentAudioUrl]);

  useEffect(() => {
    if (!isCurrentAudioSource) return;
    if (playerState.endedSerial <= 0 || playerState.endedSerial === lastHandledEndedSerialRef.current) return;
    lastHandledEndedSerialRef.current = playerState.endedSerial;
    playNextCard(true);
  }, [isCurrentAudioSource, playNextCard, playerState.endedSerial]);

  useEffect(() => {
    const requestId = ++requestIdRef.current;
    const cleanup = () => {
      if (requestIdRef.current === requestId) requestIdRef.current += 1;
    };
    cancelPendingPlayback();
    setSearchQuery('');
    searchSnapshotRef.current = undefined;
    autoSearchPageStartedRef.current = false;
    cardElementMapRef.current.clear();
    restoreTriggeredLoadMoreRef.current = false;
    if (persistScrollRafRef.current) {
      window.cancelAnimationFrame(persistScrollRafRef.current);
      persistScrollRafRef.current = 0;
    }

    if (!folderNodeId || !Number.isFinite(folderNodeId) || !libraryId || (bareAudioMode && folderNodeId <= 0)) {
      setHasLoadedList(false);
      setSourceCards([]);
      setError('archive.state.invalid');
      setListLoading(false);
      setLoadingMore(false);
      setTotal(0);
      setNextOffset(0);
      setHasMore(false);
      setCurrentCardId(null);
      setSelectedCardId(null);
      setCurrentAudioUrl(null);
      setFolderSubtitleSources(undefined);
      return cleanup;
    }
    if (pendingSessionResourceNodeIdRef.current !== folderNodeId) {
      pendingSessionRestoreRef.current = null;
    }

    setHasLoadedList(false);
    setSourceCards([]);
    setNextOffset(0);
    setTotal(0);
    setHasMore(false);
    setError(null);
    setCurrentCardId(null);
    setSelectedCardId(pendingSessionRestoreRef.current?.selectedCardId ?? null);
    setCurrentAudioUrl(null);
    setFolderSubtitleSources(undefined);
    setExpanded(singleFolderMode || bareAudioMode);
    if (bareAudioMode) {
      loadBareAudio();
    } else if (singleFolderMode) {
      void loadSingleFolder();
    } else {
      void loadPage(0, false);
    }
    return cleanup;
  }, [
    bareAudioMode,
    cancelPendingPlayback,
    folderNodeId,
    libraryId,
    loadBareAudio,
    loadPage,
    loadSingleFolder,
    singleFolderMode,
  ]);

  useEffect(() => {
    if (!active || searchTerm) return;
    const viewport = viewportRef.current;
    const pending = pendingSessionRestoreRef.current;
    if (!viewport || !pending || !hasLoadedList) return;
    const anchorElement = pending.anchorCardId == null
      ? null
      : cardElementMapRef.current.get(pending.anchorCardId) ?? null;
    if (!anchorElement && pending.anchorCardId && hasMore && !listLoading && !loadingMore) {
      if (!restoreTriggeredLoadMoreRef.current) {
        restoreTriggeredLoadMoreRef.current = true;
        void loadPage(nextOffset, true).finally(() => {
          restoreTriggeredLoadMoreRef.current = false;
        });
      }
      return;
    }
    if (!anchorElement && pending.anchorCardId && (listLoading || loadingMore)) return;
    const frame = window.requestAnimationFrame(() => {
      const maxScrollable = Math.max(viewport.scrollHeight - viewport.clientHeight, 0);
      viewport.scrollTop = resolveArchiveCardRestoreScrollTop({
        anchorHeight: anchorElement?.offsetHeight ?? null,
        anchorOffsetTop: anchorElement?.offsetTop ?? null,
        maxScrollable,
        snapshot: pending,
      });
      pendingSessionRestoreRef.current = null;
      flushSessionSnapshot();
    });
    return () => window.cancelAnimationFrame(frame);
  }, [
    active,
    cards.length,
    flushSessionSnapshot,
    hasLoadedList,
    hasMore,
    listLoading,
    loadPage,
    loadingMore,
    nextOffset,
    searchTerm,
    sessionRestoreRevision,
  ]);

  useEffect(() => {
    if (!hasLoadedList) return;
    flushSessionSnapshot();
  }, [flushSessionSnapshot, hasLoadedList, selectedCardId]);

  useEffect(() => {
    if (!isOwnedSource || !libraryId || cards.length === 0 || !playerState.src) return;
    const playingNodeId = playerState.sourceNodeId;
    if (!playingNodeId) return;
    const matchedCard = cards.find(card => (
      card.mediaNodeId === playingNodeId || card.id === playingNodeId
    ));
    if (!matchedCard) return;
    if (currentCardId === matchedCard.id && currentAudioUrl === playerState.src) return;

    setCurrentCardId(matchedCard.id);
    setSelectedCardId(matchedCard.id);
    setCurrentAudioUrl(playerState.src);
  }, [
    cards,
    currentAudioUrl,
    currentCardId,
    isOwnedSource,
    libraryId,
    playerState.sourceNodeId,
    playerState.src,
  ]);

  useEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    const handleScroll = () => {
      if (persistScrollRafRef.current) return;
      persistScrollRafRef.current = window.requestAnimationFrame(() => {
        persistScrollRafRef.current = 0;
        if (pendingSessionRestoreRef.current) pendingSessionRestoreRef.current = null;
        flushSessionSnapshot();
      });
    };
    viewport.addEventListener('scroll', handleScroll, { passive: true });
    return () => {
      viewport.removeEventListener('scroll', handleScroll);
      if (persistScrollRafRef.current) {
        window.cancelAnimationFrame(persistScrollRafRef.current);
        persistScrollRafRef.current = 0;
      }
    };
  }, [flushSessionSnapshot]);

  useEffect(() => {
    const sentinel = sentinelRef.current;
    const viewport = viewportRef.current;
    if (!sentinel || !viewport || searchTerm) return;

    const observer = new IntersectionObserver((entries) => {
      const visible = entries.some(entry => entry.isIntersecting);
      if (visible) {
        loadMore();
      }
    }, {
      root: viewport,
      rootMargin: '0px 0px 360px 0px',
      threshold: 0,
    });

    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [loadMore, searchTerm]);

  const progressPercent = duration > 0
    ? Math.min(Math.max((visibleCurrentTime / duration) * 100, 0), 100)
    : 0;

  // MediaHub 注册由 globalAudioPlayer 服务层完成；详见 docs/media-hub-contract.md。
  // 关闭归档 tab 时必须由 FileViewerContext.releaseForTab 释放，不能依赖组件卸载。

  useEffect(() => {
    return () => {
      clearPendingCoverClick();
    };
  }, [clearPendingCoverClick]);

  const showArchiveSearch = active && archiveMode && !expanded;
  const archiveSearch = showArchiveSearch && (
    <WorkspaceToolbarSearch label={t('activity-cards.songSearch')} value={searchQuery} onChange={updateSearchQuery} clearOnEscape />
  );
  const palette = useMemo(() => ({
    '--audio-primary': spectrumColors.primary,
    '--audio-secondary': spectrumColors.secondary ?? 'var(--app-accent)',
    '--audio-record': spectrumColors.ambience ? spectrumColors.primary : undefined,
    '--audio-ambient-main': spectrumColors.ambience?.[0],
    '--audio-ambient-lower': spectrumColors.ambience?.[1],
    '--audio-ambient-edge': spectrumColors.ambience?.[2],
    '--audio-ambient-center': spectrumColors.ambience?.[3],
  } as React.CSSProperties), [spectrumColors]);
  const themePicker = active && expanded && (
    <div className="audio-theme-tools" style={palette}>
      <AudioThemePicker theme={theme} onChange={setTheme} />
    </div>
  );
  const toolbar = themePicker || archiveSearch;
  // Classic windows can accept cover colors without moving artwork or hiding chrome.
  const paintWindow = active && expanded ? setWorkspaceBackground : undefined;
  const backdropHost = active && expanded ? workspaceBackdropHost ?? null : null;
  const playing = isCurrentAudioSource && playerState.isPlaying;
  const moving = canAnimate && playing;
  const lighting = useMemo(() => (
    <AudioLighting data-light-theme={theme} data-audio-moving={moving} style={palette} aria-hidden="true">
      <div className="audio-ambience" />
      <div className="audio-ambience lyrics-light" />
    </AudioLighting>
  ), [theme, moving, palette]);
  useLayoutEffect(() => {
    if (!paintWindow || !followCover) return;
    paintWindow(lighting);
    return () => paintWindow(null);
  }, [paintWindow, followCover, lighting]);
  const idle = useWorkspaceIdle(backdropHost, playing && seekingTime === null && !fallbackCardMenu);
  const meterRef = backdropHost && moving && !idle ? playbackMeterRef : undefined;
  const spectrum = expanded && (theme !== 'lyrics' || meterRef) && (
    <AudioSpectrumVisualizer
      shape={theme === 'vinyl' ? 'ring' : theme === 'lyrics' ? 'meter' : 'bars'}
      meterRef={meterRef}
      colors={spectrumColors}
      enabled={canAnimate && isCurrentAudioSource}
      isPlaying={playerState.isPlaying}
      url={currentAudioUrl || ''}
    />
  );
  // The sidebar and backdrop are siblings. Scope the meter color to their frame.
  const meterColor = spectrumColors.meter ?? spectrumColors.primary;
  useLayoutEffect(() => {
    const frame = backdropHost?.parentElement;
    if (!frame) return;
    frame.style.setProperty('--workspace-media-accent', meterColor);
    return () => { frame.style.removeProperty('--workspace-media-accent'); };
  }, [backdropHost, meterColor]);

  const floatingDisc = backdropHost && theme === 'lyrics';
  const artwork = expanded && !listLoading && !error && (
    <AudioArtwork className="expanded-cover-wrap" data-art-theme={theme} data-audio-moving={moving}>
      <div className="audio-art">
        <div className={theme === 'cover' ? 'audio-sleeve' : 'audio-disc'}>
          <div className="audio-platter">
            <AudioCover
              coverUrl={effectiveCard?.coverUrl}
              title={effectiveCard?.title || t('media.hub.audio')}
              className="large"
              showPlaceholder={!bareAudioMode}
            />
          </div>
        </div>
        {theme === 'vinyl' && <div className="disc-spectrum">{spectrum}</div>}
      </div>
    </AudioArtwork>
  );
  const backdrop = expanded && (
    <AudioBackdrop
      data-backdrop-theme={theme}
      data-audio-moving={moving}
      data-workspace-playing={playing || undefined}
      data-workspace-idle={idle || undefined}
      style={palette}
    >
      {followCover && !paintWindow && lighting}
      {floatingDisc && <div className="audio-artwork-space">{artwork}</div>}
    </AudioBackdrop>
  );
  const songCount = searchTerm
    ? t(hasMore ? 'activity-cards.songMatchesPartial' : 'activity-cards.songMatches', { count: visibleRows.length })
    : t('activity-cards.songCount', { count: total });

  return (
    <UnifiedAudioViewerWrapper
      ref={viewerRootRef}
      className={expanded ? 'is-expanded' : ''}
      data-viewer-mode={viewerMode}
      data-audio-theme={expanded ? theme : undefined}
      data-window-player={backdropHost ? theme : undefined}
      data-audio-moving={moving}
      data-audio-idle={idle || undefined}
      style={expanded ? palette : undefined}
    >
      {archiveViewToolbarHost && toolbar && createPortal(toolbar, archiveViewToolbarHost)}
      {archiveViewToolbarHost === undefined && themePicker}
      {backdropHost ? createPortal(backdrop, backdropHost) : backdrop}
      {expanded && (
        <section
          className="expanded-player"
          aria-label={t('viewer.audio.expand')}
          aria-busy={listLoading}
          onContextMenu={openPlayerContextMenu}
        >
          {listLoading ? (
            <div className="expanded-state" />
          ) : error ? (
            <div className="expanded-state state-error">{error}</div>
          ) : (
            <>
              {!floatingDisc && artwork}
              <div className="expanded-lyrics">
                <div className="expanded-title" title={effectiveCard?.title || ''}>{effectiveCard?.title || t('viewer.audio.noSelection')}</div>
                {effectiveCard?.artist && <div className="expanded-subtitle" title={effectiveCard.artist}>{effectiveCard.artist}</div>}
                <ExpandedLyricsRoller
                  theme={theme}
                  currentAudioUrl={currentAudioUrl}
                  currentTime={currentTime}
                  duration={duration}
                  getPlayerState={getPlayerState}
                  isOwnedSource={isCurrentAudioSource}
                  isPlaying={playerState.isPlaying}
                  onLyricJump={handleLyricJump}
                  subtitleCues={subtitleCues}
                  subtitleError={subtitleError}
                  emptyText={bareAudioMode ? t('viewer.audio.noLyrics') : undefined}
                />
              </div>
              {theme === 'cover' && <div className="expanded-spectrum">{spectrum}</div>}
              {theme === 'lyrics' && spectrum}
            </>
          )}
        </section>
      )}

      <div className="archive-main" data-scroll-under-tabs={expanded ? undefined : ""} ref={setViewport} aria-hidden={expanded} aria-busy={listLoading}>
        {archiveViewToolbarHost === undefined && archiveSearch && <div className="archive-search-fallback">{archiveSearch}</div>}
        {!archiveMode && <header className="archive-header">
          <div className="archive-title-wrap">
            <h2 title={title}>{title}</h2>
            <span className="badge">音乐</span>
          </div>
          <div className="archive-header-actions">
            <div className="archive-search" role="search" aria-label="播放列表搜索">
              <OutlineIcon name="search" />
              <input
                ref={searchInputRef}
                type="search"
                aria-label="搜索歌曲"
                placeholder="搜索歌曲"
                value={searchQuery}
                onChange={(event) => updateSearchQuery(event.currentTarget.value)}
                onKeyDown={(event) => {
                  if (event.key !== 'Escape' || event.nativeEvent.isComposing || !searchQuery) return;
                  event.preventDefault();
                  event.stopPropagation();
                  updateSearchQuery('');
                }}
              />
              {searchQuery && (
                <button
                  type="button"
                  className="archive-search-clear"
                  title="清除搜索"
                  aria-label="清除搜索"
                  onClick={() => {
                    updateSearchQuery('');
                    searchInputRef.current?.focus();
                  }}
                >
                  <X size={14} strokeWidth={1.5} aria-hidden="true" />
                </button>
              )}
            </div>
            {hasLoadedList && (
              <span className="archive-count" role="status">{songCount}</span>
            )}
          </div>
        </header>}

        {hasLoadedList && !listLoading && !error && (archiveMode || cards.length > 0) && (
          <div className="song-list-header" aria-hidden={!archiveMode || undefined}>
            {archiveMode ? <span className="song-header-count" role="status" title={songCount}>{songCount}</span> : <><span /><span /></>}
            <span className="song-header-title">
              {t('activity-cards.song')}
              <IconSort className="song-header-sort" />
            </span>
            {archiveMode && <span />}
            <span className="song-header-album">{t('activity-cards.album')}</span>
            {archiveMode && <span className="song-position">{t('activity-cards.progress')}</span>}
            <span className="song-header-duration">{t('activity-cards.duration')}</span>
          </div>
        )}

        {listLoading ? (
          <div className="state-wrap" />
        ) : error ? (
          <div className="state-wrap state-error">{error}</div>
        ) : cards.length === 0 ? (
          <div className="state-wrap">{t('activity-cards.emptyAudio')}</div>
        ) : (
          <>
            <div className="song-list" role="list" aria-label={archiveMode ? title : undefined}>
              {visibleRows.map(({ card, index }) => {
                const activeRow = card.id === currentCardId && isCurrentAudioSource;
                const playingRow = activeRow && playerState.isPlaying;
                const selectedRow = card.id === selectedCardId;
                const album = archiveMode ? card.album : card.album ?? title;
                const position = archiveMode ? formatMediaProgress(audioCardActivity(card, summaries.get(card.id)), 'audio', t, locale).primary : '';
                return (
                  <article
                    key={card.id}
                    ref={(element) => {
                      if (element) {
                        cardElementMapRef.current.set(card.id, element);
                      } else {
                        cardElementMapRef.current.delete(card.id);
                      }
                    }}
                    role="listitem"
                    className={`song-row ${activeRow ? 'is-playing' : ''} ${selectedRow ? 'is-selected' : ''}`}
                    data-file-label-node-id={archiveMode ? card.id : undefined}
                    onClick={() => setSelectedCardId(card.id)}
                    onDoubleClick={() => handleCardDoubleClick(card)}
                    onPointerEnter={() => prefetchFileLabels(card.id)}
                    onContextMenu={(event) => openCardContextMenu(event, card)}
                  >
                    <span className="song-index">{activeRow ? <IconMusic /> : index + 1}</span>
                    <button
                      type="button"
                      className="song-cover-button"
                      onClick={(event) => {
                        event.stopPropagation();
                        handleCardPlayButtonClick(card);
                      }}
                      onDoubleClick={(event) => {
                        event.stopPropagation();
                        handleCardDoubleClick(card);
                      }}
                      title={t(activeRow && playingRow ? 'media.playback.pause' : 'media.playback.play')}
                      aria-label={t(activeRow && playingRow ? 'activity-cards.pause' : 'activity-cards.play', { name: card.title })}
                      aria-description={position || undefined}
                    >
                      <AudioCover coverUrl={card.coverUrl} title={card.title} />
                      <span className="cover-play">{activeRow && playingRow ? <IconPause /> : <IconPlay />}</span>
                    </button>
                    <div className="song-primary">
                      <div className="song-title-line">
                        <span className="song-title" title={card.title}>{card.title}</span>
                        {card.subtitleCount > 0 && <span className="song-pill">{t('viewer.audio.lyrics')}</span>}
                      </div>
                      <div className="song-subtitle">
                        {position && <span className="song-position-narrow" title={position}>{position}</span>}
                        {card.artist && <span className="song-artist" title={card.artist}>{card.artist}</span>}
                      </div>
                    </div>
                    {archiveMode && (
                      <div className="song-labels">
                        <FileLabelDots tags={badgesByNode.get(card.id)} />
                      </div>
                    )}
                    <span className="song-album" title={album}>{album}</span>
                    {archiveMode && <span className="song-position" title={position || undefined}>{position}</span>}
                    <span className="song-duration">{formatAudioDuration(card.durationSeconds)}</span>
                  </article>
                );
              })}
            </div>
            {visibleRows.length > 0 && !hasMore && !loadingMore && (
              <div
                className="song-list-filler"
                aria-hidden="true"
                data-first-row={visibleRows.length % 2 === 0 ? 'plain' : 'stripe'}
              />
            )}
            {searchTerm && visibleRows.length === 0 && !loadingMore && (
              <div className="state-wrap">{t(hasMore ? 'activity-cards.noSongsLoaded' : 'activity-cards.noSongs')}</div>
            )}
            {loadingMore && (
              <div className="state-wrap loading-more">
                <Spin size="large" tip={t('archive.state.loadingMore')} />
              </div>
            )}
            {searchTerm ? (
              hasMore && !loadingMore && (
                <div className="archive-search-more">
                  <button type="button" onClick={loadMore}>{t('activity-cards.searchMore')}</button>
                </div>
              )
            ) : (
              <div ref={sentinelRef} style={{ height: 1, width: '100%' }} />
            )}
          </>
        )}
      </div>

      <footer className="audio-player-bar" data-progress-visible={showPlayerProgress} data-meteor-active={showMeteor}>
        {showMeteor && meteor && <AudioDockMeteor key={meteor.id} event={meteor} color={spectrumColors.primary}
          onFinish={() => setMeteor(current => current?.id === meteor.id ? null : current)} />}
        {dockProgressMode ? (
          <AudioDockProgress
            key={currentAudioUrl || ''}
            visible={showPlayerProgress}
            disabled={!isCurrentAudioSource || duration <= 0}
            duration={duration}
            value={visibleCurrentTime}
            startColor={spectrumColors.mirrored}
            endColor={spectrumColors.primary}
            smooth={active && playerState.isPlaying && seekingTime === null && !showMeteor}
            readTime={readLiveProgressTime}
            onPreview={time => { setMeteor(null); updatePendingSeek(time); }}
            onCommit={commitPendingSeek}
            onCancel={cancelPendingSeek}
          />
        ) : (
          <div
            className="player-progress"
            aria-hidden={!showPlayerProgress}
            style={{
              '--player-progress-end': spectrumColors.primary,
              '--player-progress-start': spectrumColors.mirrored,
            } as AudioProgressStyle}
          >
            <input
              type="range"
              min={0}
              max={Math.max(duration, 0)}
              step={0.1}
              value={Math.min(visibleCurrentTime, Math.max(duration, 0))}
              disabled={!showPlayerProgress || !isCurrentAudioSource || duration <= 0}
              tabIndex={showPlayerProgress ? 0 : -1}
              onChange={(event) => updatePendingSeek(Number(event.currentTarget.value))}
              onPointerUp={commitPendingSeek}
              onPointerCancel={cancelPendingSeek}
              onKeyUp={commitPendingSeek}
              onBlur={commitPendingSeek}
              aria-label={t('media.hub.seek')}
            />
            <span className="player-progress-track" aria-hidden="true">
              <span style={{ width: `${progressPercent}%` }} />
            </span>
          </div>
        )}
        <AudioPlayerBrief
          archiveMode={archiveMode}
          bareAudioMode={bareAudioMode}
          coverUrl={effectiveCard?.coverUrl}
          expanded={expanded}
          onToggleExpanded={() => setExpanded(prev => !prev)}
          onContextMenu={openPlayerContextMenu}
          artist={effectiveCard?.artist}
          title={effectiveCard?.title}
        />

        <MediaPlaybackControls
          className="player-controls"
          playing={isCurrentAudioSource && playerState.isPlaying}
          onToggle={togglePlay}
          onBack={bareAudioMode ? () => seekBareAudioBy(-10) : playPrevCard}
          onForward={bareAudioMode ? () => seekBareAudioBy(10) : () => playNextCard(false)}
          seekSeconds={bareAudioMode ? 10 : undefined}
          backDisabled={bareAudioMode ? !isCurrentAudioSource : cards.length === 0}
          forwardDisabled={bareAudioMode ? !isCurrentAudioSource : cards.length === 0}
          toggleDisabled={cards.length === 0}
        />

        <div className="player-extra">
          <span className="time-display">{formatAudioDuration(visibleCurrentTime)} / {formatAudioDuration(duration)}</span>
          {!bareAudioMode && (
            <Button
              icon={<OutlineIcon name={REPEAT_MODE_ICONS[repeatMode]} inheritColor />}
              theme="borderless"
              onClick={() => setRepeatMode(prev => getNextRepeatMode(prev))}
              title={t(REPEAT_MODE_LABELS[repeatMode])}
              aria-label={t(REPEAT_MODE_LABELS[repeatMode])}
            />
          )}
          {currentActivity && isCurrentAudioSource && (
            <ActivityMarkButton target={currentActivity} anchor={() => {
              const live = readCardPlayback(currentCard);
              return live ? { kind: 'audio', seconds: live.currentTime } : undefined;
            }} />
          )}
          <MediaVolumeControl
            compact
            muted={playerState.isMuted}
            volume={playerState.volume}
            onMutedChange={setMuted}
            onVolumeChange={setVolume}
          />
        </div>
      </footer>

      <ViewerContextMenu
        fallback={fallbackCardMenu}
        onClose={closeContextMenu}
        className="directory-context-menu"
        ariaLabel={t('media.menu.audioActions')}
        getPopupContainer={inputWindow ? () => inputWindow.document.body : undefined}
      />
    </UnifiedAudioViewerWrapper>
  );
};

export default UnifiedAudioViewer;

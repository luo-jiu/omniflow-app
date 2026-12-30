import { activityMenuItems } from '@/features/personal-activity';
import { readVideoSummary, videoResumeTarget } from '@/features/file-viewer/services/video-resume';
import { useVisibleActivity } from '@/features/personal-activity/use-visible-activity';
import React, { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { Input, Modal, Spin, Toast } from '@douyinfe/semi-ui';
import {
  batchGetFileLinks,
  fetchArchiveCardsPage,
  getFileLink,
  type ArchiveCardDTO,
  type ArchiveCardsPageResult,
} from '@/features/file-explorer/services/file.api';
import { softDeleteNodeSubtree } from '@/features/file-explorer/services/node-deletion';
import { runtimeLogger } from '@/utils/runtimeLogger';
import { useViewerSession, type ViewerSessionAdapter } from '@/features/file-viewer/session';
import {
  getLibraryVideoDurationsRevision,
  readLibraryVideoDuration,
  recordLibraryVideoDuration,
  subscribeLibraryVideoDurations,
} from '@/features/file-viewer/services/video-duration-observations';
import { VideoArchiveViewerWrapper } from './style';
import { VideoArchiveInlinePreview } from './VideoArchiveInlinePreview';
import { useFileViewer } from '@/hooks/useFileViewer';
import { API_CONFIG } from '@/config/api';
import { useArchiveCardGrid } from '@/features/archive-viewer/hooks/useArchiveCardGrid';
import { useViewerLayoutWindow } from '@/contexts/viewer-input.context';
import ArchiveViewModeSwitch from '../ArchiveViewModeSwitch';
import { formatArchiveActivity } from '../format-archive-activity';
import { ArchiveActivity, ArchiveListHeader } from '../ArchiveActivity';
import { applyThumbnailTint } from '../thumbnail-tint';
import { ViewerContextMenu, useViewerContextMenu } from '@/components/ui/context-menu/viewer-context-menu';
import { buildViewerNodeMenu } from '@/features/file-viewer/viewer-node-menu';
import { useArchiveCardRename } from '@/features/archive-viewer/hooks/useArchiveCardRename';
import { useArchiveTrashConfirmation } from '@/features/archive-viewer/hooks/useArchiveTrashConfirmation';
import { localizeApiError } from '@/service/request/localize-api-error';
import type { MessageKey } from '@/shared/i18n';
import { useLiveI18n } from '@/shared/i18n/react';
import OutlineIcon from '@/components/ui/outline-icon';
import { locateNodeInDirectoryTree } from '@/features/file-explorer/services/tree-locate';
import { useLibraryDownload } from '@/features/file-explorer/hooks/useLibraryDownload';
import { useNodePropertiesOverlay } from '@/features/file-explorer/hooks/useNodePropertiesOverlay';
import { useFileLabelMenuItems, usePrefetchFileLabelMenu } from '@/features/file-labels/hooks/useFileLabelMenuItems';
import { FileGridCaption } from '@/features/file-labels/components/FileGridCaption';
import { getFileNodeIcon } from '@/features/file-explorer/utils/file-node-icon';
import { CardFileLabelDots, FileLabelDots } from '@/features/file-labels/components/FileLabelDots';
import { useViewerFileLabelBadges } from '@/features/file-labels/hooks/useViewerFileLabelBadges';
import type {
  FileViewerTab,
  FileViewerVideoPlaylist,
  FileViewerVideoPlaylistItem,
} from '@/contexts/file-viewer.context';
import { loadVideoPlaylistItemSubtitleSources } from '@/features/file-viewer/services/video-subtitle-sources';
import { useViewportCollectionPreviews } from '../../hooks/useViewportCollectionPreviews';
import { CollectionDiscCover, CollectionPreviewCover } from './collection-preview-cover';
import { createPreviewLinkBatch, type CollectionPreviewTile } from './collection-preview-tiles';
import {
  ARCHIVE_CARD_SESSION_ESTIMATED_BYTES,
  ARCHIVE_CARD_SESSION_SCHEMA_VERSION,
  parseArchiveCardSessionSnapshot,
  resolveArchiveCardRestoreScrollTop,
  type ArchiveCardSessionSnapshot,
} from '@/features/archive-viewer/session/archive-card-session';

interface VideoArchiveCard {
  id: number;
  mediaNodeId: number;
  title: string;
  sortOrder: number;
  cardKind: 'media' | 'collection';
  coverNodeId: number | null;
  coverUrl: string | null;
  videoPreviewUrl: string | null;
  durationSeconds?: number;
  episodeCount?: number;
  previewItems?: ArchiveCardDTO['previewItems'];
}

// File labels belong to the archive entry. Personal operations and playback
// belong to the actual video file, or to the collection for a series.
function videoWorkId(card: VideoArchiveCard) {
  return card.cardKind === 'collection' ? card.id : card.mediaNodeId;
}

function findOpenVideo(tabs: readonly FileViewerTab[], libraryId: number, card: VideoArchiveCard) {
  let folderTab: FileViewerTab | undefined;
  for (const tab of tabs) {
    if (tab.libraryId !== libraryId || tab.fileType !== 'video' || !tab.nodeId) continue;
    const source = tab.videoPlaylist?.source;
    if (card.cardKind === 'collection') {
      // A manual episode change keeps the same work but changes the tab ID.
      if (source?.kind === 'video_archive_collection' && source.libraryId === libraryId && source.nodeId === card.id) return tab;
    } else if (!source && (tab.videoMediaNodeId ?? tab.nodeId) === card.mediaNodeId) {
      // A directory can own a tab for its primary file. Prefer the file's own
      // tab if both are open, but never take over an episode in a playlist.
      if (tab.nodeId === card.mediaNodeId) return tab;
      folderTab ??= tab;
    }
  }
  return folderTab;
}

interface VideoArchiveViewerProps {
  accountScope: string | null;
  contentRevision: string | null;
  folderNodeId: number | null;
  fileUrl: string;
  fileName?: string | null;
  libraryId: number | null;
  active?: boolean;
  reloadToken?: number;
  tabId: string;
}

const PAGE_SIZE = 24;
const COLLECTION_PLAYLIST_PAGE_SIZE = 80;
const MAX_COLLECTION_PREVIEW_TILES = 9;
const LINK_EXPIRY_MINUTES = 120;
const VIDEO_PREVIEW_SAMPLE_TIME = 0.5;

function normalizeVideoArchiveCardKind(input?: string | null): VideoArchiveCard['cardKind'] {
  return String(input || '').trim().toLowerCase() === 'collection' ? 'collection' : 'media';
}

function mapVideoArchiveCards(items: ArchiveCardDTO[]): VideoArchiveCard[] {
  return items.map((item) => {
    const cardId = Number(item.id);
    const cardKind = normalizeVideoArchiveCardKind(item.cardKind);
    const mediaNodeId = Number.isFinite(Number(item.mediaNodeId)) && Number(item.mediaNodeId) > 0
      ? Number(item.mediaNodeId)
      : cardKind === 'collection' ? 0 : cardId;
    const explicitCoverNodeId = Number.isFinite(Number(item.coverNodeId)) && Number(item.coverNodeId) > 0
      ? Number(item.coverNodeId)
      : null;
    const durationSeconds = Number(item.durationSeconds);
    const episodeCount = Number(item.episodeCount);
    return {
      id: cardId,
      mediaNodeId,
      title: String(item.name || ''),
      sortOrder: Number(item.sortOrder ?? 0),
      cardKind,
      coverNodeId: explicitCoverNodeId,
      coverUrl: null,
      videoPreviewUrl: null,
      durationSeconds: Number.isFinite(durationSeconds) && durationSeconds > 0 ? durationSeconds : undefined,
      episodeCount: Number.isSafeInteger(episodeCount) && episodeCount > 0 ? episodeCount : undefined,
      previewItems: item.previewItems,
    };
  });
}

async function fetchCollectionArchiveCardsPage(
  collectionNodeId: number,
  libraryId: number,
  offset = 0,
): Promise<ArchiveCardsPageResult> {
  return fetchArchiveCardsPage({
    nodeId: collectionNodeId,
    libraryId,
    builtInType: 'VIDEO',
    offset,
    limit: COLLECTION_PLAYLIST_PAGE_SIZE,
  });
}

function resolveArchivePageNextOffset(page: ArchiveCardsPageResult, fallbackOffset: number): number {
  const pageOffset = Number.isFinite(Number(page.offset)) ? Number(page.offset) : fallbackOffset;
  return pageOffset + page.items.length;
}

function sortCollectionMediaCards(items: ArchiveCardDTO[]): VideoArchiveCard[] {
  return mapVideoArchiveCards(items)
    .filter(card => card.cardKind === 'media' && card.mediaNodeId > 0)
    .sort((left, right) => left.sortOrder - right.sortOrder || left.id - right.id);
}

async function fetchFirstCollectionMediaPage(
  collectionNodeId: number,
  libraryId: number,
  isCurrent: () => boolean = () => true,
): Promise<{ page: ArchiveCardsPageResult; mediaCards: VideoArchiveCard[] } | null> {
  let offset = 0;
  while (isCurrent()) {
    const page = await fetchCollectionArchiveCardsPage(collectionNodeId, libraryId, offset);
    if (!isCurrent()) return null;
    const mediaCards = sortCollectionMediaCards(page.items);
    if (mediaCards.length > 0) return { page, mediaCards };
    const nextOffset = resolveArchivePageNextOffset(page, offset);
    if (!page.hasMore || page.items.length === 0 || nextOffset <= offset) return null;
    offset = nextOffset;
  }
  return null;
}

// Older archive pages have no candidate projection. An explicit empty array
// from a current server is authoritative and must not trigger this fallback.
async function legacyPreviewItems(
  collectionId: number,
  libraryId: number,
  isCurrent: () => boolean,
) {
  const firstPage = await fetchFirstCollectionMediaPage(collectionId, libraryId, isCurrent);
  if (!firstPage) return [];
  let { page, mediaCards } = firstPage;
  let offset = page.offset;
  const candidates = new Map<number, VideoArchiveCard>();
  while (isCurrent()) {
    for (const card of mediaCards) {
      if (!candidates.has(card.mediaNodeId)) candidates.set(card.mediaNodeId, card);
      if (candidates.size === MAX_COLLECTION_PREVIEW_TILES) break;
    }
    const nextOffset = resolveArchivePageNextOffset(page, offset);
    if (candidates.size === MAX_COLLECTION_PREVIEW_TILES || !page.hasMore || nextOffset <= offset) break;
    offset = nextOffset;
    page = await fetchCollectionArchiveCardsPage(collectionId, libraryId, offset);
    if (!page.items.length) break;
    mediaCards = sortCollectionMediaCards(page.items);
  }
  return [...candidates.values()];
}

async function resolveCollectionPreviewTiles(
  collection: VideoArchiveCard,
  libraryId: number,
  resolveLinks: ReturnType<typeof createPreviewLinkBatch>,
  isCurrent: () => boolean,
): Promise<CollectionPreviewTile[]> {
  const candidates = collection.previewItems ?? await legacyPreviewItems(collection.id, libraryId, isCurrent);
  if (!isCurrent() || !candidates.length) return [];
  const cards = candidates.slice(0, MAX_COLLECTION_PREVIEW_TILES).map(card => ({
    mediaNodeId: card.mediaNodeId,
    coverNodeId: card.coverNodeId === collection.coverNodeId ? undefined : card.coverNodeId,
  }));
  const links = await resolveLinks(cards.map(card => card.coverNodeId ?? card.mediaNodeId));
  if (!isCurrent()) return [];
  const fallbackIds = cards
    .filter(card => card.coverNodeId && !links.get(card.coverNodeId) && !links.get(card.mediaNodeId))
    .map(card => card.mediaNodeId);
  const fallbackLinks = fallbackIds.length > 0
    ? await resolveLinks(fallbackIds).catch(error => {
      if (isCurrent()) runtimeLogger.warn('加载合集拼图的视频帧失败:', error);
      return null;
    })
    : null;
  if (!isCurrent()) return [];
  return cards.flatMap((card): CollectionPreviewTile[] => {
    const image = card.coverNodeId ? links.get(card.coverNodeId) : null;
    if (image && card.coverNodeId) return [{ nodeId: card.mediaNodeId, sourceNodeId: card.coverNodeId, kind: 'image', url: image }];
    const video = links.get(card.mediaNodeId) || fallbackLinks?.get(card.mediaNodeId);
    return video ? [{ nodeId: card.mediaNodeId, sourceNodeId: card.mediaNodeId, kind: 'video', url: video }] : [];
  });
}

function toVideoPlaylistItem(
  card: VideoArchiveCard,
  libraryId: number,
): FileViewerVideoPlaylistItem {
  return {
    nodeId: card.mediaNodeId || card.id,
    libraryId,
    title: card.title,
    sortOrder: card.sortOrder,
    durationSeconds: card.durationSeconds ?? null,
    coverNodeId: card.coverNodeId ?? undefined,
    subtitleCardNodeId: card.mediaNodeId > 0 && card.mediaNodeId !== card.id ? card.id : null,
  };
}

function seekVideoPreviewFrame(video: HTMLVideoElement) {
  if (
    !Number.isFinite(video.duration)
    || video.duration <= VIDEO_PREVIEW_SAMPLE_TIME + 0.1
    || video.currentTime >= 0.05
  ) {
    return;
  }
  try {
    video.currentTime = VIDEO_PREVIEW_SAMPLE_TIME;
  } catch {
    // Preview-only video elements can keep their fallback frame if seeking is unsupported.
  }
}

function formatVideoDuration(durationSeconds?: number): string | null {
  const duration = Number(durationSeconds);
  if (!Number.isFinite(duration) || duration <= 0) {
    return null;
  }
  const totalSeconds = Math.max(Math.floor(duration), 1);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const paddedSeconds = String(seconds).padStart(2, '0');
  if (hours > 0) {
    return `${hours}:${String(minutes).padStart(2, '0')}:${paddedSeconds}`;
  }
  return `${minutes}:${paddedSeconds}`;
}

const VideoArchiveViewer: React.FC<VideoArchiveViewerProps> = ({
  accountScope,
  contentRevision,
  folderNodeId,
  fileUrl,
  fileName,
  libraryId,
  active = true,
  reloadToken = 0,
  tabId,
}) => {
  const { locale, t, translate } = useLiveI18n();
  const layoutWindow = useViewerLayoutWindow();
  const confirmTrash = useArchiveTrashConfirmation(t, JSON.stringify([accountScope, libraryId, folderNodeId, reloadToken]));
  const { activateTab, closeTabByNodeId, setFileUrl, tabs = [] } = useFileViewer();
  const { viewportRef, wrapperStyle, viewMode, viewModeRef, changeViewMode, restoreViewMode } = useArchiveCardGrid({
    baseCardWidth: 275,
    gridGap: 12,
    zoom: { active, accountScope, libraryId, folderNodeId, viewerKind: 'video_archive' },
  });
  const isList = viewMode === 'list';
  const isIconMode = viewMode === 'compact';
  const isDetailed = viewMode === 'grid';
  const canSelectCard = !isDetailed;
  const subscribeVideoObservations = useCallback((listener: () => void) => (
    active ? subscribeLibraryVideoDurations(listener) : () => undefined
  ), [active]);
  useSyncExternalStore(
    subscribeVideoObservations,
    getLibraryVideoDurationsRevision,
    getLibraryVideoDurationsRevision,
  );
  const { openMenu, closeMenu, fallback } = useViewerContextMenu(active, folderNodeId, libraryId, reloadToken);
  const download = useLibraryDownload(active, libraryId, folderNodeId, reloadToken);
  const title = fileName || t('viewer.kind.videoArchive');
  const { showNodeProperties } = useNodePropertiesOverlay({ libraryId });
  const fileLabelMenuItems = useFileLabelMenuItems();
  const prefetchFileLabels = usePrefetchFileLabelMenu(libraryId);
  const cardScope = JSON.stringify([API_CONFIG.BASE_URL, accountScope, libraryId, folderNodeId, reloadToken, contentRevision]);
  const [loadedScope, setLoadedScope] = useState<string>();
  const hasLoadedList = cardScope === loadedScope;
  const [listLoading, setListLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<MessageKey | null>(null);
  const hasCurrentCards = active && hasLoadedList && !listLoading && !error;
  const { containerRef, badgesByNode } = useViewerFileLabelBadges(libraryId, hasCurrentCards);
  const setViewport = useCallback((element: HTMLDivElement | null) => {
    viewportRef.current = element;
    containerRef(element);
  }, [containerRef, viewportRef]);

  const [cards, setCards] = useState<VideoArchiveCard[]>([]);
  const activityRows = useMemo(() => cards.map(card => ({
    id: card.id, workId: videoWorkId(card),
  })), [cards]);
  const summaries = useVisibleActivity(viewportRef, libraryId, hasCurrentCards, activityRows);
  const [total, setTotal] = useState(0);
  const [nextOffset, setNextOffset] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [sessionRestoreRevision, setSessionRestoreRevision] = useState(0);
  const [selectedCardId, setSelectedCardId] = useState<number | null>(null);
  const [inlinePreviewCardId, setInlinePreviewCardId] = useState<number | null>(null);
  const transferGuardRef = useRef<string | null>(null);
  const {
    renameDialogVisible, renameSubmitting, renameInput, setRenameInput,
    openRenameDialog, closeRenameDialog, handleRenameSubmit,
  } = useArchiveCardRename(libraryId, setCards, t, translate, '视频归档卡片重命名失败:');

  transferGuardRef.current = inlinePreviewCardId !== null ? t('archive.video.finishPreview')
    : renameDialogVisible || renameSubmitting ? t('archive.video.finishRename') : null;

  const changeInlinePreview = useCallback((cardId: number, shouldPlay: boolean) => {
    setInlinePreviewCardId(current => shouldPlay ? cardId : current === cardId ? null : current);
  }, []);

  useEffect(() => {
    setInlinePreviewCardId(null);
  }, [accountScope, active, contentRevision, folderNodeId, libraryId, reloadToken, viewMode]);

  useEffect(() => {
    if (active) return;
    closeRenameDialog();
  }, [active, closeRenameDialog]);

  const sentinelRef = useRef<HTMLDivElement | null>(null);
  const requestIdRef = useRef(0);
  const openRequest = useRef(0);
  const cardElementMapRef = useRef<Map<number, HTMLElement>>(new Map());
  const cardsRef = useRef(cards);
  const activeRef = useRef(active);
  const hasLoadedListRef = useRef(hasLoadedList);
  const pendingSessionRestoreRef = useRef<ArchiveCardSessionSnapshot | null>(null);
  const pendingSessionResourceNodeIdRef = useRef<number | null>(null);
  const restoreTriggeredLoadMoreRef = useRef(false);
  const persistScrollRafRef = useRef<number>(0);
  const selectedCardIdRef = useRef(selectedCardId);
  cardsRef.current = cards;
  activeRef.current = active;
  hasLoadedListRef.current = hasLoadedList;
  selectedCardIdRef.current = selectedCardId;

  const captureSessionSnapshot = useCallback((): ArchiveCardSessionSnapshot | null => {
    if (pendingSessionRestoreRef.current) {
      return {
        ...pendingSessionRestoreRef.current,
        selectedCardId: selectedCardIdRef.current,
        viewMode: viewModeRef.current,
      };
    }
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
    if (anchorCardId == null && cardsRef.current.length > 0) {
      anchorCardId = cardsRef.current[0].id;
    }
    return {
      anchorCardId,
      anchorOffsetRatio,
      scrollRatio: maxScrollable > 0 ? scrollTop / maxScrollable : null,
      scrollTop,
      selectedCardId: selectedCardIdRef.current,
      viewMode: viewModeRef.current,
    };
  }, [viewModeRef, viewportRef]);

  const restoreSessionSnapshot = useCallback((payload: ArchiveCardSessionSnapshot) => {
    const snapshot = parseArchiveCardSessionSnapshot(payload);
    if (!snapshot) return;
    restoreViewMode(snapshot.viewMode);
    setSelectedCardId(snapshot.selectedCardId);
    pendingSessionRestoreRef.current = snapshot;
    pendingSessionResourceNodeIdRef.current = folderNodeId;
    setSessionRestoreRevision(revision => revision + 1);
  }, [folderNodeId, restoreViewMode]);

  const sessionAdapter = useMemo<ViewerSessionAdapter<ArchiveCardSessionSnapshot>>(() => ({
    transferBlockReason: () => transferGuardRef.current,
    capture: captureSessionSnapshot,
    restore: restoreSessionSnapshot,
    suspend: () => undefined,
    resume: () => undefined,
    estimateSnapshotBytes: () => ARCHIVE_CARD_SESSION_ESTIMATED_BYTES,
    getPinReasons: () => (activeRef.current ? ['active'] : []),
  }), [captureSessionSnapshot, restoreSessionSnapshot]);

  const { capture: flushSessionSnapshot } = useViewerSession({
    accountScope,
    active,
    adapter: sessionAdapter,
    contentRevision,
    libraryId,
    nodeId: folderNodeId,
    reloadToken,
    schemaVersion: ARCHIVE_CARD_SESSION_SCHEMA_VERSION,
    tabId,
    viewerKind: 'video_archive',
  });

  const handleDeleteCard = useCallback((card: VideoArchiveCard) => {
    if (!libraryId) {
      Toast.error(t('files.properties.libraryInvalid'));
      return;
    }
    const requestId = requestIdRef.current;
    confirmTrash({ name: card.title, emptyName: 'archive.delete.unnamedVideo' }, async () => {
      try {
        const result = await softDeleteNodeSubtree({
          accountScope,
          ancestorId: card.id,
          libraryId,
        });
        result.deletedNodeIds.forEach(closeTabByNodeId);
        if (requestId === requestIdRef.current) {
          setCards(items => items.filter(item => item.id !== card.id));
          setSelectedCardId(id => id === card.id ? null : id);
          setTotal(count => Math.max(count - 1, 0));
          setNextOffset(offset => Math.max(offset - 1, 0));
        }
        if (
          result.draftCleanupFailed
          || result.viewerSessionCleanupFailed
          || result.subtreeCollectionFailed
        ) {
          Toast.warning(translate('files.feedback.trashLocalCleanup'));
        } else {
          Toast.success(translate('files.feedback.trashOne'));
        }
      } catch (error) {
        runtimeLogger.error('删除视频归档卡片失败:', error);
        Toast.error(localizeApiError(error, translate, translate('archive.delete.failed')));
      }
    });
  }, [accountScope, closeTabByNodeId, confirmTrash, libraryId, t, translate]);

  const openCardContextMenu = useCallback((event: React.MouseEvent, card: VideoArchiveCard) => {
    if (!libraryId) return;
    if (canSelectCard) setSelectedCardId(card.id);
    const workId = videoWorkId(card);
    openMenu(event, buildViewerNodeMenu(t, {
      rename: () => openRenameDialog(card),
      properties: { key: 'props', onClick: async () => { await showNodeProperties({ id: card.id, label: card.title }); } },
      locate: { key: 'locate-in-tree', onClick: () => locateNodeInDirectoryTree({ libraryId, nodeId: card.id }) },
      download: card.cardKind === 'media' ? () => download({ id: card.mediaNodeId, type: 'file' }) : undefined,
      labels: fileLabelMenuItems(libraryId, card.id, card.title),
      activity: activityMenuItems(libraryId, workId, summaries.get(workId), t),
      delete: () => handleDeleteCard(card),
    }));
  }, [canSelectCard, download, fileLabelMenuItems, summaries, handleDeleteCard, libraryId, openMenu, openRenameDialog, showNodeProperties, t]);

  const resolveCardCoverUrls = useCallback(async (
    inputCards: VideoArchiveCard[],
  ): Promise<VideoArchiveCard[]> => {
    if (!libraryId || inputCards.length === 0) {
      return inputCards;
    }

    const unresolvedNodeIds = Array.from(new Set(inputCards
      .filter(card => !card.coverUrl)
      .map((card) => {
        if (card.coverNodeId && card.coverNodeId > 0) return card.coverNodeId;
        if (card.cardKind === 'collection') return 0;
        return card.mediaNodeId || card.id;
      })
      .filter((nodeId): nodeId is number => Number.isFinite(nodeId) && nodeId > 0)));
    if (unresolvedNodeIds.length === 0) {
      return inputCards;
    }

    try {
      const linkMap = await batchGetFileLinks({
        libraryId,
        nodeIds: unresolvedNodeIds,
        expiry: LINK_EXPIRY_MINUTES,
      });
      if (linkMap.size === 0) {
        return inputCards;
      }
      return inputCards.map((card) => {
        if (card.coverUrl || (card.cardKind === 'collection' && !card.coverNodeId)) return card;
        const targetNodeId = card.coverNodeId && card.coverNodeId > 0
          ? card.coverNodeId
          : card.mediaNodeId || card.id;
        const nextUrl = linkMap.get(targetNodeId);
        if (!nextUrl) return card;
        return {
          ...card,
          coverUrl: card.coverNodeId ? nextUrl : null,
          videoPreviewUrl: card.coverNodeId ? card.videoPreviewUrl : nextUrl,
        };
      });
    } catch (coverError) {
      runtimeLogger.warn('批量加载视频归档封面失败:', coverError);
      return inputCards;
    }
  }, [libraryId]);

  const previewLinks = useMemo(() => libraryId ? createPreviewLinkBatch(libraryId, LINK_EXPIRY_MINUTES) : null, [libraryId]);
  const previewCards = useMemo(() => new Map(cards
    .filter(card => !card.coverUrl && (card.cardKind === 'collection'
      ? card.previewItems?.length !== 0
      : card.videoPreviewUrl || card.coverNodeId))
    .map(card => [card.id, card])), [cards]);
  const loadPreview = useCallback(async (id: number, isCurrent: () => boolean): Promise<CollectionPreviewTile[]> => {
    const card = previewCards.get(id);
    if (!card || !libraryId || !previewLinks) return [];
    if (card.cardKind === 'collection') return resolveCollectionPreviewTiles(card, libraryId, previewLinks, isCurrent);
    // Sign uncovered videos in the page batch, but only mount a frame near
    // the viewport. A broken explicit image can request the video here too.
    const nodeId = card.mediaNodeId;
    const url = card.videoPreviewUrl ?? (await previewLinks([nodeId])).get(nodeId);
    return url && isCurrent() ? [{ nodeId, sourceNodeId: nodeId, kind: 'video', url }] : [];
  }, [libraryId, previewCards, previewLinks]);
  const discardFailedCover = useCallback((failed: VideoArchiveCard) => {
    setCards(previous => previous.map(card => card === failed ? { ...card, coverUrl: null } : card));
  }, []);
  const previewIds = useMemo(() => new Set(previewCards.keys()), [previewCards]);
  const { previews, removePreviewTile } = useViewportCollectionPreviews(
    viewportRef,
    previewIds,
    hasCurrentCards,
    cardScope,
    loadPreview,
  );

  const loadPage = useCallback(async (offset: number, append: boolean) => {
    if (!folderNodeId || !libraryId || !Number.isFinite(folderNodeId)) return;
    const requestId = requestIdRef.current;
    if (append) {
      setLoadingMore(true);
    } else {
      setListLoading(true);
      setError(null);
    }

    try {
      const page = await fetchArchiveCardsPage({
        nodeId: folderNodeId,
        libraryId,
        builtInType: 'VIDEO',
        offset,
        limit: PAGE_SIZE,
      });
      if (requestId !== requestIdRef.current) return;

      const rawCards = mapVideoArchiveCards(page.items);
      const cardsWithCover = await resolveCardCoverUrls(rawCards);
      if (requestId !== requestIdRef.current) return;

      setCards((prev) => {
        const merged = append ? [...prev, ...cardsWithCover] : cardsWithCover;
        const byId = new Map<number, VideoArchiveCard>();
        merged.forEach((card) => {
          const existing = byId.get(card.id);
          if (!existing || existing.cardKind !== card.cardKind || existing.mediaNodeId !== card.mediaNodeId
            || existing.coverNodeId !== card.coverNodeId) {
            byId.set(card.id, card);
            return;
          }
          byId.set(card.id, {
            ...existing,
            ...card,
            coverUrl: card.coverUrl || existing.coverUrl,
            videoPreviewUrl: card.videoPreviewUrl || existing.videoPreviewUrl,
            durationSeconds: card.durationSeconds || existing.durationSeconds,
          });
        });
        return Array.from(byId.values()).sort((a, b) => {
          if (a.sortOrder !== b.sortOrder) return a.sortOrder - b.sortOrder;
          return a.id - b.id;
        });
      });
      setLoadedScope(cardScope);
      setTotal(page.total);
      setNextOffset(page.offset + page.items.length);
      setHasMore(page.hasMore);
    } catch (loadError) {
      runtimeLogger.error('加载视频归档分页失败:', loadError);
      if (requestId !== requestIdRef.current) return;
      setError('archive.state.loadFailed');
      if (!append) {
        setCards([]);
      }
    } finally {
      if (requestId === requestIdRef.current) {
        setListLoading(false);
        setLoadingMore(false);
      }
    }
  }, [cardScope, folderNodeId, libraryId, resolveCardCoverUrls]);

  const loadMore = useCallback(() => {
    if (listLoading || loadingMore || !hasMore) return;
    void loadPage(nextOffset, true);
  }, [hasMore, listLoading, loadingMore, loadPage, nextOffset]);

  const buildCollectionPlaylist = useCallback(async (
    collectionCard: VideoArchiveCard,
    current: () => boolean,
  ): Promise<{
    playlist: FileViewerVideoPlaylist;
    firstItem: FileViewerVideoPlaylistItem;
  } | null> => {
    if (!libraryId) return null;

    const [firstPage, summary] = await Promise.all([
      fetchFirstCollectionMediaPage(collectionCard.id, libraryId, current),
      readVideoSummary(libraryId, collectionCard.id),
    ]);
    if (!firstPage || !current()) return null;
    let page = firstPage.page;
    const items = firstPage.mediaCards.map(card => toVideoPlaylistItem(card, libraryId));
    const target = videoResumeTarget(summary, collectionCard.id);
    const resumeId = target?.itemId;
    // Find the real episode even when it moved to another page. Keep the
    // preceding playlist available and never treat a display index as identity.
    while (resumeId && !items.some(item => item.nodeId === resumeId) && page.hasMore) {
      const offset = resolveArchivePageNextOffset(page, 0);
      if (!page.items.length || offset >= page.total) break;
      const next = await fetchCollectionArchiveCardsPage(collectionCard.id, libraryId, offset);
      if (!current()) return null;
      if (next.offset !== offset || !next.items.length) break;
      items.push(...sortCollectionMediaCards(next.items).map(card => toVideoPlaylistItem(card, libraryId)));
      page = next;
    }
    const firstItem = target && items.find(item => item.nodeId === target.itemId
      && (!item.durationSeconds || target.seconds < item.durationSeconds)) || items[0];
    if (!firstItem) return null;
    const firstSubtitleSources = await loadVideoPlaylistItemSubtitleSources(firstItem);
    const playlistItems = firstSubtitleSources.length > 0
      ? items.map(item => (
        item.nodeId === firstItem.nodeId && item.libraryId === firstItem.libraryId
          ? { ...item, subtitleSources: firstSubtitleSources }
          : item
      ))
      : items;
    const firstItemWithSubtitles = playlistItems.find(item => item.nodeId === firstItem.nodeId) ?? firstItem;

    return {
      playlist: {
        id: `video-collection:${libraryId}:${collectionCard.id}`,
        title: collectionCard.title,
        coverNodeId: collectionCard.coverNodeId ?? undefined,
        items: playlistItems,
        openedFromCollection: true,
        total: page.total,
        nextOffset: resolveArchivePageNextOffset(page, 0),
        hasMore: page.hasMore,
        source: {
          kind: 'video_archive_collection',
          nodeId: collectionCard.id,
          libraryId,
        },
      },
      firstItem: firstItemWithSubtitles,
    };
  }, [libraryId]);

  const handleOpenCard = useCallback(async (card: VideoArchiveCard) => {
    const request = ++openRequest.current;
    setInlinePreviewCardId(null);
    if (!libraryId) {
      Toast.error(translate('files.properties.libraryInvalid'));
      return;
    }
    const existing = findOpenVideo(tabs, libraryId, card);
    if (existing) {
      activateTab(existing.id);
      return;
    }
    const generation = requestIdRef.current;
    const current = () => request === openRequest.current && generation === requestIdRef.current && activeRef.current;
    if (card.cardKind === 'collection') {
      try {
        const collection = await buildCollectionPlaylist(card, current);
        if (!current()) return;
        if (!collection) {
          Toast.warning(translate('archive.video.collectionEmpty'));
          return;
        }
        const nextUrl = await getFileLink(
          collection.firstItem.nodeId,
          collection.firstItem.libraryId,
          LINK_EXPIRY_MINUTES,
        );
        if (!current()) return;
        if (!nextUrl) {
          Toast.error(translate('archive.video.linkMissing'));
          return;
        }
        setFileUrl(
          nextUrl,
          collection.firstItem.title,
          'video',
          collection.firstItem.nodeId,
          {
            tabTypeLabel: 'VIDEO',
            returnTarget: {
              fileUrl,
              fileName: fileName ?? null,
              fileType: 'video_archive',
              nodeId: folderNodeId,
              tabTypeLabel: 'VIDEO-ARCHIVE',
            },
            videoCoverNodeId: collection.firstItem.coverNodeId ?? collection.playlist.coverNodeId,
            videoSubtitleSources: collection.firstItem.subtitleSources,
            videoPlaylist: collection.playlist,
            videoAutoPlay: true,
          },
        );
      } catch (error) {
        if (!current()) return;
        runtimeLogger.error('打开视频合集失败:', error);
        Toast.error(localizeApiError(error, translate, translate('archive.video.collectionOpenFailed')));
      }
      return;
    }
    try {
      const media = toVideoPlaylistItem(card, libraryId);
      const [nextUrl, videoSubtitleSources] = await Promise.all([
        getFileLink(media.nodeId, libraryId, LINK_EXPIRY_MINUTES),
        loadVideoPlaylistItemSubtitleSources(media),
      ]);
      if (!current()) return;
      if (!nextUrl) {
        Toast.error(translate('archive.video.linkMissing'));
        return;
      }
      setFileUrl(
        nextUrl,
        card.title,
        'video',
        media.nodeId,
        {
          tabTypeLabel: 'VIDEO',
          returnTarget: {
            fileUrl,
            fileName: fileName ?? null,
            fileType: 'video_archive',
            nodeId: folderNodeId,
            tabTypeLabel: 'VIDEO-ARCHIVE',
          },
          videoCoverNodeId: media.coverNodeId,
          videoSubtitleSources,
        },
      );
    } catch (error) {
      if (!current()) return;
      runtimeLogger.error('打开视频归档卡片失败:', error);
      Toast.error(localizeApiError(error, translate, translate('archive.video.openFailed')));
    }
  }, [
    activateTab,
    fileName,
    fileUrl,
    folderNodeId,
    buildCollectionPlaylist,
    libraryId,
    setFileUrl,
    tabs,
    translate,
  ]);

  useEffect(() => {
    requestIdRef.current += 1;
    cardElementMapRef.current.clear();
    restoreTriggeredLoadMoreRef.current = false;
    if (persistScrollRafRef.current) {
      window.cancelAnimationFrame(persistScrollRafRef.current);
      persistScrollRafRef.current = 0;
    }

    if (!folderNodeId || !Number.isFinite(folderNodeId) || !libraryId) {
      setLoadedScope(undefined);
      setCards([]);
      setSelectedCardId(null);
      setError('archive.state.invalid');
      setListLoading(false);
      setLoadingMore(false);
      setTotal(0);
      setNextOffset(0);
      setHasMore(false);
      return;
    }
    if (pendingSessionResourceNodeIdRef.current !== folderNodeId) {
      pendingSessionRestoreRef.current = null;
      pendingSessionResourceNodeIdRef.current = null;
      setSelectedCardId(null);
    }

    setLoadedScope(undefined);
    setCards([]);
    setTotal(0);
    setNextOffset(0);
    setHasMore(false);
    setError(null);
    void loadPage(0, false);
    return () => { requestIdRef.current += 1; };
  }, [folderNodeId, libraryId, loadPage]);

  useEffect(() => {
    if (!active) return;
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
    sessionRestoreRevision,
    viewportRef,
  ]);

  useEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;

    const onScroll = () => {
      if (persistScrollRafRef.current) {
        window.cancelAnimationFrame(persistScrollRafRef.current);
      }
      persistScrollRafRef.current = window.requestAnimationFrame(() => {
        persistScrollRafRef.current = 0;
        if (pendingSessionRestoreRef.current) {
          pendingSessionRestoreRef.current = null;
        }
        flushSessionSnapshot();
      });
    };

    viewport.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      viewport.removeEventListener('scroll', onScroll);
      if (persistScrollRafRef.current) {
        window.cancelAnimationFrame(persistScrollRafRef.current);
        persistScrollRafRef.current = 0;
      }
    };
  }, [flushSessionSnapshot, viewportRef]);

  useEffect(() => {
    const sentinel = sentinelRef.current;
    const viewport = viewportRef.current;
    if (!sentinel || !viewport) return;

    const observer = new layoutWindow.IntersectionObserver((entries) => {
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
  }, [layoutWindow, loadMore, viewportRef]);

  useEffect(() => {
    if (!active || !hasLoadedList || pendingSessionRestoreRef.current) return;
    flushSessionSnapshot();
  }, [active, flushSessionSnapshot, hasLoadedList, selectedCardId, viewMode]);

  const pendingCards = listLoading || (!hasLoadedList && cards.length > 0);
  return (
    <VideoArchiveViewerWrapper style={wrapperStyle} data-view-mode={viewMode} data-cover-orientation="landscape">
      <div className="table-surface" data-scroll-under-tabs ref={setViewport} aria-busy={pendingCards}>
        {pendingCards ? (
          <div className="state-wrap" />
        ) : error ? (
          <div className="state-wrap state-error">{t(error)}</div>
        ) : cards.length === 0 ? (
          <div className="state-wrap">{t('archive.state.emptyVideo')}</div>
        ) : (
          <>
            {isList && <ArchiveListHeader tail={t('activity-cards.durationOrEpisodes')} />}
            <div className="cards-grid">
              {cards.map(card => {
                const isCollection = card.cardKind === 'collection';
                const labels = badgesByNode.get(card.id);
                const previewTiles = isCollection ? previews.get(card.id) : undefined;
                const frame = isCollection ? undefined : previews.get(card.id)?.[0];
                const observedDuration = isCollection
                  ? undefined
                  : readLibraryVideoDuration(accountScope, libraryId, card.mediaNodeId);
                const durationSeconds = observedDuration ?? card.durationSeconds;
                const facts = isCollection
                  ? card.episodeCount ? t('activity-cards.episodes', { count: card.episodeCount }) : t('archive.card.collection')
                  : formatVideoDuration(durationSeconds) ?? undefined;
                const activity = formatArchiveActivity(summaries.get(videoWorkId(card)), 'video', t, locale, viewMode);
                const description = [activity.primary, activity.secondary, facts].filter(Boolean).join(' · ');
                const cover = isIconMode && isCollection ? (
                  <CollectionDiscCover
                    coverUrl={card.coverUrl}
                    onCoverError={() => discardFailedCover(card)}
                    tiles={previewTiles}
                    onError={tile => removePreviewTile(card.id, tile)}
                    onVideoMetadata={seekVideoPreviewFrame}
                  />
                ) : (
                  <div className="card-cover">
                    {card.coverUrl ? (
                      <img key={card.coverUrl} src={card.coverUrl} alt="" loading="lazy" decoding="async" draggable={false}
                        onLoad={applyThumbnailTint} onError={() => discardFailedCover(card)} />
                    ) : previewTiles?.length ? (
                      <CollectionPreviewCover
                        tiles={previewTiles}
                        onError={tile => removePreviewTile(card.id, tile)}
                        onVideoMetadata={seekVideoPreviewFrame}
                      />
                    ) : frame && frame.nodeId === card.mediaNodeId ? (
                      <video
                        src={frame.url}
                        preload="metadata"
                        muted
                        playsInline
                        aria-hidden="true"
                        onError={() => removePreviewTile(card.id, frame)}
                        onLoadedMetadata={(event) => {
                          const video = event.currentTarget;
                          recordLibraryVideoDuration({
                            accountScope, libraryId, nodeId: card.mediaNodeId, durationSeconds: video.duration,
                          });
                          seekVideoPreviewFrame(video);
                        }}
                      />
                    ) : (
                      <div className={isCollection ? 'card-cover-fallback collection' : 'card-cover-fallback'} aria-hidden>
                        {isIconMode
                          ? getFileNodeIcon('mp4', card.title)
                          : isCollection
                            ? <OutlineIcon name="video-list" inheritColor />
                            : <OutlineIcon name="play" variant="rounded" inheritColor />}
                      </div>
                    )}
                    {!isCollection && libraryId && card.mediaNodeId > 0 ? (
                      <VideoArchiveInlinePreview
                        accountScope={accountScope}
                        libraryId={libraryId}
                        cardId={card.id}
                        mediaNodeId={card.mediaNodeId}
                        title={card.title}
                        active={active && inlinePreviewCardId === card.id}
                        seekEnabled={isDetailed}
                        onChange={changeInlinePreview}
                      />
                    ) : isCollection && isDetailed && (
                      <button
                        type="button"
                        className="card-play"
                        aria-label={t('archive.video.play', { name: card.title })}
                        onClick={(event) => {
                          event.stopPropagation();
                          if (event.detail <= 1) void handleOpenCard(card);
                        }}
                        onDoubleClick={event => event.stopPropagation()}
                      >
                        <OutlineIcon name="play" variant="rounded" inheritColor />
                      </button>
                    )}
                    {isDetailed && facts && (
                      <span className="card-summary" title={isCollection ? t('archive.card.collection') : t('archive.video.duration')}>
                        {facts}
                      </span>
                    )}
                  </div>
                );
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
                    className={canSelectCard && selectedCardId === card.id ? 'archive-card is-selected' : 'archive-card'}
                    data-card-kind={card.cardKind}
                    data-file-label-node-id={card.id}
                    data-collection-preview-id={previewIds.has(card.id) ? card.id : undefined}
                    role="button"
                    tabIndex={0}
                    aria-label={card.title}
                    aria-pressed={canSelectCard ? selectedCardId === card.id : undefined}
                    aria-description={description || undefined}
                    title={isIconMode ? [card.title, description].filter(Boolean).join(' · ') : undefined}
                    onClick={canSelectCard ? () => setSelectedCardId(card.id) : undefined}
                    onPointerEnter={() => prefetchFileLabels(card.id)}
                    onFocus={() => prefetchFileLabels(card.id)}
                    onContextMenu={(e) => openCardContextMenu(e, card)}
                    onDoubleClick={() => {
                      void handleOpenCard(card);
                    }}
                    onKeyDown={(event) => {
                      if (event.target !== event.currentTarget || (event.key !== 'Enter' && event.key !== ' ')) return;
                      event.preventDefault();
                      if (event.repeat) return;
                      setSelectedCardId(card.id);
                      void handleOpenCard(card);
                    }}
                  >
                    {isIconMode ? (
                      <>
                        <div className="archive-icon-preview">{cover}</div>
                        <FileGridCaption title={card.title} tags={labels} />
                        <ArchiveActivity activity={activity} kind="video" facts={facts} />
                      </>
                    ) : (
                      <>
                        {cover}
                        <div className="card-meta">
                          <div className="card-title-line">
                            <p className="card-title" title={card.title}>{card.title}</p>
                            {isList && <FileLabelDots tags={labels} />}
                          </div>
                          <ArchiveActivity activity={activity} kind="video" facts={isList ? facts : undefined} />
                        </div>
                        {isDetailed && <CardFileLabelDots tags={labels} />}
                      </>
                    )}
                  </article>
                );
              })}
            </div>
            {loadingMore && (
              <div className="state-wrap">
                <Spin size="large" tip={t('archive.state.loadingMore')} />
              </div>
            )}
            <div ref={sentinelRef} style={{ height: 1, width: '100%' }} />
          </>
        )}
      </div>

      <ArchiveViewModeSwitch active={active} label={t('viewer.kind.videoArchive')} title={title} mode={viewMode} onChange={changeViewMode} total={hasLoadedList ? total : undefined} />

      <ViewerContextMenu fallback={fallback} onClose={closeMenu} ariaLabel={t('archive.menu.actions')} />

      <Modal
        title={t('archive.rename.video')}
        visible={renameDialogVisible}
        onCancel={() => {
          if (renameSubmitting) return;
          closeRenameDialog();
        }}
        onOk={() => {
          void handleRenameSubmit();
        }}
        okText={t('viewer.action.save')}
        cancelText={t('common.cancel')}
        okButtonProps={{ 'aria-label': t('viewer.action.save') }}
        cancelButtonProps={{ 'aria-label': t('common.cancel') }}
        confirmLoading={renameSubmitting}
        centered
        width={420}
      >
        <Input
          value={renameInput}
          onChange={(value) => setRenameInput(String(value ?? ''))}
          placeholder={t('archive.rename.videoName')}
          aria-label={t('archive.rename.videoName')}
          maxLength={120}
          disabled={renameSubmitting}
          autoFocus
        />
      </Modal>
    </VideoArchiveViewerWrapper>
  );
};

export default VideoArchiveViewer;

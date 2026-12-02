import React, { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { Input, Modal, Spin, Toast } from '@douyinfe/semi-ui';
import {
  batchGetFileLinks,
  fetchArchiveCardsPage,
  getChildrenByNodeId,
  getFileLink,
  renameNode,
  type ArchiveCardDTO,
  type ArchiveCardsPageResult,
} from '@/features/file-explorer/services/file.api';
import { softDeleteNodeSubtree } from '@/features/file-explorer/services/node-deletion';
import { runtimeLogger } from '@/utils/runtimeLogger';
import { useViewerSession, type ViewerSessionAdapter } from '@/features/file-viewer/session';
import {
  getLibraryVideoDurationsRevision,
  readLibraryVideoDuration,
  readLibraryVideoResumeObservation,
  recordLibraryVideoDuration,
  subscribeLibraryVideoDurations,
} from '@/features/file-viewer/services/video-duration-observations';
import { VideoArchiveViewerWrapper } from './style';
import { VideoArchiveInlinePreview } from './VideoArchiveInlinePreview';
import { useFileViewer } from '@/hooks/useFileViewer';
import { API_CONFIG } from '@/config/api';
import { useArchiveCardGrid } from '@/features/archive-viewer/hooks/useArchiveCardGrid';
import ArchiveViewModeSwitch from '../ArchiveViewModeSwitch';
import { ViewerContextMenu, useViewerContextMenu, type ViewerMenuItem } from '@/components/ui/context-menu/viewer-context-menu';
import { useArchiveTrashConfirmation } from '@/features/archive-viewer/hooks/useArchiveTrashConfirmation';
import { localizeApiError } from '@/service/request/localize-api-error';
import type { MessageKey } from '@/shared/i18n';
import { useLiveI18n } from '@/shared/i18n/react';
import OutlineIcon from '@/components/ui/outline-icon';
import { locateNodeInDirectoryTree } from '@/features/file-explorer/services/tree-locate';
import { useNodePropertiesOverlay } from '@/features/file-explorer/hooks/useNodePropertiesOverlay';
import { useFileLabelMenuItems, usePrefetchFileLabelMenu } from '@/features/file-labels/hooks/useFileLabelMenuItems';
import { FileGridCaption } from '@/features/file-labels/components/FileGridCaption';
import { getFileNodeIcon } from '@/features/file-explorer/utils/file-node-icon';
import { CardFileLabelDots, FileLabelDots } from '@/features/file-labels/components/FileLabelDots';
import { useViewerFileLabelBadges } from '@/features/file-labels/hooks/useViewerFileLabelBadges';
import type {
  FileViewerSubtitleSource,
  FileViewerVideoPlaylist,
  FileViewerVideoPlaylistItem,
} from '@/contexts/file-viewer.context';
import {
  buildVideoSubtitleSources,
  normalizeVideoArchiveMatchName,
  VIDEO_ARCHIVE_EMPTY_SIDECARS,
  type VideoArchiveChildNode,
  type VideoArchiveSidecarIndex,
} from './video-archive-sidecars';
import { useViewportCollectionPreviews } from '../../hooks/useViewportCollectionPreviews';
import { CollectionDiscCover, CollectionPreviewCover } from './collection-preview-cover';
import type { CollectionPreviewTile } from './collection-preview-tiles';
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
  subtitleCount: number;
  durationSeconds?: number;
  resumePositionSeconds?: number;
  playbackProgressUpdatedAt?: string;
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

function mapVideoArchiveCards(
  items: ArchiveCardDTO[],
  sidecarIndex: VideoArchiveSidecarIndex,
): VideoArchiveCard[] {
  return items.map((item) => {
    const cardId = Number(item.id);
    const cardKind = normalizeVideoArchiveCardKind(item.cardKind);
    const mediaNodeId = Number.isFinite(Number(item.mediaNodeId)) && Number(item.mediaNodeId) > 0
      ? Number(item.mediaNodeId)
      : cardKind === 'collection' ? 0 : cardId;
    const matchName = normalizeVideoArchiveMatchName(item.name);
    const explicitCoverNodeId = Number.isFinite(Number(item.coverNodeId)) && Number(item.coverNodeId) > 0
      ? Number(item.coverNodeId)
      : null;
    const sidecarCoverNodeId = matchName ? sidecarIndex.coverNodeIdByName.get(matchName) ?? null : null;
    const subtitleCount = Math.max(
      Number(item.subtitleCount ?? 0),
      matchName ? sidecarIndex.subtitlesByName.get(matchName)?.length ?? 0 : 0,
    );
    const durationSeconds = Number(item.durationSeconds);
    const resumePositionSeconds = Number(item.resumePositionSeconds);
    return {
      id: cardId,
      mediaNodeId,
      title: String(item.name || ''),
      sortOrder: Number(item.sortOrder ?? 0),
      cardKind,
      coverNodeId: explicitCoverNodeId || sidecarCoverNodeId,
      coverUrl: null,
      videoPreviewUrl: null,
      subtitleCount,
      durationSeconds: Number.isFinite(durationSeconds) && durationSeconds > 0 ? durationSeconds : undefined,
      resumePositionSeconds: Number.isFinite(resumePositionSeconds) && resumePositionSeconds >= 2 ? resumePositionSeconds : undefined,
      playbackProgressUpdatedAt: item.playbackProgressUpdatedAt,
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
  return mapVideoArchiveCards(items, VIDEO_ARCHIVE_EMPTY_SIDECARS)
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

async function resolveCollectionPreviewTiles(
  collectionId: number,
  libraryId: number,
  isCurrent: () => boolean,
): Promise<CollectionPreviewTile[]> {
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
  if (!isCurrent()) return [];

  const cards = [...candidates.values()];
  const resolveLinks = (nodeIds: number[]) => batchGetFileLinks({
    libraryId,
    nodeIds: [...new Set(nodeIds)],
    expiry: LINK_EXPIRY_MINUTES,
  });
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

function buildSameLevelSubtitleSources(
  card: VideoArchiveCard,
  sidecarIndex: VideoArchiveSidecarIndex,
  libraryId: number,
): FileViewerSubtitleSource[] | undefined {
  if ((card.subtitleCount || 0) <= 0) return undefined;
  const matchName = normalizeVideoArchiveMatchName(card.title);
  const sidecars = matchName ? sidecarIndex.subtitlesByName.get(matchName) ?? [] : [];
  const sources = buildVideoSubtitleSources(sidecars, libraryId);
  return sources.length > 0 ? sources : undefined;
}

function buildCollectionPlaylistItem(
  card: VideoArchiveCard,
  sidecarIndex: VideoArchiveSidecarIndex,
  libraryId: number,
): FileViewerVideoPlaylistItem {
  const subtitleCardNodeId = (card.subtitleCount || 0) > 0 && card.mediaNodeId && card.mediaNodeId !== card.id
    ? card.id
    : null;
  return {
    nodeId: card.mediaNodeId || card.id,
    libraryId,
    title: card.title,
    sortOrder: card.sortOrder,
    durationSeconds: card.durationSeconds ?? null,
    subtitleCardNodeId,
    subtitleSources: subtitleCardNodeId ? undefined : buildSameLevelSubtitleSources(card, sidecarIndex, libraryId),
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
  const { t, translate } = useLiveI18n();
  const confirmTrash = useArchiveTrashConfirmation(t, JSON.stringify([accountScope, libraryId, folderNodeId, reloadToken]));
  const { closeTabByNodeId, setFileUrl } = useFileViewer();
  const { viewportRef, wrapperStyle, viewMode, viewModeRef, changeViewMode, restoreViewMode } = useArchiveCardGrid({
    baseCardWidth: 275,
    gridGap: 15,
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
  const title = fileName || t('viewer.kind.videoArchive');
  const { showNodeProperties } = useNodePropertiesOverlay({ libraryId });
  const fileLabelMenuItems = useFileLabelMenuItems();
  const prefetchFileLabels = usePrefetchFileLabelMenu(libraryId);
  const { containerRef, badgesByNode } = useViewerFileLabelBadges(libraryId, active);
  const setViewport = useCallback((element: HTMLDivElement | null) => {
    viewportRef.current = element;
    containerRef(element);
  }, [containerRef, viewportRef]);

  const [listLoading, setListLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<MessageKey | null>(null);
  const [hasLoadedList, setHasLoadedList] = useState(false);
  const [cards, setCards] = useState<VideoArchiveCard[]>([]);
  const [total, setTotal] = useState(0);
  const [nextOffset, setNextOffset] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [sessionRestoreRevision, setSessionRestoreRevision] = useState(0);
  const [selectedCardId, setSelectedCardId] = useState<number | null>(null);
  const [inlinePreviewCardId, setInlinePreviewCardId] = useState<number | null>(null);
  const transferGuardRef = useRef<string | null>(null);
  const [renameDialogVisible, setRenameDialogVisible] = useState(false);
  const [renameSubmitting, setRenameSubmitting] = useState(false);
  const [renameTargetCard, setRenameTargetCard] = useState<VideoArchiveCard | null>(null);
  const [renameInput, setRenameInput] = useState('');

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
    setRenameDialogVisible(false);
    setRenameTargetCard(null);
  }, [active]);

  const sentinelRef = useRef<HTMLDivElement | null>(null);
  const requestIdRef = useRef(0);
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

  const openRenameDialog = useCallback((card: VideoArchiveCard) => {
    setRenameTargetCard(card);
    setRenameInput(card.title);
    setRenameDialogVisible(true);
  }, []);

  const handleRenameSubmit = useCallback(async () => {
    if (!renameTargetCard) {
      setRenameDialogVisible(false);
      return;
    }

    const nextName = renameInput.trim();
    if (!nextName) {
      Toast.warning(t('files.feedback.nameRequired'));
      return;
    }
    if (nextName === renameTargetCard.title) {
      setRenameDialogVisible(false);
      setRenameTargetCard(null);
      return;
    }

    setRenameSubmitting(true);
    try {
      await renameNode({
        libraryId,
        id: renameTargetCard.id,
        name: nextName,
      });
      setCards(prev => prev.map(card => (
        card.id === renameTargetCard.id
          ? { ...card, title: nextName }
          : card
      )));
      Toast.success(translate('request.rename.succeeded'));
      setRenameDialogVisible(false);
      setRenameTargetCard(null);
    } catch (error) {
      runtimeLogger.error('视频归档卡片重命名失败:', error);
      Toast.error(localizeApiError(error, translate, translate('request.rename.failed')));
    } finally {
      setRenameSubmitting(false);
    }
  }, [libraryId, renameInput, renameTargetCard, t, translate]);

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
    const items: ViewerMenuItem[] = [
      {
        key: 'rename',
        label: t('files.menu.rename'),
        actionIcon: 'rename',
        onClick: () => openRenameDialog(card),
      },
      {
        key: 'locate-in-tree',
        label: t('tags.results.reveal'),
        actionIcon: 'locate-in-tree',
        onClick: () => {
          locateNodeInDirectoryTree({
            libraryId,
            nodeId: card.id,
          });
        },
      },
      ...fileLabelMenuItems(libraryId, card.id, card.title),
      {
        key: 'props',
        label: t('files.menu.properties'),
        actionIcon: 'props',
        onClick: async () => {
          await showNodeProperties({
            id: card.id,
            label: card.title,
          });
        },
      },
      {
        key: 'delete',
        label: t('files.menu.delete'),
        actionIcon: 'delete',
        danger: true,
        onClick: () => handleDeleteCard(card),
      },
    ];
    openMenu(event, items);
  }, [canSelectCard, fileLabelMenuItems, handleDeleteCard, libraryId, openMenu, openRenameDialog, showNodeProperties, t]);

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

  const loadCollectionPreview = useCallback(async (collectionId: number, isCurrent: () => boolean) => {
    return libraryId ? resolveCollectionPreviewTiles(collectionId, libraryId, isCurrent) : [];
  }, [libraryId]);
  const collectionPreviewIds = useMemo(() => new Set(cards
    .filter(card => card.cardKind === 'collection' && (isIconMode || !card.coverUrl))
    .map(card => card.id)), [cards, isIconMode]);
  const { previews: collectionPreviews, removePreviewTile } = useViewportCollectionPreviews(
    viewportRef,
    collectionPreviewIds,
    active && !listLoading && !error,
    JSON.stringify([API_CONFIG.BASE_URL, accountScope, libraryId, folderNodeId, reloadToken, contentRevision]),
    loadCollectionPreview,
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

      const rawCards = mapVideoArchiveCards(page.items, VIDEO_ARCHIVE_EMPTY_SIDECARS);
      const cardsWithCover = await resolveCardCoverUrls(rawCards);
      if (requestId !== requestIdRef.current) return;

      setCards((prev) => {
        const merged = append ? [...prev, ...cardsWithCover] : cardsWithCover;
        const byId = new Map<number, VideoArchiveCard>();
        merged.forEach((card) => {
          const existing = byId.get(card.id);
          if (!existing) {
            byId.set(card.id, card);
            return;
          }
          byId.set(card.id, {
            ...existing,
            ...card,
            coverUrl: card.coverUrl || existing.coverUrl,
            videoPreviewUrl: card.videoPreviewUrl || existing.videoPreviewUrl,
            subtitleCount: Math.max(card.subtitleCount || 0, existing.subtitleCount || 0),
            durationSeconds: card.durationSeconds || existing.durationSeconds,
            cardKind: card.cardKind || existing.cardKind,
          });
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
  }, [folderNodeId, libraryId, resolveCardCoverUrls]);

  const loadMore = useCallback(() => {
    if (listLoading || loadingMore || !hasMore) return;
    void loadPage(nextOffset, true);
  }, [hasMore, listLoading, loadingMore, loadPage, nextOffset]);

  const loadCardSubtitleSourcesWithIndex = useCallback(async (
    card: VideoArchiveCard,
    sidecarIndex: VideoArchiveSidecarIndex,
  ): Promise<FileViewerSubtitleSource[]> => {
    if (!libraryId) return [];
    if (card.cardKind === 'collection') return [];
    if ((card.subtitleCount || 0) <= 0) return [];

    if (card.mediaNodeId && card.mediaNodeId !== card.id) {
      try {
        const children = (await getChildrenByNodeId(card.id, libraryId)) as VideoArchiveChildNode[];
        return buildVideoSubtitleSources(children, libraryId);
      } catch (error) {
        runtimeLogger.warn('加载视频单元字幕失败:', error);
        return [];
      }
    }

    try {
      const matchName = normalizeVideoArchiveMatchName(card.title);
      const sidecars = matchName ? sidecarIndex.subtitlesByName.get(matchName) ?? [] : [];
      return buildVideoSubtitleSources(sidecars, libraryId);
    } catch (error) {
      runtimeLogger.warn('加载历史视频同名字幕失败:', error);
      return [];
    }
  }, [libraryId]);

  const loadCardSubtitleSources = useCallback(async (
    card: VideoArchiveCard,
  ): Promise<FileViewerSubtitleSource[]> => {
    return loadCardSubtitleSourcesWithIndex(card, VIDEO_ARCHIVE_EMPTY_SIDECARS);
  }, [loadCardSubtitleSourcesWithIndex]);

  const loadPlaylistItemSubtitleSources = useCallback(async (
    item: FileViewerVideoPlaylistItem,
  ): Promise<FileViewerSubtitleSource[]> => {
    if (item.subtitleSources) return item.subtitleSources;
    if (!item.subtitleCardNodeId) return [];

    try {
      const children = (await getChildrenByNodeId(item.subtitleCardNodeId, item.libraryId)) as VideoArchiveChildNode[];
      return buildVideoSubtitleSources(children, item.libraryId);
    } catch (error) {
      runtimeLogger.warn('加载合集首播字幕失败:', error);
      return [];
    }
  }, []);

  const buildCollectionPlaylist = useCallback(async (
    collectionCard: VideoArchiveCard,
  ): Promise<{
    playlist: FileViewerVideoPlaylist;
    firstItem: FileViewerVideoPlaylistItem;
  } | null> => {
    if (!libraryId) return null;

    const firstPage = await fetchFirstCollectionMediaPage(collectionCard.id, libraryId);
    if (!firstPage) return null;
    const { page, mediaCards } = firstPage;

    const items = mediaCards.map(card => buildCollectionPlaylistItem(card, VIDEO_ARCHIVE_EMPTY_SIDECARS, libraryId));
    const firstItem = items[0];
    if (!firstItem) return null;
    const firstSubtitleSources = await loadPlaylistItemSubtitleSources(firstItem);
    const playlistItems = firstSubtitleSources.length > 0
      ? items.map(item => (
        item.nodeId === firstItem.nodeId && item.libraryId === firstItem.libraryId
          ? { ...item, subtitleSources: firstSubtitleSources }
          : item
      ))
      : items;
    const firstItemWithSubtitles = playlistItems[0] ?? firstItem;

    return {
      playlist: {
        id: `video-collection:${libraryId}:${collectionCard.id}`,
        title: collectionCard.title,
        items: playlistItems,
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
  }, [libraryId, loadPlaylistItemSubtitleSources]);

  const handleOpenCard = useCallback(async (card: VideoArchiveCard) => {
    setInlinePreviewCardId(null);
    if (!libraryId) {
      Toast.error(translate('files.properties.libraryInvalid'));
      return;
    }
    if (card.cardKind === 'collection') {
      try {
        const collection = await buildCollectionPlaylist(card);
        if (!collection) {
          Toast.warning(translate('archive.video.collectionEmpty'));
          return;
        }
        const nextUrl = await getFileLink(
          collection.firstItem.nodeId,
          collection.firstItem.libraryId,
          LINK_EXPIRY_MINUTES,
        );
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
            videoSubtitleSources: collection.firstItem.subtitleSources,
            videoPlaylist: collection.playlist,
            videoAutoPlay: true,
          },
        );
      } catch (error) {
        runtimeLogger.error('打开视频合集失败:', error);
        Toast.error(localizeApiError(error, translate, translate('archive.video.collectionOpenFailed')));
      }
      return;
    }
    try {
      const nextUrl = await getFileLink(card.mediaNodeId || card.id, libraryId, LINK_EXPIRY_MINUTES);
      if (!nextUrl) {
        Toast.error(translate('archive.video.linkMissing'));
        return;
      }
      const videoSubtitleSources = await loadCardSubtitleSources(card);
      setFileUrl(
        nextUrl,
        card.title,
        'video',
        card.mediaNodeId || card.id,
        {
          tabTypeLabel: 'VIDEO',
          returnTarget: {
            fileUrl,
            fileName: fileName ?? null,
            fileType: 'video_archive',
            nodeId: folderNodeId,
            tabTypeLabel: 'VIDEO-ARCHIVE',
          },
          videoSubtitleSources,
        },
      );
    } catch (error) {
      runtimeLogger.error('打开视频归档卡片失败:', error);
      Toast.error(localizeApiError(error, translate, translate('archive.video.openFailed')));
    }
  }, [
    fileName,
    fileUrl,
    folderNodeId,
    buildCollectionPlaylist,
    libraryId,
    loadCardSubtitleSources,
    setFileUrl,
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
      setHasLoadedList(false);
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

    setHasLoadedList(false);
    setCards([]);
    setTotal(0);
    setNextOffset(0);
    setHasMore(false);
    setError(null);
    void loadPage(0, false);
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
  }, [loadMore, viewportRef]);

  useEffect(() => {
    if (!active || !hasLoadedList || pendingSessionRestoreRef.current) return;
    flushSessionSnapshot();
  }, [active, flushSessionSnapshot, hasLoadedList, selectedCardId, viewMode]);

  return (
    <VideoArchiveViewerWrapper style={wrapperStyle} data-view-mode={viewMode} data-cover-orientation="landscape">
      <div className="table-surface" ref={setViewport} aria-busy={listLoading}>
        {listLoading ? (
          <div className="state-wrap" />
        ) : error ? (
          <div className="state-wrap state-error">{t(error)}</div>
        ) : cards.length === 0 ? (
          <div className="state-wrap">{t('archive.state.emptyVideo')}</div>
        ) : (
          <>
            <div className="cards-grid">
              {cards.map(card => {
                const isCollection = card.cardKind === 'collection';
                const labels = badgesByNode.get(card.id);
                const previewTiles = isCollection ? collectionPreviews.get(card.id) : undefined;
                const observedDuration = isCollection
                  ? undefined
                  : readLibraryVideoDuration(accountScope, libraryId, card.mediaNodeId);
                const durationSeconds = observedDuration ?? card.durationSeconds;
                const summaryText = isCollection ? t('archive.card.collection') : formatVideoDuration(durationSeconds);
                const showDetails = isDetailed && !isCollection;
                const observedResume = showDetails ? readLibraryVideoResumeObservation(accountScope, libraryId, card.mediaNodeId) : undefined;
                const pageProgressTime = showDetails ? Date.parse(card.playbackProgressUpdatedAt ?? '') : Number.NaN;
                const resumePosition = observedResume && (Number.isNaN(pageProgressTime) || observedResume.updatedAt >= pageProgressTime)
                  ? observedResume.positionSeconds ?? undefined
                  : showDetails ? card.resumePositionSeconds : undefined;
                const resumeText = durationSeconds !== undefined && resumePosition !== undefined && resumePosition >= durationSeconds
                  ? null
                  : formatVideoDuration(resumePosition);
                const hasWatchHistory = observedResume !== undefined || Number.isFinite(pageProgressTime);
                const watchStatus = resumeText ? t('archive.video.resume', { position: resumeText }) : t(hasWatchHistory ? 'archive.video.noResume' : 'archive.video.unwatched');
                const summaryId = `${tabId}-video-summary-${card.id}`;
                const summary = summaryText && (
                  <span id={summaryId} className="card-summary" title={isCollection ? undefined : t('archive.video.duration')}>
                    {summaryText}
                  </span>
                );
                const cover = isIconMode && isCollection ? (
                  <CollectionDiscCover
                    coverNodeId={card.coverNodeId}
                    coverUrl={card.coverUrl}
                    tiles={previewTiles}
                    onError={tile => removePreviewTile(card.id, tile)}
                    onVideoMetadata={seekVideoPreviewFrame}
                  />
                ) : (
                  <div className="card-cover">
                    {card.coverUrl ? (
                      <img src={card.coverUrl} alt="" loading={isIconMode ? "lazy" : undefined} draggable={false} />
                    ) : previewTiles?.length ? (
                      <CollectionPreviewCover
                        tiles={previewTiles}
                        onError={tile => removePreviewTile(card.id, tile)}
                        onVideoMetadata={seekVideoPreviewFrame}
                      />
                    ) : card.videoPreviewUrl ? (
                      <video
                        src={card.videoPreviewUrl}
                        preload="metadata"
                        muted
                        playsInline
                        aria-hidden="true"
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
                    {isDetailed && summary}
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
                    data-collection-preview-id={collectionPreviewIds.has(card.id) ? card.id : undefined}
                    role={canSelectCard ? 'button' : undefined}
                    tabIndex={canSelectCard ? 0 : undefined}
                    aria-label={canSelectCard ? card.title : undefined}
                    aria-pressed={canSelectCard ? selectedCardId === card.id : undefined}
                    aria-describedby={isList && summaryText ? summaryId : undefined}
                    aria-description={isIconMode && summaryText ? summaryText : undefined}
                    title={isIconMode ? [card.title, summaryText].filter(Boolean).join(' · ') : undefined}
                    onClick={canSelectCard ? () => setSelectedCardId(card.id) : undefined}
                    onPointerEnter={() => prefetchFileLabels(card.id)}
                    onFocus={() => prefetchFileLabels(card.id)}
                    onContextMenu={(e) => openCardContextMenu(e, card)}
                    onDoubleClick={() => {
                      void handleOpenCard(card);
                    }}
                    onKeyDown={canSelectCard ? (event) => {
                      if (event.target !== event.currentTarget || (event.key !== 'Enter' && event.key !== ' ')) return;
                      event.preventDefault();
                      if (event.repeat) return;
                      setSelectedCardId(card.id);
                      void handleOpenCard(card);
                    } : undefined}
                  >
                    {isIconMode ? (
                      <>
                        <div className="archive-icon-preview">{cover}</div>
                        <FileGridCaption title={card.title} tags={labels} />
                      </>
                    ) : (
                      <>
                        {cover}
                        <div className="card-meta">
                          <div className="card-title-line">
                            <p className="card-title" title={card.title}>{card.title}</p>
                            {isList && <FileLabelDots tags={labels} />}
                          </div>
                          {showDetails && (
                            <p className="card-watch-status" data-resumable={Boolean(resumeText)} title={watchStatus}>
                              {watchStatus}
                            </p>
                          )}
                          {isList && summary}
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
          setRenameDialogVisible(false);
          setRenameTargetCard(null);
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

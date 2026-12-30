import { activityMenuItems } from '@/features/personal-activity';
import { activityScope } from '@/features/personal-activity/services/activity.api';
import { useVisibleActivity } from '@/features/personal-activity/use-visible-activity';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Input, Modal, Spin, Toast } from '@douyinfe/semi-ui';
import { fetchArchiveCardsPage } from '@/features/file-explorer/services/file.api';
import { clamp, openArchiveProgress, type ArchiveReaderProgress } from '../../session/archive-progress';
import { softDeleteNodeSubtree } from '@/features/file-explorer/services/node-deletion';
import { runtimeLogger } from '@/utils/runtimeLogger';
import { ComicArchiveViewerWrapper } from './style';
import { API_CONFIG } from '@/config/api';
import { useArchiveCardGrid } from '@/features/archive-viewer/hooks/useArchiveCardGrid';
import { useViewerLayoutWindow } from '@/contexts/viewer-input.context';
import ViewerResetButton from '@/components/ui/viewer-reset-button';
import { useArchiveCoverThumbnails } from '../../hooks/useArchiveCoverThumbnails';
import { useViewportCollectionPreviews } from '../../hooks/useViewportCollectionPreviews';
import { queryFolderArtworkCoverIds } from '@/features/file-labels/services/file-label-results.api';
import ArchiveViewModeSwitch from '../ArchiveViewModeSwitch';
import { formatArchiveActivity } from '../format-archive-activity';
import { ArchiveActivity, ArchiveListHeader } from '../ArchiveActivity';
import { FileGridCaption } from '@/features/file-labels/components/FileGridCaption';
import { getFileLabelFolderArtwork } from '@/features/file-labels/components/FileLabelFolderArtwork';
import { CardFileLabelDots, FileLabelDots } from '@/features/file-labels/components/FileLabelDots';
import { useViewerFileLabelBadges } from '@/features/file-labels/hooks/useViewerFileLabelBadges';
import { useFileLabelMenuItems, usePrefetchFileLabelMenu } from '@/features/file-labels/hooks/useFileLabelMenuItems';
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
import type { FileViewerReturnTarget } from '@/contexts/file-viewer.context';
import { buildFileViewerReturnTarget } from '@/contexts/file-viewer-return-target';
import { comicCardDetails, mapComicArchiveCards } from './comic-archive-card-mapper';
import { resolveComicChapter, resumableChapter } from './comic-chapter';
import { uniqueOpenComicChapter } from './open-comic-tab';
import type { ComicArchiveCard } from './comic-archive-types';
import { useComicArchiveNavigation } from './useComicArchiveNavigation';
import { useFileViewer } from '@/hooks/useFileViewer';
import {
  acknowledgeLatestPendingValue,
  useViewerSession,
  type ViewerSessionAdapter,
} from '@/features/file-viewer/session';
import {
  ARCHIVE_CARD_SESSION_ESTIMATED_BYTES,
  ARCHIVE_CARD_SESSION_SCHEMA_VERSION,
  parseArchiveCardSessionSnapshot,
  resolveArchiveCardRestoreScrollTop,
  type ArchiveCardSessionSnapshot,
} from '@/features/archive-viewer/session/archive-card-session';
interface ComicArchiveViewerProps {
  accountScope: string | null;
  contentRevision: string | null;
  folderNodeId: number | null;
  fileUrl: string;
  fileName?: string | null;
  active?: boolean;
  libraryId: number | null;
  reloadToken?: number;
  returnTarget?: FileViewerReturnTarget | null;
  tabId: string;
}

const PAGE_SIZE = 24;
const REMOTE_PROGRESS_SYNC_INTERVAL_MS = 200;
const SCROLL_PROGRESS_PERSIST_DEBOUNCE_MS = 160;

const ComicArchiveViewer: React.FC<ComicArchiveViewerProps> = ({
  accountScope,
  contentRevision,
  folderNodeId,
  fileUrl,
  fileName,
  active = true,
  libraryId,
  reloadToken = 0,
  returnTarget = null,
  tabId,
}) => {
  const { locale, t, translate } = useLiveI18n();
  const layoutWindow = useViewerLayoutWindow();
  const confirmTrash = useArchiveTrashConfirmation(t, JSON.stringify([accountScope, libraryId, folderNodeId, reloadToken]));
  const { activateTab, closeTabByNodeId, setFileUrl, tabs } = useFileViewer();
  const openTabs = useRef(tabs);
  openTabs.current = tabs;
  const { viewportRef, wrapperStyle, viewMode, viewModeRef, changeViewMode, restoreViewMode, zoomScale, resetZoom } = useArchiveCardGrid({
    baseCardWidth: 224,
    gridGap: 12,
    zoom: { active, accountScope, libraryId, folderNodeId, viewerKind: 'comic_archive' },
  });
  const { containerRef, badgesByNode } = useViewerFileLabelBadges(libraryId, active);
  const setViewport = useCallback((element: HTMLElement | null) => {
    viewportRef.current = element;
    containerRef(element);
  }, [containerRef, viewportRef]);
  const isCompact = viewMode === 'compact';
  const canSelectCards = viewMode !== 'grid';
  const title = fileName || t('viewer.kind.comicArchive');
  const currentArchiveReturnTarget = useMemo<FileViewerReturnTarget | null>(() => {
    if (!folderNodeId || !libraryId || !Number.isFinite(folderNodeId)) {
      return null;
    }
    return buildFileViewerReturnTarget({
      fileUrl,
      fileName: fileName ?? null,
      fileType: 'comic_archive',
      nodeId: folderNodeId,
      tabTypeLabel: 'COMIC-ARC',
      returnTarget: returnTarget ?? null,
    });
  }, [fileName, fileUrl, folderNodeId, libraryId, returnTarget]);
  const openDirectly = useComicArchiveNavigation({
    libraryId,
    currentArchiveReturnTarget,
  });
  const { showNodeProperties } = useNodePropertiesOverlay({ libraryId });
  const fileLabelMenuItems = useFileLabelMenuItems();
  const prefetchFileLabels = usePrefetchFileLabelMenu(libraryId);
  const { openMenu, closeMenu, fallback } = useViewerContextMenu(active, folderNodeId, libraryId, reloadToken);
  const download = useLibraryDownload(active, libraryId, folderNodeId, reloadToken);

  const [listLoading, setListLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<MessageKey | null>(null);
  const [cards, setCards] = useState<ComicArchiveCard[]>([]);
  const cardScopeKey = JSON.stringify([API_CONFIG.BASE_URL, accountScope, libraryId, folderNodeId, reloadToken]);
  const loadedCardsScope = useRef<string | null>(null);
  const cardsReady = active && !listLoading && !error && loadedCardsScope.current === cardScopeKey;
  const summaries = useVisibleActivity(viewportRef, libraryId, cardsReady, cards);
  const legacyCollectionIds = useMemo(() => new Set(cards
    .filter(card => card.cardKind === 'collection' && card.previewCoverNodeIds === undefined)
    .map(card => card.id)), [cards]);
  const loadCollectionCoverIds = useCallback(async (id: number) => (
    libraryId ? queryFolderArtworkCoverIds(libraryId, id) : []
  ), [libraryId]);
  const { previews: collectionCovers } = useViewportCollectionPreviews(
    viewportRef, legacyCollectionIds, cardsReady && isCompact, JSON.stringify([cardScopeKey, contentRevision]), loadCollectionCoverIds,
  );
  const orderedCovers = useMemo(() => {
    const result = new Map<number, number[]>();
    for (const card of cards) {
      const ids = card.previewCoverNodeIds ?? (isCompact ? collectionCovers.get(card.id) : undefined);
      if (ids?.length) result.set(card.id, [...new Set(card.coverNodeId ? [card.coverNodeId, ...ids] : ids)].slice(0, 3));
    }
    return result;
  }, [cards, collectionCovers, isCompact]);
  const { getCover, thumbnailLoadFailed, coverUnavailable } = useArchiveCoverThumbnails({
    viewportRef,
    libraryId,
    accountScope,
    folderNodeId,
    reloadToken,
    active: cardsReady,
    cards,
    orderedCovers,
  });
  const [, setTotal] = useState(0);
  const [nextOffset, setNextOffset] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [restoreTick, setRestoreTick] = useState(0);
  const [selectedCardId, setSelectedCardId] = useState<number | null>(null);
  const {
    renameDialogVisible, renameSubmitting, renameInput, setRenameInput,
    openRenameDialog, closeRenameDialog, handleRenameSubmit,
  } = useArchiveCardRename(libraryId, setCards, t, translate, '漫画归档卡片重命名失败:');

  useEffect(() => {
    if (active) return;
    closeRenameDialog();
  }, [active, closeRenameDialog]);

  const cardRefs = useRef<Map<number, HTMLElement>>(new Map());
  const cardsRef = useRef(cards);
  const selectedCardIdRef = useRef(selectedCardId);
  const sentinelRef = useRef<HTMLDivElement | null>(null);
  const requestIdRef = useRef(0);
  const resumeRequest = useRef(0);
  useEffect(() => () => { resumeRequest.current++; }, [active, cardScopeKey]);
  const pendingRestoreRef = useRef<ArchiveReaderProgress | null>(null);
  const pendingSessionResourceNodeIdRef = useRef<number | null>(null);
  const activeRef = useRef(active);
  const restoreTriggeredLoadMoreRef = useRef(false);
  const scrollPersistRafRef = useRef<number>(0);
  const scrollPersistTimerRef = useRef<number>(0);
  const remoteSyncTimerRef = useRef<number>(0);
  const remoteSyncInflightRef = useRef(false);
  const pendingRemoteProgressRef = useRef<ArchiveReaderProgress | null>(null);
  const suppressNextScrollPersistRef = useRef(false);
  const remoteArchiveRef = useRef<ReturnType<typeof openArchiveProgress> | null>(null);
  const lastRemoteSyncSignatureRef = useRef('');
  activeRef.current = active;
  cardsRef.current = cards;
  selectedCardIdRef.current = selectedCardId;

  const handleDeleteCard = useCallback((card: ComicArchiveCard) => {
    if (!libraryId) {
      Toast.error(t('files.properties.libraryInvalid'));
      return;
    }
    confirmTrash({ name: card.title, emptyName: 'archive.delete.unnamedFolder' }, async () => {
      try {
        const result = await softDeleteNodeSubtree({
          accountScope,
          ancestorId: card.id,
          libraryId,
        });
        result.deletedNodeIds.forEach(closeTabByNodeId);
        setCards(prev => prev.filter(item => item.id !== card.id));
        setSelectedCardId(prev => (prev === card.id ? null : prev));
        setTotal(prev => Math.max(prev - 1, 0));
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
        runtimeLogger.error('删除漫画归档卡片失败:', error);
        Toast.error(localizeApiError(error, translate, translate('archive.delete.failed')));
      }
    });
  }, [accountScope, closeTabByNodeId, confirmTrash, libraryId, t, translate]);

  const handleOpenCard = useCallback(async (card: ComicArchiveCard, intent: 'open' | 'browse' | 'resume' = 'open') => {
    const request = ++resumeRequest.current;
    const scope = activityScope(libraryId);
    const current = () => request === resumeRequest.current && activeRef.current
      && loadedCardsScope.current === cardScopeKey && scope === activityScope(libraryId);
    if (!libraryId || !current()) return;
    if (intent === 'open' && card.cardKind === 'collection') {
      const chapter = uniqueOpenComicChapter(openTabs.current, libraryId, card.id);
      if (chapter) {
        activateTab(chapter.id);
        return;
      }
    }
    const summary = summaries.get(card.id);
    if (card.cardKind !== 'collection' || intent === 'browse' || (intent === 'open' && !scope)) {
      openDirectly(card);
      return;
    }
    const destination = await resolveComicChapter(libraryId, card.id, card.title, current, currentArchiveReturnTarget,
      intent === 'resume' ? summary : undefined).catch(() => undefined);
    if (!current()) return;
    if (destination) {
      const chapter = openTabs.current?.find(tab => tab.libraryId === libraryId && tab.fileType === 'comic'
        && tab.nodeId === destination[3]);
      if (chapter) activateTab(chapter.id);
      else setFileUrl(...destination);
    } else if (intent === 'resume') Toast.error(translate('activity-cards.chapterUnavailable'));
    else openDirectly(card);
  }, [activateTab, cardScopeKey, currentArchiveReturnTarget, libraryId, openDirectly, setFileUrl, summaries, translate]);

  const openCardContextMenu = useCallback((event: React.MouseEvent, card: ComicArchiveCard) => {
    if (!libraryId) return;
    if (viewModeRef.current !== 'grid') setSelectedCardId(card.id);
    const summary = summaries.get(card.id);
    resumeRequest.current++;
    openMenu(event, buildViewerNodeMenu(t, {
      primary: card.cardKind === 'collection' ? [
        ...(resumableChapter(summary) ? [{
          key: 'resume-chapter', actionIcon: 'open' as const, label: t('activity-cards.resumeChapter'),
          onClick: () => handleOpenCard(card, 'resume'),
        }] : []),
        { key: 'browse-chapters', actionIcon: 'open', label: t('activity-cards.browseChapters'),
          onClick: () => handleOpenCard(card, 'browse') },
      ] : undefined,
      rename: () => openRenameDialog(card),
      properties: { key: 'props', onClick: async () => { await showNodeProperties({ id: card.id, label: card.title }); } },
      locate: { key: 'locate-in-tree', onClick: () => locateNodeInDirectoryTree({ libraryId, nodeId: card.id }) },
      download: card.cardKind === 'media' ? () => download({ id: card.id, type: 'dir' }) : undefined,
      labels: fileLabelMenuItems(libraryId, card.id, card.title),
      activity: activityMenuItems(libraryId, card.id, summary, t, card.cardKind === 'collection' ? 'comicCollection' : undefined),
      delete: () => handleDeleteCard(card),
    }));
  }, [handleOpenCard, download, fileLabelMenuItems, summaries, handleDeleteCard, libraryId, openMenu, openRenameDialog, showNodeProperties, t, viewModeRef]);

  const captureAnchorFromViewport = useCallback((): {
    anchorCardId: number | null;
    anchorOffsetRatio: number;
  } => {
    const viewport = viewportRef.current;
    if (!viewport) {
      return { anchorCardId: null, anchorOffsetRatio: 0 };
    }

    const viewportTop = viewport.getBoundingClientRect().top;
    for (const card of cardsRef.current) {
      const el = cardRefs.current.get(card.id);
      if (!el) continue;
      const rect = el.getBoundingClientRect();
      if (rect.bottom <= viewportTop + 1) continue;
      const ratio = rect.height > 0 ? clamp((viewportTop - rect.top) / rect.height, 0, 1) : 0;
      return {
        anchorCardId: card.id,
        anchorOffsetRatio: ratio,
      };
    }

    if (cardsRef.current.length > 0) {
      return {
        anchorCardId: cardsRef.current[0].id,
        anchorOffsetRatio: 0,
      };
    }
    return { anchorCardId: null, anchorOffsetRatio: 0 };
  }, [viewportRef]);

  const flushRemoteProgress = useCallback(async (force = false) => {
    if (!folderNodeId || !libraryId) {
      pendingRemoteProgressRef.current = null;
      return;
    }
    if (!active && !force) {
      return;
    }
    if (remoteSyncInflightRef.current) {
      return;
    }

    const pending = pendingRemoteProgressRef.current;
    if (!pending) return;
    const requestId = requestIdRef.current;
    const signature = JSON.stringify([pending.anchorCardId, pending.anchorOffsetRatio, pending.scrollTop, pending.scrollRatio]);
    if (signature === lastRemoteSyncSignatureRef.current) {
      acknowledgeLatestPendingValue(pendingRemoteProgressRef, pending);
      return;
    }

    let shouldFlushLatest = false;
    remoteSyncInflightRef.current = true;
    try {
      if (!await remoteArchiveRef.current?.save(pending) || requestId !== requestIdRef.current) return;
      lastRemoteSyncSignatureRef.current = signature;
      shouldFlushLatest = acknowledgeLatestPendingValue(pendingRemoteProgressRef, pending);
    } catch (syncError) {
      runtimeLogger.warn('同步漫画归档阅读位置失败:', syncError);
    } finally {
      if (requestId === requestIdRef.current) {
        remoteSyncInflightRef.current = false;
        if (shouldFlushLatest && pendingRemoteProgressRef.current && (active || force)) {
          if (remoteSyncTimerRef.current) {
            window.clearTimeout(remoteSyncTimerRef.current);
          }
          remoteSyncTimerRef.current = window.setTimeout(() => {
            remoteSyncTimerRef.current = 0;
            void flushRemoteProgress(force);
          }, force ? 0 : REMOTE_PROGRESS_SYNC_INTERVAL_MS);
        }
      }
    }
  }, [active, folderNodeId, libraryId]);

  const queueRemoteProgress = useCallback((progress: ArchiveReaderProgress, force = false) => {
    pendingRemoteProgressRef.current = progress;
    if (!active && !force) {
      return;
    }
    if (remoteSyncTimerRef.current) {
      window.clearTimeout(remoteSyncTimerRef.current);
    }
    remoteSyncTimerRef.current = window.setTimeout(() => {
      remoteSyncTimerRef.current = 0;
      void flushRemoteProgress(force);
    }, force ? 0 : REMOTE_PROGRESS_SYNC_INTERVAL_MS);
  }, [active, flushRemoteProgress]);

  const captureViewportProgress = useCallback((): ArchiveReaderProgress | null => {
    const viewport = viewportRef.current;
    if (!viewport || cardsRef.current.length === 0) return null;
    const maxScrollable = Math.max(viewport.scrollHeight - viewport.clientHeight, 0);
    const scrollTop = Math.max(viewport.scrollTop, 0);
    const scrollRatio = maxScrollable > 0 ? clamp(scrollTop / maxScrollable, 0, 1) : 0;
    const anchor = captureAnchorFromViewport();
    return {
      anchorCardId: anchor.anchorCardId,
      anchorOffsetRatio: anchor.anchorOffsetRatio,
      scrollTop,
      scrollRatio,
      updatedAt: new Date().toISOString(),
    };
  }, [captureAnchorFromViewport, viewportRef]);

  const captureSessionSnapshot = useCallback((): ArchiveCardSessionSnapshot | null => {
    const pending = pendingRestoreRef.current;
    if (pending) {
      return {
        anchorCardId: pending.anchorCardId,
        anchorOffsetRatio: pending.anchorOffsetRatio,
        scrollRatio: pending.scrollRatio,
        scrollTop: pending.scrollTop,
        selectedCardId: selectedCardIdRef.current,
        viewMode: viewModeRef.current,
      };
    }
    const progress = captureViewportProgress();
    if (!progress) return null;
    return {
      anchorCardId: progress.anchorCardId,
      anchorOffsetRatio: progress.anchorOffsetRatio,
      scrollRatio: progress.scrollRatio,
      scrollTop: progress.scrollTop,
      selectedCardId: selectedCardIdRef.current,
      viewMode: viewModeRef.current,
    };
  }, [captureViewportProgress, viewModeRef]);

  const restoreSessionSnapshot = useCallback((payload: ArchiveCardSessionSnapshot) => {
    const snapshot = parseArchiveCardSessionSnapshot(payload);
    if (!snapshot) return;
    restoreViewMode(snapshot.viewMode);
    setSelectedCardId(snapshot.selectedCardId);
    pendingRestoreRef.current = {
      anchorCardId: snapshot.anchorCardId,
      anchorOffsetRatio: snapshot.anchorOffsetRatio,
      scrollRatio: snapshot.scrollRatio ?? 0,
      scrollTop: snapshot.scrollTop,
      updatedAt: '',
    };
    pendingSessionResourceNodeIdRef.current = folderNodeId;
    setRestoreTick(prev => prev + 1);
  }, [folderNodeId, restoreViewMode]);

  const sessionAdapter = useMemo<ViewerSessionAdapter<ArchiveCardSessionSnapshot>>(() => ({
    capture: captureSessionSnapshot,
    restore: restoreSessionSnapshot,
    suspend: () => undefined,
    resume: () => undefined,
    estimateSnapshotBytes: () => ARCHIVE_CARD_SESSION_ESTIMATED_BYTES,
    getPinReasons: () => (activeRef.current ? ['active'] : []),
  }), [captureSessionSnapshot, restoreSessionSnapshot]);

  const {
    capture: flushSessionSnapshot,
    waitForInitialRestore,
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
    viewerKind: 'comic_archive',
  });

  const persistCurrentViewportProgress = useCallback((forceRemoteSync = false) => {
    if (pendingRestoreRef.current) return;
    const progress = captureViewportProgress();
    if (!progress) return;
    flushSessionSnapshot();
    queueRemoteProgress(progress, forceRemoteSync);
  }, [captureViewportProgress, flushSessionSnapshot, queueRemoteProgress]);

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
        builtInType: 'COMIC',
        offset,
        limit: PAGE_SIZE,
      });
      if (requestId !== requestIdRef.current) return;

      const nextCards = mapComicArchiveCards(page.items);
      loadedCardsScope.current = cardScopeKey;

      setCards((prev) => {
        const merged = append ? [...prev, ...nextCards] : nextCards;
        const byId = new Map(merged.map(card => [card.id, card]));
        return Array.from(byId.values()).sort((a, b) => {
          if (a.sortOrder !== b.sortOrder) return a.sortOrder - b.sortOrder;
          return a.id - b.id;
        });
      });
      setTotal(page.total);
      setNextOffset(page.offset + page.items.length);
      setHasMore(page.hasMore);
    } catch (loadError) {
      runtimeLogger.error('加载漫画归档分页失败:', loadError);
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
  }, [cardScopeKey, folderNodeId, libraryId]);

  const loadMore = useCallback(() => {
    if (listLoading || loadingMore || !hasMore) return;
    void loadPage(nextOffset, true);
  }, [hasMore, listLoading, loadingMore, loadPage, nextOffset]);

  useEffect(() => {
    requestIdRef.current += 1;
    const requestId = requestIdRef.current;
    loadedCardsScope.current = null;
    restoreTriggeredLoadMoreRef.current = false;
    const hasWarmSessionRestore = pendingSessionResourceNodeIdRef.current === folderNodeId;
    if (!hasWarmSessionRestore) {
      pendingRestoreRef.current = null;
      pendingSessionResourceNodeIdRef.current = null;
      setSelectedCardId(null);
    }
    cardRefs.current.clear();
    pendingRemoteProgressRef.current = null;
    remoteSyncInflightRef.current = false;
    lastRemoteSyncSignatureRef.current = '';
    remoteArchiveRef.current = null;
    if (remoteSyncTimerRef.current) {
      window.clearTimeout(remoteSyncTimerRef.current);
      remoteSyncTimerRef.current = 0;
    }

    if (!folderNodeId || !Number.isFinite(folderNodeId) || !libraryId) {
      setCards([]);
      setError('archive.state.invalid');
      setListLoading(false);
      setLoadingMore(false);
      setTotal(0);
      setNextOffset(0);
      setHasMore(false);
      return;
    }

    setCards([]);
    setTotal(0);
    setNextOffset(0);
    setHasMore(false);
    setError(null);
    void loadPage(0, false);

    void (async () => {
      try {
        const archive = openArchiveProgress('COMIC', libraryId, folderNodeId, accountScope, () => requestId === requestIdRef.current);
        remoteArchiveRef.current = archive;
        const remoteProgress = await archive.restore();
        if (requestId !== requestIdRef.current) return;
        const initialRestoreSource = await waitForInitialRestore();
        if (requestId !== requestIdRef.current) return;
        if (!remoteProgress) return;
        if (
          initialRestoreSource === 'none'
          && !hasWarmSessionRestore
          && !pendingRestoreRef.current
        ) {
          pendingRestoreRef.current = remoteProgress;
          setRestoreTick((prev) => prev + 1);
        }
      } catch (detailError) {
        runtimeLogger.warn('读取漫画归档阅读位置失败:', detailError);
      }
    })();
  }, [accountScope, folderNodeId, libraryId, loadPage, waitForInitialRestore]);

  useEffect(() => {
    if (!active) return;
    const viewport = viewportRef.current;
    const pending = pendingRestoreRef.current;
    if (!viewport || !pending) return;

    const finalizeRestore = () => {
      pendingRestoreRef.current = null;
      window.requestAnimationFrame(() => {
        persistCurrentViewportProgress(false);
      });
    };

    if (pending.anchorCardId) {
      const targetCard = cardRefs.current.get(pending.anchorCardId);
      if (!targetCard) {
        if (hasMore && !listLoading && !loadingMore && !restoreTriggeredLoadMoreRef.current) {
          restoreTriggeredLoadMoreRef.current = true;
          void loadPage(nextOffset, true).finally(() => {
            restoreTriggeredLoadMoreRef.current = false;
          });
        }
        if ((listLoading || loadingMore) && cards.length === 0) {
          return;
        }
        if (!hasMore && !listLoading && !loadingMore) {
          const maxScrollable = Math.max(viewport.scrollHeight - viewport.clientHeight, 0);
          const sessionSnapshot: ArchiveCardSessionSnapshot = {
            anchorCardId: pending.anchorCardId,
            anchorOffsetRatio: pending.anchorOffsetRatio,
            scrollRatio: pending.scrollRatio,
            scrollTop: pending.scrollTop,
            selectedCardId: null,
          };
          suppressNextScrollPersistRef.current = true;
          viewport.scrollTop = resolveArchiveCardRestoreScrollTop({
            anchorHeight: null,
            anchorOffsetTop: null,
            maxScrollable,
            snapshot: sessionSnapshot,
          });
          finalizeRestore();
          return;
        }
        return;
      }

      const cardTop = targetCard.offsetTop;
      const cardHeight = targetCard.offsetHeight || 0;
      const expectedTop = cardTop + cardHeight * clamp(pending.anchorOffsetRatio, 0, 1);
      suppressNextScrollPersistRef.current = true;
      viewport.scrollTop = Math.max(Math.floor(expectedTop), 0);
      finalizeRestore();
      return;
    }

    const maxScrollable = Math.max(viewport.scrollHeight - viewport.clientHeight, 0);
    suppressNextScrollPersistRef.current = true;
    viewport.scrollTop = resolveArchiveCardRestoreScrollTop({
      anchorHeight: null,
      anchorOffsetTop: null,
      maxScrollable,
      snapshot: {
        anchorCardId: null,
        anchorOffsetRatio: pending.anchorOffsetRatio,
        scrollRatio: pending.scrollRatio,
        scrollTop: pending.scrollTop,
        selectedCardId: null,
      },
    });
    finalizeRestore();
  }, [
    active,
    cards,
    hasMore,
    listLoading,
    loadPage,
    loadingMore,
    nextOffset,
    persistCurrentViewportProgress,
    restoreTick,
    viewportRef,
  ]);

  useEffect(() => {
    const viewport = viewportRef.current;
    const sentinel = sentinelRef.current;
    if (!viewport || !sentinel) return;

    const observer = new layoutWindow.IntersectionObserver((entries) => {
      const entry = entries[0];
      if (!entry?.isIntersecting) return;
      loadMore();
    }, {
      root: viewport,
      threshold: 0.05,
      rootMargin: '240px',
    });
    observer.observe(sentinel);
    return () => {
      observer.disconnect();
    };
  }, [layoutWindow, loadMore, viewportRef]);

  useEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;

    const onScroll = () => {
      if (suppressNextScrollPersistRef.current) {
        suppressNextScrollPersistRef.current = false;
        return;
      }
      if (pendingRestoreRef.current) {
        pendingRestoreRef.current = null;
      }
      if (scrollPersistRafRef.current) {
        window.cancelAnimationFrame(scrollPersistRafRef.current);
        scrollPersistRafRef.current = 0;
      }
      if (scrollPersistTimerRef.current) {
        window.clearTimeout(scrollPersistTimerRef.current);
      }
      scrollPersistTimerRef.current = window.setTimeout(() => {
        scrollPersistTimerRef.current = 0;
        scrollPersistRafRef.current = window.requestAnimationFrame(() => {
          scrollPersistRafRef.current = 0;
          persistCurrentViewportProgress(false);
        });
      }, SCROLL_PROGRESS_PERSIST_DEBOUNCE_MS);
    };

    viewport.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      viewport.removeEventListener('scroll', onScroll);
      if (scrollPersistTimerRef.current) {
        window.clearTimeout(scrollPersistTimerRef.current);
        scrollPersistTimerRef.current = 0;
      }
      if (scrollPersistRafRef.current) {
        window.cancelAnimationFrame(scrollPersistRafRef.current);
        scrollPersistRafRef.current = 0;
      }
      persistCurrentViewportProgress(true);
    };
  }, [persistCurrentViewportProgress, viewportRef]);

  useEffect(() => {
    if (active || pendingRestoreRef.current) return;
    persistCurrentViewportProgress(true);
  }, [active, persistCurrentViewportProgress]);

  useEffect(() => {
    if (!active) return;
    if (cards.length === 0) return;
    if (pendingRestoreRef.current) return;
    persistCurrentViewportProgress(false);
  }, [active, cards.length, persistCurrentViewportProgress, viewMode]);

  useEffect(() => {
    if (active && selectedCardId !== null && !pendingRestoreRef.current) {
      flushSessionSnapshot();
    }
  }, [active, flushSessionSnapshot, selectedCardId]);

  useEffect(() => () => {
    if (remoteSyncTimerRef.current) {
      window.clearTimeout(remoteSyncTimerRef.current);
      remoteSyncTimerRef.current = 0;
    }
    void flushRemoteProgress(true);
  }, [flushRemoteProgress]);

  return (
    <>
      <ComicArchiveViewerWrapper style={wrapperStyle} data-view-mode={viewMode} data-cover-orientation="portrait">
        <section className="table-surface" data-scroll-under-tabs ref={setViewport} aria-busy={listLoading}>
          {listLoading ? (
            <div className="state-wrap" />
          ) : error ? (
            <div className="state-wrap state-error">{t(error)}</div>
          ) : cards.length === 0 ? (
            <div className="state-wrap">{t('archive.state.emptyComic')}</div>
          ) : (
            <>
              {viewMode === 'list' && <ArchiveListHeader tail={t('activity-cards.pagesOrChapters')} />}
              <div className="cards-grid">
                {cards.map(card => {
                  const sampled = orderedCovers.get(card.id);
                  const coverId = sampled ? sampled.find(id => !coverUnavailable(id)) : card.coverNodeId;
                  const cover = getCover(coverId);
                  const labels = badgesByNode.get(card.id);
                  const summary = summaries.get(card.id);
                  const activity = formatArchiveActivity(summary, 'comic', t, locale, viewMode);
                  const { type, facts } = comicCardDetails(card, t);
                  const collection = card.cardKind === 'collection';
                  const details = <ArchiveActivity activity={activity} kind="comic" facts={facts}
                    detail={type && <span className={collection ? 'card-tag-pill collection' : 'card-tag-pill'}>{type}</span>} />;
                  return <article
                    key={card.id}
                    className={`archive-card${selectedCardId === card.id ? ' is-selected' : ''}`}
                    data-collection-preview-id={isCompact && legacyCollectionIds.has(card.id) ? card.id : undefined}
                    data-artwork-node-id={sampled ? card.id : undefined}
                    data-cover-node-id={sampled ? undefined : card.coverNodeId ?? undefined}
                    data-file-label-node-id={card.id}
                    role="button"
                    tabIndex={0}
                    aria-label={collection ? t('archive.card.collectionName', { name: card.title }) : card.title}
                    aria-description={[card.chapterIndex && type, activity.primary, facts, activity.secondary].filter(Boolean).join(' · ') || undefined}
                    aria-pressed={canSelectCards ? selectedCardId === card.id : undefined}
                    ref={(el) => {
                      if (el) {
                        cardRefs.current.set(card.id, el);
                      } else {
                        cardRefs.current.delete(card.id);
                      }
                    }}
                    onClick={canSelectCards ? () => { resumeRequest.current++; setSelectedCardId(card.id); } : undefined}
                    onDoubleClick={() => { void handleOpenCard(card); }}
                    onKeyDown={(event) => {
                      if (event.target !== event.currentTarget || (event.key !== 'Enter' && event.key !== ' ')) return;
                      event.preventDefault();
                      if (event.repeat) return;
                      if (canSelectCards) setSelectedCardId(card.id);
                      void handleOpenCard(card);
                    }}
                    onPointerEnter={() => prefetchFileLabels(card.id)}
                    onFocus={() => prefetchFileLabels(card.id)}
                    onContextMenu={(e) => openCardContextMenu(e, card)}
                  >
                    {isCompact ? (
                      <>
                        <div className="archive-icon-preview">
                          {getFileLabelFolderArtwork(
                            'COMIC', card.cardKind === 'collection' ? 1 : 0,
                            cover?.url,
                            url => thumbnailLoadFailed(coverId, url),
                          )}
                        </div>
                        <FileGridCaption title={card.title} tags={labels} />
                        {details}
                      </>
                    ) : (
                      <>
                        <div className="card-cover">
                          {cover ? (
                            <img
                              className="card-bg-image"
                              src={cover.url}
                              alt=""
                              draggable={false}
                              loading="lazy"
                              decoding="async"
                              onError={() => thumbnailLoadFailed(coverId, cover.url)}
                            />
                          ) : (
                            <div className="card-bg-empty" aria-hidden>
                              {canSelectCards && <OutlineIcon name="book" />}
                            </div>
                          )}
                        </div>
                        <div className="card-meta">
                          <div className="card-title-row">
                            <div className="card-title" title={card.title}>{card.title}</div>
                            {viewMode === 'list' && <FileLabelDots tags={labels} />}
                          </div>
                          {details}
                        </div>
                        {viewMode !== 'list' && <CardFileLabelDots tags={labels} />}
                      </>
                    )}
                  </article>;
                })}
              </div>
              {loadingMore && (
                <div className="state-wrap">
                  <Spin size="middle" tip={t('archive.state.loadingMore')} />
                </div>
              )}
              <div ref={sentinelRef} style={{ height: 1, width: '100%' }} />
            </>
          )}
        </section>

        <ArchiveViewModeSwitch active={active} label={t('viewer.kind.comicArchive')} title={title} mode={viewMode} onChange={changeViewMode} placement="right" />
        {cards.length > 0 && zoomScale !== 1 && <ViewerResetButton onClick={resetZoom} />}
      </ComicArchiveViewerWrapper>
      <ViewerContextMenu fallback={fallback} onClose={closeMenu} ariaLabel={t('archive.menu.actions')} />

      <Modal
        title={t('archive.rename.comic')}
        visible={renameDialogVisible}
        confirmLoading={renameSubmitting}
        okText={t('viewer.action.save')}
        cancelText={t('common.cancel')}
        okButtonProps={{ 'aria-label': t('viewer.action.save') }}
        cancelButtonProps={{ 'aria-label': t('common.cancel') }}
        centered
        width={420}
        onOk={handleRenameSubmit}
        onCancel={() => {
          if (renameSubmitting) return;
          closeRenameDialog();
          setRenameInput('');
        }}
      >
        <Input
          placeholder={t('archive.rename.placeholder')}
          aria-label={t('archive.rename.placeholder')}
          value={renameInput}
          onChange={setRenameInput}
          autoFocus
          onEnterPress={handleRenameSubmit}
          maxLength={255}
        />
      </Modal>
    </>
  );
};

export default ComicArchiveViewer;

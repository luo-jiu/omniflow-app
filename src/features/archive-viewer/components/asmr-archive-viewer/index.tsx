import { activityMenuItems } from '@/features/personal-activity';
import { useVisibleActivity } from '@/features/personal-activity/use-visible-activity';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Input, Modal, Spin, Toast } from '@douyinfe/semi-ui';
import { fetchArchiveCardsPage } from '@/features/file-explorer/services/file.api';
import { clamp, openArchiveProgress, type ArchiveReaderProgress } from '../../session/archive-progress';
import { softDeleteNodeSubtree } from '@/features/file-explorer/services/node-deletion';
import { runtimeLogger } from '@/utils/runtimeLogger';
import { AsmrArchiveViewerWrapper } from './style';
import { API_CONFIG } from '@/config/api';
import { useFileViewer } from '@/hooks/useFileViewer';
import {
  acknowledgeLatestPendingValue,
  useViewerSession,
  type ViewerSessionAdapter,
} from '@/features/file-viewer/session';
import { useArchiveCardGrid } from '@/features/archive-viewer/hooks/useArchiveCardGrid';
import { useViewerLayoutWindow } from '@/contexts/viewer-input.context';
import { useArchiveCoverThumbnails } from '../../hooks/useArchiveCoverThumbnails';
import { applyThumbnailTint } from '../thumbnail-tint';
import ArchiveViewModeSwitch from '../ArchiveViewModeSwitch';
import { asmrWorkDetails, formatArchiveActivity } from '../format-archive-activity';
import { ArchiveActivity, ArchiveListHeader } from '../ArchiveActivity';
import { FileGridCaption } from '@/features/file-labels/components/FileGridCaption';
import { getFileLabelFolderArtwork } from '@/features/file-labels/components/FileLabelFolderArtwork';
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
import { CardFileLabelDots, FileLabelDots } from '@/features/file-labels/components/FileLabelDots';
import { useFileLabelMenuItems, usePrefetchFileLabelMenu } from '@/features/file-labels/hooks/useFileLabelMenuItems';
import { useViewerFileLabelBadges } from '@/features/file-labels/hooks/useViewerFileLabelBadges';
import {
  ARCHIVE_CARD_SESSION_ESTIMATED_BYTES,
  ARCHIVE_CARD_SESSION_SCHEMA_VERSION,
  parseArchiveCardSessionSnapshot,
  resolveArchiveCardRestoreScrollTop,
  type ArchiveCardSessionSnapshot,
} from '@/features/archive-viewer/session/archive-card-session';

interface AsmrArchiveCard {
  id: number;
  title: string;
  sortOrder: number;
  trackCount?: number;
  durationSeconds?: number;
  coverNodeId: number | null;
}

interface AsmrArchiveViewerProps {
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
const REMOTE_PROGRESS_SYNC_INTERVAL_MS = 200;

const AsmrArchiveViewer: React.FC<AsmrArchiveViewerProps> = ({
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
  const confirmTrash = useArchiveTrashConfirmation(t, JSON.stringify([API_CONFIG.BASE_URL, accountScope, libraryId, folderNodeId, reloadToken]));
  const { closeTabByNodeId, setFileUrl } = useFileViewer();
  const { viewportRef, wrapperStyle, viewMode, viewModeRef, changeViewMode, restoreViewMode } = useArchiveCardGrid({
    baseCardWidth: 275,
    gridGap: 12,
    zoom: { active, accountScope, libraryId, folderNodeId, viewerKind: 'asmr_archive' },
  });
  const isCompact = viewMode === 'compact';
  const isList = viewMode === 'list';
  const canSelectCards = viewMode !== 'grid';
  const title = fileName || t('viewer.kind.asmrArchive');
  const { showNodeProperties } = useNodePropertiesOverlay({ libraryId });
  const { openMenu, closeMenu, fallback } = useViewerContextMenu(active, folderNodeId, libraryId, reloadToken);
  const download = useLibraryDownload(active, libraryId, folderNodeId, reloadToken);
  const fileLabelMenuItems = useFileLabelMenuItems();
  const prefetchFileLabels = usePrefetchFileLabelMenu(libraryId);

  const [listLoading, setListLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<MessageKey | null>(null);
  const [cards, setCards] = useState<AsmrArchiveCard[]>([]);
  const cardScopeKey = JSON.stringify([API_CONFIG.BASE_URL, accountScope, libraryId, folderNodeId, reloadToken, contentRevision]);
  const loadedCardsScope = useRef<string | null>(null);
  const hasLoadedList = loadedCardsScope.current === cardScopeKey;
  const hasCurrentCards = active && !listLoading && !error && hasLoadedList;
  const summaries = useVisibleActivity(viewportRef, libraryId, hasCurrentCards, cards);
  const { containerRef: fileLabelContainerRef, badgesByNode } = useViewerFileLabelBadges(libraryId, hasCurrentCards);
  const setViewport = useCallback((element: HTMLElement | null) => {
    viewportRef.current = element;
    fileLabelContainerRef(element);
  }, [fileLabelContainerRef, viewportRef]);
  const { getCover, thumbnailLoadFailed } = useArchiveCoverThumbnails({
    viewportRef,
    libraryId,
    accountScope,
    folderNodeId,
    reloadToken,
    active: hasCurrentCards,
    cards,
  });
  const [total, setTotal] = useState(0);
  const [nextOffset, setNextOffset] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [restoreTick, setRestoreTick] = useState(0);
  const [selectedCardId, setSelectedCardId] = useState<number | null>(null);
  const {
    renameDialogVisible, renameSubmitting, renameInput, setRenameInput,
    openRenameDialog, closeRenameDialog, handleRenameSubmit,
  } = useArchiveCardRename(libraryId, setCards, t, translate, 'ASMR 归档卡片重命名失败:');


  useEffect(() => {
    if (active) return;
    closeRenameDialog();
  }, [active, closeRenameDialog]);

  const cardRefs = useRef<Map<number, HTMLElement>>(new Map());
  const cardsRef = useRef(cards);
  const selectedCardIdRef = useRef(selectedCardId);
  const sentinelRef = useRef<HTMLDivElement | null>(null);
  const requestIdRef = useRef(0);
  const pendingRestoreRef = useRef<ArchiveReaderProgress | null>(null);
  const pendingSessionResourceNodeIdRef = useRef<number | null>(null);
  const activeRef = useRef(active);
  const restoreTriggeredLoadMoreRef = useRef(false);
  const scrollPersistRafRef = useRef<number>(0);
  const remoteSyncTimerRef = useRef<number>(0);
  const remoteSyncInflightRef = useRef(false);
  const pendingRemoteProgressRef = useRef<ArchiveReaderProgress | null>(null);
  const suppressNextScrollPersistRef = useRef(false);
  const remoteArchiveRef = useRef<ReturnType<typeof openArchiveProgress> | null>(null);
  const lastRemoteSyncSignatureRef = useRef('');
  activeRef.current = active;
  cardsRef.current = cards;
  selectedCardIdRef.current = selectedCardId;

  const handleOpenCard = useCallback((card: AsmrArchiveCard) => {
    if (!libraryId || !folderNodeId || !Number.isFinite(folderNodeId)) return;
    setFileUrl(
      `asmr://library/${libraryId}/node/${card.id}`,
      card.title,
      'asmr',
      card.id,
      {
        tabTypeLabel: 'ASMR',
        returnTarget: {
          fileUrl,
          fileName: fileName ?? null,
          fileType: 'asmr_archive',
          nodeId: folderNodeId,
          tabTypeLabel: 'ASMR-ARCHIVE',
        },
      },
    );
  }, [fileName, fileUrl, folderNodeId, libraryId, setFileUrl]);

  const handleDeleteCard = useCallback((card: AsmrArchiveCard) => {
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
        runtimeLogger.error('删除 ASMR 归档卡片失败:', error);
        Toast.error(localizeApiError(error, translate, translate('archive.delete.failed')));
      }
    });
  }, [accountScope, closeTabByNodeId, confirmTrash, libraryId, t, translate]);

  const openCardContextMenu = useCallback((event: React.MouseEvent, card: AsmrArchiveCard) => {
    if (!libraryId) return;
    if (canSelectCards) setSelectedCardId(card.id);
    openMenu(event, buildViewerNodeMenu(t, {
      rename: () => openRenameDialog(card),
      properties: { key: 'props', onClick: async () => { await showNodeProperties({ id: card.id, label: card.title }); } },
      locate: { key: 'locate-in-tree', onClick: () => locateNodeInDirectoryTree({ libraryId, nodeId: card.id }) },
      download: () => download({ id: card.id, type: 'dir' }),
      labels: fileLabelMenuItems(libraryId, card.id, card.title),
      activity: activityMenuItems(libraryId, card.id, summaries.get(card.id), t),
      delete: () => handleDeleteCard(card),
    }));
  }, [canSelectCards, download, fileLabelMenuItems, summaries, handleDeleteCard, libraryId, openMenu, openRenameDialog, showNodeProperties, t]);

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
    const viewport = viewportRef.current;
    if (!viewport || cardsRef.current.length === 0) return null;
    const maxScrollable = Math.max(viewport.scrollHeight - viewport.clientHeight, 0);
    const scrollTop = Math.max(viewport.scrollTop, 0);
    const anchor = captureAnchorFromViewport();
    return {
      anchorCardId: anchor.anchorCardId,
      anchorOffsetRatio: anchor.anchorOffsetRatio,
      scrollRatio: maxScrollable > 0 ? clamp(scrollTop / maxScrollable, 0, 1) : null,
      scrollTop,
      selectedCardId: selectedCardIdRef.current,
      viewMode: viewModeRef.current,
    };
  }, [captureAnchorFromViewport, viewModeRef, viewportRef]);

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
    viewerKind: 'asmr_archive',
  });

  const flushRemoteProgress = useCallback(async (force = false) => {
    if (!folderNodeId || !libraryId) {
      pendingRemoteProgressRef.current = null;
      return;
    }
    if (!active && !force) return;
    if (remoteSyncInflightRef.current) return;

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
      runtimeLogger.warn('同步 ASMR 归档阅读位置失败:', syncError);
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
    if (!active && !force) return;
    if (remoteSyncTimerRef.current) {
      window.clearTimeout(remoteSyncTimerRef.current);
    }
    remoteSyncTimerRef.current = window.setTimeout(() => {
      remoteSyncTimerRef.current = 0;
      void flushRemoteProgress(force);
    }, force ? 0 : REMOTE_PROGRESS_SYNC_INTERVAL_MS);
  }, [active, flushRemoteProgress]);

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
        builtInType: 'ASMR',
        offset,
        limit: PAGE_SIZE,
      });
      if (requestId !== requestIdRef.current) return;

      const nextCards: AsmrArchiveCard[] = page.items.map(item => ({
        id: Number(item.id),
        title: String(item.name || ''),
        sortOrder: Number(item.sortOrder ?? 0),
        trackCount: item.trackCount,
        durationSeconds: item.durationSeconds,
        coverNodeId: Number.isFinite(Number(item.coverNodeId)) && Number(item.coverNodeId) > 0
          ? Number(item.coverNodeId)
          : null,
      }));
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
      runtimeLogger.error('加载 ASMR 归档分页失败:', loadError);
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
        const archive = openArchiveProgress('ASMR', libraryId, folderNodeId, accountScope, () => requestId === requestIdRef.current);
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
        runtimeLogger.warn('读取 ASMR 归档阅读位置失败:', detailError);
      }
    })();
  }, [accountScope, folderNodeId, libraryId, loadPage, waitForInitialRestore]);

  useEffect(() => {
    if (!active) return;
    const viewport = viewportRef.current;
    const pending = pendingRestoreRef.current;
    if (!viewport || !pending) return;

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
          suppressNextScrollPersistRef.current = true;
          viewport.scrollTop = resolveArchiveCardRestoreScrollTop({
            anchorHeight: null,
            anchorOffsetTop: null,
            maxScrollable,
            snapshot: {
              anchorCardId: pending.anchorCardId,
              anchorOffsetRatio: pending.anchorOffsetRatio,
              scrollRatio: pending.scrollRatio,
              scrollTop: pending.scrollTop,
              selectedCardId: null,
            },
          });
          pendingRestoreRef.current = null;
        }
        return;
      }
      const cardTop = targetCard.offsetTop;
      const cardHeight = targetCard.offsetHeight || 0;
      const expectedTop = cardTop + cardHeight * clamp(pending.anchorOffsetRatio, 0, 1);
      suppressNextScrollPersistRef.current = true;
      viewport.scrollTop = Math.max(Math.floor(expectedTop), 0);
      pendingRestoreRef.current = null;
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
    pendingRestoreRef.current = null;
  }, [active, cards, hasMore, listLoading, loadPage, loadingMore, nextOffset, restoreTick, viewportRef]);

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
      }
      scrollPersistRafRef.current = window.requestAnimationFrame(() => {
        scrollPersistRafRef.current = 0;
        const maxScrollable = Math.max(viewport.scrollHeight - viewport.clientHeight, 0);
        const scrollTop = Math.max(viewport.scrollTop, 0);
        const scrollRatio = maxScrollable > 0 ? clamp(scrollTop / maxScrollable, 0, 1) : 0;
        const anchor = captureAnchorFromViewport();
        flushSessionSnapshot();
        queueRemoteProgress({
          anchorCardId: anchor.anchorCardId,
          anchorOffsetRatio: anchor.anchorOffsetRatio,
          scrollTop,
          scrollRatio,
          updatedAt: new Date().toISOString(),
        });
      });
    };

    viewport.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      viewport.removeEventListener('scroll', onScroll);
      if (scrollPersistRafRef.current) {
        window.cancelAnimationFrame(scrollPersistRafRef.current);
        scrollPersistRafRef.current = 0;
      }
    };
  }, [captureAnchorFromViewport, flushSessionSnapshot, queueRemoteProgress, viewportRef]);

  useEffect(() => {
    if (!active || cards.length === 0) return;
    flushSessionSnapshot();
  }, [active, cards.length, flushSessionSnapshot, selectedCardId, viewMode]);

  useEffect(() => () => {
    if (remoteSyncTimerRef.current) {
      window.clearTimeout(remoteSyncTimerRef.current);
      remoteSyncTimerRef.current = 0;
    }
    void flushRemoteProgress(true);
  }, [flushRemoteProgress]);

  const pendingCards = listLoading || (!hasLoadedList && cards.length > 0);
  return (
    <AsmrArchiveViewerWrapper style={wrapperStyle} data-view-mode={viewMode} data-cover-orientation="landscape">
      <section className="table-surface" data-scroll-under-tabs ref={setViewport} aria-busy={pendingCards}>
        {pendingCards ? (
          <div className="state-wrap" />
        ) : error ? (
          <div className="state-wrap state-error">{t(error)}</div>
        ) : cards.length === 0 ? (
          <div className="state-wrap">{t('archive.state.emptyAsmr')}</div>
        ) : (
          <>
            {isList && <ArchiveListHeader tail={t('activity-cards.tracksOrDuration')} />}
            <div className="cards-grid">
              {cards.map(card => {
                const cover = getCover(card.coverNodeId);
                const fileLabels = badgesByNode.get(card.id);
                const summary = summaries.get(card.id);
                const activity = formatArchiveActivity(summary, 'audio', t, locale, viewMode);
                const facts = asmrWorkDetails(card, t, summary);
                const description = [activity.primary, activity.secondary, facts].filter(Boolean).join(' · ');
                return <article
                  key={card.id}
                  className={canSelectCards && selectedCardId === card.id ? 'archive-card is-selected' : 'archive-card'}
                  data-cover-node-id={card.coverNodeId ?? undefined}
                  data-file-label-node-id={card.id}
                  role="button"
                  tabIndex={0}
                  aria-label={card.title}
                  aria-description={description || undefined}
                  title={isCompact ? [card.title, description].filter(Boolean).join(' · ') : undefined}
                  aria-pressed={canSelectCards ? selectedCardId === card.id : undefined}
                  ref={(el) => {
                    if (el) {
                      cardRefs.current.set(card.id, el);
                    } else {
                      cardRefs.current.delete(card.id);
                    }
                  }}
                  onClick={canSelectCards ? () => setSelectedCardId(card.id) : undefined}
                  onPointerEnter={() => prefetchFileLabels(card.id)}
                  onFocus={() => prefetchFileLabels(card.id)}
                  onContextMenu={(e) => openCardContextMenu(e, card)}
                  onDoubleClick={() => handleOpenCard(card)}
                  onKeyDown={(event) => {
                    if (event.target !== event.currentTarget) return;
                    if (event.key !== 'Enter' && event.key !== ' ') return;
                    event.preventDefault();
                    if (event.repeat) return;
                    setSelectedCardId(card.id);
                    handleOpenCard(card);
                  }}
                >
                  {isCompact ? (
                    <>
                      <div className="archive-icon-preview">
                        {getFileLabelFolderArtwork(
                          'ASMR', 0, cover?.url,
                          url => thumbnailLoadFailed(card.coverNodeId, url),
                        )}
                      </div>
                      <FileGridCaption title={card.title} tags={fileLabels} />
                      <ArchiveActivity activity={activity} kind="audio" facts={facts} />
                    </>
                  ) : (
                    <>
                      <div className="card-cover">
                        {cover ? (
                          <img
                            key={cover.url}
                            src={cover.url}
                            onLoad={applyThumbnailTint}
                            alt={card.title}
                            draggable={false}
                            loading="lazy"
                            decoding="async"
                            onError={() => thumbnailLoadFailed(card.coverNodeId, cover.url)}
                          />
                        ) : (
                          <div className="cover-empty" aria-hidden="true">
                            {canSelectCards && <OutlineIcon name="music" />}
                          </div>
                        )}
                      </div>
                      <div className="card-meta">
                        {isList ? (
                          <div className="card-title-line">
                            <span className="card-title" title={card.title}>{card.title}</span>
                            <FileLabelDots tags={fileLabels} />
                          </div>
                        ) : <div className="card-title" title={card.title}>{card.title}</div>}
                        <ArchiveActivity activity={activity} kind="audio" facts={facts} />
                      </div>
                      {!isList && <CardFileLabelDots tags={fileLabels} />}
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

      <ViewerContextMenu fallback={fallback} onClose={closeMenu} ariaLabel={t('archive.menu.actions')} />

      <Modal
        title={t('files.menu.rename')}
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
      >
        <Input
          value={renameInput}
          onChange={setRenameInput}
          placeholder={t('archive.rename.placeholder')}
          aria-label={t('archive.rename.placeholder')}
          maxLength={255}
          autoFocus
          onEnterPress={() => {
            if (!renameSubmitting) {
              void handleRenameSubmit();
            }
          }}
        />
      </Modal>

      <ArchiveViewModeSwitch active={active} label={t('viewer.kind.asmrArchive')} title={title} mode={viewMode} onChange={changeViewMode} total={hasCurrentCards ? total : undefined} />
    </AsmrArchiveViewerWrapper>
  );
};

export default AsmrArchiveViewer;

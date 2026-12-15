import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Toast } from '@douyinfe/semi-ui';
import { GalleryArchiveViewerWrapper } from './style';
import { useArchiveCardGrid } from '@/features/archive-viewer/hooks/useArchiveCardGrid';
import ViewerResetButton from '@/components/ui/viewer-reset-button';
import {
  batchGetFileLinks,
  getChildrenByNodeId,
} from '@/features/file-explorer/services/file.api';
import { softDeleteNodeSubtree } from '@/features/file-explorer/services/node-deletion';
import { locateNodeInDirectoryTree } from '@/features/file-explorer/services/tree-locate';
import { useLibraryDownload } from '@/features/file-explorer/hooks/useLibraryDownload';
import { useNodePropertiesOverlay } from '@/features/file-explorer/hooks/useNodePropertiesOverlay';
import { useFileLabelMenuItems, usePrefetchFileLabelMenu } from '@/features/file-labels/hooks/useFileLabelMenuItems';
import { CardFileLabelDots } from '@/features/file-labels/components/FileLabelDots';
import { useViewerFileLabelBadges } from '@/features/file-labels/hooks/useViewerFileLabelBadges';
import { ViewerContextMenu, useViewerContextMenu } from '@/components/ui/context-menu/viewer-context-menu';
import { buildViewerNodeMenu } from '@/features/file-viewer/viewer-node-menu';
import { useArchiveTrashConfirmation } from '@/features/archive-viewer/hooks/useArchiveTrashConfirmation';
import { localizeApiError } from '@/service/request/localize-api-error';
import type { MessageKey } from '@/shared/i18n';
import { useLiveI18n } from '@/shared/i18n/react';
import FloatingViewerDock from '@/components/ui/floating-viewer-dock';
import type { FileViewerReturnTarget } from '@/contexts/file-viewer.context';
import { buildFileViewerReturnTarget } from '@/contexts/file-viewer-return-target';
import { useFileViewer } from '@/hooks/useFileViewer';
import { buildFileFullName } from '@/utils/fileTreeSettings';
import { runtimeLogger } from '@/utils/runtimeLogger';
import { useViewerSession, type ViewerSessionAdapter } from '@/features/file-viewer/session';
import {
  GALLERY_ARCHIVE_VIEWER_SESSION_ESTIMATED_BYTES,
  GALLERY_ARCHIVE_VIEWER_SESSION_SCHEMA_VERSION,
  parseGalleryArchiveViewerSessionSnapshot,
  resolveGalleryArchiveRestoreScrollTop,
  type GalleryArchiveViewerSessionSnapshot,
} from './gallery-archive-viewer-session';

interface GalleryArchiveViewerProps {
  accountScope: string | null;
  contentRevision: string | null;
  folderNodeId: number | null;
  fileUrl: string;
  fileName?: string | null;
  libraryId: number | null;
  active?: boolean;
  reloadToken?: number;
  returnTarget?: FileViewerReturnTarget | null;
  tabId: string;
}

interface GalleryArchiveNode {
  id: number;
  name: string;
  ext?: string;
  mimeType?: string;
  type: 'dir' | 'file' | number | string;
  builtInType?: string;
  archiveMode?: number;
  fileSize?: number;
}

interface GalleryArchiveCard {
  id: number;
  title: string;
  cardKind: 'album' | 'collection';
  imageCount: number | null;
  videoCount: number | null;
  coverNode?: GalleryArchiveNode | null;
  coverUrl?: string | null;
  detailLoaded?: boolean;
  detailLoading?: boolean;
}

const IMAGE_EXTENSIONS = new Set(['jpg', 'jpeg', 'png', 'gif', 'bmp', 'webp', 'svg', 'avif', 'heic', 'heif', 'heics', 'heifs']);
const VIDEO_EXTENSIONS = new Set(['mp4', 'm4v', 'webm', 'mkv', 'mov', 'avi', 'ts', 'flv', 'f4v', 'mpeg', 'mpg', 'wmv', 'ogv', '3gp']);
const LINK_EXPIRY_MINUTES = 240;
const COVER_LOAD_CONCURRENCY = 3;

function normalizeExt(ext?: string): string {
  return String(ext || '').trim().toLowerCase().replace(/^\./, '');
}

function isFileNode(item: GalleryArchiveNode): boolean {
  return String(item.type) === 'file' || Number(item.type) === 1;
}

function isDirNode(item: GalleryArchiveNode): boolean {
  return String(item.type) === 'dir' || Number(item.type) === 0;
}

function isGalleryDirectory(item: GalleryArchiveNode): boolean {
  return isDirNode(item) && String(item.builtInType || '').trim().toUpperCase() === 'GALLERY';
}

function resolveMediaKind(item: GalleryArchiveNode): 'image' | 'video' | null {
  if (!isFileNode(item)) return null;
  const mimeType = String(item.mimeType || '').trim().toLowerCase();
  if (mimeType.startsWith('image/')) return 'image';
  if (mimeType.startsWith('video/') || mimeType === 'application/vnd.apple.mpegurl') return 'video';
  const ext = normalizeExt(item.ext);
  if (IMAGE_EXTENSIONS.has(ext)) return 'image';
  if (VIDEO_EXTENSIONS.has(ext)) return 'video';
  return null;
}

function isHeicNode(item?: GalleryArchiveNode | null): boolean {
  if (!item) return false;
  const ext = normalizeExt(item.ext);
  const mimeType = String(item.mimeType || '').trim().toLowerCase();
  return ext === 'heic'
    || ext === 'heif'
    || ext === 'heics'
    || ext === 'heifs'
    || mimeType === 'image/heic'
    || mimeType === 'image/heif'
    || mimeType === 'image/heic-sequence'
    || mimeType === 'image/heif-sequence';
}

const GalleryArchiveViewer: React.FC<GalleryArchiveViewerProps> = ({
  accountScope,
  contentRevision,
  folderNodeId,
  fileUrl,
  fileName,
  libraryId,
  active = true,
  reloadToken = 0,
  returnTarget = null,
  tabId,
}) => {
  const { t, translate } = useLiveI18n();
  const confirmTrash = useArchiveTrashConfirmation(t, JSON.stringify([accountScope, libraryId, folderNodeId, reloadToken]));
  const { viewportRef, wrapperStyle, zoomScale, resetZoom } = useArchiveCardGrid({
    baseCardWidth: 220,
    gridGap: 18,
    zoom: { active, accountScope, libraryId, folderNodeId, viewerKind: 'gallery_archive' },
  });
  const { closeTabByNodeId, setFileUrl } = useFileViewer();
  const title = fileName || t('viewer.kind.galleryArchive');
  const currentArchiveReturnTarget = useMemo<FileViewerReturnTarget | null>(() => {
    if (!folderNodeId || !libraryId) return null;
    return buildFileViewerReturnTarget({
      fileUrl,
      fileName: fileName ?? null,
      fileType: 'gallery_archive',
      nodeId: folderNodeId,
      tabTypeLabel: 'GALLERY-ARC',
      returnTarget: returnTarget ?? null,
    });
  }, [fileName, fileUrl, folderNodeId, libraryId, returnTarget]);
  const { showNodeProperties } = useNodePropertiesOverlay({ libraryId });
  const [cards, setCards] = useState<GalleryArchiveCard[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<MessageKey | null>(null);
  const fileLabelMenuItems = useFileLabelMenuItems();
  const prefetchFileLabels = usePrefetchFileLabelMenu(libraryId);
  const { containerRef, badgesByNode } = useViewerFileLabelBadges(libraryId, active);
  const setViewport = useCallback((element: HTMLElement | null) => {
    viewportRef.current = element;
    containerRef(element);
  }, [containerRef, viewportRef]);
  const { openMenu, closeMenu, fallback } = useViewerContextMenu(active, folderNodeId, libraryId, reloadToken);
  const download = useLibraryDownload(active, libraryId, folderNodeId, reloadToken);
  const cardElementMapRef = useRef<Map<number, HTMLButtonElement>>(new Map());
  const loadingDetailIdsRef = useRef<Set<number>>(new Set());
  const detailQueueRef = useRef<number[]>([]);
  const detailInflightRef = useRef(0);
  const detailGenerationRef = useRef(0);
  const cardsRef = useRef<GalleryArchiveCard[]>([]);
  const activeRef = useRef(active);
  const archiveLoadedRef = useRef(false);
  const restoreFrameRef = useRef<number | null>(null);
  const pendingSessionRestoreRef = useRef<{
    reloadToken: number;
    resourceNodeId: number | null;
    snapshot: GalleryArchiveViewerSessionSnapshot;
  } | null>(null);
  activeRef.current = active;
  cardsRef.current = cards;

  const captureArchiveSnapshot = useCallback((): GalleryArchiveViewerSessionSnapshot | null => {
    if (!archiveLoadedRef.current) return null;
    const viewport = viewportRef.current;
    if (!viewport) return null;
    const scrollTop = viewport.scrollTop;
    const maxScrollable = Math.max(viewport.scrollHeight - viewport.clientHeight, 0);
    let anchorCard: GalleryArchiveCard | null = null;
    let anchorElement: HTMLButtonElement | null = null;
    let anchorTop = Number.NEGATIVE_INFINITY;
    cardsRef.current.forEach((card) => {
      const element = cardElementMapRef.current.get(card.id);
      if (!element || element.offsetTop > scrollTop + 1 || element.offsetTop <= anchorTop) return;
      anchorCard = card;
      anchorElement = element;
      anchorTop = element.offsetTop;
    });
    if (!anchorElement && cardsRef.current.length > 0) {
      anchorCard = cardsRef.current[0];
      anchorElement = cardElementMapRef.current.get(anchorCard.id) ?? null;
      anchorTop = anchorElement?.offsetTop ?? 0;
    }
    const anchorHeight = Math.max(anchorElement?.offsetHeight ?? 0, 1);
    return {
      anchorCardId: anchorCard?.id ?? null,
      anchorOffsetRatio: Math.min(Math.max((scrollTop - Math.max(anchorTop, 0)) / anchorHeight, 0), 1),
      scrollRatio: maxScrollable > 0 ? scrollTop / maxScrollable : null,
      scrollTop: Math.max(scrollTop, 0),
    };
  }, [viewportRef]);

  const restoreArchiveSnapshot = useCallback((payload: GalleryArchiveViewerSessionSnapshot) => {
    const snapshot = parseGalleryArchiveViewerSessionSnapshot(payload);
    if (!snapshot) return;
    pendingSessionRestoreRef.current = { reloadToken, resourceNodeId: folderNodeId, snapshot };
  }, [folderNodeId, reloadToken]);

  const sessionAdapter = useMemo<ViewerSessionAdapter<GalleryArchiveViewerSessionSnapshot>>(() => ({
    capture: captureArchiveSnapshot,
    restore: restoreArchiveSnapshot,
    suspend: () => undefined,
    resume: () => undefined,
    estimateSnapshotBytes: () => GALLERY_ARCHIVE_VIEWER_SESSION_ESTIMATED_BYTES,
    getPinReasons: () => (activeRef.current ? ['active'] : []),
  }), [captureArchiveSnapshot, restoreArchiveSnapshot]);

  useViewerSession({
    accountScope,
    active,
    adapter: sessionAdapter,
    contentRevision,
    libraryId,
    nodeId: folderNodeId,
    reloadToken,
    schemaVersion: GALLERY_ARCHIVE_VIEWER_SESSION_SCHEMA_VERSION,
    tabId,
    viewerKind: 'gallery_archive',
  });

  const openCard = useCallback((card: GalleryArchiveCard) => {
    if (!libraryId || !currentArchiveReturnTarget) return;
    if (card.cardKind === 'collection') {
      setFileUrl(
        `gallery-archive://library/${libraryId}/node/${card.id}`,
        card.title,
        'gallery_archive',
        card.id,
        {
          tabTypeLabel: 'GALLERY-ARC',
          returnTarget: currentArchiveReturnTarget,
        },
      );
      return;
    }
    setFileUrl(
      `gallery://library/${libraryId}/node/${card.id}`,
      card.title,
      'gallery',
      card.id,
      {
        tabTypeLabel: 'GALLERY',
        returnTarget: currentArchiveReturnTarget,
      },
    );
  }, [currentArchiveReturnTarget, libraryId, setFileUrl]);

  const handleDeleteCard = useCallback((card: GalleryArchiveCard) => {
    if (!libraryId) return;
    confirmTrash({ name: card.title, emptyName: 'archive.delete.unnamedGallery' }, async () => {
      try {
        const result = await softDeleteNodeSubtree({
          accountScope,
          ancestorId: card.id,
          libraryId,
        });
        result.deletedNodeIds.forEach(closeTabByNodeId);
        setCards(prev => prev.filter(item => item.id !== card.id));
        if (
          result.draftCleanupFailed
          || result.viewerSessionCleanupFailed
          || result.subtreeCollectionFailed
        ) {
          Toast.warning(translate('files.feedback.trashLocalCleanup'));
        } else {
          Toast.success(translate('files.feedback.trashOne'));
        }
      } catch (deleteError) {
        runtimeLogger.error('删除图集归档卡片失败:', deleteError);
        Toast.error(localizeApiError(deleteError, translate, translate('archive.delete.failed')));
      }
    });
  }, [accountScope, closeTabByNodeId, confirmTrash, libraryId, translate]);

  const openCardContextMenu = useCallback((event: React.MouseEvent, card: GalleryArchiveCard) => {
    if (!libraryId) return;
    openMenu(event, buildViewerNodeMenu(t, {
      primary: [{
        key: 'open',
        label: t(card.cardKind === 'collection' ? 'archive.gallery.openArchive' : 'archive.gallery.open'),
        actionIcon: 'open',
        onClick: () => openCard(card),
      }],
      properties: { key: 'props', onClick: async () => { await showNodeProperties({ id: card.id, label: card.title }); } },
      locate: { key: 'locate-in-tree', onClick: () => locateNodeInDirectoryTree({ libraryId, nodeId: card.id }) },
      download: card.cardKind === 'album' ? () => download({ id: card.id, type: 'dir' }) : undefined,
      labels: fileLabelMenuItems(libraryId, card.id, card.title),
      delete: () => handleDeleteCard(card),
    }));
  }, [download, fileLabelMenuItems, handleDeleteCard, libraryId, openCard, openMenu, showNodeProperties, t]);

  const createGalleryCard = useCallback((node: GalleryArchiveNode): GalleryArchiveCard => ({
    id: Number(node.id),
    title: buildFileFullName(String(node.name || ''), node.ext) || `gallery-${node.id}`,
    cardKind: Number(node.archiveMode ?? 0) === 1 ? 'collection' : 'album',
    imageCount: null,
    videoCount: null,
    coverNode: null,
    coverUrl: null,
    detailLoaded: false,
    detailLoading: false,
  }), []);

  const loadGalleryCardDetail = useCallback(async (card: GalleryArchiveCard): Promise<GalleryArchiveCard> => {
    const children = (await getChildrenByNodeId(card.id, libraryId as number)) as GalleryArchiveNode[];
    const mediaChildren = children
      .map((child) => ({
        node: child,
        kind: resolveMediaKind(child),
      }))
      .filter((item): item is { node: GalleryArchiveNode; kind: 'image' | 'video' } => Boolean(item.kind));
    const coverNode = mediaChildren.find(item => item.kind === 'image')?.node ?? null;
    return {
      ...card,
      imageCount: mediaChildren.filter(item => item.kind === 'image').length,
      videoCount: mediaChildren.filter(item => item.kind === 'video').length,
      coverNode,
      detailLoaded: true,
      detailLoading: false,
    };
  }, [libraryId]);

  const resolveCoverUrl = useCallback(async (coverNode: GalleryArchiveNode | null | undefined): Promise<string | null> => {
    if (!libraryId || !coverNode?.id) return null;
    try {
      const linkMap = await batchGetFileLinks({
        libraryId,
        nodeIds: [Number(coverNode.id)],
        expiry: LINK_EXPIRY_MINUTES,
      });
      const sourceUrl = linkMap.get(Number(coverNode.id)) || '';
      if (!sourceUrl) return null;
      if (!isHeicNode(coverNode)) return sourceUrl;
      const api = window.electronAPI?.prepareImagePreview;
      if (!api) return null;
      const result = await api({
        nodeId: Number(coverNode.id),
        libraryId,
        url: sourceUrl,
        fileName: buildFileFullName(String(coverNode.name || ''), coverNode.ext),
        ext: coverNode.ext,
        mimeType: coverNode.mimeType,
        fileSize: coverNode.fileSize,
      });
      return result?.ok ? result.previewUrl || result.previewDataUrl || null : null;
    } catch (coverError) {
      runtimeLogger.warn('加载图集归档封面失败:', coverError);
      return null;
    }
  }, [libraryId]);

  const pumpDetailQueue = useCallback(() => {
    if (!libraryId) return;
    const generation = detailGenerationRef.current;
    while (detailInflightRef.current < COVER_LOAD_CONCURRENCY && detailQueueRef.current.length > 0) {
      const cardId = detailQueueRef.current.shift();
      if (!cardId) continue;
      const card = cardsRef.current.find(item => item.id === cardId);
      if (!card || card.detailLoaded) {
        loadingDetailIdsRef.current.delete(cardId);
        continue;
      }

      detailInflightRef.current += 1;
      setCards(prev => prev.map(item => (
        item.id === cardId ? { ...item, detailLoading: true } : item
      )));

      void (async () => {
        const detailCard = await loadGalleryCardDetail(card);
        const coverUrl = await resolveCoverUrl(detailCard.coverNode);
        if (generation !== detailGenerationRef.current) return;
        setCards(prev => prev.map(item => (
          item.id === cardId ? { ...detailCard, coverUrl, detailLoading: false } : item
        )));
      })().catch((detailError) => {
        if (generation !== detailGenerationRef.current) return;
        runtimeLogger.warn('加载图集归档卡片详情失败:', detailError);
        setCards(prev => prev.map(item => (
          item.id === cardId ? { ...item, detailLoaded: true, detailLoading: false } : item
        )));
      }).finally(() => {
        if (generation !== detailGenerationRef.current) return;
        detailInflightRef.current = Math.max(detailInflightRef.current - 1, 0);
        loadingDetailIdsRef.current.delete(cardId);
        pumpDetailQueue();
      });
    }
  }, [libraryId, loadGalleryCardDetail, resolveCoverUrl]);

  const scheduleCardDetailLoad = useCallback((cardId: number) => {
    const card = cardsRef.current.find(item => item.id === cardId);
    if (!card || card.detailLoaded || loadingDetailIdsRef.current.has(cardId)) return;
    loadingDetailIdsRef.current.add(cardId);
    detailQueueRef.current.push(cardId);
    pumpDetailQueue();
  }, [pumpDetailQueue]);

  useEffect(() => {
    let cancelled = false;
    if (restoreFrameRef.current !== null) {
      window.cancelAnimationFrame(restoreFrameRef.current);
      restoreFrameRef.current = null;
    }
    if (pendingSessionRestoreRef.current?.reloadToken !== reloadToken) {
      pendingSessionRestoreRef.current = null;
    }
    archiveLoadedRef.current = false;
    detailGenerationRef.current += 1;
    cardElementMapRef.current.clear();
    loadingDetailIdsRef.current.clear();
    detailQueueRef.current = [];
    detailInflightRef.current = 0;
    if (viewportRef.current) {
      viewportRef.current.scrollTop = 0;
    }
    async function load() {
      if (!folderNodeId || !libraryId) {
        setCards([]);
        setLoading(false);
        setError('archive.state.invalid');
        return;
      }
      setLoading(true);
      setError(null);
      try {
        const children = (await getChildrenByNodeId(folderNodeId, libraryId)) as GalleryArchiveNode[];
        if (cancelled) return;
        const galleryNodes = children
          .filter(isGalleryDirectory);
        const nextCards = galleryNodes.map(node => createGalleryCard(node));
        if (!cancelled) {
          cardsRef.current = nextCards;
          setCards(nextCards);
          archiveLoadedRef.current = true;
        }
      } catch (loadError) {
        runtimeLogger.error('加载图集归档失败:', loadError);
        if (!cancelled) {
          setCards([]);
          setError('archive.state.loadFailed');
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }
    void load();
    return () => {
      cancelled = true;
      detailGenerationRef.current += 1;
    };
  }, [createGalleryCard, folderNodeId, libraryId, reloadToken, viewportRef]);

  useEffect(() => {
    if (loading || !archiveLoadedRef.current) return;
    const pendingRestore = pendingSessionRestoreRef.current;
    if (!pendingRestore) return;
    if (
      pendingRestore.resourceNodeId !== folderNodeId
      || pendingRestore.reloadToken !== reloadToken
    ) {
      if (restoreFrameRef.current !== null) {
        window.cancelAnimationFrame(restoreFrameRef.current);
        restoreFrameRef.current = null;
      }
      pendingSessionRestoreRef.current = null;
      return;
    }
    const viewport = viewportRef.current;
    if (!viewport) return;
    if (restoreFrameRef.current !== null) {
      window.cancelAnimationFrame(restoreFrameRef.current);
    }
    restoreFrameRef.current = window.requestAnimationFrame(() => {
      restoreFrameRef.current = window.requestAnimationFrame(() => {
        restoreFrameRef.current = null;
        const anchorElement = pendingRestore.snapshot.anchorCardId == null
          ? null
          : cardElementMapRef.current.get(pendingRestore.snapshot.anchorCardId) ?? null;
        const nextScrollTop = resolveGalleryArchiveRestoreScrollTop({
          anchorHeight: anchorElement?.offsetHeight ?? null,
          anchorOffsetTop: anchorElement?.offsetTop ?? null,
          maxScrollable: Math.max(viewport.scrollHeight - viewport.clientHeight, 0),
          snapshot: pendingRestore.snapshot,
        });
        viewport.scrollTop = nextScrollTop;
        pendingSessionRestoreRef.current = null;
      });
    });
  }, [cards, folderNodeId, loading, reloadToken, viewportRef, wrapperStyle]);

  useEffect(() => () => {
    if (restoreFrameRef.current !== null) {
      window.cancelAnimationFrame(restoreFrameRef.current);
      restoreFrameRef.current = null;
    }
  }, []);

  useEffect(() => {
    if (loading || cards.length === 0) return;
    const viewport = viewportRef.current;
    if (!viewport) return;
    const observer = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return;
        const cardId = Number((entry.target as HTMLElement).dataset.cardId || 0);
        if (cardId > 0) {
          scheduleCardDetailLoad(cardId);
        }
      });
    }, {
      root: viewport,
      rootMargin: '240px',
      threshold: 0.01,
    });
    cardElementMapRef.current.forEach(element => observer.observe(element));
    return () => {
      observer.disconnect();
    };
  }, [cards.length, loading, scheduleCardDetailLoad, viewportRef]);

  return (
    <>
      <GalleryArchiveViewerWrapper style={wrapperStyle}>
        <section className="gallery-archive-surface" data-scroll-under-tabs ref={setViewport} aria-busy={loading}>
          {loading ? (
            <div className="state-wrap" />
          ) : error ? (
            <div className="state-wrap state-error">{t(error)}</div>
          ) : cards.length === 0 ? (
            <div className="state-wrap">{t('archive.state.emptyGallery')}</div>
          ) : (
            <div className="gallery-archive-grid">
              {cards.map(card => (
                <button
                  key={card.id}
                  type="button"
                  className="gallery-album-card"
                  data-card-id={card.id}
                  data-file-label-node-id={card.id}
                  ref={(element) => {
                    if (element) {
                      cardElementMapRef.current.set(card.id, element);
                    } else {
                      cardElementMapRef.current.delete(card.id);
                    }
                  }}
                  onClick={() => openCard(card)}
                  onPointerEnter={() => prefetchFileLabels(card.id)}
                  onFocus={() => prefetchFileLabels(card.id)}
                  onContextMenu={(event) => openCardContextMenu(event, card)}
                  title={card.title}
                >
                  <span className="gallery-album-stack">
                    <span className="gallery-album-cover">
                      {card.coverUrl ? (
                        <img src={card.coverUrl} alt="" draggable={false} aria-hidden />
                      ) : (
                        <span className="gallery-album-placeholder">
                          {card.detailLoading ? t('archive.state.loading') : 'GALLERY'}
                        </span>
                      )}
                    </span>
                    <span className="gallery-album-overlay">
                      <span className="gallery-album-title">{card.title}</span>
                    </span>
                    {card.cardKind === 'collection' ? (
                      <span className="gallery-album-badge">{t('archive.card.archive')}</span>
                    ) : null}
                  </span>
                  <span className="gallery-album-meta">
                    <span>{card.imageCount === null ? t('archive.card.imagesUnknown') : t('archive.card.images', { count: card.imageCount })}</span>
                    <span>{card.videoCount === null ? t('archive.card.videosUnknown') : t('archive.card.videos', { count: card.videoCount })}</span>
                  </span>
                  <CardFileLabelDots tags={badgesByNode.get(card.id)} />
                </button>
              ))}
            </div>
          )}
        </section>
        <FloatingViewerDock label={t('viewer.kind.galleryArchive')} title={title} icon="folder" />
        {cards.length > 0 && zoomScale !== 1 && <ViewerResetButton onClick={resetZoom} />}
      </GalleryArchiveViewerWrapper>
      <ViewerContextMenu fallback={fallback} onClose={closeMenu} ariaLabel={t('archive.menu.actions')} />
    </>
  );
};

export default GalleryArchiveViewer;

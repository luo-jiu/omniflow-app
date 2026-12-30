import { formatArchiveActivity } from '../format-archive-activity';
import { activityMenuItems } from '@/features/personal-activity';
import { useVisibleActivity } from '@/features/personal-activity/use-visible-activity';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Toast } from '@douyinfe/semi-ui';
import { GalleryArchiveViewerWrapper } from './style';
import { useArchiveCardGrid } from '@/features/archive-viewer/hooks/useArchiveCardGrid';
import { useViewerLayoutWindow } from '@/contexts/viewer-input.context';
import ViewerResetButton from '@/components/ui/viewer-reset-button';
import { ThemeButton } from '@/components/ui/theme-foundation';
import OutlineIcon from '@/components/ui/outline-icon';
import { API_CONFIG } from '@/config/api';
import { softDeleteNodeSubtree } from '@/features/file-explorer/services/node-deletion';
import { locateNodeInDirectoryTree } from '@/features/file-explorer/services/tree-locate';
import { useLibraryDownload } from '@/features/file-explorer/hooks/useLibraryDownload';
import { useNodePropertiesOverlay } from '@/features/file-explorer/hooks/useNodePropertiesOverlay';
import { useFileLabelMenuItems, usePrefetchFileLabelMenu } from '@/features/file-labels/hooks/useFileLabelMenuItems';
import { FileLabelDots } from '@/features/file-labels/components/FileLabelDots';
import { useViewerFileLabelBadges } from '@/features/file-labels/hooks/useViewerFileLabelBadges';
import { ViewerContextMenu, useViewerContextMenu } from '@/components/ui/context-menu/viewer-context-menu';
import { buildViewerNodeMenu } from '@/features/file-viewer/viewer-node-menu';
import { useArchiveTrashConfirmation } from '@/features/archive-viewer/hooks/useArchiveTrashConfirmation';
import { localizeApiError } from '@/service/request/localize-api-error';
import { useLiveI18n } from '@/shared/i18n/react';
import FloatingViewerDock from '@/components/ui/floating-viewer-dock';
import type { FileViewerReturnTarget } from '@/contexts/file-viewer.context';
import { buildFileViewerReturnTarget } from '@/contexts/file-viewer-return-target';
import { useFileViewer } from '@/hooks/useFileViewer';
import { runtimeLogger } from '@/utils/runtimeLogger';
import { useViewerSession, type ViewerSessionAdapter } from '@/features/file-viewer/session';
import {
  GALLERY_ARCHIVE_VIEWER_SESSION_ESTIMATED_BYTES,
  GALLERY_ARCHIVE_VIEWER_SESSION_SCHEMA_VERSION,
  parseGalleryArchiveViewerSessionSnapshot,
  resolveGalleryArchiveRestoreScrollTop,
  type GalleryArchiveViewerSessionSnapshot,
} from './gallery-archive-viewer-session';
import { galleryWorkDetails, type GalleryArchiveCard } from './gallery-archive-cards';
import { guardGalleryOpen } from './gallery-open-click';
import { useGalleryPages } from './use-gallery-pages';
import { useGalleryCovers } from './use-gallery-covers';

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
  const { locale, t, translate } = useLiveI18n();
  const layoutWindow = useViewerLayoutWindow();
  const confirmTrash = useArchiveTrashConfirmation(t, JSON.stringify([accountScope, libraryId, folderNodeId, reloadToken]));
  const { viewportRef, wrapperStyle, zoomScale, resetZoom } = useArchiveCardGrid({
    baseCardWidth: 220,
    gridGap: 12,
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
  const scope = JSON.stringify([API_CONFIG.BASE_URL, accountScope, libraryId, folderNodeId, reloadToken]);
  const { cards, loading, error, hasMore, next, remove, sentinel } = useGalleryPages(scope, libraryId, folderNodeId, active, viewportRef);
  const visible = active && cards.length > 0;
  const summaries = useVisibleActivity(viewportRef, libraryId, visible, cards);
  const coverFor = useGalleryCovers({ viewportRef, libraryId, accountScope, folderNodeId, reloadToken, active: visible, cards }, scope);
  const fileLabelMenuItems = useFileLabelMenuItems();
  const prefetchFileLabels = usePrefetchFileLabelMenu(libraryId);
  const { containerRef, badgesByNode } = useViewerFileLabelBadges(libraryId, visible);
  const setViewport = useCallback((element: HTMLElement | null) => {
    viewportRef.current = element;
    containerRef(element);
  }, [containerRef, viewportRef]);
  const { openMenu, closeMenu, fallback } = useViewerContextMenu(active, folderNodeId, libraryId, reloadToken);
  const download = useLibraryDownload(active, libraryId, folderNodeId, reloadToken);
  const cardElementMapRef = useRef<Map<number, HTMLButtonElement>>(new Map());
  const cardsRef = useRef<GalleryArchiveCard[]>([]);
  const activeRef = useRef(active);
  const [restoreTick, setRestoreTick] = useState(0);
  const pendingSessionRestoreRef = useRef<{ scope: string; snapshot: GalleryArchiveViewerSessionSnapshot } | null>(null);
  activeRef.current = active;
  cardsRef.current = cards;

  const captureArchiveSnapshot = useCallback((): GalleryArchiveViewerSessionSnapshot | null => {
    if (!cardsRef.current.length) return null;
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
    pendingSessionRestoreRef.current = { scope, snapshot };
    setRestoreTick(tick => tick + 1);
  }, [scope]);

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
        remove(card.id);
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
  }, [accountScope, closeTabByNodeId, confirmTrash, libraryId, remove, translate]);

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
      activity: activityMenuItems(libraryId, card.id, summaries.get(card.id), t,
        card.cardKind === 'collection' ? 'galleryArchive' : undefined),
      delete: () => handleDeleteCard(card),
    }));
  }, [download, fileLabelMenuItems, summaries, handleDeleteCard, libraryId, openCard, openMenu, showNodeProperties, t]);

  useEffect(() => {
    const pending = pendingSessionRestoreRef.current;
    const viewport = viewportRef.current;
    if (!pending || !viewport) return;
    if (pending.scope !== scope) {
      pendingSessionRestoreRef.current = null;
      return;
    }
    if (!active || loading || error) return;
    const { snapshot } = pending;
    const anchor = snapshot.anchorCardId ? cardElementMapRef.current.get(snapshot.anchorCardId) : null;
    // Deep anchors need more than the first page. Include the rows below the
    // anchor so the browser does not clamp its scroll offset to a partial page.
    if (hasMore && (!anchor || anchor.offsetTop + anchor.offsetHeight + viewport.clientHeight > viewport.scrollHeight)) {
      next();
      return;
    }
    let frame = layoutWindow.requestAnimationFrame(() => {
      frame = layoutWindow.requestAnimationFrame(() => {
        if (pending !== pendingSessionRestoreRef.current) return;
        viewport.scrollTop = resolveGalleryArchiveRestoreScrollTop({
          anchorHeight: anchor?.offsetHeight ?? null,
          anchorOffsetTop: anchor?.offsetTop ?? null,
          maxScrollable: Math.max(viewport.scrollHeight - viewport.clientHeight, 0),
          snapshot,
        });
        pendingSessionRestoreRef.current = null;
      });
    });
    return () => layoutWindow.cancelAnimationFrame(frame);
  }, [active, cards, error, hasMore, layoutWindow, loading, next, restoreTick, scope, viewportRef, wrapperStyle]);

  return (
    <>
      <GalleryArchiveViewerWrapper style={wrapperStyle}>
        <section className="gallery-archive-surface" data-scroll-under-tabs ref={setViewport} aria-busy={loading}>
          {!loading && !error && !hasMore && !cards.length && <div className="state-wrap">{t('archive.state.emptyGallery')}</div>}
          {cards.length > 0 && <div className="gallery-archive-grid">
            {cards.map(card => {
              const cover = coverFor(card.coverNodeId);
              const activity = formatArchiveActivity(summaries.get(card.id), 'image', t, locale);
              const description = [activity.primary, galleryWorkDetails(card, t), activity.secondary].filter(Boolean).join(' · ');
              return (
                <button
                  key={card.id}
                  type="button"
                  className="gallery-album-card"
                  {...cover.attributes}
                  data-card-id={card.id}
                  data-file-label-node-id={card.id}
                  ref={(element) => {
                    if (element) {
                      cardElementMapRef.current.set(card.id, element);
                    } else {
                      cardElementMapRef.current.delete(card.id);
                    }
                  }}
                  onClick={event => {
                    guardGalleryOpen(event, card.id);
                    openCard(card);
                  }}
                  onPointerEnter={() => prefetchFileLabels(card.id)}
                  onFocus={() => prefetchFileLabels(card.id)}
                  onContextMenu={(event) => openCardContextMenu(event, card)}
                  title={description ? card.title + ' · ' + description : card.title}
                  aria-description={description || undefined}
                >
                  <span className="gallery-album-stack">
                    <span className="gallery-album-cover">
                      {cover.url ? (
                        <img key={cover.url} src={cover.url} alt="" loading="lazy" draggable={false} decoding="async" onError={cover.onError} />
                      ) : (
                        <span className="gallery-album-placeholder" aria-hidden="true">
                          {card.videoCount && !card.imageCount
                            ? <OutlineIcon name="play" variant="rounded" inheritColor />
                            : <OutlineIcon name="file-image" inheritColor />}
                        </span>
                      )}
                    </span>
                  </span>
                  <span className="gallery-album-caption">
                    <span className="gallery-album-title">{card.title}</span>
                    {card.cardKind === 'collection' ? (
                      <span className="gallery-album-badge">{t('archive.card.archive')}</span>
                    ) : null}
                    <FileLabelDots tags={badgesByNode.get(card.id)} />
                  </span>
                </button>
              );
            })}
          </div>}
          {error ? <div className="state-wrap state-error" role="alert">
            {t(error)}
            {error !== 'archive.state.invalid' && <ThemeButton onClick={next}>{t('common.retry')}</ThemeButton>}
          </div> : (loading || hasMore) && <div ref={sentinel} className="archive-load-more" role="status">
            {loading && t(cards.length ? 'archive.state.loadingMore' : 'archive.state.loading')}
          </div>}
        </section>
        <FloatingViewerDock label={t('viewer.kind.galleryArchive')} title={title} icon="folder" />
        {cards.length > 0 && zoomScale !== 1 && <ViewerResetButton onClick={resetZoom} />}
      </GalleryArchiveViewerWrapper>
      <ViewerContextMenu fallback={fallback} onClose={closeMenu} ariaLabel={t('archive.menu.actions')} />
    </>
  );
};

export default GalleryArchiveViewer;

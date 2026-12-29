import { useReadingActivity, inReadingViewport } from '../../hooks/useReadingActivity';
import { ImageMarkButton } from '../ImageMarkButton';
import { isLocalFileUrl } from '@/shared/local-file-preview';
import type { MessageKey } from '@/shared/i18n';
import { localizeApiError } from '@/service/request/localize-api-error';
import { useViewerTranslator } from '../useViewerTranslator';
import { isTextEditingKeyboardTarget } from '@/features/file-viewer/utils/media-keyboard-target';
import { useViewerZoomShortcuts } from '@/hooks/useViewerZoomShortcuts';
import { useWorkspaceViewerInput } from '@/contexts/viewer-input.context';
import React, { useState, MouseEvent, useEffect, useCallback, useMemo, useRef } from 'react';
import { Toast } from '@douyinfe/semi-ui';
import { ImageViewerWrapper } from './style';
import { ViewerContextMenu, useViewerContextMenu, type ViewerMenuItem } from '@/components/ui/context-menu/viewer-context-menu';
import { useLibraryDownload } from '@/features/file-explorer/hooks/useLibraryDownload';
import { ImageCornerLabels } from '../ImageCornerLabels';
import { useImageFileLabelMenu } from '@/features/file-labels/hooks/useFileLabelMenuItems';
import { useViewerFileLabelBadges } from '@/features/file-labels/hooks/useViewerFileLabelBadges';
import ImageCropOverlay from '../image-crop-overlay';
import {
  createDefaultCropSelection,
  getDisplayedImageBounds,
  getImageRectInContainer,
  isCropBoundsUsable,
  saveCroppedImageCopy,
  type CropBounds,
  type CropSelection,
} from '../../services/image-crop.service';
import {
  fetchNodeDetailById,
  getChildrenByNodeId,
} from '@/features/file-explorer/services/file.api';
import { buildFileFullName } from '@/utils/fileTreeSettings';
import { runtimeLogger } from '@/utils/runtimeLogger';
import { useViewerSession, type ViewerSessionAdapter } from '@/features/file-viewer/session';
import { useImageWheelGesture } from '@/features/file-viewer/hooks/use-image-wheel-gesture';
import ViewerResetButton from '@/components/ui/viewer-reset-button';
import { isImageViewTransformed } from '@/utils/image-wheel';
import {
  IMAGE_VIEWER_SESSION_ESTIMATED_BYTES,
  IMAGE_VIEWER_SESSION_SCHEMA_VERSION,
  parseImageViewerSessionSnapshot,
  type ImageViewerSessionSnapshot,
} from './image-viewer-session';

interface ImageViewerProps {
  accountScope: string | null;
  libraryId: number | null;
  nodeId?: number | null;
  url: string;
  fileName?: string | null;
  active?: boolean;
  contentRevision: string | null;
  reloadToken?: number;
  tabId: string;
}

interface Point {
  x: number;
  y: number;
}

type ViewerZoomShortcutAction = 'zoom-in' | 'zoom-out' | 'reset';

const MIN_ZOOM = 0.05;
const MAX_ZOOM = 10;
const RESTORE_RETRY_FRAMES = 6;

function normalizeExt(value?: string | null): string {
  return String(value || '').trim().toLowerCase().replace(/^\./, '');
}

function extFromFileName(fileName?: string | null): string {
  const raw = String(fileName || '').trim();
  const dotIndex = raw.lastIndexOf('.');
  return dotIndex >= 0 ? normalizeExt(raw.slice(dotIndex + 1)) : '';
}

function isHeicFile(fileName?: string | null): boolean {
  const ext = extFromFileName(fileName);
  return ext === 'heic' || ext === 'heif' || ext === 'heics' || ext === 'heifs';
}

const ImageViewer: React.FC<ImageViewerProps> = ({
  accountScope,
  libraryId,
  nodeId,
  url,
  fileName,
  active = true,
  contentRevision,
  reloadToken = 0,
  tabId,
}) => {
  const { t, translate } = useViewerTranslator();
  const [zoom, setZoom] = useState(1);
  const [offset, setOffset] = useState<Point>({ x: 0, y: 0 });
  const [naturalSize, setNaturalSize] = useState({ width: 0, height: 0 });
  const [previewUrl, setPreviewUrl] = useState('');
  const [previewError, setPreviewError] = useState<MessageKey | null>(null);
  const [unreadableImageUrl, setUnreadableImageUrl] = useState<string | null>(null);
  const [isPanMode, setIsPanMode] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [dragAnchor, setDragAnchor] = useState<Point>({ x: 0, y: 0 });
  const [rotateSteps, setRotateSteps] = useState(0);
  const [cropMode, setCropMode] = useState(false);
  const [cropBounds, setCropBounds] = useState<CropBounds | null>(null);
  const [cropSelection, setCropSelection] = useState<CropSelection | null>(null);
  const [cropApplying, setCropApplying] = useState(false);
  const { window: inputWindow, focused: inputFocused } = useWorkspaceViewerInput();
  const resourceKey = `${nodeId ?? ''}:${url}`;
  const { openMenu, closeMenu, fallback } = useViewerContextMenu(active, resourceKey, libraryId, reloadToken);
  const download = useLibraryDownload(active, libraryId, resourceKey, reloadToken);
  const withFileLabels = useImageFileLabelMenu(libraryId);
  const { badgesByNode } = useViewerFileLabelBadges(libraryId, active && !!nodeId, nodeId);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const imageRef = useRef<HTMLImageElement | null>(null);
  const imageNaturalRef = useRef({ width: 0, height: 0 });
  const activeRef = useRef(active);
  const cropping = useRef(false);
  cropping.current = cropMode || cropApplying;
  const loadedResourceUrlRef = useRef('');
  const offsetRef = useRef<Point>({ x: 0, y: 0 });
  const pendingSessionRestoreRef = useRef<{
    resourceUrl: string;
    snapshot: ImageViewerSessionSnapshot;
  } | null>(null);
  const rotateStepsRef = useRef(0);
  const zoomRef = useRef(1);
  activeRef.current = active;
  offsetRef.current = offset;
  rotateStepsRef.current = rotateSteps;
  zoomRef.current = zoom;
  const isHeic = useMemo(() => isHeicFile(fileName), [fileName]);
  const imageUrl = isHeic ? previewUrl : url;
  const previewPending = isHeic && !imageUrl && !previewError;

  const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max);

  const applySessionSnapshot = useCallback((snapshot: ImageViewerSessionSnapshot) => {
    const container = containerRef.current;
    const viewportWidth = Math.round(container?.clientWidth ?? 0);
    const viewportHeight = Math.round(container?.clientHeight ?? 0);
    const nextOffset = {
      x: snapshot.offsetRatioX != null && viewportWidth > 0
        ? snapshot.offsetRatioX * viewportWidth
        : snapshot.offsetX,
      y: snapshot.offsetRatioY != null && viewportHeight > 0
        ? snapshot.offsetRatioY * viewportHeight
        : snapshot.offsetY,
    };
    zoomRef.current = snapshot.zoom;
    offsetRef.current = nextOffset;
    rotateStepsRef.current = snapshot.rotateSteps;
    setZoom(snapshot.zoom);
    setOffset(nextOffset);
    setRotateSteps(snapshot.rotateSteps);
  }, []);

  const resetTransformState = useCallback(() => {
    zoomRef.current = 1;
    offsetRef.current = { x: 0, y: 0 };
    rotateStepsRef.current = 0;
    setZoom(1);
    setOffset({ x: 0, y: 0 });
    setRotateSteps(0);
    setIsDragging(false);
    setIsPanMode(false);
    setCropMode(false);
    setCropBounds(null);
    setCropSelection(null);
  }, []);

  const captureImageSnapshot = useCallback((): ImageViewerSessionSnapshot | null => {
    if (imageNaturalRef.current.width <= 0 || imageNaturalRef.current.height <= 0) return null;
    const container = containerRef.current;
    const viewportWidth = Math.round(container?.clientWidth ?? 0);
    const viewportHeight = Math.round(container?.clientHeight ?? 0);
    return {
      zoom: zoomRef.current,
      offsetX: offsetRef.current.x,
      offsetY: offsetRef.current.y,
      offsetRatioX: viewportWidth > 0 ? offsetRef.current.x / viewportWidth : null,
      offsetRatioY: viewportHeight > 0 ? offsetRef.current.y / viewportHeight : null,
      rotateSteps: rotateStepsRef.current,
    };
  }, []);

  const restorePendingSnapshot = useCallback((attempt = 0) => {
    const pending = pendingSessionRestoreRef.current;
    const container = containerRef.current;
    if (!container || !pending || pending.resourceUrl !== url || loadedResourceUrlRef.current !== url) return;
    if ((!container.clientWidth || !container.clientHeight) && attempt < RESTORE_RETRY_FRAMES) {
      requestAnimationFrame(() => restorePendingSnapshot(attempt + 1));
      return;
    }
    pendingSessionRestoreRef.current = null;
    applySessionSnapshot(pending.snapshot);
  }, [applySessionSnapshot, url]);

  const restoreImageSnapshot = useCallback((payload: ImageViewerSessionSnapshot) => {
    const snapshot = parseImageViewerSessionSnapshot(payload);
    if (!snapshot) return;
    pendingSessionRestoreRef.current = { resourceUrl: url, snapshot };
    restorePendingSnapshot();
  }, [restorePendingSnapshot, url]);

  const sessionAdapter = useMemo<ViewerSessionAdapter<ImageViewerSessionSnapshot>>(() => ({
    capture: captureImageSnapshot,
    restore: restoreImageSnapshot,
    suspend: () => undefined,
    resume: () => undefined,
    estimateSnapshotBytes: () => IMAGE_VIEWER_SESSION_ESTIMATED_BYTES,
    estimateHotCostUnits: () => {
      const { width, height } = imageNaturalRef.current;
      // Decoding is driven by pixel count, not the size of the compressed file.
      return Math.max(2, Math.ceil(width * height / (4 * 1024 * 1024)));
    },
    getPinReasons: () => activeRef.current ? ['active'] : cropping.current ? ['busy'] : [],
  }), [captureImageSnapshot, restoreImageSnapshot]);

  const { notifyRetentionChanged, waitForInitialRestore } = useViewerSession({
    accountScope,
    active,
    adapter: sessionAdapter,
    contentRevision,
    libraryId,
    nodeId: nodeId ?? null,
    reloadToken,
    schemaVersion: IMAGE_VIEWER_SESSION_SCHEMA_VERSION,
    tabId,
    viewerKind: 'image',
  });
  useEffect(() => {
    notifyRetentionChanged();
  }, [cropMode, cropApplying, naturalSize, notifyRetentionChanged]);

  const resetView = useCallback(() => {
    pendingSessionRestoreRef.current = null;
    resetTransformState();
  }, [resetTransformState]);

  const rotateCounterclockwise = useCallback(() => {
    if (cropMode) return;
    setRotateSteps(prev => (prev + 1) % 4);
  }, [cropMode]);

  const handleImageLoad = useCallback((e: React.SyntheticEvent<HTMLImageElement>) => {
    const img = e.currentTarget;
    const size = { width: img.naturalWidth, height: img.naturalHeight };
    imageNaturalRef.current = size;
    setNaturalSize(size);
    loadedResourceUrlRef.current = url;
    restorePendingSnapshot();
  }, [restorePendingSnapshot, url]);

  // Reset before a cached image's load event. A passive reset can erase its
  // natural size, making the new view impossible to snapshot or release.
  React.useLayoutEffect(() => {
    loadedResourceUrlRef.current = '';
    if (pendingSessionRestoreRef.current?.resourceUrl !== url) {
      pendingSessionRestoreRef.current = null;
    }
    setNaturalSize(previous => previous.width || previous.height ? { width: 0, height: 0 } : previous);
    resetTransformState();
    imageNaturalRef.current = { width: 0, height: 0 };
  }, [resetTransformState, url]);

  useEffect(() => {
    setUnreadableImageUrl(null);
  }, [reloadToken, url]);

  useEffect(() => {
    let cancelled = false;
    setPreviewUrl('');
    setPreviewError(null);
    if (!isHeic) {
      return () => {
        cancelled = true;
      };
    }

    const api = window.electronAPI?.prepareImagePreview;
    if (!api) {
      setPreviewError('viewer.image.heicUnsupported');
      return () => {
        cancelled = true;
      };
    }

    async function preparePreview() {
      try {
        const result = await api({
          nodeId: nodeId || undefined,
          url,
          fileName: fileName || undefined,
          ext: extFromFileName(fileName),
          mimeType: 'image/heic',
        });
        const nextPreviewUrl = result?.previewUrl || result?.previewDataUrl || '';
        if (!result?.ok || !nextPreviewUrl) {
          throw new Error(result?.error || 'HEIC preview preparation failed');
        }
        if (!cancelled) {
          setPreviewUrl(nextPreviewUrl);
          setPreviewError(null);
        }
      } catch (error: any) {
        runtimeLogger.warn('普通图片查看器生成 HEIC 预览失败:', error);
        if (!cancelled) {
          setPreviewError('viewer.image.heicFailed');
        }
      }
    }

    void preparePreview();
    return () => {
      cancelled = true;
    };
  }, [fileName, isHeic, nodeId, url]);

  useImageWheelGesture({
    stageRef: containerRef,
    imageRef,
    zoomRef,
    offsetRef,
    active,
    blocked: cropMode || cropApplying || Boolean(fallback),
    rotateSteps,
    minZoom: MIN_ZOOM,
    maxZoom: MAX_ZOOM,
    setZoom,
    setOffset,
  });

  // 鼠标按下：左键或中键直接拖拽平移
  const handleMouseDown = useCallback((e: MouseEvent) => {
    if (cropMode || !imageUrl) return;
    if (e.button === 0 || e.button === 1) {
      e.preventDefault();
      setIsDragging(true);
      setDragAnchor({ x: e.clientX - offset.x, y: e.clientY - offset.y });
    }
  }, [cropMode, imageUrl, offset]);

  // 鼠标移动
  const handleMouseMove = useCallback((e: MouseEvent) => {
    if (cropMode) return;
    if (isDragging) {
      setOffset({
        x: e.clientX - dragAnchor.x,
        y: e.clientY - dragAnchor.y
      });
    }
  }, [cropMode, isDragging, dragAnchor]);

  // 鼠标松开
  const handleMouseUp = useCallback(() => {
    setIsDragging(false);
  }, []);

  const enterCropMode = useCallback(() => {
    if (!nodeId || nodeId <= 0) {
      Toast.warning(translate('viewer.image.cropMissingNode'));
      return;
    }
    if (!imageUrl || naturalSize.width <= 0 || naturalSize.height <= 0) {
      Toast.warning(translate('viewer.image.notLoaded'));
      return;
    }
    if (rotateSteps !== 0) {
      Toast.warning(translate('viewer.image.cropRotated'));
      return;
    }
    const nextBounds = getDisplayedImageBounds(containerRef.current, imageRef.current);
    if (!isCropBoundsUsable(nextBounds)) {
      Toast.warning(translate('viewer.image.cropSmall'));
      return;
    }
    setIsDragging(false);
    setIsPanMode(false);
    setCropBounds(nextBounds);
    setCropSelection(createDefaultCropSelection(nextBounds));
    setCropMode(true);
  }, [imageUrl, naturalSize.height, naturalSize.width, nodeId, rotateSteps, translate]);

  const cancelCropMode = useCallback(() => {
    if (cropApplying) return;
    setCropMode(false);
    setCropBounds(null);
    setCropSelection(null);
  }, [cropApplying]);

  const applyCrop = useCallback(async () => {
    if (!nodeId || !imageUrl || !cropSelection) return;
    const imageRect = getImageRectInContainer(containerRef.current, imageRef.current);
    if (!imageRect) {
      Toast.warning(translate('viewer.image.cropPositionUnavailable'));
      return;
    }

    setCropApplying(true);
    try {
      const detail = await fetchNodeDetailById(nodeId);
      const parentId = Number(detail.parentId);
      const libraryId = Number(detail.libraryId);
      if (!Number.isFinite(parentId) || parentId <= 0 || !Number.isFinite(libraryId) || libraryId <= 0) {
        throw new Error('当前图片目录信息异常');
      }
      const siblings = await getChildrenByNodeId(parentId, libraryId);
      const existingNames = siblings
        .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
        .map(item => buildFileFullName(String(item.name || ''), item.ext as string | undefined))
        .filter(Boolean);
      await saveCroppedImageCopy({
        beforeNodeId: nodeId,
        existingNames,
        imageRect,
        libraryId,
        naturalSize: imageNaturalRef.current,
        parentId,
        selection: cropSelection,
        sourceFileName: fileName,
        sourceUrl: imageUrl,
      });
      Toast.success(translate('viewer.image.cropSaved'));
      setCropMode(false);
      setCropBounds(null);
      setCropSelection(null);
    } catch (error: any) {
      runtimeLogger.error('保存裁剪图片失败:', error);
      Toast.error(localizeApiError(error, translate, translate('viewer.image.cropFailed')));
    } finally {
      setCropApplying(false);
    }
  }, [cropSelection, fileName, imageUrl, nodeId, translate]);

  const handleContextMenu = (event: MouseEvent) => {
    if (cropMode || cropApplying) {
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    const canCrop = Boolean(nodeId && nodeId > 0 && imageUrl)
      && rotateSteps === 0
      && naturalSize.width > 0 && naturalSize.height > 0
      && isCropBoundsUsable(getDisplayedImageBounds(containerRef.current, imageRef.current));
    const items: ViewerMenuItem[] = [
      { key: 'reset-view', label: t('viewer.image.reset'), actionIcon: 'reset-view', onClick: resetView },
      { key: 'rotate-left', label: t('viewer.image.rotateLeft'), actionIcon: 'rotate-left', onClick: rotateCounterclockwise },
    ];
    if (isLocalFileUrl(url)) return openMenu(event, items);
    items.push(
      { key: 'crop', label: t('viewer.image.cropCopy'), actionIcon: 'crop', disabled: !canCrop, onClick: enterCropMode },
      { type: 'divider', key: 'image-tools-divider' },
      { key: 'copy-link', label: t('viewer.image.copyLink'), actionIcon: 'link', onClick: () => navigator.clipboard.writeText(url) },
    );
    if (nodeId && nodeId > 0 && libraryId && libraryId > 0) {
      items.push({
        key: 'download', label: t('files.menu.download'), actionIcon: 'download',
        onClick: () => download({ id: nodeId, type: 'file', name: fileName }),
      });
      openMenu(event, withFileLabels(items, nodeId, fileName ?? undefined));
      return;
    }
    openMenu(event, items);
  };

  useEffect(() => {
    if (active) return;
    setIsDragging(false);
    setIsPanMode(false);
    setCropMode(false);
    setCropBounds(null);
    setCropSelection(null);
  }, [active]);

  const applyViewerZoomShortcut = useCallback((action: ViewerZoomShortcutAction) => {
    if (!active || cropMode) return;
    if (action === 'zoom-in') {
      setZoom(s => clamp(s * 1.15, MIN_ZOOM, MAX_ZOOM));
      return;
    }
    if (action === 'zoom-out') {
      setZoom(s => clamp(s / 1.15, MIN_ZOOM, MAX_ZOOM));
      return;
    }
    resetView();
  }, [active, cropMode, resetView]);

  // 空格键平移 + 快捷键缩放
  useEffect(() => {
    if (!active || !inputFocused || !inputWindow) {
      setIsPanMode(false);
      setIsDragging(false);
      return;
    }
    const handleKeyDown = (e: KeyboardEvent) => {
      if (fallback || e.defaultPrevented || isTextEditingKeyboardTarget(e.target)) return;
      if (e.code === 'Space' && !e.repeat) {
        if (!cropMode) {
          e.preventDefault();
          setIsPanMode(true);
        }
        return;
      }

      if (e.key === 'Escape' && cropMode) {
        e.preventDefault();
        cancelCropMode();
        return;
      }

    };

    const handleKeyUp = (e: KeyboardEvent) => {
      if (!active) return;
      if (e.code === 'Space') {
        setIsPanMode(false);
        setIsDragging(false);
      }
    };

    inputWindow.addEventListener('keydown', handleKeyDown, { capture: true });
    inputWindow.addEventListener('keyup', handleKeyUp);
    return () => {
      inputWindow.removeEventListener('keydown', handleKeyDown, { capture: true } as EventListenerOptions);
      inputWindow.removeEventListener('keyup', handleKeyUp);
    };
  }, [active, inputFocused, inputWindow, cancelCropMode, cropMode, fallback]);

  useViewerZoomShortcuts(active && !cropMode, applyViewerZoomShortcut, true);
  const loaded = !!imageUrl && unreadableImageUrl !== imageUrl && naturalSize.width > 0 && !cropMode;
  const reading = useReadingActivity({
    accountScope, libraryId, workId: nodeId ?? null, itemId: nodeId ?? null, active, ready: loaded, waitForInitialRestore,
    generation: reloadToken, pageKey: resourceKey,
    viewport: () => containerRef.current,
    read: () => inReadingViewport(imageRef.current, containerRef.current) ? { kind: 'image' } : undefined,
    locate: (id, anchor) => id === nodeId && anchor.kind === 'image' ? 'located' : 'invalid',
  });
  const showReset = !!imageUrl && unreadableImageUrl !== imageUrl && !cropMode && isImageViewTransformed(zoom, offset, rotateSteps);
  // Size the layout box to the stage so the compositor never needs an original-size layer to fit the image.
  const fittedWidth = naturalSize.height > 0
    ? `min(100cqw, ${100 * naturalSize.width / naturalSize.height}cqh)`
    : undefined;

  return (
    <ImageViewerWrapper
      onContextMenu={handleContextMenu}
      data-scroll-under-tabs={cropMode ? undefined : 'viewer'}
      data-cropping={cropMode || undefined}
      className={`${imageUrl && !cropMode ? 'can-pan' : ''} ${isPanMode ? 'space-pan' : ''} ${isDragging ? 'is-panning' : ''}`}
    >
      <div
        ref={containerRef}
        className="image-container"
        aria-busy={previewPending}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onMouseLeave={handleMouseUp}
      >
        {imageUrl && unreadableImageUrl !== imageUrl ? (
          <img
            ref={imageRef}
            src={imageUrl}
            draggable={isLocalFileUrl(url) ? false : undefined}
            decoding="async"
            alt={fileName || t('viewer.image.alt')}
            className="viewer-image"
            onLoad={handleImageLoad}
            onError={() => setUnreadableImageUrl(imageUrl)}
            style={{
              width: fittedWidth,
              '--preview-image-scale': zoom,
              transform: `translate(${offset.x}px, ${offset.y}px) scale(${zoom}) rotate(${-90 * rotateSteps}deg)`,
            } as React.CSSProperties}
          />
        ) : previewPending ? null : (
          <div className="image-preview-placeholder" role="alert">{t(previewError ?? 'viewer.image.unavailable')}</div>
        )}
        {nodeId && imageUrl && unreadableImageUrl !== imageUrl && !cropMode ? (
          <ImageCornerLabels
            tags={badgesByNode.get(nodeId)}
            stageRef={containerRef}
            imageRef={imageRef}
            zoom={zoom}
            offset={offset}
            rotateSteps={rotateSteps}
          />
        ) : null}
        {cropMode ? (
          <ImageCropOverlay
            applying={cropApplying}
            bounds={cropBounds}
            selection={cropSelection}
            actions={{ onApply: applyCrop, onCancel: cancelCropMode }}
            onSelectionChange={setCropSelection}
          />
        ) : null}
      </div>

      {loaded && reading.target && <ImageMarkButton target={reading.target} anchor={{ kind: 'image' }} />}
      {showReset && <ViewerResetButton onClick={resetView} />}

      <ViewerContextMenu fallback={fallback} onClose={closeMenu} className="directory-context-menu" />
    </ImageViewerWrapper>
  );
};

export default ImageViewer;

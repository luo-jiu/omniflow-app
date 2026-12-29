import { ActivityMarkButton, formatActivity, useActivitySummaries } from '@/features/personal-activity';
import { loadMediaResume, validMediaPosition } from '../../services/media-resume';
import { restoreGalleryVideo, type GalleryVideoSelection } from './gallery-video-resume';
import { ArchiveActivity } from '@/features/archive-viewer/components/ArchiveActivity';
import { useReadingActivity, inReadingViewport } from '../../hooks/useReadingActivity';
import { ImageMarkButton } from '../ImageMarkButton';
import { isTextEditingKeyboardTarget } from '@/features/file-viewer/utils/media-keyboard-target';
import { useViewerZoomShortcuts } from '@/hooks/useViewerZoomShortcuts';
import { useViewerLayoutWindow, useWorkspaceViewerInput } from '@/contexts/viewer-input.context';
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Button, Modal, Toast, Tooltip } from '@douyinfe/semi-ui';
import { useLibraryWorkspaceControls } from '@/contexts/library-workspace-controls.context';
import { useImageFileLabelMenu, usePrefetchFileLabelMenu } from '@/features/file-labels/hooks/useFileLabelMenuItems';
import { useViewerFileLabelBadges } from '@/features/file-labels/hooks/useViewerFileLabelBadges';
import { CardFileLabelDots } from '@/features/file-labels/components/FileLabelDots';
import { ImageCornerLabels } from '../ImageCornerLabels';
import OutlineIcon from '@/components/ui/outline-icon';
import ViewerResetButton from '@/components/ui/viewer-reset-button';
import { ViewerContextMenu, useViewerContextMenu, type ViewerMenuAction } from '@/components/ui/context-menu/viewer-context-menu';
import { buildViewerNodeMenu } from '@/features/file-viewer/viewer-node-menu';
import { GalleryViewerWrapper } from './style';
import { retainGalleryThumbnail } from './gallery-thumbnail-retention';
import { useImageThumbnails } from '@/features/file-viewer/hooks/use-image-thumbnails';
import { useVideoAmbience } from '@/features/file-viewer/hooks/use-video-ambience';
import {
  GALLERY_VIEWER_SESSION_ESTIMATED_BYTES,
  GALLERY_VIEWER_SESSION_SCHEMA_VERSION,
  parseGalleryViewerSessionSnapshot,
  resolveGalleryGridRestoreScrollTop,
  type GalleryViewerSessionSnapshot,
} from './gallery-viewer-session';
import ImageCropOverlay from '../image-crop-overlay';
import {
  batchGetFileLinks,
  getChildrenByNodeId,
} from '@/features/file-explorer/services/file.api';
import { useLibraryDownload } from '@/features/file-explorer/hooks/useLibraryDownload';
import { useNodePropertiesOverlay } from '@/features/file-explorer/hooks/useNodePropertiesOverlay';
import { locateNodeInDirectoryTree } from '@/features/file-explorer/services/tree-locate';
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
  mountGlobalVideoElement,
  parkGlobalVideoElement,
} from '@/features/file-viewer/services/global-video-elements';
import { floatingVideoService } from '@/features/file-viewer/services/floating-video.service';
import { subscribeLibraryFileContentChanged } from '@/features/file-viewer/services/file-content-events';
import {
  FLOATING_VIDEO_RETENTION_PIP_MASK,
  FLOATING_VIDEO_RETENTION_PLAYING_MASK,
  FLOATING_VIDEO_RETENTION_SESSION_MASK,
  readOwnedFloatingVideoRetentionPinMask,
} from '@/features/file-viewer/services/floating-video-retention';
import { isLibraryWorkspaceRoute } from '@/features/file-viewer/utils/media-route';
import { buildFileFullName } from '@/utils/fileTreeSettings';
import { runtimeLogger } from '@/utils/runtimeLogger';
import { localizeApiError } from '@/service/request/localize-api-error';
import { useLiveI18n } from '@/shared/i18n/react';
import { useViewerSession, type ViewerSessionAdapter } from '@/features/file-viewer/session';
import { useImageWheelGesture } from '@/features/file-viewer/hooks/use-image-wheel-gesture';
import { isImageViewTransformed } from '@/utils/image-wheel';
import { useCardGridZoom } from '@/hooks/useCardGridZoom';
import { API_CONFIG } from '@/config/api';

interface GalleryViewerProps {
  accountScope: string | null;
  contentRevision: string | null;
  folderNodeId: number | null;
  fileName?: string | null;
  libraryId: number | null;
  active?: boolean;
  reloadToken?: number;
  tabId: string;
}

interface GalleryChildNode {
  id: number;
  name: string;
  ext?: string;
  mimeType?: string;
  type: 'dir' | 'file' | number | string;
}

interface GalleryMediaItem {
  id: number;
  title: string;
  ext?: string;
  mimeType?: string;
  kind: 'image' | 'video';
}

interface Point {
  x: number;
  y: number;
}

interface VideoRuntimeState {
  isPlaying: boolean;
  currentTime: number;
  duration: number;
  width?: number;
  height?: number;
}

interface ImageLoadAttempt {
  revision: number;
  status: 'requesting' | 'loading' | 'failed' | 'ready';
}

type ViewerZoomShortcutAction = 'zoom-in' | 'zoom-out' | 'reset';

const IMAGE_EXTENSIONS = new Set(['jpg', 'jpeg', 'png', 'gif', 'bmp', 'webp', 'svg', 'avif', 'heic', 'heif', 'heics', 'heifs']);
const VIDEO_EXTENSIONS = new Set([
  'mp4',
  'm4v',
  'webm',
  'mkv',
  'mov',
  'avi',
  'flv',
  'hlv',
  'f4v',
  'mpeg',
  'mpg',
  'wmv',
  'asf',
  'movie',
  'divx',
  'mpeg4',
  'vid',
  'ogv',
  '3gp',
]);
const KEEP_ALIVE_IMAGE_LIMIT = 12;
const GRID_BASE_CARD_WIDTH = 160;
const GRID_MIN_CARD_SCALE = 0.88;
const GRID_GAP = 12;
const GRID_HORIZONTAL_PADDING = 48;
const GALLERY_LINK_EXPIRY_MINUTES = 240;
const IMAGE_ZOOM_MIN = 0.2;
const IMAGE_ZOOM_MAX = 6;
function pushLimitedId(prev: Set<number>, id: number, limit: number): Set<number> {
  const next = new Set(prev);
  if (next.has(id)) {
    next.delete(id);
  }
  next.add(id);
  while (next.size > limit) {
    const oldest = next.values().next().value;
    if (oldest === undefined) break;
    next.delete(oldest);
  }
  return next;
}

function normalizeExt(ext?: string): string {
  return String(ext || '').trim().toLowerCase().replace(/^\./, '');
}

function isHiddenNodeName(name?: string, ext?: string): boolean {
  const trimmedName = String(name || '').trim();
  if (trimmedName.startsWith('.')) return true;
  return trimmedName.length === 0 && normalizeExt(ext).length > 0;
}

function isFileNode(item: GalleryChildNode): boolean {
  return String(item.type) === 'file' || Number(item.type) === 1;
}

function resolveMediaKind(item: GalleryChildNode): GalleryMediaItem['kind'] | null {
  if (!isFileNode(item) || isHiddenNodeName(item.name, item.ext)) {
    return null;
  }
  const mimeType = String(item.mimeType || '').split(';')[0].trim().toLowerCase();
  const ext = normalizeExt(item.ext);
  // A .ts source file must not shift gallery positions. Transport streams carry a video MIME.
  if (ext === 'ts') return mimeType.startsWith('video/') ? 'video' : null;
  if (mimeType.startsWith('image/')) return 'image';
  if (mimeType.startsWith('video/') || mimeType === 'application/vnd.apple.mpegurl') return 'video';
  if (IMAGE_EXTENSIONS.has(ext)) return 'image';
  if (VIDEO_EXTENSIONS.has(ext)) return 'video';
  return null;
}

function isHeicMediaItem(item?: GalleryMediaItem | null): boolean {
  if (!item || item.kind !== 'image') return false;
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

function normalizeGalleryTitle(fileName?: string | null): string {
  const raw = String(fileName || '').trim();
  if (!raw) return '图集';
  if (raw.toUpperCase().startsWith('GALLERY ·')) {
    const stripped = raw.replace(/^GALLERY\s*·\s*/iu, '').trim();
    return stripped || '图集';
  }
  return raw;
}

function formatTime(value: number): string {
  const safe = Number.isFinite(value) && value > 0 ? Math.floor(value) : 0;
  const minutes = Math.floor(safe / 60);
  const seconds = safe % 60;
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

function resolveGridLayout(viewportWidth: number, scale: number) {
  const contentWidth = Math.max(Math.floor(viewportWidth - GRID_HORIZONTAL_PADDING), 0);
  const targetCardWidth = Math.round(GRID_BASE_CARD_WIDTH * scale);
  const minCardWidth = Math.ceil(targetCardWidth * GRID_MIN_CARD_SCALE);
  if (contentWidth <= 0) {
    return { cardWidth: targetCardWidth, columns: 1 };
  }
  const columns = Math.max(1, Math.floor((contentWidth + GRID_GAP) / (minCardWidth + GRID_GAP)));
  const computedWidth = (contentWidth - (columns - 1) * GRID_GAP) / columns;
  const cardWidth = columns === 1
    ? Math.max(1, Math.min(targetCardWidth, contentWidth))
    : clamp(Math.floor(computedWidth), minCardWidth, targetCardWidth);
  return { cardWidth, columns };
}

const GalleryViewer: React.FC<GalleryViewerProps> = ({
  accountScope,
  contentRevision,
  folderNodeId,
  fileName,
  libraryId,
  active = true,
  reloadToken = 0,
  tabId,
}) => {
  const { locale, t, translate } = useLiveI18n();
  const { registerGalleryGridReturn } = useLibraryWorkspaceControls();
  const title = useMemo(() => normalizeGalleryTitle(fileName), [fileName]);
  const galleryScopeKey = JSON.stringify([accountScope, libraryId, folderNodeId, reloadToken]);
  const [items, setItems] = useState<GalleryMediaItem[]>([]);
  const [linkMap, setLinkMap] = useState<Map<number, string>>(() => new Map());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [activeIndex, setActiveIndex] = useState<number | null>(null);
  const [loadedThumbUrls, setLoadedThumbUrls] = useState<Map<number, string>>(() => new Map());
  const [retainedThumbnails, setRetainedThumbnails] = useState<Map<number, number>>(() => new Map());
  const [imageLoadAttempts, setImageLoadAttempts] = useState<Map<number, ImageLoadAttempt>>(() => new Map());
  const [imageZoom, setImageZoom] = useState(1);
  const [imageRotateSteps, setImageRotateSteps] = useState(0);
  const [imageOffset, setImageOffset] = useState<Point>({ x: 0, y: 0 });
  const [imageNaturalSize, setImageNaturalSize] = useState({ width: 0, height: 0 });
  const [isImageDragging, setIsImageDragging] = useState(false);
  const [imageDragAnchor, setImageDragAnchor] = useState<Point>({ x: 0, y: 0 });
  const [cropMode, setCropMode] = useState(false);
  const [cropBounds, setCropBounds] = useState<CropBounds | null>(null);
  const [cropSelection, setCropSelection] = useState<CropSelection | null>(null);
  const [cropApplying, setCropApplying] = useState(false);
  const [videoState, setVideoState] = useState<VideoRuntimeState>({
    isPlaying: false,
    currentTime: 0,
    duration: 0,
  });
  const [metadataVisible, setMetadataVisible] = useState(false);
  const [imagePreviewMap, setImagePreviewMap] = useState<Map<number, string>>(() => new Map());
  const [keptImageIds, setKeptImageIds] = useState<Set<number>>(() => new Set());
  const [gridScrollTop, setGridScrollTop] = useState(0);
  const [gridViewportHeight, setGridViewportHeight] = useState(0);
  const [gridColumnCount, setGridColumnCount] = useState(1);
  const [gridCardWidth, setGridCardWidth] = useState(GRID_BASE_CARD_WIDTH);
  const imageLoadAttemptsRef = useRef(imageLoadAttempts);
  const requestedLinkIdsRef = useRef<Set<number>>(new Set());
  const linkMapRef = useRef<Map<number, string>>(new Map());
  const imagePreviewMapRef = useRef<Map<number, string>>(new Map());
  const requestedImagePreviewIdsRef = useRef<Set<number>>(new Set());
  const requestedImagePreviewGenerationsRef = useRef<Map<number, number>>(new Map());
  const mountedRef = useRef(false);
  const previewGenerationRef = useRef(0);
  const gridScrollRef = useRef<HTMLDivElement | null>(null);
  const activeItem = activeIndex === null ? null : items[activeIndex] ?? null;
  const activeImageId = activeItem?.kind === 'image' ? activeItem.id : undefined;
  const { containerRef: labelViewportRef, badgesByNode } = useViewerFileLabelBadges(
    libraryId, active && (activeIndex === null || activeImageId !== undefined), activeImageId,
  );
  const setGridScrollRef = useCallback((element: HTMLDivElement | null) => {
    gridScrollRef.current = element;
    labelViewportRef(element);
  }, [labelViewportRef]);
  const gridScrollTopRef = useRef(0);
  const gridScrollRatioRef = useRef<number | null>(null);
  const gridScrollFrameRef = useRef<number | null>(null);
  const gridRestoreFrameRef = useRef<number | null>(null);
  const detailRootRef = useRef<HTMLDivElement | null>(null);
  const imageStageRef = useRef<HTMLDivElement | null>(null);
  const detailImageRef = useRef<HTMLImageElement | null>(null);
  const videoHostRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const videoMountTokenRef = useRef<number | null>(null);
  const activeRef = useRef(active);
  const cropping = useRef(false);
  cropping.current = cropMode || cropApplying;
  const activeIndexRef = useRef<number | null>(activeIndex);
  const loadedGalleryScopeRef = useRef<string | null>(null);
  const gridCardWidthRef = useRef(gridCardWidth);
  const gridColumnCountRef = useRef(gridColumnCount);
  const imageOffsetRef = useRef(imageOffset);
  const imageRotateStepsRef = useRef(imageRotateSteps);
  const imageZoomRef = useRef(imageZoom);
  const itemsRef = useRef<GalleryMediaItem[]>(items);
  const pendingGridRestoreRef = useRef<GalleryViewerSessionSnapshot | null>(null);
  const pendingImageRestoreRef = useRef<{
    itemId: number;
    snapshot: GalleryViewerSessionSnapshot;
  } | null>(null);
  const pendingSessionRestoreRef = useRef<{
    resourceNodeId: number | null;
    snapshot: GalleryViewerSessionSnapshot;
  } | null>(null);
  const activeImageAttempt = activeItem?.kind === 'image' ? imageLoadAttempts.get(activeItem.id) : undefined;
  const { window: inputWindow, focused: inputFocused } = useWorkspaceViewerInput();
  const layoutWindow = useViewerLayoutWindow();
  const frameWindow = inputWindow ?? globalThis;
  const { openMenu, closeMenu, fallback } = useViewerContextMenu(active, activeItem?.id ?? folderNodeId, libraryId, reloadToken);
  const download = useLibraryDownload(active, libraryId, activeItem?.id ?? folderNodeId, reloadToken);
  const withFileLabels = useImageFileLabelMenu(libraryId);
  const prefetchFileLabels = usePrefetchFileLabelMenu(libraryId);
  const { showNodeProperties } = useNodePropertiesOverlay({ libraryId });
  const activeUrl = activeItem ? linkMap.get(activeItem.id) || '' : '';
  const activeImageUnavailable = activeImageAttempt?.status === 'failed' || activeImageAttempt?.status === 'requesting';
  const activeDisplayUrl = activeImageUnavailable ? ''
    : activeItem && isHeicMediaItem(activeItem) ? imagePreviewMap.get(activeItem.id) || '' : activeUrl;
  const activeVideoKey = activeItem?.kind === 'video'
    ? `gallery-video:${tabId}:${activeItem.id}`
    : null;
  activeRef.current = active;
  activeIndexRef.current = activeIndex;
  gridCardWidthRef.current = gridCardWidth;
  gridColumnCountRef.current = gridColumnCount;
  imageOffsetRef.current = imageOffset;
  imageRotateStepsRef.current = imageRotateSteps;
  imageZoomRef.current = imageZoom;
  itemsRef.current = items;

  const applyImageSessionSnapshot = useCallback((snapshot: GalleryViewerSessionSnapshot) => {
    const stage = imageStageRef.current;
    const viewportWidth = Math.round(stage?.clientWidth ?? 0);
    const viewportHeight = Math.round(stage?.clientHeight ?? 0);
    const nextOffset = {
      x: snapshot.imageOffsetRatioX != null && viewportWidth > 0
        ? snapshot.imageOffsetRatioX * viewportWidth
        : snapshot.imageOffsetX,
      y: snapshot.imageOffsetRatioY != null && viewportHeight > 0
        ? snapshot.imageOffsetRatioY * viewportHeight
        : snapshot.imageOffsetY,
    };
    imageZoomRef.current = snapshot.imageZoom;
    imageRotateStepsRef.current = snapshot.imageRotateSteps;
    imageOffsetRef.current = nextOffset;
    setImageZoom(snapshot.imageZoom);
    setImageRotateSteps(snapshot.imageRotateSteps);
    setImageOffset(nextOffset);
  }, []);

  const applyRestoredSnapshot = useCallback((
    snapshot: GalleryViewerSessionSnapshot,
    targetItems: GalleryMediaItem[],
  ) => {
    const restoredIndex = snapshot.activeItemId == null
      ? null
      : targetItems.findIndex(item => item.id === snapshot.activeItemId);
    const nextActiveIndex = restoredIndex != null && restoredIndex >= 0 ? restoredIndex : null;
    const nextActiveItem = nextActiveIndex == null ? null : targetItems[nextActiveIndex] ?? null;
    pendingSessionRestoreRef.current = null;
    pendingGridRestoreRef.current = snapshot;
    pendingImageRestoreRef.current = nextActiveItem?.kind === 'image'
      ? { itemId: nextActiveItem.id, snapshot }
      : null;
    gridScrollTopRef.current = snapshot.gridScrollTop;
    gridScrollRatioRef.current = snapshot.gridScrollRatio;
    setGridScrollTop(snapshot.gridScrollTop);
    setActiveIndex(nextActiveIndex);
    setImageNaturalSize({ width: 0, height: 0 });
    setIsImageDragging(false);
    setCropMode(false);
    setCropBounds(null);
    setCropSelection(null);
    setMetadataVisible(false);
  }, []);

  const captureGallerySnapshot = useCallback((): GalleryViewerSessionSnapshot | null => {
    if (loadedGalleryScopeRef.current !== galleryScopeKey) return null;
    const currentItems = itemsRef.current;
    const currentIndex = activeIndexRef.current;
    const currentItem = currentIndex == null ? null : currentItems[currentIndex] ?? null;
    const grid = gridScrollRef.current;
    const pendingGridRestore = pendingGridRestoreRef.current;
    const scrollTop = grid
      ? grid.scrollTop
      : pendingGridRestore?.gridScrollTop ?? gridScrollTopRef.current;
    const maxScrollable = grid ? Math.max(grid.scrollHeight - grid.clientHeight, 0) : 0;
    const gridScrollRatio = maxScrollable > 0
      ? scrollTop / maxScrollable
      : pendingGridRestore?.gridScrollRatio ?? gridScrollRatioRef.current;
    const rowStride = Math.max(gridCardWidthRef.current + GRID_GAP, 1);
    const anchorRow = Math.max(Math.floor(scrollTop / rowStride), 0);
    const anchorIndex = anchorRow * Math.max(gridColumnCountRef.current, 1);
    const anchorItem = currentItems[anchorIndex] ?? null;
    const stage = imageStageRef.current;
    const viewportWidth = Math.round(stage?.clientWidth ?? 0);
    const viewportHeight = Math.round(stage?.clientHeight ?? 0);
    return {
      activeItemId: currentItem?.id ?? null,
      gridAnchorItemId: pendingGridRestore?.gridAnchorItemId ?? anchorItem?.id ?? null,
      gridAnchorOffsetRatio: pendingGridRestore?.gridAnchorOffsetRatio
        ?? clamp((scrollTop - anchorRow * rowStride) / rowStride, 0, 1),
      gridScrollRatio: gridScrollRatio == null ? null : clamp(gridScrollRatio, 0, 1),
      gridScrollTop: Math.max(scrollTop, 0),
      imageOffsetRatioX: viewportWidth > 0 ? imageOffsetRef.current.x / viewportWidth : null,
      imageOffsetRatioY: viewportHeight > 0 ? imageOffsetRef.current.y / viewportHeight : null,
      imageOffsetX: imageOffsetRef.current.x,
      imageOffsetY: imageOffsetRef.current.y,
      imageRotateSteps: imageRotateStepsRef.current,
      imageZoom: imageZoomRef.current,
    };
  }, [galleryScopeKey]);

  const restoreGallerySnapshot = useCallback((payload: GalleryViewerSessionSnapshot) => {
    const snapshot = parseGalleryViewerSessionSnapshot(payload);
    if (!snapshot) return;
    pendingSessionRestoreRef.current = { resourceNodeId: folderNodeId, snapshot };
  }, [folderNodeId]);

  const sessionAdapter = useMemo<ViewerSessionAdapter<GalleryViewerSessionSnapshot>>(() => ({
    capture: captureGallerySnapshot,
    restore: restoreGallerySnapshot,
    suspend: () => undefined,
    resume: () => undefined,
    estimateSnapshotBytes: () => GALLERY_VIEWER_SESSION_ESTIMATED_BYTES,
    getPinReasons: () => {
      const reasons: Array<'active' | 'playing' | 'pip' | 'busy'> = [];
      if (cropping.current) reasons.push('busy');
      if (activeRef.current) reasons.push('active');
      const pinMask = readOwnedFloatingVideoRetentionPinMask(
        floatingVideoService.getState(),
        tabId,
        libraryId,
      );
      const video = videoRef.current;
      if ((pinMask & FLOATING_VIDEO_RETENTION_PLAYING_MASK) || (video && !video.paused && !video.ended)) reasons.push('playing');
      if (pinMask & FLOATING_VIDEO_RETENTION_SESSION_MASK) reasons.push('busy');
      if (pinMask & FLOATING_VIDEO_RETENTION_PIP_MASK) reasons.push('pip');
      return reasons;
    },
  }), [captureGallerySnapshot, libraryId, restoreGallerySnapshot, tabId]);

  const { markInteracted, notifyRetentionChanged, waitForInitialRestore } = useViewerSession({
    accountScope,
    active,
    adapter: sessionAdapter,
    contentRevision,
    libraryId,
    nodeId: folderNodeId,
    reloadToken,
    schemaVersion: GALLERY_VIEWER_SESSION_SCHEMA_VERSION,
    tabId,
    viewerKind: 'gallery',
  });
  useEffect(() => {
    notifyRetentionChanged();
  }, [cropMode, cropApplying, videoState.isPlaying, notifyRetentionChanged]);

  const preserveGridAnchorForZoom = useCallback(() => {
    markInteracted();
    pendingGridRestoreRef.current ??= captureGallerySnapshot();
    if (gridRestoreFrameRef.current !== null) {
      frameWindow.cancelAnimationFrame(gridRestoreFrameRef.current);
      gridRestoreFrameRef.current = null;
    }
  }, [captureGallerySnapshot, frameWindow, markInteracted]);
  const gridVisible = activeIndex === null && items.length > 0 && !loading && !error;
  const { scale: gridZoomScale, reset: resetGridZoom } = useCardGridZoom({
    active: active && gridVisible && !fallback,
    accountScope, libraryId, folderNodeId, viewerKind: 'gallery',
  }, 'grid', preserveGridAnchorForZoom, gridScrollRef);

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

  const isPreviewGenerationCurrent = useCallback((generation: number) => {
    return mountedRef.current && previewGenerationRef.current === generation;
  }, []);

  const recordImageAttempt = useCallback((id: number, attempt: ImageLoadAttempt) => {
    const next = new Map(imageLoadAttemptsRef.current).set(id, attempt);
    imageLoadAttemptsRef.current = next;
    setImageLoadAttempts(next);
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    const requestedLinkIds = requestedLinkIdsRef.current;
    const requestedImagePreviewIds = requestedImagePreviewIdsRef.current;
    const requestedImagePreviewGenerations = requestedImagePreviewGenerationsRef.current;
    return () => {
      mountedRef.current = false;
      previewGenerationRef.current += 1;
      requestedLinkIds.clear();
      requestedImagePreviewIds.clear();
      requestedImagePreviewGenerations.clear();
    };
  }, []);

  useEffect(() => {
    previewGenerationRef.current += 1;
    requestedLinkIdsRef.current.clear();
    requestedImagePreviewIdsRef.current.clear();
    requestedImagePreviewGenerationsRef.current.clear();
  }, [accountScope, folderNodeId, libraryId, reloadToken]);

  const prepareHeicPreview = useCallback(async (
    item: GalleryMediaItem,
    sourceUrl: string,
    recovering = false,
  ): Promise<string | null> => {
    if (!libraryId || !isHeicMediaItem(item) || !sourceUrl) return null;
    const existing = imagePreviewMapRef.current.get(item.id);
    if (existing) return existing;
    if (requestedImagePreviewIdsRef.current.has(item.id)) return null;
    const attempt = imageLoadAttemptsRef.current.get(item.id);
    if (!recovering && (attempt?.status === 'failed' || attempt?.status === 'requesting')) return null;
    const api = window.electronAPI?.prepareImagePreview;
    if (!api) {
      if (!recovering) recordImageAttempt(item.id, { revision: attempt?.revision ?? 0, status: 'failed' });
      return null;
    }

    requestedImagePreviewIdsRef.current.add(item.id);
    const requestGeneration = previewGenerationRef.current;
    requestedImagePreviewGenerationsRef.current.set(item.id, requestGeneration);
    try {
      const result = await api({
        nodeId: item.id,
        libraryId,
        url: sourceUrl,
        fileName: item.title,
        ext: item.ext,
        mimeType: item.mimeType,
      });
      const nextPreviewUrl = result?.previewUrl || result?.previewDataUrl || '';
      if (!result?.ok || !nextPreviewUrl) {
        throw new Error(result?.error || '生成 HEIC 预览失败');
      }
      if (!isPreviewGenerationCurrent(requestGeneration)) return null;
      const nextPreviews = new Map(imagePreviewMapRef.current).set(item.id, nextPreviewUrl);
      imagePreviewMapRef.current = nextPreviews;
      setImagePreviewMap(nextPreviews);
      return nextPreviewUrl;
    } catch (previewError) {
      if (!isPreviewGenerationCurrent(requestGeneration)) return null;
      if (!recovering) recordImageAttempt(item.id, { revision: attempt?.revision ?? 0, status: 'failed' });
      runtimeLogger.warn('生成 HEIC 预览失败:', previewError);
      return null;
    } finally {
      if (requestedImagePreviewGenerationsRef.current.get(item.id) === requestGeneration) {
        requestedImagePreviewGenerationsRef.current.delete(item.id);
        requestedImagePreviewIdsRef.current.delete(item.id);
      }
    }
  }, [isPreviewGenerationCurrent, libraryId, recordImageAttempt]);

  const ensureLinksFor = useCallback(async (
    targetItems: GalleryMediaItem[],
    options?: { prepareHeicPreview?: boolean },
  ) => {
    if (!libraryId || targetItems.length === 0) return;
    const requestGeneration = previewGenerationRef.current;
    const missingItems = targetItems
      .filter(({ id }) => {
        const status = imageLoadAttemptsRef.current.get(id)?.status;
        if (status === 'requesting' || status === 'failed') return false;
        if (linkMapRef.current.has(id) || requestedLinkIdsRef.current.has(id)) return false;
        requestedLinkIdsRef.current.add(id);
        return true;
      });
    if (missingItems.length > 0) {
      let nextLinks = new Map<number, string>();
      try {
        nextLinks = await batchGetFileLinks({
          libraryId,
          nodeIds: missingItems.map(item => item.id),
          expiry: GALLERY_LINK_EXPIRY_MINUTES,
        });
      } catch (loadError) {
        runtimeLogger.error('加载图集媒体链接失败:', loadError);
      }
      if (!isPreviewGenerationCurrent(requestGeneration)) return;
      const next = new Map(linkMapRef.current);
      const nextAttempts = new Map(imageLoadAttemptsRef.current);
      let hasFailure = false;
      for (const { id, kind } of missingItems) {
        requestedLinkIdsRef.current.delete(id);
        const url = nextLinks.get(id);
        if (url) {
          next.set(id, url);
        } else if (kind === 'image') {
          hasFailure = true;
          nextAttempts.set(id, { revision: 0, status: 'failed' });
        }
      }
      linkMapRef.current = next;
      setLinkMap(next);
      if (hasFailure) {
        imageLoadAttemptsRef.current = nextAttempts;
        setImageLoadAttempts(nextAttempts);
      }
    }
    if (options?.prepareHeicPreview) {
      const heicItems = targetItems
        .filter(item => isHeicMediaItem(item))
        .filter(item => !imagePreviewMapRef.current.has(item.id));
      void (async () => {
        for (const item of heicItems) {
          if (!isPreviewGenerationCurrent(requestGeneration)) return;
          const sourceUrl = linkMapRef.current.get(item.id);
          if (sourceUrl) {
            await prepareHeicPreview(item, sourceUrl);
          }
        }
      })();
    }
  }, [isPreviewGenerationCurrent, libraryId, prepareHeicPreview]);

  const retryImage = useCallback(async (item: GalleryMediaItem) => {
    if (!libraryId) return;
    const previous = imageLoadAttemptsRef.current.get(item.id);
    if (previous?.status === 'requesting') return;
    const revision = (previous?.revision ?? 0) + 1;
    const generation = previewGenerationRef.current;
    recordImageAttempt(item.id, { revision, status: 'requesting' });
    setLoadedThumbUrls(prev => {
      if (!prev.has(item.id)) return prev;
      const next = new Map(prev);
      next.delete(item.id);
      return next;
    });
    setRetainedThumbnails(prev => {
      if (!prev.has(item.id)) return prev;
      const next = new Map(prev);
      next.delete(item.id);
      return next;
    });
    if (isHeicMediaItem(item)) {
      const nextPreviews = new Map(imagePreviewMapRef.current);
      nextPreviews.delete(item.id);
      imagePreviewMapRef.current = nextPreviews;
      setImagePreviewMap(nextPreviews);
    }

    try {
      const links = await batchGetFileLinks({
        libraryId,
        nodeIds: [item.id],
        expiry: GALLERY_LINK_EXPIRY_MINUTES,
      });
      if (!isPreviewGenerationCurrent(generation)) return;
      const url = links.get(item.id);
      if (url) {
        const nextLinks = new Map(linkMapRef.current).set(item.id, url);
        linkMapRef.current = nextLinks;
        setLinkMap(nextLinks);
        const ready = !isHeicMediaItem(item) || await prepareHeicPreview(item, url, true);
        if (!isPreviewGenerationCurrent(generation)) return;
        if (ready) {
          recordImageAttempt(item.id, { revision, status: 'loading' });
          return;
        }
      }
    } catch (loadError) {
      if (!isPreviewGenerationCurrent(generation)) return;
      runtimeLogger.warn('重试加载图集图片失败:', loadError);
    }
    recordImageAttempt(item.id, { revision, status: 'failed' });
  }, [isPreviewGenerationCurrent, libraryId, prepareHeicPreview, recordImageAttempt]);

  const viewGeneration = previewGenerationRef.current;
  const isCurrentImageAttempt = (item: GalleryMediaItem, url: string, revision: number) => {
    if (!isPreviewGenerationCurrent(viewGeneration)) return false;
    const attempt = imageLoadAttemptsRef.current.get(item.id);
    if ((attempt?.revision ?? 0) !== revision || attempt?.status === 'requesting' || attempt?.status === 'failed') {
      return false;
    }
    const currentUrl = isHeicMediaItem(item)
      ? imagePreviewMapRef.current.get(item.id)
      : linkMapRef.current.get(item.id);
    return currentUrl === url;
  };

  const handleImageError = (item: GalleryMediaItem, url: string, revision: number) => {
    if (!isCurrentImageAttempt(item, url, revision)) return;
    if (imageLoadAttemptsRef.current.get(item.id)?.status === 'loading') {
      recordImageAttempt(item.id, { revision, status: 'failed' });
    } else {
      void retryImage(item);
    }
  };

  const handleImageLoad = (item: GalleryMediaItem, url: string, revision: number) => {
    if (!isCurrentImageAttempt(item, url, revision)) return false;
    if (imageLoadAttemptsRef.current.get(item.id)?.status === 'loading') {
      recordImageAttempt(item.id, { revision, status: 'ready' });
    }
    return true;
  };

  useEffect(() => {
    let cancelled = false;
    async function loadGallery() {
      loadedGalleryScopeRef.current = null;
      if (!folderNodeId || !libraryId) {
        setItems([]);
        setLoading(false);
        setError('图集目录参数异常');
        return;
      }
      setLoading(true);
      setError(null);
      setActiveIndex(null);
      pendingGridRestoreRef.current = null;
      pendingImageRestoreRef.current = null;
      const emptyLinks = new Map<number, string>();
      linkMapRef.current = emptyLinks;
      setLinkMap(emptyLinks);
      setLoadedThumbUrls(new Map());
      setRetainedThumbnails(new Map());
      imageLoadAttemptsRef.current = new Map();
      setImageLoadAttempts(imageLoadAttemptsRef.current);
      gridScrollTopRef.current = 0;
      gridScrollRatioRef.current = null;
      setGridScrollTop(0);
      requestedLinkIdsRef.current.clear();
      imagePreviewMapRef.current = new Map();
      setImagePreviewMap(new Map());
      requestedImagePreviewIdsRef.current.clear();
      requestedImagePreviewGenerationsRef.current.clear();
      setKeptImageIds(new Set());
      setImageZoom(1);
      setImageRotateSteps(0);
      setImageOffset({ x: 0, y: 0 });
      setImageNaturalSize({ width: 0, height: 0 });
      setIsImageDragging(false);
      setCropMode(false);
      setCropBounds(null);
      setCropSelection(null);
      setMetadataVisible(false);
      try {
        const children = await getChildrenByNodeId(folderNodeId, libraryId) as GalleryChildNode[];
        if (cancelled) return;
        const nextItems = children
          .reduce<GalleryMediaItem[]>((acc, child) => {
            const kind = resolveMediaKind(child);
            const id = Number(child.id);
            if (!kind || !Number.isFinite(id) || id <= 0) return acc;
            acc.push({
              id: Number(child.id),
              title: buildFileFullName(String(child.name || ''), child.ext) || `media-${child.id}`,
              ext: child.ext,
              mimeType: child.mimeType,
              kind,
            });
            return acc;
          }, []);
        itemsRef.current = nextItems;
        loadedGalleryScopeRef.current = galleryScopeKey;
        setItems(nextItems);
        const pendingRestore = pendingSessionRestoreRef.current;
        if (pendingRestore?.resourceNodeId === folderNodeId) {
          applyRestoredSnapshot(pendingRestore.snapshot, nextItems);
        } else {
          pendingSessionRestoreRef.current = null;
        }
      } catch (loadError) {
        if (cancelled) return;
        runtimeLogger.error('加载图集失败:', loadError);
        setError('图集加载失败');
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }
    void loadGallery();
    return () => {
      cancelled = true;
    };
  }, [applyRestoredSnapshot, folderNodeId, galleryScopeKey, libraryId]);

  useEffect(() => {
    const pendingImageRestore = pendingImageRestoreRef.current;
    if (
      pendingImageRestore
      && activeItem?.kind === 'image'
      && pendingImageRestore.itemId === activeItem.id
    ) {
      pendingImageRestoreRef.current = null;
      applyImageSessionSnapshot(pendingImageRestore.snapshot);
      setImageNaturalSize({ width: 0, height: 0 });
      setIsImageDragging(false);
      setCropMode(false);
      setCropBounds(null);
      setCropSelection(null);
      return;
    }
    setImageZoom(1);
    setImageRotateSteps(0);
    setImageOffset({ x: 0, y: 0 });
    setImageNaturalSize({ width: 0, height: 0 });
    setIsImageDragging(false);
    setCropMode(false);
    setCropBounds(null);
    setCropSelection(null);
  }, [activeItem?.id, activeItem?.kind, applyImageSessionSnapshot]);

  useEffect(() => {
    if (!activeItem) return;
    void ensureLinksFor([activeItem], { prepareHeicPreview: true });
  }, [activeItem, ensureLinksFor]);

  useEffect(() => {
    if (!activeItem || !activeUrl || !isHeicMediaItem(activeItem)) return;
    void prepareHeicPreview(activeItem, activeUrl);
  }, [activeItem, activeUrl, prepareHeicPreview]);

  useEffect(() => {
    if (!activeItem || activeItem.kind !== 'image' || !activeDisplayUrl) return;
    setKeptImageIds((prev) => {
      return pushLimitedId(prev, activeItem.id, KEEP_ALIVE_IMAGE_LIMIT);
    });
  }, [activeDisplayUrl, activeItem]);

  useEffect(() => {
    if (active) return;
    setCropMode(false);
    setCropBounds(null);
    setCropSelection(null);
    setIsImageDragging(false);
  }, [active]);

  useEffect(() => {
    if (!gridVisible) return;
    const grid = gridScrollRef.current;
    if (!grid || !grid.clientWidth || !grid.clientHeight) return;
    const layout = resolveGridLayout(grid.clientWidth, gridZoomScale);
    const viewportHeight = grid.clientHeight;
    gridCardWidthRef.current = layout.cardWidth;
    gridColumnCountRef.current = layout.columns;
    if (
      gridCardWidth !== layout.cardWidth
      || gridColumnCount !== layout.columns
      || gridViewportHeight !== viewportHeight
    ) {
      setGridViewportHeight(viewportHeight);
      setGridColumnCount(layout.columns);
      setGridCardWidth(layout.cardWidth);
      return;
    }
    const pendingRestore = pendingGridRestoreRef.current;
    gridRestoreFrameRef.current = frameWindow.requestAnimationFrame(() => {
      gridRestoreFrameRef.current = null;
      let targetScrollTop = gridScrollTopRef.current;
      if (pendingRestore) {
        targetScrollTop = resolveGalleryGridRestoreScrollTop({
          cardWidth: layout.cardWidth,
          columns: layout.columns,
          gap: GRID_GAP,
          itemIds: items.map(item => item.id),
          maxScrollable: Math.max(grid.scrollHeight - grid.clientHeight, 0),
          snapshot: pendingRestore,
        });
        pendingGridRestoreRef.current = null;
      }
      const maxScrollable = Math.max(grid.scrollHeight - grid.clientHeight, 0);
      const nextScrollTop = clamp(targetScrollTop, 0, maxScrollable);
      grid.scrollTop = nextScrollTop;
      gridScrollTopRef.current = nextScrollTop;
      gridScrollRatioRef.current = maxScrollable > 0 ? nextScrollTop / maxScrollable : null;
      setGridScrollTop(nextScrollTop);
    });
    return () => {
      if (gridRestoreFrameRef.current !== null) {
        frameWindow.cancelAnimationFrame(gridRestoreFrameRef.current);
        gridRestoreFrameRef.current = null;
      }
    };
  }, [frameWindow, gridVisible, gridCardWidth, gridColumnCount, gridViewportHeight, gridZoomScale, items]);

  useEffect(() => {
    const grid = gridScrollRef.current;
    if (!grid || !gridVisible) return undefined;
    const updateMetrics = () => {
      if (!grid.clientWidth || !grid.clientHeight) return;
      const { cardWidth, columns } = resolveGridLayout(grid.clientWidth, gridZoomScale);
      gridCardWidthRef.current = cardWidth;
      gridColumnCountRef.current = columns;
      setGridViewportHeight(grid.clientHeight);
      setGridColumnCount(columns);
      setGridCardWidth(cardWidth);
    };
    updateMetrics();
    const observer = new layoutWindow.ResizeObserver(updateMetrics);
    observer.observe(grid);
    return () => {
      observer.disconnect();
    };
  }, [gridVisible, gridZoomScale, layoutWindow]);

  useEffect(() => () => {
    if (gridScrollFrameRef.current !== null) {
      frameWindow.cancelAnimationFrame(gridScrollFrameRef.current);
      gridScrollFrameRef.current = null;
    }
  }, [frameWindow]);

  const galleryCoverId = activeVideoKey ? items.find(item => item.kind === 'image')?.id : undefined;
  const manualVideo = useRef<GalleryVideoSelection>();
  const videoActivity = useMemo(() => activeItem?.kind === 'video' && libraryId && folderNodeId && activeIndex !== null
    ? { libraryId, workId: folderNodeId, itemId: activeItem.id, kind: 'video' as const, index: activeIndex + 1 }
    : undefined, [activeIndex, activeItem, folderNodeId, libraryId]);

  useEffect(() => {
    if (!activeVideoKey || !activeItem || !activeUrl || !libraryId) {
      videoRef.current = null;
      return undefined;
    }
    const host = videoHostRef.current;
    if (!host) return undefined;

    const mounted = mountGlobalVideoElement(activeVideoKey, host);
    videoMountTokenRef.current = mounted.mountToken;
    videoRef.current = mounted.element;
    const video = mounted.element;
    if (video.src !== activeUrl) {
      video.src = activeUrl;
      video.load();
    }
    floatingVideoService.bindInline({
      key: activeVideoKey,
      libraryId,
      tabId,
      nodeId: activeItem.id,
      fileName: activeItem.title,
      forceInline: true,
      activity: videoActivity,
    });

    const selection = manualVideo.current;
    const cancelResume = selection?.id === activeItem.id
      ? restoreGalleryVideo(video, selection, manualVideo)
      : undefined;

    const sync = () => {
      setVideoState({
        isPlaying: !video.paused && !video.ended,
        currentTime: Number.isFinite(video.currentTime) ? video.currentTime : 0,
        duration: Number.isFinite(video.duration) ? video.duration : 0,
        width: video.videoWidth,
        height: video.videoHeight,
      });
    };
    video.addEventListener('play', sync);
    video.addEventListener('pause', sync);
    video.addEventListener('timeupdate', sync);
    video.addEventListener('loadedmetadata', sync);
    sync();

    return () => {
      cancelResume?.();
      video.removeEventListener('play', sync);
      video.removeEventListener('pause', sync);
      video.removeEventListener('timeupdate', sync);
      video.removeEventListener('loadedmetadata', sync);
      const mountToken = videoMountTokenRef.current ?? mounted.mountToken;
      if (isLibraryWorkspaceRoute(window.location.hash, libraryId)) {
        const floatingState = floatingVideoService.getState();
        const isHostedOutsideInline = floatingState.key === activeVideoKey
          && floatingState.hostMode !== 'inline';
        if (!isHostedOutsideInline) {
          parkGlobalVideoElement(activeVideoKey, mountToken);
        }
        return;
      }
      floatingVideoService.handoffToFloating(activeVideoKey, mountToken);
    };
  }, [activeItem, activeUrl, activeVideoKey, libraryId, tabId, videoActivity]);

  useVideoAmbience(videoRef, active && activeUrl ? activeVideoKey : null);

  const releaseCurrentVideoIfNeeded = useCallback((nextItemId?: number) => {
    if (activeItem?.kind === 'video' && activeItem.id !== nextItemId) {
      floatingVideoService.releaseForTab(tabId);
      setMetadataVisible(false);
      setVideoState({ isPlaying: false, currentTime: 0, duration: 0 });
    }
  }, [activeItem, tabId]);

  const selectDetail = useCallback((index: number) => {
    const nextItem = itemsRef.current[index];
    if (!nextItem) return;
    if (gridScrollRef.current) {
      const grid = gridScrollRef.current;
      gridScrollTopRef.current = grid.scrollTop;
      const maxScrollable = Math.max(grid.scrollHeight - grid.clientHeight, 0);
      gridScrollRatioRef.current = maxScrollable > 0 ? grid.scrollTop / maxScrollable : null;
    }
    releaseCurrentVideoIfNeeded(nextItem.id);
    setActiveIndex(index);
  }, [releaseCurrentVideoIfNeeded]);

  const imageAnchor = { kind: 'image' as const, page: (activeIndex ?? 0) + 1, totalPages: items.length };
  const imageLoaded = !!activeDisplayUrl && imageNaturalSize.width > 0 && activeItem?.kind === 'image';
  const { target, interact } = useReadingActivity({
    accountScope, libraryId, workId: folderNodeId, itemId: activeItem?.id ?? null,
    active: active && !cropMode && !cropApplying, ready: !loading && !error && items.length > 0,
    totalItems: items.length, waitForInitialRestore, manualOnly: true,
    generation: reloadToken, pageKey: `${activeItem?.id}:${imageLoaded}`,
    viewport: () => imageStageRef.current,
    read: () => imageLoaded && inReadingViewport(detailImageRef.current, imageStageRef.current)
      ? imageAnchor : undefined,
    locate: (id, anchor) => {
      const index = items.findIndex(item => item.id === id && item.kind === anchor.kind);
      if (index < 0) return 'invalid';
      manualVideo.current = undefined;
      if (activeIndex !== index) {
        selectDetail(index);
        return 'pending';
      }
      if (anchor.kind === 'video') {
        const video = videoRef.current;
        if (!video || !video.readyState) return 'pending';
        if (!validMediaPosition(anchor, video.duration)) return 'invalid';
        video.pause();
        video.currentTime = anchor.seconds;
      }
      return 'located';
    },
  });
  const openDetail = useCallback((index: number, play = false) => {
    const item = itemsRef.current[index];
    if (!item || item.id === activeItem?.id) return;
    interact();
    markInteracted();
    manualVideo.current = item.kind === 'video' && libraryId && folderNodeId ? {
      id: item.id, play,
      position: loadMediaResume({ libraryId, workId: folderNodeId, itemId: item.id, kind: 'video' }, 'item'),
    } : undefined;
    selectDetail(index);
  }, [activeItem, folderNodeId, interact, libraryId, markInteracted, selectDetail]);

  useEffect(() => {
    if (!activeVideoKey || !activeItem || activeIndex === null) return;
    const playItem = (index: number) => {
      floatingVideoService.continueFloatingForTrack(activeVideoKey, `gallery-video:${tabId}:${items[index].id}`);
      openDetail(index, true);
    };
    const previous = items.slice(0, activeIndex).map(item => item.kind).lastIndexOf('video');
    const next = items.findIndex((item, index) => index > activeIndex && item.kind === 'video');
    const presentation = {
      activity: videoActivity,
      fileName: activeItem.title, album: title, coverNodeId: galleryCoverId,
      previousTrack: previous >= 0 ? () => playItem(previous) : undefined,
      nextTrack: next >= 0 ? () => playItem(next) : undefined,
    };
    const claim = () => {
      if (floatingVideoService.getState().key !== activeVideoKey) {
        floatingVideoService.bindInline({ key: activeVideoKey, libraryId, claim: true, nodeId: activeItem.id, tabId, ...presentation });
      }
      floatingVideoService.updatePresentation(activeVideoKey, presentation);
    };
    floatingVideoService.updatePresentation(activeVideoKey, presentation);
    const video = videoRef.current;
    video?.addEventListener('play', claim);
    return () => {
      video?.removeEventListener('play', claim);
      floatingVideoService.detachTrackActions(activeVideoKey);
    };
  }, [activeIndex, activeItem, activeUrl, activeVideoKey, items, libraryId, openDetail, tabId, title, galleryCoverId, videoActivity]);

  const closeDetail = useCallback(() => {
    manualVideo.current = undefined;
    interact();
    releaseCurrentVideoIfNeeded();
    setActiveIndex(null);
  }, [interact, releaseCurrentVideoIfNeeded]);

  useLayoutEffect(() => {
    if (!active || !activeItem || loading || error) return;
    return registerGalleryGridReturn?.({
      tabId,
      disabled: cropMode || cropApplying,
      onReturn: closeDetail,
    });
  }, [active, activeItem, closeDetail, cropApplying, cropMode, error, loading, registerGalleryGridReturn, tabId]);

  const moveDetail = useCallback((delta: number) => {
    if (cropMode || cropApplying) return;
    if (activeIndex === null || items.length === 0) return;
    const nextIndex = (activeIndex + delta + items.length) % items.length;
    openDetail(nextIndex);
  }, [activeIndex, cropApplying, cropMode, items.length, openDetail]);

  const resetImageView = useCallback(() => {
    setImageZoom(1);
    setImageRotateSteps(0);
    setImageOffset({ x: 0, y: 0 });
    setIsImageDragging(false);
    setCropMode(false);
    setCropBounds(null);
    setCropSelection(null);
  }, []);

  const rotateImage = useCallback(() => {
    if (cropMode || cropApplying) return;
    setImageRotateSteps(prev => (prev + 1) % 4);
  }, [cropApplying, cropMode]);

  const applyImageZoomShortcut = useCallback((action: ViewerZoomShortcutAction) => {
    if (!active || activeIndex === null || activeItem?.kind !== 'image' || cropMode) return;
    if (action === 'zoom-in') {
      setImageZoom(prev => clamp(prev * 1.15, IMAGE_ZOOM_MIN, IMAGE_ZOOM_MAX));
      return;
    }
    if (action === 'zoom-out') {
      setImageZoom(prev => clamp(prev / 1.15, IMAGE_ZOOM_MIN, IMAGE_ZOOM_MAX));
      return;
    }
    resetImageView();
  }, [active, activeIndex, activeItem?.kind, cropMode, resetImageView]);

  const cancelCropMode = useCallback(() => {
    if (cropApplying) return;
    setCropMode(false);
    setCropBounds(null);
    setCropSelection(null);
  }, [cropApplying]);

  const toggleVideoPlay = useCallback(() => {
    manualVideo.current = undefined;
    const video = videoRef.current;
    if (!video) return;
    if (video.paused) {
      void video.play().catch(error => runtimeLogger.error('图集视频播放失败:', error));
    } else {
      video.pause();
    }
  }, []);

  useEffect(() => {
    if (!active || !inputFocused || !inputWindow || activeIndex === null) return undefined;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (fallback || event.defaultPrevented) return;
      if (isTextEditingKeyboardTarget(event.target)) return;
      if (cropMode) {
        if (event.key === 'Escape') {
          event.preventDefault();
          cancelCropMode();
        }
        return;
      }
      if (event.key === 'ArrowLeft') {
        event.preventDefault();
        moveDetail(-1);
      }
      if (event.key === 'ArrowRight') {
        event.preventDefault();
        moveDetail(1);
      }
      if (event.key === 'Escape') {
        event.preventDefault();
        closeDetail();
      }
      if ((event.key === ' ' || event.key.toLowerCase() === 'k') && activeItem?.kind === 'video') {
        event.preventDefault();
        toggleVideoPlay();
      }
    };
    inputWindow.addEventListener('keydown', handleKeyDown);
    return () => inputWindow.removeEventListener('keydown', handleKeyDown);
  }, [active, inputWindow, inputFocused, activeIndex, activeItem?.kind, cancelCropMode, closeDetail, cropMode, fallback, moveDetail, toggleVideoPlay]);

  const handleSeek = useCallback((event: React.ChangeEvent<HTMLInputElement>) => {
    manualVideo.current = undefined;
    const video = videoRef.current;
    if (!video) return;
    const next = Number(event.target.value);
    if (!Number.isFinite(next)) return;
    video.currentTime = next;
    setVideoState(prev => ({ ...prev, currentTime: next }));
  }, []);

  useImageWheelGesture({
    stageRef: imageStageRef,
    imageRef: detailImageRef,
    zoomRef: imageZoomRef,
    offsetRef: imageOffsetRef,
    active: active && !loading && !error && activeItem?.kind === 'image',
    blocked: cropMode || cropApplying || Boolean(fallback),
    rotateSteps: imageRotateSteps,
    minZoom: IMAGE_ZOOM_MIN,
    maxZoom: IMAGE_ZOOM_MAX,
    setZoom: setImageZoom,
    setOffset: setImageOffset,
  });

  const handleImageMouseDown = useCallback((event: React.MouseEvent<HTMLDivElement>) => {
    if (activeItem?.kind !== 'image' || cropMode || event.button !== 0 || event.ctrlKey) return;
    setIsImageDragging(true);
    setImageDragAnchor({
      x: event.clientX - imageOffset.x,
      y: event.clientY - imageOffset.y,
    });
  }, [activeItem?.kind, cropMode, imageOffset]);

  const handleImageMouseMove = useCallback((event: React.MouseEvent<HTMLDivElement>) => {
    if (cropMode || !isImageDragging) return;
    setImageOffset({
      x: event.clientX - imageDragAnchor.x,
      y: event.clientY - imageDragAnchor.y,
    });
  }, [cropMode, imageDragAnchor, isImageDragging]);

  useViewerZoomShortcuts(active && activeIndex !== null && activeItem?.kind === 'image' && !cropMode, applyImageZoomShortcut, true);

  const enterCropMode = useCallback(() => {
    if (!activeItem || activeItem.kind !== 'image' || !activeDisplayUrl) {
      Toast.warning(translate('viewer.image.notLoaded'));
      return;
    }
    if (imageRotateSteps !== 0) {
      Toast.warning(translate('viewer.image.cropRotated'));
      return;
    }
    if (imageNaturalSize.width <= 0 || imageNaturalSize.height <= 0) {
      Toast.warning(translate('viewer.image.notLoaded'));
      return;
    }
    const nextBounds = getDisplayedImageBounds(imageStageRef.current, detailImageRef.current);
    if (!isCropBoundsUsable(nextBounds)) {
      Toast.warning(translate('viewer.image.cropSmall'));
      return;
    }
    setIsImageDragging(false);
    setCropBounds(nextBounds);
    setCropSelection(createDefaultCropSelection(nextBounds));
    setCropMode(true);
  }, [activeDisplayUrl, activeItem, imageNaturalSize.height, imageNaturalSize.width, imageRotateSteps, translate]);

  const openMediaContextMenu = useCallback((event: React.MouseEvent, item: GalleryMediaItem, fromDetail: boolean) => {
    if (libraryId === null) return;
    const primary: ViewerMenuAction[] = [];
    if (!fromDetail) {
      primary.push(
        {
          key: 'preview', label: t('viewer.gallery.preview'), actionIcon: 'open',
          onClick: () => {
            const index = itemsRef.current.findIndex(candidate => candidate.id === item.id);
            if (index !== -1) openDetail(index);
          },
        },
      );
    } else if (item.kind === 'image') {
      const canCrop = Boolean(activeDisplayUrl)
        && imageRotateSteps === 0
        && imageNaturalSize.width > 0 && imageNaturalSize.height > 0
        && isCropBoundsUsable(getDisplayedImageBounds(imageStageRef.current, detailImageRef.current));
      primary.push(
        { key: 'reset-view', label: t('viewer.image.reset'), actionIcon: 'reset-view', onClick: resetImageView },
        { key: 'rotate-right', label: t('viewer.gallery.rotateRight'), actionIcon: 'rotate-right', onClick: rotateImage },
        { key: 'crop', label: t('viewer.image.cropCopy'), actionIcon: 'crop', disabled: !canCrop, onClick: enterCropMode },
      );
    }
    const menu = buildViewerNodeMenu(t, {
      primary,
      properties: { key: 'props', onClick: async () => { await showNodeProperties({ id: item.id, label: item.title }); } },
      locate: { key: 'locate-in-tree', onClick: () => locateNodeInDirectoryTree({ libraryId, nodeId: item.id }) },
      download: () => {
        const generation = previewGenerationRef.current;
        return download({ id: item.id, type: 'file', name: item.title }, () => isPreviewGenerationCurrent(generation));
      },
    });
    openMenu(event, !fromDetail || item.kind === 'image' ? withFileLabels(menu, item.id, item.title) : menu);
  }, [activeDisplayUrl, download, enterCropMode, withFileLabels, imageNaturalSize, imageRotateSteps, isPreviewGenerationCurrent, libraryId, openDetail, openMenu, resetImageView, rotateImage, showNodeProperties, t]);

  const applyCrop = useCallback(async () => {
    if (cropApplying || !activeItem || activeItem.kind !== 'image' || !activeDisplayUrl || !cropSelection || !folderNodeId || !libraryId) {
      return;
    }
    const imageRect = getImageRectInContainer(imageStageRef.current, detailImageRef.current);
    if (!imageRect) {
      Toast.warning(translate('viewer.image.cropPositionUnavailable'));
      return;
    }

    setCropApplying(true);
    try {
      const children = await getChildrenByNodeId(folderNodeId, libraryId) as GalleryChildNode[];
      const existingNames = children
        .map(child => buildFileFullName(String(child.name || ''), child.ext))
        .filter(Boolean);
      const created = await saveCroppedImageCopy({
        beforeNodeId: activeItem.id,
        existingNames,
        imageRect,
        libraryId,
        naturalSize: imageNaturalSize,
        parentId: folderNodeId,
        selection: cropSelection,
        sourceFileName: activeItem.title,
        sourceUrl: activeDisplayUrl,
      }) as Record<string, unknown>;
      const createdId = Number(created?.id);
      if (Number.isFinite(createdId) && createdId > 0 && activeIndex !== null) {
        const createdItem: GalleryMediaItem = {
          id: createdId,
          title: buildFileFullName(String(created.name || ''), created.ext as string | undefined) || `${activeItem.title} 副本`,
          ext: created.ext as string | undefined,
          mimeType: created.mimeType as string | undefined,
          kind: 'image',
        };
        setItems((prev) => {
          const insertIndex = prev.findIndex(item => item.id === activeItem.id);
          if (insertIndex < 0 || prev.some(item => item.id === createdId)) return prev;
          const next = [...prev];
          next.splice(insertIndex, 0, createdItem);
          return next;
        });
        setActiveIndex(index => (index === null ? index : index + 1));
      }
      Toast.success(translate('viewer.image.cropSaved'));
      setCropMode(false);
      setCropBounds(null);
      setCropSelection(null);
    } catch (error) {
      runtimeLogger.error('图集保存裁剪图片失败:', error);
      Toast.error(localizeApiError(error, translate, translate('viewer.image.cropFailed')));
    } finally {
      setCropApplying(false);
    }
  }, [activeDisplayUrl, activeIndex, activeItem, cropApplying, cropSelection, folderNodeId, imageNaturalSize, libraryId, translate]);

  const getImageDisplayUrl = useCallback((item: GalleryMediaItem): string => {
    if (item.kind !== 'image') return '';
    const status = imageLoadAttempts.get(item.id)?.status;
    if (status === 'failed' || status === 'requesting') return '';
    if (isHeicMediaItem(item)) {
      return imagePreviewMap.get(item.id) || '';
    }
    return linkMap.get(item.id) || '';
  }, [imageLoadAttempts, imagePreviewMap, linkMap]);

  const gridWindow = useMemo(() => {
    const rowStride = gridCardWidth + GRID_GAP;
    const totalRows = Math.ceil(items.length / Math.max(gridColumnCount, 1));
    const firstVisibleRow = Math.min(totalRows, Math.floor(gridScrollTop / rowStride));
    const nextVisibleRow = Math.min(totalRows, Math.max(firstVisibleRow + 1, Math.ceil((gridScrollTop + gridViewportHeight) / rowStride)));
    const bufferRows = Math.max(1, Math.ceil(gridViewportHeight / rowStride));
    const startRow = Math.max(0, firstVisibleRow - bufferRows);
    const endRow = Math.min(totalRows, nextVisibleRow + bufferRows);
    return {
      startIndex: startRow * gridColumnCount,
      endIndex: Math.min(items.length, endRow * gridColumnCount),
      firstVisibleIndex: firstVisibleRow * gridColumnCount,
      afterVisibleIndex: Math.min(items.length, nextVisibleRow * gridColumnCount),
      offsetTop: startRow * rowStride,
      totalHeight: totalRows > 0 ? totalRows * gridCardWidth + Math.max(totalRows - 1, 0) * GRID_GAP : 0,
    };
  }, [gridCardWidth, gridColumnCount, gridScrollTop, gridViewportHeight, items]);

  const gridWindowItems = useMemo(() => (
    items.slice(gridWindow.startIndex, gridWindow.endIndex)
  ), [gridWindow.endIndex, gridWindow.startIndex, items]);

  const shouldLoadThumbnails = active && !loading && activeIndex === null && loadedGalleryScopeRef.current === galleryScopeKey;
  const gridActivity = useActivitySummaries(
    libraryId, shouldLoadThumbnails ? gridWindowItems.map(item => item.id) : [], folderNodeId ?? undefined,
  );
  const thumbnailTargetIds = useMemo(() => {
    if (!shouldLoadThumbnails) return [];
    const { startIndex, firstVisibleIndex, afterVisibleIndex, endIndex } = gridWindow;
    return [
      ...items.slice(firstVisibleIndex, afterVisibleIndex),
      ...items.slice(afterVisibleIndex, endIndex),
      ...items.slice(startIndex, firstVisibleIndex).reverse(),
    ].filter(item => item.kind === 'image').map(item => item.id);
  }, [gridWindow, items, shouldLoadThumbnails]);
  const { thumbnails, retryThumbnail, thumbnailLoadFailed, invalidateThumbnail } = useImageThumbnails({
    scopeKey: galleryScopeKey,
    libraryId,
    targetIds: thumbnailTargetIds,
  });

  const gridItemIndices = useMemo(() => new Map(items.map((item, index) => [item.id, index])), [items]);
  const gridCardIndices = useMemo(() => {
    const indices = gridWindowItems.map((_, offset) => gridWindow.startIndex + offset);
    for (const id of retainedThumbnails.keys()) {
      const index = gridItemIndices.get(id);
      if (index !== undefined && (index < gridWindow.startIndex || index >= gridWindow.endIndex)) {
        indices.push(index);
      }
    }
    // 保活卡片离开窗口后仍留在原父节点，返回时可复用同一个 img。
    return indices.sort((left, right) => left - right);
  }, [gridItemIndices, gridWindow.endIndex, gridWindow.startIndex, gridWindowItems, retainedThumbnails]);

  useEffect(() => {
    if (!shouldLoadThumbnails) return;
    const fallbackItems = gridWindowItems.filter(item => thumbnails.get(item.id)?.status === 'fallback');
    void ensureLinksFor(fallbackItems, { prepareHeicPreview: true });
  }, [ensureLinksFor, gridWindowItems, shouldLoadThumbnails, thumbnails]);

  useEffect(() => subscribeLibraryFileContentChanged(change => {
    if (change.accountScope === accountScope && change.backendScope === API_CONFIG.BASE_URL
      && change.libraryId === libraryId && gridItemIndices.has(change.nodeId)) {
      invalidateThumbnail(change.nodeId);
    }
  }), [accountScope, gridItemIndices, invalidateThumbnail, libraryId]);

  const renderImageKeepAlive = () => {
    if (keptImageIds.size === 0) return null;
    const keepAliveImages = items
      .filter(item => item.kind === 'image' && keptImageIds.has(item.id))
      .map((item) => {
        const url = getImageDisplayUrl(item);
        return url ? { item, url } : null;
      })
      .filter((entry): entry is { item: GalleryMediaItem; url: string } => Boolean(entry));
    if (keepAliveImages.length === 0) return null;
    return (
      <div className="gallery-image-keepalive" aria-hidden="true">
        {keepAliveImages.map(({ item, url }) => (
          <img key={item.id} src={url} alt="" draggable={false} />
        ))}
      </div>
    );
  };

  const renderGrid = () => (
    <div className="gallery-grid-wrap">
      {items.length === 0 ? (
        <div className="gallery-empty">当前图集没有可展示的图片或视频</div>
      ) : (
        <div
          ref={setGridScrollRef}
          className="gallery-grid"
          data-scroll-under-tabs
          onScroll={(event) => {
            const grid = event.currentTarget;
            const nextScrollTop = grid.scrollTop;
            gridScrollTopRef.current = nextScrollTop;
            const maxScrollable = Math.max(grid.scrollHeight - grid.clientHeight, 0);
            gridScrollRatioRef.current = maxScrollable > 0 ? nextScrollTop / maxScrollable : null;
            if (gridScrollFrameRef.current !== null) return;
            gridScrollFrameRef.current = frameWindow.requestAnimationFrame(() => {
              gridScrollFrameRef.current = null;
              setGridScrollTop(gridScrollTopRef.current);
            });
          }}
        >
          <div className="gallery-grid-virtual-space" style={{ height: gridWindow.totalHeight }}>
            <div
              className="gallery-grid-content"
              style={{
                '--gallery-grid-card-width': `${gridCardWidth}px`,
                gridTemplateColumns: `repeat(${gridColumnCount}, minmax(0, ${gridCardWidth}px))`,
                transform: `translateY(${gridWindow.offsetTop}px)`,
              } as React.CSSProperties}
            >
              {gridCardIndices.map((index) => {
                const item = items[index];
                const thumbnail = thumbnails.get(item.id);
                const summary = gridActivity.get(item.id);
                // In the album grid the card itself identifies the item. A mixed
                // gallery index is neither an episode number nor a page in a single image.
                const activity = formatActivity(summary?.anchor ? {
                  ...summary, anchor: { ...summary.anchor, index: undefined, page: undefined },
                } : summary, item.kind, t, locale);
                const usesOriginal = thumbnail?.status === 'fallback';
                const url = thumbnail?.status === 'ready' ? thumbnail.url
                  : usesOriginal ? getImageDisplayUrl(item) : '';
                const isLoaded = thumbnail?.status === 'ready' || (Boolean(url) && loadedThumbUrls.get(item.id) === url);
                const attempt = usesOriginal ? imageLoadAttempts.get(item.id) : undefined;
                const revision = attempt?.revision ?? 0;
                const failed = thumbnail?.status === 'failed' || attempt?.status === 'failed';
                const retryLabel = failed ? t('viewer.gallery.retryImage', { name: item.title }) : undefined;
                return (
                  <button
                    key={item.id}
                    type="button"
                    className="gallery-card"
                    data-file-label-node-id={item.id}
                    hidden={index < gridWindow.startIndex || index >= gridWindow.endIndex}
                    aria-label={retryLabel ?? item.title}
                    aria-description={activity.primary || undefined}
                    aria-busy={thumbnail?.status === 'loading' || attempt?.status === 'requesting' || undefined}
                    onClick={() => {
                      if (thumbnail?.status === 'failed') retryThumbnail(item.id);
                      else if (attempt?.status === 'failed') void retryImage(item);
                      else if (attempt?.status !== 'requesting') openDetail(index);
                    }}
                    onPointerEnter={() => prefetchFileLabels(item.id)}
                    onFocus={() => prefetchFileLabels(item.id)}
                    onContextMenu={event => openMediaContextMenu(event, item, false)}
                    title={retryLabel ?? item.title}
                  >
                    <span className={`gallery-thumb ${item.kind} ${isLoaded ? 'loaded' : ''}`}>
                      {failed ? (
                        <span className="gallery-thumb-retry"><OutlineIcon name="refresh" inheritColor /></span>
                      ) : item.kind === 'image' && url ? (
                        <img
                          key={usesOriginal ? revision : url}
                          src={url}
                          alt={item.title}
                          loading={usesOriginal ? 'lazy' : 'eager'}
                          decoding="async"
                          onError={() => {
                            if (usesOriginal) handleImageError(item, url, revision);
                            else thumbnailLoadFailed(item.id, url);
                          }}
                          onLoad={({ currentTarget: image }) => {
                            if (!usesOriginal || !handleImageLoad(item, url, revision)) return;
                            setRetainedThumbnails(prev => retainGalleryThumbnail(prev, item.id, image));
                            setLoadedThumbUrls(prev => prev.get(item.id) === url ? prev : new Map(prev).set(item.id, url));
                          }}
                        />
                      ) : item.kind === 'video' ? (
                        <span className="video-thumb-mark">VIDEO</span>
                      ) : isHeicMediaItem(item) ? (
                        <span className="video-thumb-mark">HEIC</span>
                      ) : null}
                    </span>
                    <span className="card-meta">
                      <span className="card-title">{item.title}</span>
                      <ArchiveActivity activity={activity} kind={item.kind} />
                    </span>
                    <CardFileLabelDots tags={badgesByNode.get(item.id)} />
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
      {items.length > 0 && gridZoomScale !== 1 && <ViewerResetButton onClick={resetGridZoom} />}
    </div>
  );

  const activeImageRetryLabel = activeItem && activeImageAttempt?.status === 'failed'
    ? t('viewer.gallery.retryImage', { name: activeItem.title })
    : undefined;

  const showImageReset = !cropMode && isImageViewTransformed(imageZoom, imageOffset, imageRotateSteps);
  const renderImageDetail = (item: GalleryMediaItem) => (
    <div
      ref={imageStageRef}
      className={`gallery-detail-stage image ${isImageDragging ? 'dragging' : ''}`}
      aria-busy={!activeDisplayUrl && activeImageAttempt?.status !== 'failed'}
      onMouseDown={handleImageMouseDown}
      onMouseMove={handleImageMouseMove}
      onMouseUp={() => setIsImageDragging(false)}
      onMouseLeave={() => setIsImageDragging(false)}
      onContextMenu={event => {
        if (cropMode || cropApplying) {
          event.preventDefault();
          return;
        }
        if (activeItem) openMediaContextMenu(event, activeItem, true);
      }}
    >
      {activeDisplayUrl ? (
        <img
          key={`${item.id}:${activeImageAttempt?.revision ?? 0}`}
          ref={detailImageRef}
          className="gallery-detail-image"
          src={activeDisplayUrl}
          alt={item.title}
          draggable={false}
          onError={() => handleImageError(item, activeDisplayUrl, activeImageAttempt?.revision ?? 0)}
          onLoad={(event) => {
            if (!handleImageLoad(item, activeDisplayUrl, activeImageAttempt?.revision ?? 0)) return;
            const img = event.currentTarget;
            setImageNaturalSize({
              width: img.naturalWidth,
              height: img.naturalHeight,
            });
          }}
          style={{
            '--preview-image-scale': imageZoom,
            transform: `translate(${imageOffset.x}px, ${imageOffset.y}px) scale(${imageZoom}) rotate(${imageRotateSteps * 90}deg)`,
          } as React.CSSProperties}
        />
      ) : activeImageAttempt?.status === 'failed' ? (
        <button
          type="button"
          className="gallery-tool-button"
          title={activeImageRetryLabel}
          aria-label={activeImageRetryLabel}
          onMouseDown={event => event.stopPropagation()}
          onClick={() => retryImage(item)}
        >
          <OutlineIcon name="refresh" inheritColor />
        </button>
      ) : null}
      {activeDisplayUrl && !cropMode && (
        <ImageCornerLabels
          key={`labels:${item.id}:${activeImageAttempt?.revision ?? 0}`}
          tags={badgesByNode.get(item.id)}
          stageRef={imageStageRef}
          imageRef={detailImageRef}
          zoom={imageZoom}
          offset={imageOffset}
          rotateSteps={imageRotateSteps}
        />
      )}
      {cropMode ? (
        <ImageCropOverlay
          actions={{ onApply: applyCrop, onCancel: cancelCropMode }}
          applying={cropApplying}
          bounds={cropBounds}
          selection={cropSelection}
          onSelectionChange={setCropSelection}
        />
      ) : null}
    </div>
  );

  const renderVideoDetail = () => (
    <div className="gallery-detail-stage video" aria-busy={!activeUrl}>
      <div
        ref={videoHostRef}
        className="gallery-video-host"
        onClick={active && !fallback ? toggleVideoPlay : undefined}
        onContextMenu={event => { if (activeItem) openMediaContextMenu(event, activeItem, true); }}
      />
      <div className="gallery-video-controls">
        <Button
          theme="borderless"
          type="tertiary"
          icon={<OutlineIcon name={videoState.isPlaying ? 'pause' : 'play'} variant="rounded" inheritColor />}
          onClick={toggleVideoPlay}
          aria-label={videoState.isPlaying ? '暂停' : '播放'}
        />
        <span className="video-time">{formatTime(videoState.currentTime)}</span>
        <input
          aria-label="播放进度"
          type="range"
          min={0}
          max={Math.max(videoState.duration, 0)}
          step={0.1}
          value={Math.min(videoState.currentTime, videoState.duration || 0)}
          onChange={handleSeek}
        />
        <span className="video-time">{formatTime(videoState.duration)}</span>
        {target && videoState.duration > 0 && <ActivityMarkButton className="gallery-tool-button" target={target}
          anchor={() => ({ kind: 'video', index: videoActivity?.index, seconds: videoRef.current?.currentTime ?? videoState.currentTime })} />}
        <Tooltip content={t('viewer.gallery.mediaDetails')} position="top">
          <button
            type="button"
            className="gallery-tool-button"
            onClick={() => setMetadataVisible(true)}
            aria-label={t('viewer.gallery.mediaDetails')}
          >
            <OutlineIcon name="info" variant="rounded" inheritColor />
          </button>
        </Tooltip>
      </div>
    </div>
  );

  const renderVideoMetadataModal = (item: GalleryMediaItem) => (
    <Modal
      title={t('viewer.gallery.mediaDetails')}
      visible={metadataVisible}
      onCancel={() => setMetadataVisible(false)}
      footer={null}
      width={520}
      className="gallery-metadata-modal"
      maskClosable
      getPopupContainer={() => detailRootRef.current ?? document.body}
    >
      <div className="gallery-metadata-body">
        <dl className="gallery-metadata-list">
          <dt>{t('viewer.gallery.type')}</dt><dd>{t('viewer.kind.video')}</dd>
          <dt>{t('viewer.gallery.nodeId')}</dt><dd>{item.id}</dd>
          {item.ext && <><dt>{t('viewer.gallery.extension')}</dt><dd>{normalizeExt(item.ext).toUpperCase()}</dd></>}
          {item.mimeType && <><dt>{t('files.properties.mime')}</dt><dd>{item.mimeType}</dd></>}
          {Boolean(videoState.width && videoState.height) && (
            <><dt>{t('viewer.gallery.dimensions')}</dt><dd>{videoState.width} × {videoState.height}</dd></>
          )}
          {videoState.duration > 0 && <><dt>{t('viewer.gallery.duration')}</dt><dd>{formatTime(videoState.duration)}</dd></>}
        </dl>
      </div>
    </Modal>
  );

  const renderDetail = () => {
    if (!activeItem || activeIndex === null) return null;
    return (
      <div className="gallery-detail" ref={detailRootRef} data-cropping={cropMode || undefined}>
        <div className="gallery-media-viewport">
          <button
            type="button"
            className="gallery-nav prev"
            onClick={() => moveDetail(-1)}
            aria-label="上一个"
            disabled={cropMode || cropApplying}
          >
            <OutlineIcon name="chevron-left" inheritColor />
          </button>
          {activeItem.kind === 'image' ? renderImageDetail(activeItem) : renderVideoDetail()}
          <button
            type="button"
            className="gallery-nav next"
            onClick={() => moveDetail(1)}
            aria-label="下一个"
            disabled={cropMode || cropApplying}
          >
            <OutlineIcon name="chevron-right" inheritColor />
          </button>
        </div>
        {!registerGalleryGridReturn && !cropMode && (
          <button
            type="button"
            className="gallery-nav gallery-back-button"
            onClick={closeDetail}
            title={t('viewer.gallery.back')}
            aria-label={t('viewer.gallery.back')}
          >
            <OutlineIcon name="back" inheritColor />
          </button>
        )}
        {target && imageLoaded && !cropMode && <ImageMarkButton target={target} anchor={imageAnchor} />}
        {activeItem.kind === 'image' && showImageReset && (
          <ViewerResetButton onClick={resetImageView} />
        )}
        {activeItem.kind === 'video' && renderVideoMetadataModal(activeItem)}
      </div>
    );
  };

  if (loading) {
    return <GalleryViewerWrapper aria-busy="true" />;
  }

  if (error) {
    return (
      <GalleryViewerWrapper>
        <div className="gallery-empty">{error}</div>
      </GalleryViewerWrapper>
    );
  }

  return (
    <GalleryViewerWrapper data-scroll-under-tabs={activeItem?.kind === 'image' && !cropMode ? 'viewer' : undefined}>
      {activeIndex === null ? renderGrid() : renderDetail()}
      {renderImageKeepAlive()}
      <ViewerContextMenu fallback={fallback} onClose={closeMenu} />
    </GalleryViewerWrapper>
  );
};

export default GalleryViewer;

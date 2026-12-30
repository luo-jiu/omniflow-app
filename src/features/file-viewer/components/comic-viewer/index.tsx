import { ActivityMarkButton } from '@/features/personal-activity';
import { useReadingActivity, inReadingViewport } from '../../hooks/useReadingActivity';
import { keyboardTargetElement } from '@/features/file-viewer/utils/media-keyboard-target';
import { getImageWheelInput, getPinchZoom, isImageViewTransformed } from '@/utils/image-wheel';
import { useViewerZoomShortcuts } from '@/hooks/useViewerZoomShortcuts';
import { useViewerLayoutWindow, useWorkspaceViewerInput } from '@/contexts/viewer-input.context';
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Modal, Slider } from '@douyinfe/semi-ui';
import {
  batchGetFileLinks,
  getChildrenByNodeId,
} from '@/features/file-explorer/services/file.api';
import { locateNodeInDirectoryTree } from '@/features/file-explorer/services/tree-locate';
import { useI18n } from '@/shared/i18n/react';
import { ComicViewerWrapper } from './style';
import { ViewerContextMenu, useViewerContextMenu, type ViewerMenuAction, type ViewerMenuItem } from '@/components/ui/context-menu/viewer-context-menu';
import { buildViewerNodeMenu } from '@/features/file-viewer/viewer-node-menu';
import { useLibraryDownload } from '@/features/file-explorer/hooks/useLibraryDownload';
import { FileLabelDots } from '@/features/file-labels/components/FileLabelDots';
import { useViewerFileLabelBadges } from '@/features/file-labels/hooks/useViewerFileLabelBadges';
import { captureComicZoomAnchor, restoreComicZoomAnchor, type ComicZoomAnchor } from './comic-zoom-anchor';
import { comicFlipPanLimits } from './comic-flip-viewport';
import { ComicFlipImage } from './ComicFlipImage';
import { useFileLabelMenuItems, usePrefetchFileLabelMenu } from '@/features/file-labels/hooks/useFileLabelMenuItems';
import { buildFileFullName } from '@/utils/fileTreeSettings';
import FloatingViewerDock from '@/components/ui/floating-viewer-dock';
import ComicReaderDock from './ComicReaderDock';
import ViewerOptionsButton from '../ViewerOptionsButton';
import { getComicScrollDockProgress, getComicScrollJumpPosition } from './comic-viewer-progress';
import { runtimeLogger } from '@/utils/runtimeLogger';
import {
  type ComicPageItem,
  COMIC_VIEWER_SESSION_ESTIMATED_BYTES,
  COMIC_VIEWER_SESSION_SCHEMA_VERSION,
  estimateComicViewerHotCostUnits,
  parseComicViewerSessionSnapshot,
  type ComicReaderLayoutMode,
  type ComicScrollColumnMode,
  type ComicViewerSessionSnapshot,
} from './comic-viewer-session';
import {
  useViewerSession,
  type ViewerSessionAdapter,
} from '@/features/file-viewer/session';

interface ComicViewerProps {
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

interface ComicChildNode {
  id: number;
  name: string;
  ext?: string;
  mimeType?: string;
  type: 'dir' | 'file' | number | string;
}

type ReaderLayoutMode = ComicReaderLayoutMode;
type ScrollColumnMode = ComicScrollColumnMode;
type ViewerZoomShortcutAction = 'zoom-in' | 'zoom-out' | 'reset';

const INITIAL_VISIBLE_COUNT = 12;
const LOAD_MORE_STEP = 10;
const PREFETCH_AHEAD = 48;
const MAX_RESOLVE_PER_TICK = 64;
const COMIC_LINK_EXPIRY_MINUTES = 240;
const MIN_PAGE_WIDTH = 240;
const MAX_PAGE_WIDTH = 656;
const DOUBLE_COLUMN_INNER_GAP = 0;
const SINGLE_SCROLL_ZOOM_MIN = 0.45;
const SCROLL_ZOOM_MAX = 3.2;
const DOUBLE_SCROLL_ZOOM_MIN = 0.55;
const FLIP_ZOOM_MIN = 0.4;
const FLIP_ZOOM_MAX = 4.2;
const KEYBOARD_ZOOM_STEP = 0.08;
const FLIP_DECODE_WINDOW_BEHIND = 2;
const FLIP_DECODE_WINDOW_AHEAD = 8;
const DEFAULT_SCROLL_PAGE_GAP_PX = 0;
const MAX_SCROLL_PAGE_GAP_PX = 100;
const BACK_TO_TOP_DIRECT_PAGE_THRESHOLD = 300;
const BACK_TO_TOP_ANIMATION_MIN_MS = 180;
const BACK_TO_TOP_ANIMATION_MAX_MS = 420;
const IMAGE_EXTENSIONS = new Set(['jpg', 'jpeg', 'png', 'gif', 'bmp', 'webp', 'svg', 'avif']);

function normalizeExt(ext?: string): string {
  return String(ext || '').toLowerCase().replace(/^\./, '');
}

function isHiddenNodeName(name?: string, ext?: string): boolean {
  const trimmedName = String(name || '').trim();
  if (trimmedName.startsWith('.')) {
    return true;
  }
  const normalizedExt = normalizeExt(ext);
  // Back-end may split `.thumb` into name="" and ext="thumb".
  return trimmedName.length === 0 && normalizedExt.length > 0;
}

function isImageNode(item: ComicChildNode): boolean {
  if (isHiddenNodeName(item.name, item.ext)) {
    return false;
  }
  if (!(String(item.type) === 'file' || Number(item.type) === 1)) {
    return false;
  }
  if (item.mimeType && item.mimeType.startsWith('image/')) {
    return true;
  }
  return IMAGE_EXTENSIONS.has(normalizeExt(item.ext));
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

function easeOutCubic(t: number): number {
  const p = clamp(t, 0, 1);
  return 1 - (1 - p) ** 3;
}

function getScrollZoomBounds(columnMode: ScrollColumnMode) {
  return columnMode === 2
    ? { min: DOUBLE_SCROLL_ZOOM_MIN, max: SCROLL_ZOOM_MAX }
    : { min: SINGLE_SCROLL_ZOOM_MIN, max: SCROLL_ZOOM_MAX };
}

function normalizeComicTitle(fileName?: string | null): string {
  const raw = String(fileName || '').trim();
  if (!raw) return '漫画预览';
  if (raw.toUpperCase().startsWith('COMIC ·')) {
    const parts = raw.split('·');
    if (parts.length >= 2) {
      const right = parts.slice(1).join('·').trim();
      if (right) return right;
    }
  }
  return raw;
}

interface AnchorSnapshot {
  anchorPageId: number | null;
  anchorOffsetRatio: number;
  currentPageNumber: number;
}

// The last page may never reach the top of a tall viewport. An intermediate
// rendering batch or an unpainted placeholder is not the end of the book.
function finalRowIndex(view: HTMLElement, pages: ComicPageItem[], count: number,
  columns: ScrollColumnMode, refs: Map<number, HTMLElement>) {
  const last = pages.at(-1);
  const max = view.scrollHeight - view.clientHeight;
  if (!last || count < pages.length || last.status !== 'ready' || max <= 0
    || view.scrollTop <= 0 || view.scrollTop < max - 1) return;
  const image = refs.get(last.id)?.querySelector('img');
  if (image?.complete && image.naturalWidth && inReadingViewport(image, view)) {
    return Math.floor((pages.length - 1) / columns) * columns;
  }
}

function isPointerOverFittedPage(image: HTMLImageElement, clientX: number, clientY: number, quarterTurns: number): boolean {
  const { clientWidth, clientHeight, naturalWidth, naturalHeight } = image;
  if (!clientWidth || !clientHeight || !naturalWidth || !naturalHeight) return true;

  // Object-fit can leave blank space inside the image element. Its painted
  // content stays centered as the viewer scales and rotates the element.
  const fitRatio = (naturalWidth * clientHeight) / (naturalHeight * clientWidth);
  const widthShare = Math.min(1, fitRatio);
  const heightShare = Math.min(1, 1 / fitRatio);
  const swapsAxes = quarterTurns % 2 !== 0;
  const bounds = image.getBoundingClientRect();
  const paintedWidth = bounds.width * (swapsAxes ? heightShare : widthShare);
  const paintedHeight = bounds.height * (swapsAxes ? widthShare : heightShare);
  return Math.abs(clientX - (bounds.left + bounds.width / 2)) <= paintedWidth / 2
    && Math.abs(clientY - (bounds.top + bounds.height / 2)) <= paintedHeight / 2;
}

const ComicViewer: React.FC<ComicViewerProps> = ({
  accountScope,
  contentRevision,
  folderNodeId,
  fileName,
  libraryId,
  active = true,
  reloadToken = 0,
  tabId,
}) => {
  const { t } = useI18n();
  const displayTitle = useMemo(() => normalizeComicTitle(fileName), [fileName]);

  const [pages, setPages] = useState<ComicPageItem[]>([]);
  const [visibleCount, setVisibleCount] = useState(0);
  const [listLoading, setListLoading] = useState(true);
  const [listError, setListError] = useState<string | null>(null);
  const [scrollWidth, setScrollWidth] = useState(0);
  const [restoreTick, setRestoreTick] = useState(0);
  const [currentPageNumber, setCurrentPageNumber] = useState(0);
  const [dockScrollProgress, setDockScrollProgress] = useState(0);
  const [layoutMode, setLayoutMode] = useState<ReaderLayoutMode>('scroll');
  const [scrollColumnMode, setScrollColumnMode] = useState<ScrollColumnMode>(1);
  const [scrollZoomScale, setScrollZoomScale] = useState(1);
  const [flipZoomScale, setFlipZoomScale] = useState(1);
  const [flipZoomCustomized, setFlipZoomCustomized] = useState(false);
  const [flipPageIndex, setFlipPageIndex] = useState(0);
  const [flipOffset, setFlipOffset] = useState({ x: 0, y: 0 });
  const [flipRotateSteps, setFlipRotateSteps] = useState(0);
  const [flipDragAnchor, setFlipDragAnchor] = useState({ x: 0, y: 0 });
  const [flipPanMode, setFlipPanMode] = useState(false);
  const [flipDragging, setFlipDragging] = useState(false);
  const { window: inputWindow, focused: inputFocused } = useWorkspaceViewerInput();
  const layoutWindow = useViewerLayoutWindow();
  const { fallback: viewerMenu, openMenu, closeMenu } = useViewerContextMenu(active, folderNodeId, libraryId, reloadToken);
  const download = useLibraryDownload(active, libraryId, folderNodeId, reloadToken);
  const fileLabelMenuItems = useFileLabelMenuItems();
  const prefetchFileLabels = usePrefetchFileLabelMenu(libraryId);
  const [viewerSettingsVisible, setViewerSettingsVisible] = useState(false);
  const [scrollPageGapPx, setScrollPageGapPx] = useState(DEFAULT_SCROLL_PAGE_GAP_PX);
  const scrollRowGap = scrollPageGapPx;
  const hotCostUnits = estimateComicViewerHotCostUnits(layoutMode, visibleCount);

  const swipeRef = useRef({ time: -Infinity, distance: 0, turned: false });
  const flipStageRef = useRef<HTMLDivElement | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const { containerRef, badgesByNode } = useViewerFileLabelBadges(libraryId, active);
  const setScrollViewport = useCallback((element: HTMLDivElement | null) => {
    scrollRef.current = element;
    containerRef(element);
  }, [containerRef]);
  const setFlipViewport = useCallback((element: HTMLDivElement | null) => {
    swipeRef.current = { time: -Infinity, distance: 0, turned: false };
    flipStageRef.current = element;
    containerRef(element);
  }, [containerRef]);
  const flipDragStartRef = useRef({ x: 0, y: 0 });
  const flipDragMovedRef = useRef(false);
  const suppressNextFlipClickRef = useRef(false);
  const skipNextFlipTransformResetRef = useRef(false);
  const sentinelRef = useRef<HTMLDivElement | null>(null);
  const pageRefs = useRef<Map<number, HTMLElement>>(new Map());
  const flipWarmImageCacheRef = useRef<Map<number, HTMLImageElement>>(new Map());
  const sessionRef = useRef(0);
  const pendingRestoreRef = useRef<{
    onSettled?: (pageId: number | null) => void;
    desiredScrollTop: number;
    desiredScrollRatio: number;
    anchorPageId: number | null;
    anchorOffsetRatio: number;
    anchorGapPx?: number;
    attempts: number;
    lastMaxScrollable: number;
    stableTicks: number;
  } | null>(null);
  const hasLoadedListRef = useRef(false);
  const restoredSessionSnapshotRef = useRef<ComicViewerSessionSnapshot | null>(null);
  const restoredSessionResourceNodeIdRef = useRef<number | null>(null);
  const scrollPersistRafRef = useRef<number>(0);
  const backTopAnimationRafRef = useRef<number>(0);
  const pendingZoomAnchorRef = useRef<ComicZoomAnchor | null>(null);
  const lastFocusedPageIdRef = useRef<number | null>(null);
  const pagesRef = useRef(pages);
  const visibleCountRef = useRef(visibleCount);
  const currentPageNumberRef = useRef(currentPageNumber);
  const layoutModeRef = useRef(layoutMode);
  const scrollColumnModeRef = useRef(scrollColumnMode);
  const scrollZoomScaleRef = useRef(scrollZoomScale);
  const flipZoomScaleRef = useRef(flipZoomScale);
  const flipZoomCustomizedRef = useRef(flipZoomCustomized);
  const flipPageIndexRef = useRef(flipPageIndex);
  const flipOffsetRef = useRef(flipOffset);
  const flipRotateStepsRef = useRef(flipRotateSteps);
  const scrollPageGapPxRef = useRef(scrollPageGapPx);
  const activeRef = useRef(active);
  const hotCostUnitsRef = useRef(hotCostUnits);
  pagesRef.current = pages;
  visibleCountRef.current = visibleCount;
  currentPageNumberRef.current = currentPageNumber;
  layoutModeRef.current = layoutMode;
  scrollColumnModeRef.current = scrollColumnMode;
  scrollZoomScaleRef.current = scrollZoomScale;
  flipZoomScaleRef.current = flipZoomScale;
  flipZoomCustomizedRef.current = flipZoomCustomized;
  flipPageIndexRef.current = flipPageIndex;
  flipOffsetRef.current = flipOffset;
  flipRotateStepsRef.current = flipRotateSteps;
  scrollPageGapPxRef.current = scrollPageGapPx;
  activeRef.current = active;

  useEffect(() => {
    if (active) return;
    setViewerSettingsVisible(false);
    setFlipPanMode(false);
    setFlipDragging(false);
  }, [active]);

  const applyFlipZoom = useCallback((next: number, point?: { clientX: number; clientY: number }) => {
    const previous = flipZoomScaleRef.current;
    if (next === previous) return;
    const stage = flipStageRef.current;
    if (stage) {
      const bounds = stage.getBoundingClientRect();
      const x = point ? point.clientX - bounds.left - bounds.width / 2 : 0;
      const y = point ? point.clientY - bounds.top - bounds.height / 2 : 0;
      const ratio = next / previous;
      const limits = comicFlipPanLimits(stage, next, flipRotateStepsRef.current, true);
      setFlipOffset(offset => ({
        x: clamp(x - (x - offset.x) * ratio, limits.x.min, limits.x.max),
        y: clamp(y - (y - offset.y) * ratio, limits.y.min, limits.y.max),
      }));
    }
    flipZoomScaleRef.current = next;
    setFlipZoomCustomized(Math.abs(next - 1) > 0.0001);
    setFlipZoomScale(next);
  }, []);

  const resetFlipZoomToFit = useCallback(() => {
    setFlipZoomCustomized(false);
    setFlipZoomScale(1);
    setFlipOffset({ x: 0, y: 0 });
    setFlipRotateSteps(0);
  }, []);

  const rotateFlipCounterclockwise = useCallback(() => {
    setFlipRotateSteps(prev => (prev + 1) % 4);
  }, []);

  const openViewerSettings = useCallback(() => {
    setViewerSettingsVisible(true);
  }, []);

  const captureSessionSnapshot = useCallback((): ComicViewerSessionSnapshot | null => {
    if (pendingRestoreRef.current && restoredSessionSnapshotRef.current) {
      return restoredSessionSnapshotRef.current;
    }
    const currentPages = pagesRef.current;
    if (!hasLoadedListRef.current || currentPages.length === 0) return null;
    let anchorPageId: number | null = null;
    let anchorOffsetRatio = 0;
    let anchorGapPx = 0;
    let scrollTop = 0;
    let scrollRatio: number | null = null;
    let pageNumber = currentPageNumberRef.current;
    if (layoutModeRef.current === 'flip') {
      const rawIndex = clamp(flipPageIndexRef.current, 0, currentPages.length - 1);
      const index = scrollColumnModeRef.current === 2 ? Math.floor(rawIndex / 2) * 2 : rawIndex;
      anchorPageId = currentPages[index]?.id ?? null;
      pageNumber = index + 1;
    } else {
      const scrollElement = scrollRef.current;
      if (scrollElement) {
        scrollTop = Math.max(scrollElement.scrollTop, 0);
        const maxScrollable = Math.max(scrollElement.scrollHeight - scrollElement.clientHeight, 0);
        scrollRatio = maxScrollable > 0 ? scrollTop / maxScrollable : null;
        const rendered = currentPages.slice(0, visibleCountRef.current);
        // Match the restore coordinate space. offsetTop belongs to the outer
        // wrapper, while the scrollport may extend under the workspace tabs.
        const viewportTop = scrollElement.getBoundingClientRect().top;
        for (let index = 0; index < rendered.length; index += 1) {
          const page = rendered[index];
          const element = pageRefs.current.get(page.id);
          if (!element) continue;
          const rect = element.getBoundingClientRect();
          if (rect.bottom <= rect.top) continue;
          if (rect.top > viewportTop && anchorPageId != null) break;
          anchorPageId = page.id;
          anchorOffsetRatio = clamp((viewportTop - rect.top) / (rect.bottom - rect.top), 0, 1);
          // Preserve the initial inset and any space between adjacent pages.
          anchorGapPx = viewportTop - clamp(viewportTop, rect.top, rect.bottom);
          pageNumber = index + 1;
          if (rect.bottom > viewportTop) break;
        }
        if (anchorPageId == null) anchorPageId = rendered[0]?.id ?? null;
        // Preserve the physical top anchor and its offset for local restoration.
        const tail = finalRowIndex(scrollElement, currentPages, rendered.length, scrollColumnModeRef.current, pageRefs.current);
        if (tail !== undefined) pageNumber = tail + 1;
      }
    }
    return {
      anchorPageId,
      anchorOffsetRatio,
      anchorGapPx,
      scrollViewportWidth: scrollRef.current?.clientWidth ?? 0,
      currentPageNumber: pageNumber,
      flipOffsetX: flipOffsetRef.current.x,
      flipOffsetY: flipOffsetRef.current.y,
      flipRotateSteps: flipRotateStepsRef.current,
      flipZoomCustomized: flipZoomCustomizedRef.current,
      flipZoomScale: flipZoomScaleRef.current,
      layoutMode: layoutModeRef.current,
      scrollColumnMode: scrollColumnModeRef.current,
      scrollPageGapPx: scrollPageGapPxRef.current,
      scrollRatio,
      scrollTop,
      scrollZoomScale: scrollZoomScaleRef.current,
      updatedAt: new Date().toISOString(),
    };
  }, []);

  const restoreSessionSnapshot = useCallback((payload: ComicViewerSessionSnapshot) => {
    const snapshot = parseComicViewerSessionSnapshot(payload);
    if (!snapshot) return;
    restoredSessionSnapshotRef.current = snapshot;
    restoredSessionResourceNodeIdRef.current = folderNodeId;
  }, [folderNodeId]);

  const restoreLayout = useCallback((snapshot: ComicViewerSessionSnapshot) => {
    // A reattached workspace surface may not be measurable before its first paint.
    if (snapshot.scrollViewportWidth) setScrollWidth(snapshot.scrollViewportWidth);
    setLayoutMode(snapshot.layoutMode);
    setScrollColumnMode(snapshot.scrollColumnMode);
    setScrollZoomScale(snapshot.scrollZoomScale);
    setFlipZoomScale(snapshot.flipZoomScale);
    setFlipZoomCustomized(snapshot.flipZoomCustomized);
    skipNextFlipTransformResetRef.current = snapshot.layoutMode === 'flip';
    setFlipOffset(snapshot.scrollColumnMode === 2 && snapshot.flipZoomScale <= 1
      ? { x: 0, y: 0 } : { x: snapshot.flipOffsetX, y: snapshot.flipOffsetY });
    setFlipRotateSteps(snapshot.flipRotateSteps);
    setScrollPageGapPx(snapshot.scrollPageGapPx);
  }, []);

  const sessionAdapter = useMemo<ViewerSessionAdapter<ComicViewerSessionSnapshot>>(() => ({
    capture: captureSessionSnapshot,
    restore: restoreSessionSnapshot,
    suspend: () => undefined,
    resume: () => undefined,
    estimateSnapshotBytes: () => COMIC_VIEWER_SESSION_ESTIMATED_BYTES,
    estimateHotCostUnits: () => estimateComicViewerHotCostUnits(
      layoutModeRef.current,
      visibleCountRef.current,
    ),
    getPinReasons: () => (activeRef.current ? ['active'] : []),
  }), [captureSessionSnapshot, restoreSessionSnapshot]);

  const {
    capture: flushSessionSnapshot,
    markInteracted: markComicSessionInteracted,
    notifyRetentionChanged,
    waitForInitialRestore,
  } = useViewerSession({
    accountScope,
    active,
    adapter: sessionAdapter,
    contentRevision,
    libraryId,
    nodeId: folderNodeId,
    reloadToken,
    schemaVersion: COMIC_VIEWER_SESSION_SCHEMA_VERSION,
    tabId,
    viewerKind: 'comic',
  });

  useEffect(() => {
    if (hotCostUnitsRef.current === hotCostUnits) return;
    hotCostUnitsRef.current = hotCostUnits;
    notifyRetentionChanged();
  }, [hotCostUnits, notifyRetentionChanged]);

  const renderedPages = useMemo(() => pages.slice(0, visibleCount), [pages, visibleCount]);
  const isFlipMode = layoutMode === 'flip';
  const scrollZoomBounds = useMemo(
    () => getScrollZoomBounds(scrollColumnMode),
    [scrollColumnMode],
  );
  const effectiveScrollZoom = useMemo(
    () => clamp(scrollZoomScale, scrollZoomBounds.min, scrollZoomBounds.max),
    [scrollZoomScale, scrollZoomBounds.max, scrollZoomBounds.min],
  );
  const effectiveFlipZoom = useMemo(
    () => clamp(flipZoomScale, FLIP_ZOOM_MIN, FLIP_ZOOM_MAX),
    [flipZoomScale],
  );
  const normalizeFlipIndexForPageMode = useCallback((index: number) => {
    if (scrollColumnMode !== 2) return index;
    return Math.max(Math.floor(index / 2) * 2, 0);
  }, [scrollColumnMode]);

  const captureAnchorSnapshot = useCallback((scrollEl: HTMLDivElement): AnchorSnapshot => {
    if (renderedPages.length === 0) {
      return {
        anchorPageId: null,
        anchorOffsetRatio: 0,
        currentPageNumber: 0,
      };
    }

    const viewportTop = Math.max(scrollEl.scrollTop, 0);
    const measured = renderedPages
      .map((page, index) => {
        const el = pageRefs.current.get(page.id);
        if (!el) return null;
        const top = Math.max(el.offsetTop, 0);
        const height = Math.max(el.offsetHeight, 1);
        return { pageId: page.id, index, top, height, bottom: top + height };
      })
      .filter((item): item is { pageId: number; index: number; top: number; height: number; bottom: number } => Boolean(item));

    if (measured.length === 0) {
      return {
        anchorPageId: renderedPages[0].id,
        anchorOffsetRatio: 0,
        currentPageNumber: 1,
      };
    }

    // Gaps select the next visible page. In a spread the first page in reading order wins.
    const tail = finalRowIndex(scrollEl, pages, renderedPages.length, scrollColumnMode, pageRefs.current);
    const active = (tail === undefined ? undefined : measured.find(item => item.index === tail))
      ?? measured.find(item => item.bottom > viewportTop) ?? measured[measured.length - 1];

    const offsetRatio = clamp((viewportTop - active.top) / active.height, 0, 1);
    return {
      anchorPageId: active.pageId,
      anchorOffsetRatio: offsetRatio,
      currentPageNumber: active.index + 1,
    };
  }, [pages, renderedPages, scrollColumnMode]);

  useEffect(() => {
    const currentSession = sessionRef.current + 1;
    sessionRef.current = currentSession;
    pendingRestoreRef.current = null;
    pendingZoomAnchorRef.current = null;
    hasLoadedListRef.current = false;
    const synchronousSnapshot = restoredSessionResourceNodeIdRef.current === folderNodeId
      ? restoredSessionSnapshotRef.current
      : null;
    if (!synchronousSnapshot) {
      restoredSessionSnapshotRef.current = null;
      setLayoutMode('scroll');
      setScrollColumnMode(1);
      setScrollZoomScale(1);
      setFlipZoomScale(1);
      setFlipZoomCustomized(false);
      setFlipPageIndex(0);
      setFlipOffset({ x: 0, y: 0 });
      setFlipRotateSteps(0);
      setScrollPageGapPx(DEFAULT_SCROLL_PAGE_GAP_PX);
    }
    setFlipPanMode(false);
    setFlipDragging(false);

    if (!folderNodeId || !Number.isFinite(folderNodeId) || !libraryId || !Number.isFinite(libraryId)) {
      setPages([]);
      setVisibleCount(0);
      setListLoading(false);
      setListError('漫画目录参数异常');
      return;
    }

    let mounted = true;

    setListLoading(true);
    setListError(null);
    setPages([]);
    setVisibleCount(0);

    const loadComicList = async () => {
      try {
        const children = await getChildrenByNodeId(folderNodeId, libraryId) as ComicChildNode[];
        if (!mounted || sessionRef.current !== currentSession) {
          return;
        }
        await waitForInitialRestore();
        if (!mounted || sessionRef.current !== currentSession) {
          return;
        }
        const sessionSnapshot = restoredSessionResourceNodeIdRef.current === folderNodeId
          ? restoredSessionSnapshotRef.current
          : null;
        const imagePages = children
          .filter(isImageNode)
          .map((item: ComicChildNode) => ({
            id: item.id,
            name: item.name,
            ext: item.ext,
            mimeType: item.mimeType,
            url: null,
            status: 'idle' as const,
          }));
        hasLoadedListRef.current = true;
        const initialVisibleCount = imagePages.length === 0
          ? 0
          : Math.min(INITIAL_VISIBLE_COUNT, imagePages.length);
        const sessionAnchorIndex = sessionSnapshot?.anchorPageId
          ? imagePages.findIndex(page => page.id === sessionSnapshot.anchorPageId)
          : -1;
        // If a page was removed, its former ordinal may now identify a different image.
        const targetPageNumber = sessionAnchorIndex >= 0 ? sessionAnchorIndex + 1 : (imagePages.length ? 1 : 0);
        const restoredVisibleCount = imagePages.length > 0
          ? clamp(Math.max(initialVisibleCount, targetPageNumber), 1, imagePages.length)
          : 0;
        // Commit the layout and page list together. Cached images may paint
        // before a separate lower-priority update for the saved zoom.
        if (sessionSnapshot) restoreLayout(sessionSnapshot);
        setPages(imagePages);
        setVisibleCount(restoredVisibleCount);
        setCurrentPageNumber(targetPageNumber);
        setFlipPageIndex(Math.max(targetPageNumber - 1, 0));
        lastFocusedPageIdRef.current = imagePages[targetPageNumber - 1]?.id ?? null;
        const sessionRestoreTarget = sessionAnchorIndex >= 0 && sessionSnapshot?.layoutMode === 'scroll'
          ? {
            desiredScrollTop: sessionSnapshot.scrollTop,
            desiredScrollRatio: sessionSnapshot.scrollRatio ?? 0,
            anchorPageId: sessionSnapshot.anchorPageId,
            anchorOffsetRatio: sessionSnapshot.anchorOffsetRatio,
            anchorGapPx: sessionSnapshot.anchorGapPx,
          }
          : null;
        pendingRestoreRef.current = sessionRestoreTarget
          ? { ...sessionRestoreTarget, attempts: 0, lastMaxScrollable: 0, stableTicks: 0 }
          : null;
        if (pendingRestoreRef.current) {
          setRestoreTick(prev => prev + 1);
        }
      } catch (error) {
        runtimeLogger.error('加载漫画列表失败:', error);
        if (!mounted || sessionRef.current !== currentSession) {
          return;
        }
        setListError('加载漫画目录失败');
      } finally {
        if (mounted && sessionRef.current === currentSession) {
          setListLoading(false);
        }
      }
    };

    void loadComicList();
    return () => {
      mounted = false;
    };
  }, [folderNodeId, libraryId, restoreLayout, waitForInitialRestore]);

  useEffect(() => {
    const validPageIds = new Set(renderedPages.map(page => page.id));
    const refs = pageRefs.current;
    Array.from(refs.keys()).forEach((id) => {
      if (!validPageIds.has(id)) {
        refs.delete(id);
      }
    });
  }, [renderedPages]);

  useEffect(() => {
    setScrollZoomScale(prev => clamp(prev, scrollZoomBounds.min, scrollZoomBounds.max));
  }, [scrollZoomBounds.max, scrollZoomBounds.min]);

  useLayoutEffect(() => {
    const scrollEl = scrollRef.current;
    if (!scrollEl) return;

    const observer = new layoutWindow.ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      // A parked tab is display:none. Keep its last page geometry until it is visible again.
      const width = Math.round(entry.contentRect.width);
      if (width > 0) setScrollWidth(width);
    });
    observer.observe(scrollEl);
    if (scrollEl.clientWidth > 0) setScrollWidth(scrollEl.clientWidth);

    return () => observer.disconnect();
  }, [isFlipMode, layoutWindow, listLoading, pages.length]);

  useEffect(() => {
    if (!isFlipMode) return;
    if (pages.length === 0) return;
    const requiredVisible = Math.min(
      Math.max(flipPageIndex + PREFETCH_AHEAD + 1, 1),
      pages.length,
    );
    if (requiredVisible > visibleCount) {
      setVisibleCount(requiredVisible);
    }
  }, [flipPageIndex, isFlipMode, pages.length, visibleCount]);

  const persistCurrentScroll = useCallback(() => {
    if (!hasLoadedListRef.current) return;
    if (isFlipMode) {
      if (pages.length === 0) return;
      const safeIndex = normalizeFlipIndexForPageMode(clamp(flipPageIndex, 0, pages.length - 1));
      const currentPage = pages[safeIndex];
      if (!currentPage) return;
      lastFocusedPageIdRef.current = currentPage.id;
      const pageNumber = safeIndex + 1;
      setCurrentPageNumber(pageNumber);
      currentPageNumberRef.current = pageNumber;
      flushSessionSnapshot();
      return;
    }

    const scrollEl = scrollRef.current;
    if (!scrollEl) return;
    const scrollTop = Math.max(scrollEl.scrollTop, 0);
    const maxScrollable = Math.max(scrollEl.scrollHeight - scrollEl.clientHeight, 0);
    const scrollRatio = maxScrollable > 0
      ? clamp(scrollTop / maxScrollable, 0, 1)
      : 0;
    const anchorSnapshot = captureAnchorSnapshot(scrollEl);
    if (pendingRestoreRef.current) return anchorSnapshot.anchorPageId;
    setDockScrollProgress(getComicScrollDockProgress(scrollRatio));
    lastFocusedPageIdRef.current = anchorSnapshot.anchorPageId;
    setCurrentPageNumber(anchorSnapshot.currentPageNumber);
    currentPageNumberRef.current = anchorSnapshot.currentPageNumber;
    flushSessionSnapshot();
    return anchorSnapshot.anchorPageId;
  }, [
    captureAnchorSnapshot,
    flipPageIndex,
    flushSessionSnapshot,
    isFlipMode,
    normalizeFlipIndexForPageMode,
    pages,
  ]);

  useEffect(() => {
    if (!hasLoadedListRef.current) return;
    flushSessionSnapshot();
  }, [
    flipOffset,
    flipRotateSteps,
    flipZoomCustomized,
    flipZoomScale,
    flushSessionSnapshot,
    layoutMode,
    scrollColumnMode,
    scrollPageGapPx,
    scrollZoomScale,
  ]);

  useEffect(() => {
    return () => {
      if (scrollPersistRafRef.current) {
        window.cancelAnimationFrame(scrollPersistRafRef.current);
        scrollPersistRafRef.current = 0;
      }
      if (backTopAnimationRafRef.current) {
        window.cancelAnimationFrame(backTopAnimationRafRef.current);
        backTopAnimationRafRef.current = 0;
      }
      persistCurrentScroll();
    };
  }, [persistCurrentScroll]);

  const [paintRevision, setPaintRevision] = useState(0);
  const page = pages[currentPageNumber - 1];
  const anchor = { kind: 'comic' as const, page: currentPageNumber, totalPages: pages.length };
  const visiblePage = (recordOffset = false) => {
    if (!page || page.status !== 'ready' || (!isFlipMode && pendingRestoreRef.current)) return;
    const stage = isFlipMode ? flipStageRef.current : scrollRef.current;
    const image = isFlipMode
      ? stage?.querySelector<HTMLImageElement>(`img[data-comic-page-node-id="${page.id}"]`)
      : pageRefs.current.get(page.id)?.querySelector('img');
    if (!image?.complete || !image.naturalWidth || !stage || !inReadingViewport(image, stage)) return;
    if (!recordOffset || isFlipMode) return anchor;
    const rect = image.getBoundingClientRect();
    const height = rect.bottom - rect.top;
    if (height <= 0) return anchor;
    const offset = clamp((stage.getBoundingClientRect().top - rect.top) / height, 0, 1);
    return { ...anchor, offsetRatio: Math.round(offset * 10_000) / 10_000 };
  };
  const { target: readerTarget, navigateComic, resolveComicScroll } = useReadingActivity({
    accountScope, libraryId, workId: folderNodeId, itemId: page?.id ?? null, totalItems: pages.length,
    generation: reloadToken, active: active && !viewerSettingsVisible, waitForInitialRestore,
    keepDwellOnSamePage: !isFlipMode,
    ready: !listLoading && !listError && !!page, pageKey: `${layoutMode}:${paintRevision}:${restoreTick}`,
    viewport: () => isFlipMode ? flipStageRef.current : scrollRef.current,
    read: () => visiblePage(true),
    restartComic: () => {
      pendingRestoreRef.current = null;
      pendingZoomAnchorRef.current = null;
      lastFocusedPageIdRef.current = pages[0]?.id ?? null;
      setFlipPageIndex(0);
      setFlipOffset({ x: 0, y: 0 });
      if (scrollRef.current) scrollRef.current.scrollTop = 0;
      setCurrentPageNumber(1);
      setDockScrollProgress(0);
    },
    locate: (itemId, position, fromMark) => {
      const index = pages.findIndex(item => item.id === itemId);
      if (position.kind !== 'comic' || index < 0) return 'invalid';
      const ratio = !fromMark && typeof position.offsetRatio === 'number' && Number.isFinite(position.offsetRatio)
        && position.offsetRatio >= 0 && position.offsetRatio <= 1 ? position.offsetRatio : undefined;
      if (!fromMark && itemId === page?.id && (isFlipMode || ratio === undefined)) return 'located';
      setVisibleCount(count => Math.max(count, Math.min(pages.length, index + 1 + scrollColumnMode)));
      const primary = normalizeFlipIndexForPageMode(index);
      lastFocusedPageIdRef.current = itemId;
      setCurrentPageNumber(primary + 1);
      if (isFlipMode) {
        setFlipPageIndex(primary);
        setFlipOffset({ x: 0, y: 0 });
      } else {
        pendingRestoreRef.current = {
          anchorPageId: itemId, anchorOffsetRatio: ratio ?? 0, desiredScrollTop: 0, desiredScrollRatio: 0,
          attempts: 0, lastMaxScrollable: 0, stableTicks: 0,
        };
        setRestoreTick(previous => previous + 1);
      }
      return 'located';
    },
  });

  const handleScroll = useCallback(() => {
    if (isFlipMode || scrollPersistRafRef.current) return;
    scrollPersistRafRef.current = window.requestAnimationFrame(() => {
      scrollPersistRafRef.current = 0;
      const pageId = persistCurrentScroll();
      if (pageId) resolveComicScroll(pageId, () => {
        if (!pendingRestoreRef.current) return;
        pendingRestoreRef.current = null;
        persistCurrentScroll();
        setRestoreTick(previous => previous + 1);
      });
    });
  }, [isFlipMode, persistCurrentScroll, resolveComicScroll]);

  const handleBackToTop = useCallback(() => {
    const resolve = navigateComic();
    markComicSessionInteracted();
    pendingRestoreRef.current = null;
    pendingZoomAnchorRef.current = null;
    if (isFlipMode) {
      resolve(pagesRef.current[0]?.id ?? null);
      setFlipPageIndex(0);
      setFlipOffset({ x: 0, y: 0 });
      return;
    }
    const scrollEl = scrollRef.current;
    if (!scrollEl) return;
    if (scrollPersistRafRef.current) {
      window.cancelAnimationFrame(scrollPersistRafRef.current);
      scrollPersistRafRef.current = 0;
    }
    if (backTopAnimationRafRef.current) {
      window.cancelAnimationFrame(backTopAnimationRafRef.current);
      backTopAnimationRafRef.current = 0;
    }
    if (pages.length > BACK_TO_TOP_DIRECT_PAGE_THRESHOLD) {
      scrollEl.scrollTop = 0;
      resolve(persistCurrentScroll() ?? null);
      return;
    }

    const startTop = Math.max(scrollEl.scrollTop, 0);
    if (startTop <= 1) {
      resolve(persistCurrentScroll() ?? null);
      return;
    }
    const duration = clamp(
      startTop / 10,
      BACK_TO_TOP_ANIMATION_MIN_MS,
      BACK_TO_TOP_ANIMATION_MAX_MS,
    );
    const startAt = performance.now();

    const step = (now: number) => {
      const progress = clamp((now - startAt) / duration, 0, 1);
      const eased = easeOutCubic(progress);
      scrollEl.scrollTop = Math.max(startTop * (1 - eased), 0);
      if (progress < 1) {
        backTopAnimationRafRef.current = window.requestAnimationFrame(step);
        return;
      }
      backTopAnimationRafRef.current = 0;
      scrollEl.scrollTop = 0;
      resolve(persistCurrentScroll() ?? null);
    };

    backTopAnimationRafRef.current = window.requestAnimationFrame(step);
  }, [navigateComic, isFlipMode, markComicSessionInteracted, pages.length, persistCurrentScroll]);

  const handleProgressJump = useCallback((progress: number) => {
    if (!active || !Number.isFinite(progress) || pages.length === 0) return;
    const resolve = navigateComic();
    markComicSessionInteracted();
    if (backTopAnimationRafRef.current) {
      window.cancelAnimationFrame(backTopAnimationRafRef.current);
      backTopAnimationRafRef.current = 0;
    }
    if (scrollPersistRafRef.current) {
      window.cancelAnimationFrame(scrollPersistRafRef.current);
      scrollPersistRafRef.current = 0;
    }
    pendingZoomAnchorRef.current = null;
    const ratio = clamp(progress, 0, 1);
    const rowCount = Math.ceil(pages.length / scrollColumnMode);
    const jumpPosition = isFlipMode
      ? { rowPosition: ratio * Math.max(rowCount - 1, 0), targetRow: Math.round(ratio * Math.max(rowCount - 1, 0)), rowOffsetRatio: 0 }
      : getComicScrollJumpPosition(ratio, rowCount);
    const { targetRow } = jumpPosition;
    const targetIndex = Math.min(targetRow * scrollColumnMode, pages.length - 1);
    lastFocusedPageIdRef.current = pages[targetIndex].id;
    setVisibleCount(previous => Math.max(previous, Math.min(targetIndex + INITIAL_VISIBLE_COUNT, pages.length)));
    setCurrentPageNumber(targetIndex + 1);
    if (isFlipMode) {
      pendingRestoreRef.current = null;
      resolve(pages[targetIndex].id);
      setFlipPageIndex(targetIndex);
      setFlipOffset({ x: 0, y: 0 });
    } else {
      setDockScrollProgress(ratio);
      // Reuse the existing anchor restore path, including late image layout.
      pendingRestoreRef.current = {
        onSettled: resolve,
        desiredScrollTop: 0,
        desiredScrollRatio: ratio,
        // The rail represents the physical scroll viewport, so let the
        // existing restore loop resolve the exact maxScrollable value after
        // all required pages have laid out.
        anchorPageId: null,
        anchorOffsetRatio: 0,
        attempts: 0,
        lastMaxScrollable: 0,
        stableTicks: 0,
      };
      setRestoreTick(previous => previous + 1);
    }
  }, [active, navigateComic, isFlipMode, markComicSessionInteracted, pages, scrollColumnMode]);

  useEffect(() => {
    if (active) return;
    if (!backTopAnimationRafRef.current) return;
    window.cancelAnimationFrame(backTopAnimationRafRef.current);
    backTopAnimationRafRef.current = 0;
  }, [active]);

  useEffect(() => {
    if (!active) return;
    if (isFlipMode) return;
    const scrollEl = scrollRef.current;
    const sentinelEl = sentinelRef.current;
    if (!scrollEl || !sentinelEl) return;
    if (visibleCount >= pages.length) return;

    const observer = new layoutWindow.IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (!entry?.isIntersecting) return;
        setVisibleCount((prev) => Math.min(prev + LOAD_MORE_STEP, pages.length));
      },
      {
        root: scrollEl,
        threshold: 0.01,
        rootMargin: '1200px 0px',
      },
    );

    observer.observe(sentinelEl);
    return () => observer.disconnect();
  }, [active, isFlipMode, layoutWindow, pages.length, visibleCount]);

  useEffect(() => {
    if (!folderNodeId || !libraryId || !Number.isFinite(libraryId)) return;
    const prefetchLimit = Math.min(visibleCount + PREFETCH_AHEAD, pages.length);
    if (prefetchLimit <= 0) return;

    const targets: { page: ComicPageItem; index: number }[] = [];
    for (let index = 0; index < prefetchLimit && targets.length < MAX_RESOLVE_PER_TICK; index += 1) {
      const page = pages[index];
      if (page?.status === 'idle') targets.push({ page, index });
    }

    if (targets.length === 0) return;

    const currentSession = sessionRef.current;
    setPages((prev) => {
      const next = prev.slice();
      for (const { index } of targets) {
        const page = next[index];
        if (page) next[index] = { ...page, status: 'loading' };
      }
      return next;
    });

    const resolveLinks = async () => {
      const targetNodeIds = targets.map(({ page }) => page.id);
      let linkMap = new Map<number, string>();
      try {
        linkMap = await batchGetFileLinks({
          libraryId,
          nodeIds: targetNodeIds,
          expiry: COMIC_LINK_EXPIRY_MINUTES,
        });
      } catch (error) {
        runtimeLogger.error('批量加载漫画页链接失败:', error);
      }

      if (sessionRef.current !== currentSession) {
        return;
      }

      const targetIndexMap = new Map<number, number>(
        targets.map(({ index, page }) => [page.id, index]),
      );

      setPages((prev) => prev.map((page, index) => {
        const targetIndex = targetIndexMap.get(page.id);
        if (targetIndex === undefined || targetIndex !== index) return page;
        const nextUrl = linkMap.get(page.id);
        if (nextUrl) {
          return { ...page, status: 'ready', url: nextUrl };
        }
        return { ...page, status: 'error', url: null };
      }));
    };

    void resolveLinks();
  }, [folderNodeId, libraryId, pages, visibleCount]);

  const scrollBasePageWidth = useMemo(() => {
    if (!scrollWidth) return 510;
    if (scrollColumnMode === 2) {
      const raw = (scrollWidth - 22 - DOUBLE_COLUMN_INNER_GAP) / 2;
      return clamp(raw, MIN_PAGE_WIDTH * 0.7, MAX_PAGE_WIDTH);
    }
    return clamp(scrollWidth - 22, MIN_PAGE_WIDTH, MAX_PAGE_WIDTH);
  }, [scrollColumnMode, scrollWidth]);

  const pageWidth = useMemo(
    () => Math.round(scrollBasePageWidth * effectiveScrollZoom),
    [effectiveScrollZoom, scrollBasePageWidth],
  );

  const gridWidth = useMemo(() => {
    if (scrollColumnMode === 2) {
      return Math.max(pageWidth * 2 + DOUBLE_COLUMN_INNER_GAP, 0);
    }
    return pageWidth;
  }, [pageWidth, scrollColumnMode]);

  useLayoutEffect(() => {
    if (!active) return;
    if (isFlipMode) return;
    const pending = pendingRestoreRef.current;
    const scrollEl = scrollRef.current;
    if (!pending || !scrollEl) return;

    const maxScrollable = Math.max(scrollEl.scrollHeight - scrollEl.clientHeight, 0);
    let targetTop: number | undefined;
    let awaitingImage = false;

    if (pending.anchorPageId) {
      const anchorEl = pageRefs.current.get(pending.anchorPageId);
      const image = anchorEl?.querySelector('img');
      const rect = image?.getBoundingClientRect() ?? anchorEl?.getBoundingClientRect();
      awaitingImage = !image?.complete || !image.naturalWidth || !rect || rect.bottom <= rect.top;
      if (rect && rect.bottom > rect.top) {
        const top = scrollEl.scrollTop + rect.top - scrollEl.getBoundingClientRect().top;
        targetTop = Math.max(0, top + pending.anchorOffsetRatio * (rect.bottom - rect.top) + (pending.anchorGapPx ?? 0));
      }
    }

    if (targetTop === undefined) {
      targetTop = pending.desiredScrollRatio > 0
        ? pending.desiredScrollRatio * maxScrollable
        : Math.max(pending.desiredScrollTop, 0);
    }

    targetTop = Math.min(targetTop, maxScrollable);
    if (Math.abs(scrollEl.scrollTop - targetTop) > 0.25) scrollEl.scrollTop = targetTop;

    const reachedDesiredPosition = Math.abs(scrollEl.scrollTop - targetTop) <= 1;
    const growthDelta = Math.abs(maxScrollable - pending.lastMaxScrollable);
    pending.lastMaxScrollable = maxScrollable;
    if (awaitingImage || growthDelta > 8) pending.stableTicks = 0;

    if ((reachedDesiredPosition && pending.stableTicks >= 4) || pending.attempts >= 60) {
      const anchorSnapshot = captureAnchorSnapshot(scrollEl);
      setDockScrollProgress(getComicScrollDockProgress(maxScrollable > 0 ? scrollEl.scrollTop / maxScrollable : 0));
      lastFocusedPageIdRef.current = anchorSnapshot.anchorPageId;
      setCurrentPageNumber(anchorSnapshot.currentPageNumber);
      pendingRestoreRef.current = null;
      pending.onSettled?.(anchorSnapshot.anchorPageId);
      // The final restore tick still observed a pending jump. A cached page
      // may have no further load or scroll event to start its reading dwell.
      setRestoreTick(previous => previous + 1);
      flushSessionSnapshot();
      return;
    }

    const timer = window.setTimeout(() => {
      // Cached image events can all fire within one frame. Count only elapsed
      // measurement intervals so a late width or zoom update can reposition us.
      if (!awaitingImage) pending.stableTicks += 1;
      pending.attempts += 1;
      setRestoreTick(prev => prev + 1);
    }, 80);
    return () => window.clearTimeout(timer);
  }, [active, captureAnchorSnapshot, flushSessionSnapshot, isFlipMode, pageWidth, pages.length, renderedPages.length, restoreTick, scrollColumnMode]);

  useEffect(() => {
    if (!active) return;
    if (isFlipMode) return;
    const scrollEl = scrollRef.current;
    if (scrollEl && scrollEl.clientWidth > 0) {
      setScrollWidth(scrollEl.clientWidth);
    }
    if (pendingRestoreRef.current) {
      setRestoreTick(prev => prev + 1);
    }
  }, [active, isFlipMode, pages.length]);

  const applyScrollZoom = useCallback((next: number, point?: { clientX: number; clientY: number }) => {
    const scrollEl = scrollRef.current;
    if (!scrollEl || next === scrollZoomScaleRef.current) return;
    pendingRestoreRef.current = null;
    if (backTopAnimationRafRef.current) {
      window.cancelAnimationFrame(backTopAnimationRafRef.current);
      backTopAnimationRafRef.current = 0;
    }
    pendingZoomAnchorRef.current = captureComicZoomAnchor(
      scrollEl, renderedPages, pageRefs.current, scrollColumnMode, point,
    );
    scrollZoomScaleRef.current = next;
    setScrollZoomScale(next);
  }, [renderedPages, scrollColumnMode]);

  const resetScrollZoom = useCallback(() => applyScrollZoom(1), [applyScrollZoom]);

  const buildViewerMenuItems = useCallback((page: ComicPageItem | undefined): ViewerMenuItem[] => {
    const primary: ViewerMenuAction[] = [{
      key: 'reset-view', label: t('viewer.image.reset'), actionIcon: 'reset-view',
      onClick: isFlipMode ? resetFlipZoomToFit : resetScrollZoom,
    }];
    if (isFlipMode && scrollColumnMode === 1) {
      primary.push({
        key: 'rotate-ccw-90', label: t('viewer.image.rotateLeft'), actionIcon: 'rotate-left',
        onClick: rotateFlipCounterclockwise,
      });
    }
    primary.push({ key: 'viewer-settings', label: t('viewer.comic.settings'), actionIcon: 'settings', onClick: openViewerSettings });
    if (!page || libraryId == null) return primary;
    const name = buildFileFullName(page.name, page.ext);
    return buildViewerNodeMenu(t, {
      primary,
      locate: { key: 'locate-in-tree', onClick: () => locateNodeInDirectoryTree({ libraryId, nodeId: page.id }) },
      download: () => download({ id: page.id, type: 'file', name }),
      labels: fileLabelMenuItems(libraryId, page.id, name),
    });
  }, [download, fileLabelMenuItems, isFlipMode, libraryId, openViewerSettings, resetFlipZoomToFit, resetScrollZoom, rotateFlipCounterclockwise, scrollColumnMode, t]);

  const turnFlipPage = useCallback((direction: -1 | 1) => {
    const current = normalizeFlipIndexForPageMode(flipPageIndexRef.current);
    const next = current + direction * scrollColumnMode;
    const destination = pagesRef.current[next];
    if (!destination) return;
    navigateComic(destination.id);
    flipPageIndexRef.current = next;
    setFlipPageIndex(next);
    setFlipOffset({ x: 0, y: 0 });
  }, [navigateComic, normalizeFlipIndexForPageMode, scrollColumnMode]);
  const goToPrevFlipPage = useCallback(() => turnFlipPage(-1), [turnFlipPage]);
  const goToNextFlipPage = useCallback(() => turnFlipPage(1), [turnFlipPage]);

  useEffect(() => {
    if (!active || listLoading || viewerSettingsVisible) return;
    const viewport = isFlipMode ? flipStageRef.current : scrollRef.current;
    if (!viewport) return;
    // Chromium sends a stream of wheel events for one swipe, including its momentum.
    const onWheel = (event: WheelEvent) => {
      if (event.defaultPrevented) return;
      const { deltaX, deltaY, zooming } = getImageWheelInput(event, viewport);
      if (zooming) {
        event.preventDefault();
        event.stopPropagation();
        markComicSessionInteracted();
        if (isFlipMode) {
          applyFlipZoom(getPinchZoom(flipZoomScaleRef.current, deltaY, FLIP_ZOOM_MIN, FLIP_ZOOM_MAX), event);
        } else {
          applyScrollZoom(getPinchZoom(scrollZoomScaleRef.current, deltaY, scrollZoomBounds.min, scrollZoomBounds.max), event);
        }
        return;
      }
      if (!isFlipMode) return;
      const zoom = flipZoomScaleRef.current;
      if (zoom > 1.0001 || flipRotateStepsRef.current % 2 !== 0) {
        event.preventDefault();
        event.stopPropagation();
        const limits = comicFlipPanLimits(viewport, zoom, flipRotateStepsRef.current);
        setFlipOffset(offset => ({
          x: clamp(offset.x - deltaX, Math.min(limits.x.min, offset.x), Math.max(limits.x.max, offset.x)),
          y: clamp(offset.y - deltaY, Math.min(limits.y.min, offset.y), Math.max(limits.y.max, offset.y)),
        }));
        return;
      }
      const swipe = swipeRef.current;
      if (event.timeStamp - swipe.time > 180) {
        swipe.distance = 0;
        swipe.turned = false;
      }
      swipe.time = event.timeStamp;
      if (Math.abs(deltaX) < Math.max(Math.abs(deltaY) * 1.5, 1)) return;
      event.preventDefault();
      event.stopPropagation();
      swipe.distance += deltaX;
      if (swipe.turned || Math.abs(swipe.distance) < 64) return;
      swipe.turned = true;
      markComicSessionInteracted();
      if (swipe.distance > 0) goToNextFlipPage();
      else goToPrevFlipPage();
    };
    viewport.addEventListener('wheel', onWheel, { passive: false });
    return () => viewport.removeEventListener('wheel', onWheel);
  }, [active, applyFlipZoom, applyScrollZoom, goToNextFlipPage, goToPrevFlipPage, isFlipMode, listLoading,
    markComicSessionInteracted, scrollZoomBounds, viewerSettingsVisible]);

  const toggleScrollColumnMode = useCallback(() => {
    if (pages.length === 0) return;
    setScrollColumnMode(prev => {
      const nextMode: ScrollColumnMode = prev === 1 ? 2 : 1;
      if (isFlipMode) {
        setFlipPageIndex(current => {
          const safe = clamp(current, 0, pages.length - 1);
          if (nextMode === 2) {
            return Math.max(Math.floor(safe / 2) * 2, 0);
          }
          return safe;
        });
      }
      return nextMode;
    });
    if (isFlipMode) {
      setFlipOffset({ x: 0, y: 0 });
      setFlipPanMode(false);
      setFlipDragging(false);
      if (!flipZoomCustomized) setFlipZoomScale(1);
    }
  }, [flipZoomCustomized, isFlipMode, pages.length]);

  const toggleLayoutMode = useCallback(() => {
    if (pages.length === 0) return;
    if (layoutMode === 'flip') {
      setLayoutMode('scroll');
      const restoreIndex = clamp(Math.max(flipPageIndex, 0), 0, pages.length - 1);
      const restorePage = pages[restoreIndex];
      if (restorePage) {
        lastFocusedPageIdRef.current = restorePage.id;
        const nextVisibleCount = clamp(Math.max(visibleCount, restoreIndex + 1), 1, pages.length);
        setVisibleCount(nextVisibleCount);
        pendingRestoreRef.current = {
          desiredScrollTop: 0,
          desiredScrollRatio: 0,
          anchorPageId: restorePage.id,
          anchorOffsetRatio: 0,
          attempts: 0,
          lastMaxScrollable: 0,
          stableTicks: 0,
        };
        setRestoreTick(prev => prev + 1);
      }
      return;
    }

    const scrollEl = scrollRef.current;
    const pageNumberBasedIndex = clamp(Math.max(currentPageNumber - 1, 0), 0, pages.length - 1);
    let safeTargetIndex = pageNumberBasedIndex;
    if (lastFocusedPageIdRef.current) {
      const focusedIndex = pages.findIndex(page => page.id === lastFocusedPageIdRef.current);
      if (focusedIndex >= 0) {
        safeTargetIndex = focusedIndex;
      }
    } else if (scrollEl) {
      const snapshot = captureAnchorSnapshot(scrollEl);
      const targetIndex = snapshot.currentPageNumber > 0
        ? snapshot.currentPageNumber - 1
        : 0;
      safeTargetIndex = clamp(targetIndex, 0, pages.length - 1);
    }

    const focusedPage = pages[safeTargetIndex];
    if (focusedPage) {
      lastFocusedPageIdRef.current = focusedPage.id;
    }
    setFlipPageIndex(normalizeFlipIndexForPageMode(safeTargetIndex));
    setVisibleCount(prev => Math.max(prev, safeTargetIndex + 1));
    setLayoutMode('flip');
    if (!flipZoomCustomized) {
      setFlipZoomScale(1);
    }
    setFlipOffset({ x: 0, y: 0 });
  }, [
    captureAnchorSnapshot,
    currentPageNumber,
    flipZoomCustomized,
    layoutMode,
    normalizeFlipIndexForPageMode,
    pages,
    flipPageIndex,
    visibleCount,
  ]);

  const handleFlipMouseDown = useCallback((event: React.MouseEvent<HTMLDivElement>) => {
    if (event.button === 0 || event.button === 1) {
      event.preventDefault();
      event.currentTarget.focus({ preventScroll: true });
      flipDragStartRef.current = { x: event.clientX, y: event.clientY };
      flipDragMovedRef.current = false;
      if (event.button !== 0 || !flipPanMode || scrollColumnMode !== 1) return;
      setFlipDragging(true);
      setFlipDragAnchor({
        x: event.clientX - flipOffset.x,
        y: event.clientY - flipOffset.y,
      });
    }
  }, [flipOffset.x, flipOffset.y, flipPanMode, scrollColumnMode]);

  const handleFlipMouseMove = useCallback((event: React.MouseEvent<HTMLDivElement>) => {
    if (!(event.buttons & 1)) return;
    const movedX = Math.abs(event.clientX - flipDragStartRef.current.x);
    const movedY = Math.abs(event.clientY - flipDragStartRef.current.y);
    if (movedX > 3 || movedY > 3) {
      flipDragMovedRef.current = true;
    }
    if (!flipDragging || !flipPanMode || scrollColumnMode !== 1) return;
    setFlipOffset({
      x: event.clientX - flipDragAnchor.x,
      y: event.clientY - flipDragAnchor.y,
    });
  }, [flipDragAnchor.x, flipDragAnchor.y, flipDragging, flipPanMode, scrollColumnMode]);

  const handleFlipMouseUp = useCallback(() => {
    const moved = flipDragMovedRef.current;
    flipDragMovedRef.current = false;
    if (moved) {
      suppressNextFlipClickRef.current = true;
      window.setTimeout(() => {
        suppressNextFlipClickRef.current = false;
      }, 0);
    }
    setFlipDragging(false);
  }, []);

  const handleViewerContextMenu = useCallback((event: React.MouseEvent<HTMLDivElement>) => {
    const page = keyboardTargetElement(event.target)?.closest<HTMLElement>('[data-comic-page-node-id]');
    const nodeId = Number(page?.dataset.comicPageNodeId);
    const hitsPage = Number.isSafeInteger(nodeId) && nodeId > 0
      && (!isFlipMode || page?.tagName !== 'IMG'
        || isPointerOverFittedPage(page as HTMLImageElement, event.clientX, event.clientY, flipRotateSteps));
    openMenu(event, buildViewerMenuItems(hitsPage ? pages.find(item => item.id === nodeId) : undefined));
  }, [buildViewerMenuItems, flipRotateSteps, isFlipMode, openMenu, pages]);

  const handleFlipStageClick = useCallback((event: React.MouseEvent<HTMLDivElement>) => {
    if (!isFlipMode) return;
    if (suppressNextFlipClickRef.current) {
      suppressNextFlipClickRef.current = false;
      return;
    }
    if (flipPanMode || flipDragging) return;
    if (event.button !== 0 || event.detail === 0) return;

    const rect = event.currentTarget.getBoundingClientRect();
    if (rect.width <= 0) return;
    const relativeX = event.clientX - rect.left;
    const zoneWidth = rect.width / 2;

    if (relativeX < zoneWidth) {
      goToPrevFlipPage();
      return;
    }
    goToNextFlipPage();
  }, [flipDragging, flipPanMode, goToNextFlipPage, goToPrevFlipPage, isFlipMode]);

  useEffect(() => {
    if (!active || !inputFocused || !inputWindow || !isFlipMode) {
      setFlipPanMode(false);
      setFlipDragging(false);
      return;
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (keyboardTargetElement(event.target)?.closest('input, textarea, select, button, [contenteditable="true"]')) return;
      if (event.code === 'Space' && !event.repeat) {
        event.preventDefault();
        if (scrollColumnMode !== 1) return;
        markComicSessionInteracted();
        setFlipPanMode(true);
      }
      if (event.code === 'ArrowLeft') {
        event.preventDefault();
        markComicSessionInteracted();
        goToPrevFlipPage();
      }
      if (event.code === 'ArrowRight') {
        event.preventDefault();
        markComicSessionInteracted();
        goToNextFlipPage();
      }
    };

    const handleKeyUp = (event: KeyboardEvent) => {
      if (event.code === 'Space') {
        setFlipPanMode(false);
        setFlipDragging(false);
      }
    };

    const cancelPan = () => {
      setFlipPanMode(false);
      setFlipDragging(false);
    };

    inputWindow.addEventListener('keydown', handleKeyDown);
    inputWindow.addEventListener('keyup', handleKeyUp);
    inputWindow.addEventListener('blur', cancelPan);
    return () => {
      inputWindow.removeEventListener('keydown', handleKeyDown);
      inputWindow.removeEventListener('keyup', handleKeyUp);
      inputWindow.removeEventListener('blur', cancelPan);
    };
  }, [active, inputFocused, inputWindow, goToNextFlipPage, goToPrevFlipPage, isFlipMode, markComicSessionInteracted, scrollColumnMode]);

  const applyViewerZoomShortcut = useCallback((action: ViewerZoomShortcutAction) => {
    if (!active) return;
    markComicSessionInteracted();
    if (action === 'reset') {
      if (isFlipMode) resetFlipZoomToFit();
      else resetScrollZoom();
      return;
    }
    const ratio = 1 + (action === 'zoom-in' ? KEYBOARD_ZOOM_STEP : -KEYBOARD_ZOOM_STEP);
    if (isFlipMode) {
      applyFlipZoom(clamp(flipZoomScaleRef.current * ratio, FLIP_ZOOM_MIN, FLIP_ZOOM_MAX));
    } else {
      applyScrollZoom(clamp(scrollZoomScaleRef.current * ratio, scrollZoomBounds.min, scrollZoomBounds.max));
    }
  }, [active, applyFlipZoom, applyScrollZoom, isFlipMode, markComicSessionInteracted, resetFlipZoomToFit, resetScrollZoom, scrollZoomBounds]);

  useViewerZoomShortcuts(active, applyViewerZoomShortcut, true);

  const flipPrimaryIndex = useMemo(
    () => normalizeFlipIndexForPageMode(clamp(flipPageIndex, 0, Math.max(pages.length - 1, 0))),
    [flipPageIndex, normalizeFlipIndexForPageMode, pages.length],
  );
  const flipDisplayPages = useMemo(() => {
    if (pages.length === 0) return [] as Array<ComicPageItem | null>;
    const primary = pages[flipPrimaryIndex] ?? null;
    if (scrollColumnMode === 2) {
      const secondary = pages[flipPrimaryIndex + 1] ?? null;
      return [primary, secondary];
    }
    return [primary];
  }, [flipPrimaryIndex, pages, scrollColumnMode]);

  useEffect(() => {
    if (!isFlipMode || pages.length === 0) {
      flipWarmImageCacheRef.current.clear();
      return;
    }

    const start = Math.max(flipPrimaryIndex - FLIP_DECODE_WINDOW_BEHIND, 0);
    const end = Math.min(flipPrimaryIndex + FLIP_DECODE_WINDOW_AHEAD, pages.length - 1);
    const keepIds = new Set<number>();

    for (let i = start; i <= end; i += 1) {
      const page = pages[i];
      if (!page || page.status !== 'ready' || !page.url) {
        continue;
      }
      keepIds.add(page.id);
      if (flipWarmImageCacheRef.current.has(page.id)) {
        continue;
      }
      const image = new Image();
      image.decoding = 'async';
      image.src = page.url;
      flipWarmImageCacheRef.current.set(page.id, image);
    }

    Array.from(flipWarmImageCacheRef.current.keys()).forEach((id) => {
      if (!keepIds.has(id)) {
        flipWarmImageCacheRef.current.delete(id);
      }
    });
  }, [flipPrimaryIndex, isFlipMode, pages]);

  useEffect(() => {
    if (!isFlipMode) return;
    if (pages.length === 0) return;
    if (!active) return;
    persistCurrentScroll();
  }, [active, flipPageIndex, isFlipMode, pages.length, persistCurrentScroll]);

  useEffect(() => {
    if (!isFlipMode) return;
    if (skipNextFlipTransformResetRef.current) {
      skipNextFlipTransformResetRef.current = false;
      return;
    }
    setFlipOffset({ x: 0, y: 0 });
    setFlipRotateSteps(0);
  }, [flipPageIndex, isFlipMode]);

  useEffect(() => {
    if (!isFlipMode) return;
    if (scrollColumnMode === 2 && flipRotateSteps !== 0) {
      setFlipRotateSteps(0);
    }
  }, [flipRotateSteps, isFlipMode, scrollColumnMode]);

  const menuPage = isFlipMode ? flipPrimaryIndex : currentPageNumber;
  useLayoutEffect(() => {
    closeMenu();
  }, [accountScope, closeMenu, isFlipMode, menuPage, scrollColumnMode]);

  useEffect(() => {
    if (!isFlipMode) return;
    if (pages.length === 0) {
      setCurrentPageNumber(0);
      return;
    }
    if (flipPrimaryIndex > pages.length - 1) {
      setFlipPageIndex(pages.length - 1);
      return;
    }
    if (scrollColumnMode === 2 && flipPageIndex !== flipPrimaryIndex) {
      setFlipPageIndex(flipPrimaryIndex);
      return;
    }
    lastFocusedPageIdRef.current = pages[flipPrimaryIndex]?.id ?? null;
    setCurrentPageNumber(clamp(flipPrimaryIndex + 1, 1, pages.length));
  }, [flipPageIndex, flipPrimaryIndex, isFlipMode, pages, scrollColumnMode]);

  useLayoutEffect(() => {
    const anchor = pendingZoomAnchorRef.current;
    pendingZoomAnchorRef.current = null;
    if (anchor && !isFlipMode && scrollRef.current) {
      restoreComicZoomAnchor(scrollRef.current, anchor);
    }
  }, [effectiveScrollZoom, isFlipMode]);

  if (listLoading) {
    return (
      <ComicViewerWrapper aria-busy="true">
        <FloatingViewerDock label="漫画" title={displayTitle} icon="book" placement="right" hideIdentity><ViewerOptionsButton /></FloatingViewerDock>
      </ComicViewerWrapper>
    );
  }

  if (listError) {
    return (
      <ComicViewerWrapper>
        <div className="state-error">{listError}</div>
        <FloatingViewerDock label="漫画" title={displayTitle} icon="book" placement="right" hideIdentity><ViewerOptionsButton /></FloatingViewerDock>
      </ComicViewerWrapper>
    );
  }

  if (pages.length === 0) {
    return (
      <ComicViewerWrapper>
        <div className="state-empty">该目录下没有可预览的图片</div>
        <FloatingViewerDock label="漫画" title={displayTitle} icon="book" placement="right" hideIdentity><ViewerOptionsButton /></FloatingViewerDock>
      </ComicViewerWrapper>
    );
  }

  const pageGap = scrollRowGap;
  const canResetView = isFlipMode
    ? isImageViewTransformed(effectiveFlipZoom, flipOffset, flipRotateSteps)
    : Math.abs(effectiveScrollZoom - 1) > 0.0001;

  return (
    <ComicViewerWrapper data-scroll-under-tabs="viewer">
      {isFlipMode ? (
        <div
          className={`flip-stage ${flipPanMode && scrollColumnMode === 1 ? 'can-pan space-pan' : ''} ${flipDragging && scrollColumnMode === 1 ? 'is-panning' : ''}`}
          ref={setFlipViewport}
          tabIndex={0}
          role="group"
          aria-label="漫画阅读区域"
          onClick={handleFlipStageClick}
          onContextMenu={handleViewerContextMenu}
          onMouseDown={handleFlipMouseDown}
          onMouseMove={handleFlipMouseMove}
          onMouseUp={handleFlipMouseUp}
          onMouseLeave={handleFlipMouseUp}
        >
          <div
            className={`flip-canvas ${scrollColumnMode === 2 ? 'double' : 'single'}`}
            style={{ transform: `translate(${flipOffset.x}px, ${flipOffset.y}px) scale(${effectiveFlipZoom})` }}
          >
            {flipDisplayPages.map((page, index) => (
              <div className="flip-page-panel" data-file-label-node-id={page?.id} key={`flip-page-${index}`}>
                {page?.status === 'ready' && page.url ? (
                  <ComicFlipImage
                    key={page.id}
                    onPaint={() => { if (page.id === readerTarget?.itemId) setPaintRevision(prev => prev + 1); }}
                    nodeId={page.id}
                    src={page.url}
                    name={page.name}
                    zoom={effectiveFlipZoom}
                    quarterTurns={flipRotateSteps}
                    labels={badgesByNode.get(page.id)}
                  />
                ) : page ? (
                  <div className="flip-image-skeleton" aria-busy={page.status !== 'error'} data-comic-page-node-id={page.id}>
                    {page.status === 'error' ? '加载失败' : null}
                    <FileLabelDots className="page-corner-labels" tags={badgesByNode.get(page.id)} />
                  </div>
                ) : (
                  <div className="flip-image-empty" />
                )}
              </div>
            ))}
          </div>
        </div>
      ) : (
        <div className="pages-scroll" data-workspace-scroll ref={setScrollViewport} onScroll={handleScroll}
          onContextMenu={handleViewerContextMenu}>
          <div
            className={`pages-grid column-${scrollColumnMode}`}
            style={{
              width: `${gridWidth}px`,
              gridTemplateColumns: `repeat(${scrollColumnMode}, minmax(0, ${pageWidth}px))`,
              columnGap: `${scrollColumnMode === 2 ? DOUBLE_COLUMN_INNER_GAP : 0}px`,
              rowGap: `${pageGap}px`,
            }}
          >
            {renderedPages.map((page) => (
              <article
                className="page-shell"
                data-file-label-node-id={page.id}
                data-comic-page-node-id={page.id}
                style={{ width: `${pageWidth}px` }}
                key={page.id}
                onPointerEnter={() => prefetchFileLabels(page.id)}
                ref={(el) => {
                  if (el) {
                    pageRefs.current.set(page.id, el);
                  } else {
                    pageRefs.current.delete(page.id);
                  }
                }}
              >
                {page.status === 'ready' && page.url ? (
                  <img
                    className="page-image"
                    src={page.url}
                    alt={page.name}
                    loading="eager"
                    decoding="sync"
                    draggable={false}
                    onLoad={() => {
                      if (page.id === readerTarget?.itemId) setPaintRevision(prev => prev + 1);
                      if (pendingRestoreRef.current) {
                        setRestoreTick(prev => prev + 1);
                      } else if (page.id === pages.at(-1)?.id) {
                        persistCurrentScroll();
                      }
                    }}
                  />
                ) : (
                  <div className="page-skeleton" aria-busy={page.status !== 'error'}>
                    {page.status === 'error' ? '加载失败' : null}
                  </div>
                )}
                <FileLabelDots className="page-corner-labels" tags={badgesByNode.get(page.id)} />
              </article>
            ))}
            <div ref={sentinelRef} className="load-more-sentinel" />
          </div>
          <div className="load-state">
            {visibleCount < pages.length ? '继续下滑加载更多页...' : '已加载全部页面'}
          </div>
        </div>
      )}
      <ViewerContextMenu fallback={viewerMenu} onClose={closeMenu} className="directory-context-menu" />
      <Modal
        visible={viewerSettingsVisible}
        title={t('viewer.comic.settingsTitle')}
        footer={null}
        onCancel={() => setViewerSettingsVisible(false)}
        centered
        width={510}
      >
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: 19,
            padding: '13px 13px 8px',
          }}
        >
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'stretch',
              gap: 8,
              padding: '13px 16px',
              borderRadius: 6,
              border: '1px solid var(--semi-color-border)',
              background: 'var(--semi-color-fill-0)',
            }}
          >
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 5,
              }}
            >
              <span style={{ fontSize: 11, color: 'var(--semi-color-text-0)' }}>{t('viewer.comic.pageSpacing')}</span>
            </div>
            <Slider
              min={0}
              max={MAX_SCROLL_PAGE_GAP_PX}
              step={1}
              value={scrollPageGapPx}
              aria-label={t('viewer.comic.pageSpacing')}
              aria-valuetext={t('viewer.comic.pageSpacingValue', { count: scrollPageGapPx })}
              onChange={(value) => {
                const next = Array.isArray(value) ? value[0] : value;
                if (typeof next !== 'number' || !Number.isFinite(next)) return;
                setScrollPageGapPx(Math.round(Math.min(Math.max(next, 0), MAX_SCROLL_PAGE_GAP_PX)));
              }}
            />
          </div>
          <div
            style={{
              minHeight: 134,
            }}
          />
        </div>
      </Modal>
      <ComicReaderDock
        key={`${libraryId}:${folderNodeId}:${reloadToken}`}
        active={active && !viewerSettingsVisible}
        title={displayTitle}
        bookmark={readerTarget && page?.status === 'ready' && (
          <ActivityMarkButton target={readerTarget} anchor={() => visiblePage()} />
        )}
        page={currentPageNumber}
        total={pages.length}
        progress={isFlipMode ? Math.floor(flipPrimaryIndex / scrollColumnMode) / Math.max(Math.ceil(pages.length / scrollColumnMode) - 1, 1) : dockScrollProgress}
        animateProgress={isFlipMode}
        layoutMode={layoutMode}
        columns={scrollColumnMode}
        onProgressChange={handleProgressJump}
        onBackToTop={handleBackToTop}
        onResetView={canResetView ? () => applyViewerZoomShortcut('reset') : undefined}
        onLayoutChange={() => { markComicSessionInteracted(); toggleLayoutMode(); }}
        onColumnsChange={() => { markComicSessionInteracted(); toggleScrollColumnMode(); }}
      />
    </ComicViewerWrapper>
  );
};

export default ComicViewer;

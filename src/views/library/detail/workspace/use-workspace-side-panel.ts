import * as React from 'react';
import { beginDocumentDragSession } from '@/components/ui/document-drag-session';
import { AGENT_WORKSPACE_MIN_WIDTH } from '@/features/agent/agent-session-directory-layout';
import type { WorkspaceDisplayMode } from '@/features/library-workspace/workspace-state';
import { getMaxSidePanelWidth, loadSidePanelWidth, MIN_SIDE_PANEL_WIDTH, saveSidePanelWidth } from '../layout-constants';

function visualWidth(width: number, limit: number) {
  return Math.min(limit, Math.max(0, Math.floor(width)));
}

export function useWorkspaceSidePanel(libraryId: number, sidePanelRef: React.RefObject<HTMLDivElement>) {
  const [sidePanelWidth, setSidePanelWidth] = React.useState<number>(() => loadSidePanelWidth(libraryId));
  const [sidePanelCollapsed, setSidePanelCollapsed] = React.useState(false);
  const [sidePanelMotionSyncSignal, setSidePanelMotionSyncSignal] = React.useState(0);
  const [detailWrapperWidth, setDetailWrapperWidth] = React.useState(0);
  const [sidePanelResizing, setSidePanelResizing] = React.useState(false);
  const [sidePanelVisualWidth, setSidePanelVisualWidthState] = React.useState(() => loadSidePanelWidth(libraryId));
  const [videoWideModeActive, setVideoWideModeActive] = React.useState(false);
  const latestPanelWidthRef = React.useRef<number>(sidePanelWidth);
  const sidePanelCollapsedRef = React.useRef<boolean>(sidePanelCollapsed);
  const maxSidePanelWidthRef = React.useRef(Number.POSITIVE_INFINITY);
  const videoWideModeRestoreRef = React.useRef<{
    sidePanelCollapsed: boolean;
    sidePanelWidth: number;
  } | null>(null);
  const detailWrapperRef = React.useRef<HTMLDivElement>(null);
  const resizeMoveHandlerRef = React.useRef<((event: MouseEvent) => void) | null>(null);
  const resizeUpHandlerRef = React.useRef<(() => void) | null>(null);
  const sidePanelResizePreviewFrameRef = React.useRef<number | null>(null);
  const pendingSidePanelVisualWidthRef = React.useRef(sidePanelVisualWidth);
  const sidePanelDocumentDragReleaseRef = React.useRef<(() => void) | null>(null);

  const cancelPreviewFrame = React.useCallback(() => {
    if (sidePanelResizePreviewFrameRef.current !== null) {
      cancelAnimationFrame(sidePanelResizePreviewFrameRef.current);
      sidePanelResizePreviewFrameRef.current = null;
    }
  }, []);

  const cleanupResizeListeners = React.useCallback(() => {
    if (resizeMoveHandlerRef.current) {
      document.removeEventListener('mousemove', resizeMoveHandlerRef.current);
      resizeMoveHandlerRef.current = null;
    }
    if (resizeUpHandlerRef.current) {
      document.removeEventListener('mouseup', resizeUpHandlerRef.current);
      resizeUpHandlerRef.current = null;
    }
    cancelPreviewFrame();
    sidePanelDocumentDragReleaseRef.current?.();
    sidePanelDocumentDragReleaseRef.current = null;
  }, [cancelPreviewFrame]);

  const applySidePanelVisualWidthPreview = React.useCallback((nextWidth: number) => {
    detailWrapperRef.current?.style.setProperty('--side-panel-visual-width', `${nextWidth}px`);
  }, []);

  const flushSidePanelVisualWidthPreview = React.useCallback(() => {
    cancelPreviewFrame();
    applySidePanelVisualWidthPreview(pendingSidePanelVisualWidthRef.current);
  }, [applySidePanelVisualWidthPreview, cancelPreviewFrame]);

  const previewSidePanelVisualWidth = React.useCallback((nextWidth: number) => {
    pendingSidePanelVisualWidthRef.current = visualWidth(nextWidth, maxSidePanelWidthRef.current);
    if (sidePanelResizePreviewFrameRef.current === null) {
      sidePanelResizePreviewFrameRef.current = requestAnimationFrame(() => {
        sidePanelResizePreviewFrameRef.current = null;
        applySidePanelVisualWidthPreview(pendingSidePanelVisualWidthRef.current);
      });
    }
  }, [applySidePanelVisualWidthPreview]);

  const setSidePanelVisualWidth = React.useCallback((nextWidth: number) => {
    const normalizedWidth = visualWidth(nextWidth, maxSidePanelWidthRef.current);
    pendingSidePanelVisualWidthRef.current = normalizedWidth;
    // Start transitions with the React commit, after rendering the new layout.
    // Imperative writes here let that render consume the animation's first frames.
    setSidePanelVisualWidthState(normalizedWidth);
  }, []);

  // Attach at the page's layout effect, after motion and browser focus have synchronized.
  const observeSidePanelWidth = React.useCallback((workspaceDisplayMode: WorkspaceDisplayMode) => {
    const wrapper = detailWrapperRef.current;
    if (!wrapper) return;
    const updateLimit = () => {
      const width = wrapper.getBoundingClientRect().width;
      if (width <= 0) return;
      setDetailWrapperWidth(width);
      maxSidePanelWidthRef.current = getMaxSidePanelWidth(
        width,
        window.innerWidth,
        workspaceDisplayMode === 'search-home' ? AGENT_WORKSPACE_MIN_WIDTH : 0,
      );
      wrapper.style.setProperty('--side-panel-max-width', `${maxSidePanelWidthRef.current}px`);
      // Constrain the display without overwriting the saved expanded width.
      setSidePanelVisualWidth(sidePanelCollapsedRef.current ? 0 : latestPanelWidthRef.current);
    };
    updateLimit();
    const observer = new ResizeObserver(updateLimit);
    observer.observe(wrapper);
    return () => observer.disconnect();
  }, [setSidePanelVisualWidth]);

  const toggleSidePanelCollapsed = React.useCallback(() => {
    cleanupResizeListeners();
    setSidePanelResizing(false);
    const nextCollapsed = !sidePanelCollapsedRef.current;
    sidePanelCollapsedRef.current = nextCollapsed;
    setSidePanelCollapsed(nextCollapsed);
    setSidePanelMotionSyncSignal(current => current + 1);
    if (nextCollapsed) {
      setSidePanelVisualWidth(0);
      return;
    }
    const restoredWidth = Math.max(MIN_SIDE_PANEL_WIDTH, latestPanelWidthRef.current || sidePanelWidth);
    setSidePanelWidth(restoredWidth);
    latestPanelWidthRef.current = restoredWidth;
    setSidePanelVisualWidth(restoredWidth);
  }, [cleanupResizeListeners, setSidePanelVisualWidth, sidePanelWidth]);

  const revealSidePanel = React.useCallback(() => {
    if (sidePanelCollapsedRef.current && !videoWideModeRestoreRef.current) {
      toggleSidePanelCollapsed();
    }
  }, [toggleSidePanelCollapsed]);

  const setVideoWideMode = React.useCallback((enabled: boolean) => {
    cleanupResizeListeners();
    setSidePanelResizing(false);

    if (enabled) {
      if (videoWideModeRestoreRef.current) {
        return;
      }
      setVideoWideModeActive(true);
      videoWideModeRestoreRef.current = {
        sidePanelCollapsed: sidePanelCollapsedRef.current,
        sidePanelWidth: latestPanelWidthRef.current || MIN_SIDE_PANEL_WIDTH,
      };
      if (!sidePanelCollapsedRef.current) {
        sidePanelCollapsedRef.current = true;
        setSidePanelCollapsed(true);
        setSidePanelMotionSyncSignal((current) => current + 1);
        setSidePanelVisualWidth(0);
      }
      return;
    }

    const restore = videoWideModeRestoreRef.current;
    if (!restore) {
      setVideoWideModeActive(false);
      return;
    }
    videoWideModeRestoreRef.current = null;
    setVideoWideModeActive(false);
    setSidePanelMotionSyncSignal((current) => current + 1);
    if (restore.sidePanelCollapsed) {
      sidePanelCollapsedRef.current = true;
      setSidePanelCollapsed(true);
      setSidePanelVisualWidth(0);
      return;
    }
    const restoredWidth = Math.max(
      MIN_SIDE_PANEL_WIDTH,
      restore.sidePanelWidth || latestPanelWidthRef.current || MIN_SIDE_PANEL_WIDTH,
    );
    sidePanelCollapsedRef.current = false;
    setSidePanelCollapsed(false);
    setSidePanelWidth(restoredWidth);
    latestPanelWidthRef.current = restoredWidth;
    setSidePanelVisualWidth(restoredWidth);
  }, [cleanupResizeListeners, setSidePanelVisualWidth]);

  const syncSidePanelCollapsed = React.useCallback(() => {
    sidePanelCollapsedRef.current = sidePanelCollapsed;
  }, [sidePanelCollapsed]);

  const restoreSidePanelWidth = React.useCallback(() => {
    const restored = loadSidePanelWidth(libraryId);
    latestPanelWidthRef.current = restored;
    setSidePanelWidth(restored);
    if (!sidePanelCollapsedRef.current) {
      setSidePanelVisualWidth(restored);
    }
  }, [libraryId, setSidePanelVisualWidth]);

  const handleResizeMouseDown = React.useCallback((e: React.MouseEvent) => {
    e.preventDefault();
    cleanupResizeListeners();
    setSidePanelResizing(true);
    setSidePanelCollapsed(false);
    sidePanelCollapsedRef.current = false;
    const startX = e.clientX;
    const startWidth = sidePanelRef.current?.getBoundingClientRect().width || sidePanelWidth;
    pendingSidePanelVisualWidthRef.current = startWidth;

    const onMouseMove = (ev: MouseEvent) => {
      if (!sidePanelRef.current) return;
      const maxWidth = maxSidePanelWidthRef.current;
      const newWidth = Math.min(Math.max(startWidth + ev.clientX - startX, MIN_SIDE_PANEL_WIDTH), maxWidth);
      previewSidePanelVisualWidth(newWidth);
      if (newWidth > 0) latestPanelWidthRef.current = newWidth;
    };

    const onMouseUp = () => {
      const finalWidth = Math.min(maxSidePanelWidthRef.current, Math.floor(latestPanelWidthRef.current));
      pendingSidePanelVisualWidthRef.current = finalWidth;
      flushSidePanelVisualWidthPreview();
      setSidePanelVisualWidth(finalWidth);
      if (finalWidth > 0) {
        setSidePanelWidth(finalWidth);
        saveSidePanelWidth(libraryId, finalWidth);
      }
      setSidePanelResizing(false);
      cleanupResizeListeners();
    };

    resizeMoveHandlerRef.current = onMouseMove;
    resizeUpHandlerRef.current = onMouseUp;
    sidePanelDocumentDragReleaseRef.current = beginDocumentDragSession('col-resize');
    document.addEventListener('mousemove', onMouseMove);
    document.addEventListener('mouseup', onMouseUp);
  }, [
    cleanupResizeListeners,
    flushSidePanelVisualWidthPreview,
    libraryId,
    previewSidePanelVisualWidth,
    setSidePanelVisualWidth,
    sidePanelRef,
    sidePanelWidth,
  ]);

  const expandSidePanelForAgent = React.useCallback(() => {
    sidePanelCollapsedRef.current = false;
    setSidePanelCollapsed(false);
    setSidePanelVisualWidth(latestPanelWidthRef.current);
    setSidePanelMotionSyncSignal(current => current + 1);
  }, [setSidePanelVisualWidth]);

  return {
    sidePanelWidth, sidePanelCollapsed, sidePanelMotionSyncSignal, detailWrapperWidth, sidePanelResizing,
    sidePanelVisualWidth, videoWideModeActive, detailWrapperRef, observeSidePanelWidth, toggleSidePanelCollapsed,
    revealSidePanel, setVideoWideMode, syncSidePanelCollapsed, restoreSidePanelWidth, cleanupResizeListeners,
    handleResizeMouseDown, expandSidePanelForAgent,
  };
}

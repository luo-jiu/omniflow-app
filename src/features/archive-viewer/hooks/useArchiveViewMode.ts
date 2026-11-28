import { useCallback, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import type { ArchiveViewMode } from '../session/archive-card-session';

interface LayoutAnchor {
  card: HTMLElement;
  offsetRatio: number;
}

export function useArchiveViewMode(viewportRef: RefObject<HTMLElement | null>) {
  const [viewMode, setViewMode] = useState<ArchiveViewMode>('grid');
  const viewModeRef = useRef<ArchiveViewMode>('grid');
  const pendingAnchorRef = useRef<LayoutAnchor | null>(null);

  const changeViewMode = useCallback((mode: ArchiveViewMode) => {
    if (mode === viewModeRef.current) return;
    const viewport = viewportRef.current;
    pendingAnchorRef.current = null;
    if (viewport && viewport.scrollTop > 0) {
      const viewportTop = viewport.getBoundingClientRect().top + viewport.clientTop;
      for (const card of viewport.querySelectorAll<HTMLElement>('.archive-card')) {
        const { top, bottom, height } = card.getBoundingClientRect();
        if (bottom <= viewportTop || height <= 0) continue;
        pendingAnchorRef.current = { card, offsetRatio: Math.max(0, (viewportTop - top) / height) };
        break;
      }
    }
    setViewMode(mode);
  }, [viewportRef]);

  const restoreViewMode = useCallback((mode?: ArchiveViewMode) => {
    pendingAnchorRef.current = null;
    setViewMode(mode ?? 'grid');
  }, []);

  useLayoutEffect(() => {
    viewModeRef.current = viewMode;
    const anchor = pendingAnchorRef.current;
    pendingAnchorRef.current = null;
    const viewport = viewportRef.current;
    if (!anchor || !viewport?.contains(anchor.card)) return;
    const { top, height } = anchor.card.getBoundingClientRect();
    const viewportTop = viewport.getBoundingClientRect().top + viewport.clientTop;
    viewport.scrollTop += top - viewportTop + anchor.offsetRatio * height;
  }, [viewMode, viewportRef]);

  return { viewMode, viewModeRef, changeViewMode, restoreViewMode };
}

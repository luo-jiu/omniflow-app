import { useCallback, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { getCardGridZoomScope, useCardGridZoom, type CardGridZoomOptions } from '@/hooks/useCardGridZoom';
import type { ArchiveViewMode } from '../session/archive-card-session';

export type ArchiveZoomOptions = CardGridZoomOptions & {
  viewerKind: Exclude<CardGridZoomOptions['viewerKind'], 'gallery'>;
};

interface LayoutAnchor {
  card: HTMLElement;
  offsetRatio: number;
  scope: string;
}

export function useArchiveViewMode(viewportRef: RefObject<HTMLElement | null>, options?: ArchiveZoomOptions) {
  const [viewMode, setViewMode] = useState<ArchiveViewMode>('grid');
  const viewModeRef = useRef<ArchiveViewMode>('grid');
  const pendingAnchorRef = useRef<LayoutAnchor | null>(null);
  const active = options?.active ?? true;
  const scope = getCardGridZoomScope(options);
  const selector = options?.viewerKind === 'gallery_archive' ? '.gallery-album-card' : '.archive-card';

  const captureAnchor = useCallback(() => {
    const viewport = viewportRef.current;
    pendingAnchorRef.current = null;
    if (viewport && viewport.scrollTop > 0) {
      const viewportTop = viewport.getBoundingClientRect().top + viewport.clientTop;
      for (const card of viewport.querySelectorAll<HTMLElement>(selector)) {
        const { top, bottom, height } = card.getBoundingClientRect();
        if (bottom <= viewportTop || height <= 0) continue;
        pendingAnchorRef.current = { card, offsetRatio: Math.max(0, (viewportTop - top) / height), scope };
        break;
      }
    }
  }, [viewportRef, selector, scope]);
  const captureZoomAnchor = useCallback(() => {
    if (viewMode !== viewModeRef.current) return false;
    captureAnchor();
  }, [captureAnchor, viewMode]);
  const imageArchive = options?.viewerKind === 'gallery_archive' || options?.viewerKind === 'comic_archive';
  const { scale: zoomScale, reset: resetZoom } = useCardGridZoom(
    options, viewMode === 'list' ? null : viewMode, captureZoomAnchor, imageArchive ? viewportRef : undefined,
  );

  const changeViewMode = useCallback((mode: ArchiveViewMode) => {
    if (mode === viewModeRef.current) return;
    captureAnchor();
    viewModeRef.current = mode;
    setViewMode(mode);
  }, [captureAnchor]);

  const restoreViewMode = useCallback((mode?: ArchiveViewMode) => {
    pendingAnchorRef.current = null;
    viewModeRef.current = mode ?? 'grid';
    setViewMode(viewModeRef.current);
  }, []);

  useLayoutEffect(() => {
    viewModeRef.current = viewMode;
    const anchor = pendingAnchorRef.current;
    pendingAnchorRef.current = null;
    const viewport = viewportRef.current;
    if (!anchor || !active || anchor.scope !== scope || !viewport?.contains(anchor.card)) return;
    const { top, height } = anchor.card.getBoundingClientRect();
    const viewportTop = viewport.getBoundingClientRect().top + viewport.clientTop;
    viewport.scrollTop += top - viewportTop + anchor.offsetRatio * height;
  }, [active, viewMode, viewportRef, zoomScale, scope]);

  return { viewMode, viewModeRef, changeViewMode, restoreViewMode, zoomScale, resetZoom };
}

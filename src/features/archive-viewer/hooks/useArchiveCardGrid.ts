import { useMemo, useRef, type CSSProperties } from 'react';
import { useArchiveViewMode, type ArchiveZoomOptions } from './useArchiveViewMode';

interface UseArchiveCardGridOptions {
  baseCardWidth?: number;
  gridGap?: number;
  zoom?: ArchiveZoomOptions;
}

/** CSS owns responsive geometry; resizing must not rerender the card tree. */
export function useArchiveCardGrid(options?: UseArchiveCardGridOptions) {
  const baseCardWidth = Math.max(1, Math.floor(options?.baseCardWidth ?? 342));
  const gridGap = Math.max(0, Math.floor(options?.gridGap ?? 22));
  // The viewport ref remains the existing owner for scroll/session restoration.
  const viewportRef = useRef<HTMLElement | null>(null);
  const layout = useArchiveViewMode(viewportRef, options?.zoom);
  const { zoomScale } = layout;
  const supportsZoom = options?.zoom !== undefined;
  const wrapperStyle = useMemo(
    () => ({
      '--archive-card-min-width': `${Math.round(baseCardWidth * zoomScale)}px`,
      '--archive-card-gap': `${gridGap}px`,
      ...(supportsZoom && { '--archive-card-zoom': zoomScale }),
    } as CSSProperties),
    [baseCardWidth, gridGap, supportsZoom, zoomScale],
  );

  return { viewportRef, wrapperStyle, ...layout };
}

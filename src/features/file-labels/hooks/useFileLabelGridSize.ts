import { useCallback, useEffect, useMemo, useState, type CSSProperties } from 'react';

import type { ViewerZoomAction } from '@/hooks/useViewerZoomShortcuts';
export { useViewerZoomShortcuts as useFileLabelGridZoom } from '@/hooks/useViewerZoomShortcuts';

const STORAGE_KEY = 'omniflow:file-label-grid-size:v1';
const DEFAULT_SIZE = 0;
const GRID_SIZES = [
  { previewSize: 60, iconSize: 34 },
  { previewSize: 76, iconSize: 44 },
  { previewSize: 96, iconSize: 54 },
  { previewSize: 128, iconSize: 72 },
  { previewSize: 176, iconSize: 96 },
  { previewSize: 240, iconSize: 120 },
];

function readGridSize() {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    const index = GRID_SIZES.findIndex(({ previewSize }) => String(previewSize) === saved);
    if (index >= 0) return index;
  } catch {
    // The preference is optional in storage-restricted hosts.
  }
  return DEFAULT_SIZE;
}

export function useFileLabelGridSize() {
  const [index, setIndex] = useState(readGridSize);
  const { previewSize, iconSize } = GRID_SIZES[index];
  const changeSize = useCallback((action: ViewerZoomAction) => {
    setIndex(current => {
      if (action === 'reset') return DEFAULT_SIZE;
      const next = current + (action === 'zoom-in' ? 1 : -1);
      return Math.min(GRID_SIZES.length - 1, Math.max(0, next));
    });
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, String(previewSize));
    } catch {
      // The size remains usable for the current workspace.
    }
  }, [previewSize]);

  return useMemo(() => ({
    style: {
      '--file-label-preview-size': `${previewSize}px`,
      '--file-label-fallback-size': `${iconSize}px`,
    } as CSSProperties,
    changeSize,
  }), [previewSize, iconSize, changeSize]);
}

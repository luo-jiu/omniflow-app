import { useCallback, useEffect, useMemo, useState, type CSSProperties } from 'react';

import type { ViewerZoomAction } from '@/hooks/useViewerZoomShortcuts';
export { useViewerZoomShortcuts as useFileLabelGridZoom } from '@/hooks/useViewerZoomShortcuts';

const STORAGE_KEY = 'omniflow:file-label-grid-size:v1';
const GRID_SIZES = [60, 76, 96, 128, 176, 240] as const;

function readGridSize(storageKey: string, defaultIndex: number) {
  try {
    const saved = localStorage.getItem(storageKey);
    const index = GRID_SIZES.findIndex(size => String(size) === saved);
    if (index >= 0) return index;
  } catch {
    // The preference is optional in storage-restricted hosts.
  }
  return defaultIndex;
}

export function useFileLabelGridSize(storageKey = STORAGE_KEY, defaultSize: typeof GRID_SIZES[number] = 60) {
  const defaultIndex = GRID_SIZES.indexOf(defaultSize);
  const [index, setIndex] = useState(() => readGridSize(storageKey, defaultIndex));
  const previewSize = GRID_SIZES[index];
  const changeSize = useCallback((action: ViewerZoomAction) => {
    setIndex(current => {
      if (action === 'reset') return defaultIndex;
      const next = current + (action === 'zoom-in' ? 1 : -1);
      return Math.min(GRID_SIZES.length - 1, Math.max(0, next));
    });
  }, [defaultIndex]);

  useEffect(() => {
    try {
      localStorage.setItem(storageKey, String(previewSize));
    } catch {
      // The size remains usable for the current workspace.
    }
  }, [previewSize, storageKey]);

  return useMemo(() => ({
    style: {
      '--file-label-preview-size': `${previewSize}px`,
    } as CSSProperties,
    changeSize,
  }), [previewSize, changeSize]);
}

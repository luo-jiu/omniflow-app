import { useCallback, useEffect, useState, type CSSProperties } from 'react';

type GridZoomAction = 'zoom-in' | 'zoom-out' | 'reset';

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
  const changeSize = useCallback((action: GridZoomAction) => {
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

  const style = {
    '--file-label-preview-size': `${previewSize}px`,
    '--file-label-fallback-size': `${iconSize}px`,
  } as CSSProperties;
  return { style, changeSize };
}

function getZoomAction(event: KeyboardEvent): GridZoomAction | undefined {
  if (!(event.metaKey || event.ctrlKey) || event.defaultPrevented || event.isComposing) return;
  if (event.key === '+' || event.key === '=' || event.code === 'Equal' || event.code === 'NumpadAdd') return 'zoom-in';
  if (event.key === '-' || event.key === '_' || event.code === 'Minus' || event.code === 'NumpadSubtract') return 'zoom-out';
  if (event.key === '0' || event.code === 'Digit0' || event.code === 'Numpad0') return 'reset';
}

export function useFileLabelGridZoom(active: boolean, changeSize: (action: GridZoomAction) => void) {
  useEffect(() => {
    if (!active || typeof window === 'undefined') return;
    const desktop = window.electronAPI?.onViewerZoomShortcut;
    // The host consumes the original key event before it reaches the desktop renderer.
    if (desktop) return desktop(({ action }) => changeSize(action));

    function onKeyDown(event: KeyboardEvent) {
      const action = getZoomAction(event);
      if (!action) return;
      event.preventDefault();
      event.stopPropagation();
      changeSize(action);
    }
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [active, changeSize]);
}

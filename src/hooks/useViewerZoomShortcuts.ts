import { useLayoutEffect } from 'react';

export type ViewerZoomAction = 'zoom-in' | 'zoom-out' | 'reset';

function getZoomAction(event: KeyboardEvent): ViewerZoomAction | undefined {
  if (!(event.metaKey || event.ctrlKey) || event.defaultPrevented || event.isComposing) return;
  if (event.key === '+' || event.key === '=' || event.code === 'Equal' || event.code === 'NumpadAdd') return 'zoom-in';
  if (event.key === '-' || event.key === '_' || event.code === 'Minus' || event.code === 'NumpadSubtract') return 'zoom-out';
  if (event.key === '0' || event.code === 'Digit0' || event.code === 'Numpad0') return 'reset';
}

function editingText(target: EventTarget | null) {
  return typeof HTMLElement !== 'undefined' && target instanceof HTMLElement
    && (target.isContentEditable || Boolean(target.closest('input, textarea, select, [role="dialog"]')));
}

export function useViewerZoomShortcuts(active: boolean, onZoom: (action: ViewerZoomAction) => void, ignoreTextEntry = false) {
  useLayoutEffect(() => {
    if (!active || typeof window === 'undefined') return;
    // Electron consumes the original key before notifying the renderer.
    if (window.electronAPI?.onViewerZoomShortcut) {
      let listening = true;
      const off = window.electronAPI.onViewerZoomShortcut(({ action }) => {
        if (!listening || (ignoreTextEntry && typeof document !== 'undefined' && editingText(document.activeElement))) return;
        onZoom(action);
      });
      return () => { listening = false; off(); };
    }

    function onKeyDown(event: KeyboardEvent) {
      const action = getZoomAction(event);
      if (!action || (ignoreTextEntry && editingText(event.target))) return;
      event.preventDefault();
      event.stopPropagation();
      onZoom(action);
    }
    const capture = { capture: true };
    window.addEventListener('keydown', onKeyDown, capture);
    return () => window.removeEventListener('keydown', onKeyDown, capture);
  }, [active, onZoom, ignoreTextEntry]);
}

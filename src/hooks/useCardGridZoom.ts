import { useCallback, useLayoutEffect, useMemo, useSyncExternalStore, type RefObject } from 'react';
import { API_CONFIG } from '@/config/api';
import { getImageWheelInput } from '@/utils/image-wheel';
import { useViewerZoomShortcuts, type ViewerZoomAction } from './useViewerZoomShortcuts';

export interface CardGridZoomOptions {
  active: boolean;
  accountScope: string | null;
  libraryId: number | null;
  folderNodeId: number | null;
  viewerKind: 'comic_archive' | 'video_archive' | 'asmr_archive' | 'gallery_archive' | 'gallery';
}

export function getCardGridZoomScope(options?: CardGridZoomOptions) {
  return options ? JSON.stringify([API_CONFIG.BASE_URL, options.accountScope, options.libraryId, options.folderNodeId, options.viewerKind]) : '';
}

const SCALES = [0.72, 0.85, 1, 1.18, 1.4, 1.65];
// One card-size step is approximately a 17% pinch (100 * ln(1.18)).
const PINCH_STEP = 16;
type CardMode = 'grid' | 'compact';
type BeforeChange = () => void | false;

function createZoomPreference(storagePrefix: string, persist: boolean) {
  const storageKey = (mode: CardMode) => `${storagePrefix}:${mode}`;
  function read(mode: CardMode) {
    if (persist) {
      try {
        const value = Number(localStorage.getItem(storageKey(mode)));
        if (SCALES.includes(value)) return value;
      } catch { /* Storage can be unavailable in embedded or private sessions. */ }
    }
    return 1;
  }
  let scales = { grid: read('grid'), compact: read('compact') };
  const listeners = new Set<() => void>();
  return {
    snapshot: () => scales,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    adjust(mode: CardMode, action: ViewerZoomAction, beforeChange: BeforeChange) {
      let next = 1;
      if (action !== 'reset') {
        const index = SCALES.indexOf(scales[mode]) + (action === 'zoom-in' ? 1 : -1);
        next = SCALES[Math.max(0, Math.min(SCALES.length - 1, index))];
      }
      if (next === scales[mode] || beforeChange() === false) return;
      scales = { ...scales, [mode]: next };
      if (persist) {
        try { localStorage.setItem(storageKey(mode), String(next)); }
        catch { /* The in-memory zoom continues working for the current folder. */ }
      }
      listeners.forEach(listener => listener());
    },
  };
}

export function useCardGridZoom(options: CardGridZoomOptions | undefined, mode: CardMode | null, beforeChange: BeforeChange, viewportRef?: RefObject<HTMLElement | null>) {
  const scope = getCardGridZoomScope(options);
  const prefix = options?.viewerKind === 'gallery' ? 'omniflow:gallery-card-zoom:v1:' : 'omniflow:archive-card-zoom:v1:';
  const persist = Boolean(options?.accountScope && options.libraryId && options.folderNodeId);
  const zoom = useMemo(() => createZoomPreference(prefix + scope, persist), [prefix, scope, persist]);
  const scales = useSyncExternalStore(zoom.subscribe, zoom.snapshot, zoom.snapshot);
  const changeZoom = useCallback((action: ViewerZoomAction) => {
    if (mode) zoom.adjust(mode, action, beforeChange);
  }, [mode, zoom, beforeChange]);
  const active = Boolean(options?.active && mode);
  useViewerZoomShortcuts(active, changeZoom, true);
  useLayoutEffect(() => {
    const viewport = viewportRef?.current;
    if (!active || !viewport) return;
    let accumulated = 0;
    let previousTime = 0;
    const handlePinch = (event: WheelEvent) => {
      const { deltaY, zooming } = getImageWheelInput(event, viewport);
      if (!zooming || event.defaultPrevented || !Number.isFinite(deltaY)) return;
      event.preventDefault();
      if (event.timeStamp - previousTime > 200) accumulated = 0;
      previousTime = event.timeStamp;
      accumulated += Math.max(-PINCH_STEP, Math.min(PINCH_STEP, deltaY));
      if (Math.abs(accumulated) < PINCH_STEP) return;
      changeZoom(accumulated < 0 ? 'zoom-in' : 'zoom-out');
      accumulated -= Math.sign(accumulated) * PINCH_STEP;
    };
    viewport.addEventListener('wheel', handlePinch, { passive: false });
    return () => viewport.removeEventListener('wheel', handlePinch);
  }, [active, changeZoom, viewportRef]);
  const reset = useCallback(() => changeZoom('reset'), [changeZoom]);
  return { scale: mode ? scales[mode] : 1, reset };
}

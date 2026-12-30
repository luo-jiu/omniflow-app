import type { MouseEvent as ReactMouseEvent } from 'react';

// A gallery opens on the first click. Chromium can send the other half of
// that double-click to a thumbnail, navigation button or paused video.
export function guardGalleryOpen(event: ReactMouseEvent, nodeId: number) {
  if (event.detail !== 1 || event.button !== 0) return;
  const doc = event.currentTarget.ownerDocument;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 1000);
  const stop = (next: MouseEvent) => {
    const target = next.target as Element | null;
    const slot = target?.closest?.('[data-workspace-content-slot]');
    if (next.detail === 2 && next.button === 0 && slot?.getAttribute('data-workspace-content-slot') === 'node:' + nodeId) {
      next.preventDefault();
      next.stopPropagation();
      if (next.type !== 'dblclick') return;
    }
    clearTimeout(timeout);
    controller.abort();
  };
  for (const type of ['mousedown', 'click', 'dblclick'] as const) {
    doc.addEventListener(type, stop, { capture: true, signal: controller.signal });
  }
}

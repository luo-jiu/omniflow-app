import { clampWorkspaceSplitRatio } from './layout';

export const SPLIT_GUTTER = 5;

// The grid owns the live geometry. The workspace owns the settled ratio.
export function bindWorkspaceSplitResize(
  grid: HTMLElement, divider: HTMLElement, initialRatio: number, commit: (ratio: number) => void,
) {
  const host = divider.ownerDocument.defaultView!;
  let drag: { pointerId: number; startX: number; startRatio: number; paneSpace: number } | null = null;
  let nextRatio = initialRatio;
  let paintedRatio: number;
  let animation: number | null = null;

  function paint() {
    animation = null;
    if (paintedRatio === nextRatio) return;
    grid.style.gridTemplateColumns = `minmax(0, ${nextRatio}fr) ${SPLIT_GUTTER}px minmax(0, ${100 - nextRatio}fr)`;
    divider.setAttribute('aria-valuenow', String(Number(nextRatio.toFixed(2))));
    paintedRatio = nextRatio;
  }

  function start(event: PointerEvent) {
    if (event.button !== 0 || !event.isPrimary || drag) return;
    const paneSpace = grid.getBoundingClientRect().width - 3 * SPLIT_GUTTER;
    if (paneSpace <= 0) return;
    drag = { pointerId: event.pointerId, startX: event.clientX, startRatio: nextRatio, paneSpace };
    divider.setPointerCapture(event.pointerId);
    event.preventDefault();
  }

  function update(event: PointerEvent) {
    if (!drag) return;
    nextRatio = clampWorkspaceSplitRatio(drag.startRatio + 100 * (event.clientX - drag.startX) / drag.paneSpace);
  }

  function move(event: PointerEvent) {
    if (!drag || drag.pointerId !== event.pointerId) return;
    update(event);
    if (animation === null && nextRatio !== paintedRatio) animation = host.requestAnimationFrame(paint);
  }

  function stop() {
    if (animation !== null) host.cancelAnimationFrame(animation);
    animation = null;
    const pointer = drag?.pointerId;
    drag = null;
    if (pointer !== undefined && divider.hasPointerCapture(pointer)) divider.releasePointerCapture(pointer);
  }

  function finish(event: PointerEvent) {
    if (!drag || drag.pointerId !== event.pointerId) return;
    const { startRatio } = drag;
    if (event.type === 'pointerup') update(event);
    stop();
    paint();
    if (nextRatio !== startRatio) commit(nextRatio);
  }

  paint();
  divider.addEventListener('pointerdown', start);
  divider.addEventListener('pointermove', move);
  divider.addEventListener('pointerup', finish);
  divider.addEventListener('pointercancel', finish);
  divider.addEventListener('lostpointercapture', finish);
  return () => {
    stop();
    divider.removeEventListener('pointerdown', start);
    divider.removeEventListener('pointermove', move);
    divider.removeEventListener('pointerup', finish);
    divider.removeEventListener('pointercancel', finish);
    divider.removeEventListener('lostpointercapture', finish);
  };
}

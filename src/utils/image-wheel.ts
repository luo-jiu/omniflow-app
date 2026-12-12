/** Chromium reports a trackpad pinch as a Ctrl-modified wheel event. */
export function getImageWheelInput(event: WheelEvent, viewport: Pick<HTMLElement, 'clientWidth' | 'clientHeight'>) {
  const unit = event.deltaMode === 1 ? 16 : 1;
  return {
    deltaX: event.deltaX * (event.deltaMode === 2 ? viewport.clientWidth : unit),
    deltaY: event.deltaY * (event.deltaMode === 2 ? viewport.clientHeight : unit),
    zooming: event.ctrlKey || event.metaKey,
  };
}

export function getPinchZoom(zoom: number, deltaY: number, minZoom: number, maxZoom: number) {
  const exponent = Math.min(0.22, Math.max(-0.22, -deltaY / 100));
  return Math.min(maxZoom, Math.max(minZoom, zoom * Math.exp(exponent)));
}

export function isImageViewTransformed(zoom: number, offset: { x: number; y: number }, rotateSteps: number) {
  return Math.abs(zoom - 1) > 0.0001 || Math.abs(offset.x) > 0.5 || Math.abs(offset.y) > 0.5 || rotateSteps % 4 !== 0;
}

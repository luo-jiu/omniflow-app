interface AxisLimits {
  min: number;
  max: number;
}

// Bounds are in untransformed canvas coordinates, relative to its center.
function axisLimits(start: number, end: number, viewportSize: number, zoom: number, anchoring: boolean): AxisLimits {
  const half = viewportSize / 2;
  const alignStart = -half - start * zoom;
  const alignEnd = half - end * zoom;
  let min = Math.min(alignStart, alignEnd);
  let max = Math.max(alignStart, alignEnd);
  if (anchoring) {
    // At the exact point where the page fits, both edge alignments coincide.
    // A pinch may still keep any visible point on that page under the pointer.
    const atStart = (1 - zoom) * Math.max(start, -half);
    const atEnd = (1 - zoom) * Math.min(end, half);
    min = Math.min(min, atStart, atEnd);
    max = Math.max(max, atStart, atEnd);
  }
  return { min, max };
}

export function comicFlipPanLimits(stage: HTMLElement, zoom: number, quarterTurns: number, anchoring = false) {
  const { clientWidth, clientHeight } = stage;
  let left = Infinity;
  let right = -Infinity;
  let height = 0;
  for (const panel of stage.querySelectorAll<HTMLElement>('.flip-page-panel')) {
    if (panel.querySelector('.flip-image-empty')) continue;
    const image = panel.querySelector<HTMLImageElement>('.flip-image');
    let width = panel.clientWidth;
    let pageHeight = panel.clientHeight;
    if (image?.naturalWidth && image.naturalHeight) {
      const fit = Math.min(width / image.naturalWidth, pageHeight / image.naturalHeight);
      width = image.naturalWidth * fit;
      pageHeight = image.naturalHeight * fit;
      if (quarterTurns % 2) [width, pageHeight] = [pageHeight, width];
    }
    const center = panel.offsetLeft + (panel.clientWidth - clientWidth) / 2;
    left = Math.min(left, center - width / 2);
    right = Math.max(right, center + width / 2);
    height = Math.max(height, pageHeight);
  }
  if (!Number.isFinite(left)) {
    left = -clientWidth / 2;
    right = clientWidth / 2;
    height = clientHeight;
  }
  return {
    x: axisLimits(left, right, clientWidth, zoom, anchoring),
    y: axisLimits(-height / 2, height / 2, clientHeight, zoom, anchoring),
  };
}

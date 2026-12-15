export interface ComicZoomAnchor {
  page: HTMLElement;
  xRatio: number;
  yRatio: number;
  clientX: number;
  clientY: number;
}

export function captureComicZoomAnchor(
  viewport: HTMLElement,
  pages: readonly { id: number }[],
  elements: ReadonlyMap<number, HTMLElement>,
  columns: number,
  point?: { clientX: number; clientY: number },
): ComicZoomAnchor | null {
  if (!pages.length) return null;
  const bounds = viewport.getBoundingClientRect();
  const clientX = point?.clientX ?? bounds.left + bounds.width / 2;
  // The scrollport may start above the visible reader, underneath the file tabs.
  const clientY = point?.clientY ?? bounds.top + (bounds.height - Math.min(viewport.offsetTop, 0)) / 2;
  // Row tops are ordered, even when paired pages have different heights.
  let low = 0;
  let high = Math.ceil(pages.length / columns) - 1;
  while (low < high) {
    const row = Math.ceil((low + high) / 2);
    const page = elements.get(pages[row * columns].id);
    if (page && page.getBoundingClientRect().top <= clientY) low = row;
    else high = row - 1;
  }
  const index = low * columns;
  let page = elements.get(pages[index].id);
  if (!page) return null;
  let rect = page.getBoundingClientRect();
  const facing = columns === 2 && pages[index + 1] && elements.get(pages[index + 1].id);
  if (facing) {
    const right = facing.getBoundingClientRect();
    if (clientX >= right.left || (clientY > rect.bottom && clientY <= right.bottom)) {
      page = facing;
      rect = right;
    }
  }
  if (!rect.width || !rect.height) return null;
  return { page, clientX, clientY, xRatio: (clientX - rect.left) / rect.width, yRatio: (clientY - rect.top) / rect.height };
}

export function restoreComicZoomAnchor(viewport: HTMLElement, anchor: ComicZoomAnchor) {
  if (!viewport.contains(anchor.page)) return;
  const rect = anchor.page.getBoundingClientRect();
  viewport.scrollLeft += rect.left + anchor.xRatio * rect.width - anchor.clientX;
  viewport.scrollTop += rect.top + anchor.yRatio * rect.height - anchor.clientY;
}

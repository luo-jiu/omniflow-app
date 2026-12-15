import { expect, it } from 'vitest';
import { comicFlipPanLimits } from './comic-flip-viewport';
import { captureComicZoomAnchor, restoreComicZoomAnchor } from './comic-zoom-anchor';

function panel(offsetLeft: number, clientWidth: number, naturalWidth = 0, naturalHeight = 0) {
  return {
    offsetLeft, clientWidth, clientHeight: 600,
    querySelector: (selector: string) => selector === '.flip-image-empty'
      ? !naturalWidth : { naturalWidth, naturalHeight },
  };
}

function stage(...panels: ReturnType<typeof panel>[]) {
  return { clientWidth: 800, clientHeight: 600, querySelectorAll: () => panels } as unknown as HTMLElement;
}

it('keeps a very narrow page in view and reaches both ends of a rotated wide page', () => {
  const narrow = stage(panel(20, 760, 100, 1200));
  expect(comicFlipPanLimits(narrow, 3, 0)).toEqual({
    x: { min: -325, max: 325 }, y: { min: -600, max: 600 },
  });
  const wide = stage(panel(20, 760, 1520, 200));
  expect(comicFlipPanLimits(wide, 1, 1)).toEqual({
    x: { min: -350, max: 350 }, y: { min: -80, max: 80 },
  });
});

it('uses both painted pages in a spread and excludes an empty last facing page', () => {
  const left = panel(20, 380, 380, 600);
  const right = panel(400, 380, 380, 600);
  expect(comicFlipPanLimits(stage(left, right), 2, 0).x).toEqual({ min: -360, max: 360 });
  expect(comicFlipPanLimits(stage(left, panel(400, 380)), 2, 0).x).toEqual({ min: 360, max: 400 });
});

it.each([0, 37])('keeps keyboard zoom centered on the visible page with %ipx under the tabs', overlap => {
  const viewport = {
    offsetTop: -overlap,
    getBoundingClientRect: () => ({ left: 0, top: 75 - overlap, width: 800, height: 600 + overlap }),
  } as HTMLElement;
  const page = {
    getBoundingClientRect: () => ({ left: 0, top: 75, width: 800, height: 600 }),
  } as HTMLElement;
  const anchor = captureComicZoomAnchor(viewport, [{ id: 1 }], new Map([[1, page]]), 1);
  expect(anchor).toMatchObject({ clientX: 400, clientY: 375, xRatio: 0.5, yRatio: 0.5 });
});

it('anchors the point inside the second page and restores its position after resizing the spread', () => {
  const box = (left: number, top: number, width: number, height: number) =>
    ({ left, top, width, height, bottom: top + height, right: left + width });
  const viewport = {
    scrollTop: 220, scrollLeft: 0, contains: () => true,
    getBoundingClientRect: () => box(0, 0, 800, 600),
  } as unknown as HTMLElement;
  const positions = [box(50, -100, 350, 330), box(400, -100, 350, 250), box(50, 240, 350, 200), box(400, 240, 350, 690)];
  const pages = positions.map((_, id) => ({ id }));
  const elements = new Map(pages.map(({ id }) => [id, { getBoundingClientRect: () => positions[id] } as HTMLElement]));
  const anchor = captureComicZoomAnchor(viewport, pages, elements, 2, { clientX: 575, clientY: 378 });
  expect(anchor?.page).toBe(elements.get(3));
  positions[3] = box(700, 450, 700, 1380);
  restoreComicZoomAnchor(viewport, anchor!);
  expect(viewport.scrollLeft).toBe(475);
  expect(viewport.scrollTop).toBe(568);
});

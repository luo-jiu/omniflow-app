import { expect, it } from 'vitest';
import { resolveVisibleCell, sheetAxes, visibleCells } from './grid-geometry';
import type { Sheet } from './model';

function largeSheet(): Sheet {
  return {
    rows: 100_000, cols: 1_000, cells: new Map(), merges: [],
    heights: new Map([[6, 0], [10, 168]]), widths: new Map([[2, 0], [9, 350]]),
  };
}

it('keeps whole cells around the viewport and reuses them for small scrolls', () => {
  const { x, y } = sheetAxes(largeSheet());
  const rows = y.renderBand(0, 600);
  const cols = x.renderBand(0, 1000);
  expect(rows.indices).not.toContain(6);
  expect(cols.indices).not.toContain(2);
  expect(rows.end).toBeGreaterThan(600);
  expect(cols.end).toBeGreaterThan(1000);
  expect(y.renderBand(32, 600, rows)).toBe(rows);
  expect(x.renderBand(60, 1000, cols)).toBe(cols);
  expect(y.renderBand(0, 0, rows).indices).toEqual([]);
});

it('covers fast scrolls, reversals, jumps and resizes without rendering the intervening cells', () => {
  const { x, y } = sheetAxes(largeSheet());
  for (const axis of [x, y]) {
    let band = axis.renderBand(0, 540);
    for (const offset of [245, 980, 630, 30_020, axis.size - 540, 45_005, 0]) {
      band = axis.renderBand(offset, 540, band);
      expect(band.minOffset).toBeLessThanOrEqual(offset);
      expect(band.maxOffset).toBeGreaterThanOrEqual(offset);
      expect(band.start).toBeLessThanOrEqual(offset);
      expect(band.end).toBeGreaterThanOrEqual(offset + 540);
      expect(band.start).toBe(axis.offsets[band.indices[0]]);
      expect(band.end).toBe(axis.offsets[band.indices[band.indices.length - 1] + 1]);
      expect(band.indices.length).toBeLessThan(60);
      expect(band.indices).toEqual(expect.arrayContaining(axis.range(offset, 540)));
    }
    expect(axis.renderBand(0, 1500, band).end).toBeGreaterThanOrEqual(1500);
  }
});

it('leaves a guard around the scrollable band but allows the exact start and end of the sheet', () => {
  const { y } = sheetAxes(largeSheet());
  const first = y.renderBand(0, 700);
  expect(first.minOffset).toBe(0);
  const middle = y.renderBand(2000, 700, first);
  expect(middle.minOffset).toBeGreaterThan(middle.start);
  expect(middle.maxOffset + middle.length).toBeLessThan(middle.end);
  expect(y.renderBand(middle.maxOffset, 700, middle)).toBe(middle);
  expect(y.renderBand(middle.maxOffset + 1, 700, middle)).not.toBe(middle);
  const last = y.renderBand(y.size - 700, 700, middle);
  expect(last.maxOffset).toBe(y.size - 700);
  expect(y.renderBand(0, y.size + 200)).toMatchObject({ start: 0, end: y.size, minOffset: 0, maxOffset: 0 });
});

it('keeps the origin of a merged cell that starts outside both rendered bands', () => {
  const sheet = largeSheet();
  const merge = { row: 1, col: 1, right: 20, bottom: 60 };
  sheet.merges.push(merge);
  const { x, y } = sheetAxes(sheet);
  const rows = y.renderBand(1000, 300);
  const cols = x.renderBand(1200, 480);
  expect(rows.indices[0]).toBeGreaterThan(merge.row);
  expect(cols.indices[0]).toBeGreaterThan(merge.col);
  expect(visibleCells(sheet, rows.indices, cols.indices)).toEqual([merge]);
});

it('rejects removed cells and hidden rows or columns when revisiting a workbook', () => {
  const sheet = { rows: 120, cols: 20, widths: new Map([[1, 0]]), heights: new Map([[11, 0]]) } as Sheet;
  expect(resolveVisibleCell(sheet, 'C17')).toEqual({ row: 16, col: 2 });
  for (const cell of ['C12', 'B17', 'U10', 'C121', 'A0']) expect(resolveVisibleCell(sheet, cell)).toBeUndefined();
});

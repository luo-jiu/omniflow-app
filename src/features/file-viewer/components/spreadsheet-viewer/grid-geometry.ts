import { type Merge, type Point, type Sheet } from './model';

export const headerHeight = 28;
export const rowHeaderWidth = 58;

function makeAxis(count: number, sizes: Map<number, number>, fallback: number) {
  // Prefix sums let sparse sheets jump straight to the viewport, including after hidden rows.
  const offsets = new Uint32Array(count + 1);
  for (let i = 0; i < count; i++) offsets[i + 1] = offsets[i] + (sizes.get(i) ?? fallback);
  function next(index: number, step = 1) {
    while (index >= 0 && index < count && offsets[index] === offsets[index + 1]) index += step;
    return index;
  }
  function range(start: number, length: number) {
    let lo = 0, hi = count;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (offsets[mid + 1] <= start) lo = mid + 1;
      else hi = mid;
    }
    const visible: number[] = [];
    for (let i = lo; i < count && offsets[i] < start + length; i = next(i + 1)) visible.push(i);
    return visible;
  }
  return { offsets, size: offsets[count], range, count, next };
}

export function sheetAxes(sheet: Sheet) {
  return {
    x: makeAxis(Math.max(18, sheet.cols), sheet.widths, 112),
    y: makeAxis(Math.max(40, sheet.rows), sheet.heights, 28),
  };
}

export function includesCell(area: Merge, { row, col }: Point) {
  return row >= area.row && row <= area.bottom && col >= area.col && col <= area.right;
}

export function cellBounds(sheet: Sheet, point: Point): Merge {
  return sheet.merges.find(merge => includesCell(merge, point))
    ?? { ...point, bottom: point.row, right: point.col };
}

export function visibleCells(sheet: Sheet, rows: number[], cols: number[]) {
  if (!rows.length || !cols.length) return [];
  const cells: Merge[] = [];
  const covered = new Set<Merge>();
  const merges = sheet.merges.filter(m => m.row <= rows[rows.length - 1] && m.bottom >= rows[0]
    && m.col <= cols[cols.length - 1] && m.right >= cols[0]);
  for (const row of rows) {
    const spans = merges.filter(m => row >= m.row && row <= m.bottom);
    for (const col of cols) {
      const span = spans.find(m => col >= m.col && col <= m.right);
      if (!span) cells.push({ row, col, bottom: row, right: col });
      else if (!covered.has(span)) {
        cells.push(span);
        covered.add(span);
      }
    }
  }
  return cells;
}

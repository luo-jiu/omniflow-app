import { parseAddress, type Merge, type Point, type Sheet } from './model';

export const headerHeight = 28;
export const rowHeaderWidth = 58;

export interface RenderBand {
  start: number;
  end: number;
  length: number;
  minOffset: number;
  maxOffset: number;
  indices: number[];
}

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
  // Reuse the band until half of the buffer is spent. Keep the remaining
  // half for frames where native scrolling gets ahead of the next commit.
  function renderBand(offset: number, length: number, previous?: RenderBand): RenderBand {
    const current = previous?.length === length ? previous : undefined;
    if (current && offset >= current.minOffset && offset <= current.maxOffset) return current;
    // Cap extra work at 8 default rows / 2 columns behind and 20 / 5 ahead.
    const margin = Math.min(224, Math.ceil(length / 3));
    const ahead = Math.min(560, length);
    const from = Math.max(0, offset - (current && offset < current.minOffset ? ahead : margin));
    const to = offset + length + (current && offset > current.maxOffset ? ahead : margin);
    const indices = length > 0 ? range(from, to - from) : [];
    // Anchor to whole cells, including partially visible rows at either edge.
    const start = indices.length ? offsets[indices[0]] : 0;
    const end = indices.length ? offsets[indices[indices.length - 1] + 1] : 0;
    const guard = Math.floor(margin / 2);
    return {
      start, end, length, indices,
      minOffset: start === 0 ? 0 : start + guard,
      maxOffset: Math.max(0, end - length - (end === offsets[count] ? 0 : guard)),
    };
  }
  return { offsets, size: offsets[count], range, renderBand, count, next };
}

const MIN_VISIBLE_COLUMNS = 18;
const MIN_VISIBLE_ROWS = 40;

export function resolveVisibleCell(sheet: Sheet, address: string) {
  const point = parseAddress(address);
  if (!point || point.row >= Math.max(MIN_VISIBLE_ROWS, sheet.rows) || point.col >= Math.max(MIN_VISIBLE_COLUMNS, sheet.cols)
    || sheet.heights.get(point.row) === 0 || sheet.widths.get(point.col) === 0) return;
  return point;
}

export function sheetAxes(sheet: Sheet) {
  return {
    x: makeAxis(Math.max(MIN_VISIBLE_COLUMNS, sheet.cols), sheet.widths, 112),
    y: makeAxis(Math.max(MIN_VISIBLE_ROWS, sheet.rows), sheet.heights, 28),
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

import { useCallback, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { flushSync } from 'react-dom';
import { ThemeInput } from '@/components/ui/theme-foundation';
import { useTheme } from '@/hooks/useTheme';
import { useI18n } from '@/shared/i18n/react';
import type { SheetStyle } from './formats';
import { cellKey, columnName, type Point, type Sheet, type BookInfo } from './model';
import { cellBounds, resolveVisibleCell, headerHeight, rowHeaderWidth, sheetAxes, visibleCells, type RenderBand } from './grid-geometry';

export interface Position extends Point { top: number; left: number }

interface Props {
  sheet: Sheet;
  book: BookInfo;
  index: number;
  initial?: Position;
  requested?: Point;
  onSelect: (point: Point) => void;
  onPosition: (position: Position) => void;
}

function cellColors({ background, color }: SheetStyle, dark: boolean) {
  // Adapt pale fills along with their text, leaving saturated headers intact.
  if (dark && background) {
    const rgb = [1, 3, 5].map(i => parseInt(background.slice(i, i + 2), 16));
    if ((Math.max(...rgb) + Math.min(...rgb)) / 510 > 0.7) {
      return {
        backgroundColor: `hsl(from ${background} h calc(s * 0.7) clamp(15, 112 - l, 35))`,
        color: color && color !== '#000000' ? `color-mix(in srgb, ${color} 25%, var(--app-text))` : undefined,
      };
    }
  }
  if (background || !color) return { backgroundColor: background, color };
  return { color: `color-mix(in srgb, ${color} ${dark ? 35 : 58}%, var(--app-text))` };
}

export function Grid({ sheet, book, index, initial, requested, onSelect, onPosition }: Props) {
  const { t } = useI18n();
  const { resolvedTheme } = useTheme();
  const colors = useMemo(() => book.styles.map(style => cellColors(style, resolvedTheme === 'dark')), [book, resolvedTheme]);
  const viewport = useRef<HTMLDivElement>(null);
  const { x, y } = useMemo(() => sheetAxes(sheet), [sheet]);
  const [selected, setSelected] = useState<Point>(() => ({
    row: initial && initial.row < y.count ? initial.row : y.next(0),
    col: initial && initial.col < x.count ? initial.col : x.next(0),
  }));
  const [area, setArea] = useState(() => ({ rows: y.renderBand(0, 0), cols: x.renderBand(0, 0) }));
  const saved = useRef(initial);
  useLayoutEffect(() => {
    const node = viewport.current!;
    let rows: RenderBand | undefined, cols: RenderBand | undefined;
    function measure(scrolling: boolean) {
      const nextRows = y.renderBand(node.scrollTop, Math.max(0, node.clientHeight - headerHeight), rows);
      const nextCols = x.renderBand(node.scrollLeft, Math.max(0, node.clientWidth - rowHeaderWidth), cols);
      if (rows === nextRows && cols === nextCols) return;
      rows = nextRows;
      cols = nextCols;
      const commit = () => setArea({ rows: nextRows, cols: nextCols });
      // Native scroll has already moved the viewport. Commit the new band before paint.
      if (scrolling) flushSync(commit);
      else commit();
    }
    const resize = () => measure(false);
    const scroll = () => measure(true);
    node.scrollTo(saved.current?.left ?? 0, saved.current?.top ?? 0);
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(node);
    node.addEventListener('scroll', scroll);
    return () => {
      observer.disconnect();
      node.removeEventListener('scroll', scroll);
    };
  }, [x, y]);
  // The saved position follows every scroll, including moves within the same band.
  useLayoutEffect(() => {
    const node = viewport.current!;
    function save() {
      if (node.clientWidth && node.clientHeight) onPosition({ ...selected, top: node.scrollTop, left: node.scrollLeft });
    }
    save();
    node.addEventListener('scroll', save);
    return () => node.removeEventListener('scroll', save);
  }, [selected, onPosition]);

  const { start: left, indices: cols } = area.cols;
  const { start: top, indices: rows } = area.rows;
  const cells = useMemo(() => visibleCells(sheet, rows, cols), [sheet, rows, cols]);
  const focus = cellBounds(sheet, selected);
  const current = sheet.cells.get(cellKey(focus.row, focus.col));
  const address = columnName(focus.col) + (focus.row + 1);
  const content = current?.formula ?? current?.value ?? '';

  const select = useCallback((point: Point, manual = true) => {
    const bounds = cellBounds(sheet, point);
    const node = viewport.current!;
    const left = x.offsets[bounds.col], right = x.offsets[bounds.right + 1];
    const top = y.offsets[bounds.row], bottom = y.offsets[bounds.bottom + 1];
    const width = node.clientWidth - rowHeaderWidth, height = node.clientHeight - headerHeight;
    if (left < node.scrollLeft || right > node.scrollLeft + width) node.scrollLeft = Math.min(left, Math.max(node.scrollLeft, right - width));
    if (top < node.scrollTop || bottom > node.scrollTop + height) node.scrollTop = Math.min(top, Math.max(node.scrollTop, bottom - height));
    const location = { row: bounds.row, col: bounds.col };
    if (manual) {
      node.focus({ preventScroll: true });
      onSelect(location);
    }
    setSelected(location);
  }, [onSelect, sheet, x, y]);

  useLayoutEffect(() => {
    if (requested) select(requested, false);
  }, [requested, select]);

  function keyboard(event: KeyboardEvent) {
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    let { row, col } = focus;
    switch (event.key) {
      case 'ArrowDown': case 'Enter': row = y.next(focus.bottom + 1); break;
      case 'ArrowUp': row = y.next(row - 1, -1); break;
      case 'ArrowLeft': col = x.next(col - 1, -1); break;
      case 'ArrowRight': col = x.next(focus.right + 1); break;
      default: return;
    }
    event.preventDefault();
    if (row >= 0 && row < y.count && col >= 0 && col < x.count) select({ row, col });
  }

  return <>
    <div className="formula">
      <form onSubmit={event => {
        event.preventDefault();
        const input = event.currentTarget.elements.namedItem('address') as HTMLInputElement;
        const point = resolveVisibleCell(sheet, input.value);
        if (!point) {
          input.setCustomValidity(t('viewer.sheet.invalidAddress'));
          input.reportValidity();
          return;
        }
        select(point);
      }}>
        <ThemeInput key={address} name="address" aria-label={t('viewer.sheet.address')} title={t('viewer.sheet.address')}
          defaultValue={address} onFocus={e => e.currentTarget.select()}
          onChange={e => e.currentTarget.setCustomValidity('')} onBlur={e => {
            e.currentTarget.value = address;
            e.currentTarget.setCustomValidity('');
          }} />
      </form>
      <i aria-hidden="true">{t('viewer.sheet.fx')}</i>
      {/[\r\n]/.test(content)
        ? <div className="multiline-content">
          <textarea key={address} aria-label={t('viewer.sheet.content')} rows={1} wrap="off" readOnly value={content} title={content} />
        </div>
        : <input aria-label={t('viewer.sheet.content')} key={address} readOnly value={content} title={content} />}
    </div>
    <div ref={viewport} className="grid" role="grid" aria-label={book.names[index]} tabIndex={0}
      aria-readonly="true" aria-rowcount={y.count} aria-colcount={x.count}
      onKeyDown={keyboard} onCopy={event => {
        if (!current) return;
        event.preventDefault();
        event.clipboardData.setData('text/plain', current.value);
      }}>
      <div className="sheet-canvas" style={{ width: x.size + rowHeaderWidth, height: y.size + headerHeight }}>
        {/* Spacers place the sticky window in normal flow without constraining its travel with margins. */}
        <div aria-hidden style={{ height: top }} />
        <div aria-hidden style={{ display: 'inline-block', width: left }} />
        <div className="sheet-window" style={{
          width: area.cols.end - left + rowHeaderWidth,
          height: area.rows.end - top + headerHeight,
          // Clamp native movement to the exact offsets where we refresh the rendered bands.
          top: top - area.rows.maxOffset,
          left: left - area.cols.maxOffset,
          bottom: Math.min(0, area.rows.minOffset + area.rows.length - area.rows.end),
          right: Math.min(0, area.cols.minOffset + area.cols.length - area.cols.end),
        }}>
          <div className="letters" role="row" style={{ height: headerHeight }}>
            <div className="corner" style={{ width: rowHeaderWidth }} />
            {cols.map(col => <div key={col} role="columnheader" data-current={focus.col <= col && col <= focus.right}
              style={{ left: x.offsets[col] - left + rowHeaderWidth, width: x.offsets[col + 1] - x.offsets[col] }}>{columnName(col)}</div>)}
          </div>
          <div className="numbers" style={{ width: rowHeaderWidth }}>
            {rows.map(row => <div key={row} role="rowheader" data-current={focus.row <= row && row <= focus.bottom}
              style={{ top: y.offsets[row] - top, height: y.offsets[row + 1] - y.offsets[row] }}>{row + 1}</div>)}
          </div>
          {cells.map(({ row, col, bottom, right }) => {
            const key = cellKey(row, col);
            const cell = sheet.cells.get(key);
            const styleId = cell?.style ?? 0;
            const style = book.styles[styleId];
            return <div key={key} role="gridcell" aria-rowindex={row + 1} aria-colindex={col + 1}
              aria-rowspan={bottom - row + 1} aria-colspan={right - col + 1}
              aria-selected={row === focus.row && col === focus.col} title={cell?.value}
              onClick={() => select({ row, col })}
              style={{
                left: x.offsets[col] - left + rowHeaderWidth, top: y.offsets[row] - top + headerHeight,
                width: x.offsets[right + 1] - x.offsets[col], height: y.offsets[bottom + 1] - y.offsets[row],
                ...colors[styleId], fontWeight: style?.bold ? 600 : undefined,
                fontStyle: style?.italic ? 'italic' : undefined, textAlign: style?.align ?? (cell?.numeric ? 'right' : 'left'),
              }}>
              <span style={{ whiteSpace: style?.wrap ? 'pre-wrap' : 'pre' }}>{cell?.value}</span>
            </div>;
          })}
        </div>
      </div>
    </div>
  </>;
}

import { useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { ThemeInput } from '@/components/ui/theme-foundation';
import { useTheme } from '@/hooks/useTheme';
import { useI18n } from '@/shared/i18n/react';
import type { SheetStyle } from './formats';
import { cellKey, columnName, parseAddress, type Point, type Sheet, type BookInfo } from './model';
import { cellBounds, headerHeight, rowHeaderWidth, sheetAxes, visibleCells } from './grid-geometry';

export interface Position extends Point { top: number; left: number }

interface Props {
  sheet: Sheet;
  book: BookInfo;
  index: number;
  initial?: Position;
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

export function Grid({ sheet, book, index, initial, onPosition }: Props) {
  const { t } = useI18n();
  const { resolvedTheme } = useTheme();
  const colors = useMemo(() => book.styles.map(style => cellColors(style, resolvedTheme === 'dark')), [book, resolvedTheme]);
  const viewport = useRef<HTMLDivElement>(null);
  const { x, y } = useMemo(() => sheetAxes(sheet), [sheet]);
  const [selected, setSelected] = useState<Point>(() => ({
    row: initial && initial.row < y.count ? initial.row : y.next(0),
    col: initial && initial.col < x.count ? initial.col : x.next(0),
  }));
  const [area, setArea] = useState({ left: 0, top: 0, width: 0, height: 0 });
  const saved = useRef(initial);
  useLayoutEffect(() => {
    const node = viewport.current!;
    function measure() {
      setArea({ left: node.scrollLeft, top: node.scrollTop, width: node.clientWidth, height: node.clientHeight });
    }
    node.scrollTo(saved.current?.left ?? 0, saved.current?.top ?? 0);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    node.addEventListener('scroll', measure);
    return () => {
      observer.disconnect();
      node.removeEventListener('scroll', measure);
    };
  }, []);
  useLayoutEffect(() => {
    if (area.width && area.height) onPosition({ ...selected, top: area.top, left: area.left });
  }, [area, selected, onPosition]);

  const rows = y.range(area.top, area.height);
  const cols = x.range(area.left, area.width);
  const cells = visibleCells(sheet, rows, cols);
  const focus = cellBounds(sheet, selected);
  const current = sheet.cells.get(cellKey(focus.row, focus.col));
  const address = columnName(focus.col) + (focus.row + 1);
  const content = current?.formula ?? current?.value ?? '';

  function select(point: Point) {
    const bounds = cellBounds(sheet, point);
    const node = viewport.current!;
    const left = x.offsets[bounds.col], right = x.offsets[bounds.right + 1];
    const top = y.offsets[bounds.row], bottom = y.offsets[bounds.bottom + 1];
    const width = node.clientWidth - rowHeaderWidth, height = node.clientHeight - headerHeight;
    if (left < node.scrollLeft || right > node.scrollLeft + width) node.scrollLeft = Math.min(left, Math.max(node.scrollLeft, right - width));
    if (top < node.scrollTop || bottom > node.scrollTop + height) node.scrollTop = Math.min(top, Math.max(node.scrollTop, bottom - height));
    node.focus({ preventScroll: true });
    setSelected({ row: bounds.row, col: bounds.col });
  }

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
        const point = parseAddress(input.value);
        if (!point || point.col >= x.count || point.row >= y.count
          || x.next(point.col) !== point.col || y.next(point.row) !== point.row) {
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
      <input aria-label={t('viewer.sheet.content')} key={address} readOnly value={content} title={content} />
    </div>
    <div ref={viewport} className="grid" role="grid" aria-label={book.names[index]} tabIndex={0}
      aria-readonly="true" aria-rowcount={y.count} aria-colcount={x.count}
      onKeyDown={keyboard} onCopy={event => {
        if (!current) return;
        event.preventDefault();
        event.clipboardData.setData('text/plain', current.value);
      }}>
      <div style={{ width: x.size + rowHeaderWidth, height: y.size + headerHeight, position: 'relative' }}>
        <div className="letters" role="row" style={{ height: headerHeight }}>
          <div className="corner" style={{ width: rowHeaderWidth }} />
          {cols.map(col => <div key={col} role="columnheader" data-current={focus.col <= col && col <= focus.right}
            style={{ left: x.offsets[col] + rowHeaderWidth, width: x.offsets[col + 1] - x.offsets[col] }}>{columnName(col)}</div>)}
        </div>
        <div className="numbers" style={{ width: rowHeaderWidth }}>
          {rows.map(row => <div key={row} role="rowheader" data-current={focus.row <= row && row <= focus.bottom}
            style={{ top: y.offsets[row], height: y.offsets[row + 1] - y.offsets[row] }}>{row + 1}</div>)}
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
              left: x.offsets[col] + rowHeaderWidth, top: y.offsets[row] + headerHeight,
              width: x.offsets[right + 1] - x.offsets[col], height: y.offsets[bottom + 1] - y.offsets[row],
              ...colors[styleId], fontWeight: style?.bold ? 600 : undefined,
              fontStyle: style?.italic ? 'italic' : undefined, textAlign: style?.align ?? (cell?.numeric ? 'right' : 'left'),
            }}>
            <span style={{ whiteSpace: style?.wrap ? 'pre-wrap' : 'pre' }}>{cell?.value}</span>
          </div>;
        })}
      </div>
    </div>
  </>;
}

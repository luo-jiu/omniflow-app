import { ActivityMarkButton } from '@/features/personal-activity';
import { useReadingActivity, inReadingViewport } from '../../hooks/useReadingActivity';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ThemeSelectableButton } from '@/components/ui/theme-foundation';
import { useI18n } from '@/shared/i18n/react';
import type { FileDispatcherProps } from '../../contributions/viewer.types';
import { readSpreadsheet, SpreadsheetTooLargeError } from '../../services/read-spreadsheet';
import { useViewerSession, type ViewerSessionAdapter } from '../../session';
import { Grid, type Position } from './Grid';
import { resolveVisibleCell } from './grid-geometry';
import { columnName, type Point, type BookInfo, type Sheet, type SpreadsheetReply } from './model';
import { Workbook } from './style';
import { CsvViewModes } from '../CsvViewModes';

type Props = Pick<FileDispatcherProps, 'accountScope' | 'active' | 'contentRevision' | 'libraryId' | 'nodeId' | 'tabId' | 'reloadToken'>
  & { url: string; localFileSize?: number; format?: 'xlsx' | 'csv' };
interface Snapshot extends Position { index: number }

function Spreadsheet({ url, localFileSize, format = 'xlsx', active = true, reloadToken = 0, ...identity }: Props) {
  const { t } = useI18n();
  const [book, setBook] = useState<BookInfo>();
  const [index, setIndex] = useState(0);
  const [requested, setRequested] = useState<Point>();
  const [chosen, setChosen] = useState<Point>();
  const root = useRef<HTMLDivElement>(null);
  const [sheet, setSheet] = useState<Sheet>();
  const [error, setError] = useState<'invalid' | 'large' | 'read'>();
  const current = useRef(0);
  const worker = useRef<Worker>();
  const timer = useRef<ReturnType<typeof setTimeout>>();
  const positions = useRef(new Map<number, Position>());
  const restored = useRef<number>();
  const visible = useRef(active);
  visible.current = active;

  const adapter = useMemo<ViewerSessionAdapter<Snapshot>>(() => ({
    capture() {
      const index = current.current;
      const position = positions.current.get(index);
      return position ? { index, ...position } : null;
    },
    restore(snapshot) {
      restored.current = snapshot.index;
      positions.current.set(snapshot.index, snapshot);
    },
    estimateSnapshotBytes: () => 128,
    suspend: () => undefined,
    resume: () => undefined,
    getPinReasons: () => visible.current ? ['active'] : [],
  }), []);
  const { markInteracted, waitForInitialRestore } = useViewerSession({
    ...identity, active, reloadToken, adapter, schemaVersion: 1, viewerKind: 'spreadsheet',
  });

  const armTimeout = useCallback(() => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      worker.current?.terminate();
      setBook(undefined);
      setError('large');
    }, 60_000);
  }, []);

  const select = useCallback((index: number) => {
    current.current = index;
    setIndex(index);
    setError(undefined);
    setSheet(undefined);
    setRequested(undefined);
    setChosen(undefined);
    armTimeout();
    worker.current?.postMessage({ index });
  }, [armTimeout]);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    function fail(reason: 'large' | 'invalid' | 'read') {
      if (signal.aborted) return;
      clearTimeout(timer.current);
      worker.current?.terminate();
      setBook(undefined);
      setError(reason);
    }
    void readSpreadsheet(url, localFileSize, signal, format).then(bytes => {
      if (signal.aborted) return;
      const parser = new Worker(new URL('./spreadsheet.worker.ts', import.meta.url), { type: 'module' });
      worker.current = parser;
      parser.onerror = parser.onmessageerror = () => fail('invalid');
      parser.onmessage = ({ data }: MessageEvent<SpreadsheetReply>) => {
        if (signal.aborted) return;
        // A CSV has no other sheets. Release the source bytes after the first result.
        if (format === 'csv' && !('book' in data)) parser.terminate();
        if ('error' in data) {
          if (data.index === undefined) return fail(data.error);
          if (data.index !== current.current) return;
          clearTimeout(timer.current);
          setError(data.error);
        } else if ('book' in data) {
          setBook(data.book);
          const previous = restored.current;
          select(previous !== undefined && data.book.names[previous] !== undefined ? previous : data.book.active);
        } else if (data.index === current.current) {
          clearTimeout(timer.current);
          setSheet(data.sheet);
        }
      };
      armTimeout();
      parser.postMessage({ bytes, format }, typeof bytes === 'string' ? [] : [bytes.buffer]);
    }).catch(error => fail(error instanceof SpreadsheetTooLargeError ? 'large' : 'read'));
    return () => {
      controller.abort();
      clearTimeout(timer.current);
      worker.current?.terminate();
    };
  }, [url, format, localFileSize, armTimeout, select]);

  const { accountScope, libraryId, nodeId } = identity;
  const viewport = () => root.current?.querySelector<HTMLElement>('[role="grid"]');
  const anchor = (point: Point) => ({
    kind: 'sheet' as const, label: book?.names[index], cell: columnName(point.col) + (point.row + 1),
  });
  const { target, interact } = useReadingActivity({
    accountScope, libraryId, workId: nodeId, itemId: nodeId, active,
    ready: !!book && !!sheet && !error, manualOnly: true, generation: reloadToken, waitForInitialRestore,
    pageKey: `${index}:${chosen?.row}:${chosen?.col}`, viewport,
    read: () => {
      if (!chosen) return;
      const grid = viewport();
      const cell = grid?.querySelector('[role="gridcell"][aria-selected="true"]');
      return inReadingViewport(cell, grid) ? anchor(chosen) : undefined;
    },
    locate: (id, location) => {
      if (!book || !sheet || id !== nodeId || location.kind !== 'sheet' || !location.label || !location.cell) return 'invalid';
      const tab = book.names.indexOf(location.label);
      if (tab < 0) return 'invalid';
      if (tab !== index) {
        select(tab);
        return 'pending';
      }
      const point = resolveVisibleCell(sheet, location.cell);
      if (!point) return 'invalid';
      setChosen(undefined);
      setRequested(point);
      return 'located';
    },
  });
  const selectCell = useCallback((point: Point) => {
    interact();
    setRequested(undefined);
    setChosen(point);
  }, [interact]);

  return <Workbook ref={root} aria-busy={!sheet && !error} onPointerDown={markInteracted} onKeyDown={markInteracted}>
    {error ? <div role="alert">{format === 'csv'
      ? t(error === 'large' ? 'viewer.csv.large' : error === 'read' ? 'viewer.csv.unavailable' : 'viewer.csv.failed')
      : t(error === 'large' ? 'viewer.sheet.large' : error === 'read' ? 'viewer.sheet.unavailable' : 'viewer.sheet.failed')}</div>
      : book && sheet ? <Grid key={index} sheet={sheet} book={book} index={index} initial={positions.current.get(index)}
      requested={requested} onSelect={selectCell} onPosition={position => positions.current.set(index, position)} /> : <div style={{ flex: 1 }} />}
    {(book || format === 'csv') && <div className="footer">
      {format === 'csv' ? <CsvViewModes /> : book && <div className="tabs" role="group" aria-label={t('viewer.sheet.tabs')}>
        {book.names.map((name, i) => <ThemeSelectableButton key={i} aria-pressed={index === i}
          ref={node => { if (node && i === index) node.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }}
          onClick={() => { interact(); if (index !== i) select(i); }}>{name}</ThemeSelectableButton>)}
      </div>}
      {sheet && <span>{t('viewer.sheet.size', { rows: sheet.rows, cols: sheet.cols })}</span>}
      <span>{t('viewer.sheet.readOnly')}</span>
      {sheet && target && <ActivityMarkButton mode="sheet" target={target}
        anchor={() => { const cell = positions.current.get(index); return cell && anchor(cell); }} />}
    </div>}
  </Workbook>;
}

export default function SpreadsheetViewer(props: Props) {
  return <Spreadsheet key={JSON.stringify([props.url, props.reloadToken, props.format])} {...props} />;
}

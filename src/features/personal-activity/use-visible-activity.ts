import { useEffect, useLayoutEffect, useReducer, useRef, type RefObject } from 'react';
import { observeFileLabelNodes } from '@/features/file-labels/services/observe-file-label-nodes';
import { useActivitySummaries } from './hooks';

// Use the same stable row identity as the file-label dots. A video folder
// may be represented by its underlying media node in the player.
interface Row { id: number; workId?: number }
const PAGE_SIZE = 48;
const EMPTY: readonly number[] = [];

export function activityPages(rows: readonly Row[], nearby: readonly number[]) {
  const visibleIds = new Set(nearby);
  const pages = new Set<number>();
  rows.forEach(({ id }, index) => {
    if (visibleIds.has(id)) pages.add(Math.floor(index / PAGE_SIZE));
  });
  if (!pages.size) pages.add(0);
  return [...new Set([...pages].flatMap(page =>
    rows.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE).map(row => row.workId ?? row.id)))];
}

export function useVisibleActivity(
  viewport: RefObject<HTMLElement | null>, libraryId: number | null, active: boolean,
  rows: readonly Row[], parentWorkId?: number,
) {
  const observe = active && rows.length > PAGE_SIZE;
  const nearby = useRef(EMPTY);
  const [, refresh] = useReducer((revision: number) => revision + 1, 0);
  const current = useRef(rows);
  useLayoutEffect(() => { current.current = rows; }, [rows]);

  useEffect(() => {
    const element = viewport.current;
    if (!observe || !element?.ownerDocument?.defaultView) return;
    return observeFileLabelNodes(element, ids => {
      // A scroll through one page should not rerender the entire archive.
      // Keep the latest identities for a subsequent sort or page replacement.
      const previous = activityPages(current.current, nearby.current);
      nearby.current = ids;
      if (activityPages(current.current, ids).join(',') !== previous.join(',')) refresh();
    });
  }, [observe, viewport, libraryId]);
  const ids = active && libraryId ? activityPages(rows, nearby.current) : EMPTY;
  return useActivitySummaries(libraryId ?? undefined, ids, parentWorkId);
}

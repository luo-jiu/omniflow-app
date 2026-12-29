import { useCallback, useLayoutEffect, useReducer, useRef, useState } from 'react';
import { useWorkspaceViewerInput } from '@/contexts/viewer-input.context';
import { queryActivityMarks, subscribeActivityMarks, type ActivityMarkGroup } from '@/features/personal-activity';

const PAGE_SIZE = 20;
interface MarkPage {
  groups: ActivityMarkGroup[];
  hasMore: boolean;
  offset: number;
}

const empty: MarkPage = { groups: [], hasMore: false, offset: 0 };

// Load more by *work*, never split a work's marks across pages. On return recheck
// the whole loaded range so removing a group cannot shift the next page past us.
export function useMarkGroups(libraryId: number, active: boolean, revision: number, workId?: number) {
  const { window: host } = useWorkspaceViewerInput();
  const [page, setPage] = useState(empty);
  const [status, setStatus] = useState<'loading' | 'ready' | 'failed' | 'more'>('loading');
  const [change, refresh] = useReducer(n => n + 1, 0);
  const request = useRef<symbol>();
  const offset = useRef(0);

  const load = useCallback(async (previous?: MarkPage, silent = false) => {
    const id = request.current = Symbol();
    const groups = new Map(previous?.groups.map(group => [group.workId, group]));
    const needed = previous ? previous.offset + PAGE_SIZE : Math.max(PAGE_SIZE, offset.current);
    let start = previous?.offset ?? 0;
    if (!silent) setStatus(previous ? 'more' : 'loading');
    try {
      let hasMore = false;
      do {
        const next = await queryActivityMarks(libraryId, workId ? { workId }
          : { offset: start, limit: Math.min(100, needed - start) });
        if (id !== request.current) return;
        if (next.hasMore && !next.groups.length) throw new Error('Invalid mark page');
        for (const group of next.groups) groups.set(group.workId, group);
        start += next.groups.length;
        hasMore = !workId && next.hasMore;
      } while (!previous && hasMore && start < offset.current);
      offset.current = start;
      setPage({ groups: [...groups.values()], hasMore, offset: start });
      setStatus('ready');
    } catch {
      if (id !== request.current) return;
      // A failure may indicate revoked access. Never leave stale names visible.
      setPage(empty);
      setStatus('failed');
    } finally {
      if (request.current === id) request.current = undefined;
    }
  }, [libraryId, workId]);

  useLayoutEffect(() => {
    if (!active) return;
    void load();
    const unsubscribe = subscribeActivityMarks(libraryId, refresh);
    host?.addEventListener('focus', refresh);
    // Check remote changes and access revocation even while this pane stays open.
    const check = host?.setInterval(() => {
      if (!request.current && host.document.visibilityState === 'visible') void load(undefined, true);
    }, 30_000);
    return () => {
      request.current = undefined;
      unsubscribe();
      host?.removeEventListener('focus', refresh);
      host?.clearInterval(check);
    };
  }, [active, host, libraryId, change, revision, load]);

  return { ...page, status, refresh, loadMore: () => { if (status === 'ready' && page.hasMore) void load(page); } };
}

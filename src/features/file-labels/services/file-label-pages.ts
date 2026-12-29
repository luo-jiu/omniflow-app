import { ApiResponseError, resolveApiFailureKind } from '@/service/request/api-error';
import { queryFileLabelChildren, queryFileLabelResults, type FileLabelResult } from './file-label-results.api';

export interface LabelPage {
  parentId: number | null;
  keyword: string;
  entries: FileLabelResult[];
  loading: boolean;
  stale?: boolean;
  cursor?: string;
  request?: symbol;
  error?: string;
  invalidFilter?: boolean;
}

export function labelPageKey(parentId: number | null, keyword: string) {
  return JSON.stringify([parentId, keyword]);
}

/** One instance per label, account, library and revision. A branch can also be a navigation destination. */
export function createLabelPages(libraryId: number, labelId: number, revision = 0, restoreLengths?: ReadonlyMap<string, number>) {
  let pages = new Map<string, LabelPage>();
  const removedLabels = new Set<number>();
  const listeners = new Set<() => void>();

  function publish(key: string, page: LabelPage) {
    pages = new Map(pages).set(key, page);
    for (const listener of listeners) listener();
  }

  // A tree revision can affect children even when the parent metadata is unchanged.
  // Keep the visible rows and let expanded branches re-read on demand.
  function invalidateChildren() {
    if (!pages.size) return;
    const next = new Map(pages);
    for (const [key, page] of pages) {
      if (page.parentId === null) continue;
      if (page.loading && !page.entries.length) next.delete(key);
      else next.set(key, { ...page, stale: true, loading: false, request: undefined, error: undefined });
    }
    pages = next;
    for (const listener of listeners) listener();
  }

  async function load(parentId: number | null, keyword: string, more = false) {
    const key = labelPageKey(parentId, keyword);
    const previous = pages.get(key);
    if (previous && (previous.request || (!previous.stale && !previous.error && !(more && previous.cursor)))) return;
    // Keep unfiltered directory pages for Back, but only the latest search per directory.
    if (keyword) {
      for (const [oldKey, old] of pages) {
        if (oldKey !== key && old.parentId === parentId && old.keyword) {
          pages = new Map(pages);
          pages.delete(oldKey);
        }
      }
    }
    const replacing = previous?.stale;
    const pending: LabelPage = {
      parentId, keyword, entries: previous?.entries ?? [], cursor: previous?.cursor,
      loading: !replacing, request: Symbol(),
    };
    publish(key, pending);
    const entries = new Map((replacing ? [] : pending.entries).map(entry => [entry.id, entry]));
    let cursor = replacing ? undefined : pending.cursor;
    try {
      // Keep the page loading until its previous length is available, so scroll restoration
      // runs only after enough rows exist. Hidden branches are still read on demand.
      const restoreLength = Math.max(restoreLengths?.get(key) ?? 0, replacing ? pending.entries.length : 0);
      for (;;) {
        const page = parentId !== null
          ? await queryFileLabelChildren(libraryId, parentId, cursor, keyword)
          : labelId > 0 ? await queryFileLabelResults(libraryId, labelId, cursor, keyword) : { entries: [] };
        if (pages.get(key)?.request !== pending.request) return;
        const previousSize = entries.size;
        for (const entry of page.entries) entries.set(entry.id, entry);
        if (parentId === null) for (const removed of removedLabels) entries.delete(removed);
        cursor = page.nextCursor;
        if (!cursor || entries.size >= restoreLength || entries.size === previousSize) break;
      }
      publish(key, { ...pending, entries: [...entries.values()], cursor, loading: false, request: undefined });
    } catch (error) {
      const current = pages.get(key);
      if (current && current.request === pending.request) {
        if (error instanceof ApiResponseError && resolveApiFailureKind(error) === 'invalid-file-label') {
          publish(key, { parentId, keyword, entries: [], loading: false, invalidFilter: true, error: 'INVALID_FILE_LABEL' });
          return;
        }
        const retained = replacing ? { stale: true } : { entries: [...entries.values()], cursor };
        publish(key, { ...current, ...retained, loading: false, request: undefined, error: error instanceof Error ? error.message : '读取节点失败' });
      }
    }
  }

  function removeLabel(ids: number | readonly number[]) {
    const removed = typeof ids === 'number' ? [ids] : ids;
    if (!removed.length) return;
    for (const id of removed) removedLabels.add(id);
    const next = new Map(pages);
    for (const [key, page] of pages) {
      if (page.parentId !== null) continue;
      const entries = page.entries.filter(entry => !removedLabels.has(entry.id));
      if (entries.length !== page.entries.length) next.set(key, { ...page, entries });
    }
    pages = next;
    for (const listener of listeners) listener();
  }

  return {
    revision,
    invalidateChildren,
    removeLabel,
    snapshot: () => pages,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    load,
  };
}

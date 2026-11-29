import { queryFileLabelChildren, queryFileLabelResults, type FileLabelResult } from './file-label-results.api';

export interface LabelPage {
  parentId: number | null;
  keyword: string;
  entries: FileLabelResult[];
  loading: boolean;
  cursor?: string;
  request?: symbol;
  error?: string;
}

export function labelPageKey(parentId: number | null, keyword: string) {
  return JSON.stringify([parentId, keyword]);
}

/** One instance per label, account, library and revision. A branch can also be a navigation destination. */
export function createLabelPages(libraryId: number, labelId: number, revision = 0) {
  let pages = new Map<string, LabelPage>();
  const removedLabels = new Set<number>();
  const listeners = new Set<() => void>();

  function publish(key: string, page: LabelPage) {
    pages = new Map(pages).set(key, page);
    for (const listener of listeners) listener();
  }

  async function load(parentId: number | null, keyword: string, more = false) {
    const key = labelPageKey(parentId, keyword);
    const previous = pages.get(key);
    if (previous && (previous.loading || (!previous.error && !(more && previous.cursor)))) return;
    // Keep unfiltered directory pages for Back, but only the latest search per directory.
    if (keyword) {
      for (const [oldKey, old] of pages) {
        if (oldKey !== key && old.parentId === parentId && old.keyword) {
          pages = new Map(pages);
          pages.delete(oldKey);
        }
      }
    }
    const pending: LabelPage = { parentId, keyword, entries: previous?.entries ?? [], cursor: previous?.cursor, loading: true, request: Symbol() };
    publish(key, pending);
    try {
      const page = parentId !== null
        ? await queryFileLabelChildren(libraryId, parentId, pending.cursor, keyword)
        : labelId > 0 ? await queryFileLabelResults(libraryId, labelId, pending.cursor, keyword) : { entries: [] };
      if (pages.get(key)?.request !== pending.request) return;
      const entries = new Map(pending.entries.map(entry => [entry.id, entry]));
      for (const entry of page.entries) entries.set(entry.id, entry);
      if (parentId === null) for (const removed of removedLabels) entries.delete(removed);
      publish(key, { ...pending, entries: [...entries.values()], cursor: page.nextCursor, loading: false, request: undefined });
    } catch (error) {
      const current = pages.get(key);
      if (current && current.request === pending.request) {
        publish(key, { ...current, loading: false, request: undefined, error: error instanceof Error ? error.message : '读取节点失败' });
      }
    }
  }

  function removeLabel(id: number) {
    removedLabels.add(id);
    const next = new Map(pages);
    for (const [key, page] of pages) {
      if (page.parentId === null && page.entries.some(entry => entry.id === id)) {
        next.set(key, { ...page, entries: page.entries.filter(entry => entry.id !== id) });
      }
    }
    pages = next;
    for (const listener of listeners) listener();
  }

  return {
    revision,
    removeLabel,
    snapshot: () => pages,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    load,
  };
}

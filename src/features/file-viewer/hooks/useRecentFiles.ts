import { useCallback, useEffect, useMemo, useState } from 'react';
import { queryLibraryNodeMetadata, type FileLabelResult } from '@/features/file-labels/services/file-label-results.api';
import { libraryWindowScope } from '@/service/library-window-changes';
import {
  invalidateRecentFileMetadata, readRecentFileVisits, removeRecentFileVisits,
  restoreRecentFileVisit, subscribeRecentFileVisits, type RecentFileEntry, type RecentFileVisit,
} from '../services/recent-files';

interface RecentPage {
  scope: string;
  entries: RecentFileEntry[];
  loading: boolean;
  error: string | null;
}

export function useRecentFiles(accountScope: string | null, backendScope: string, libraryId: number, active = true) {
  const scope = libraryWindowScope(accountScope, backendScope, libraryId);
  const metadata = useMemo(() => scope ? new Map<number, FileLabelResult>() : null, [scope]);
  const [page, setPage] = useState<RecentPage | null>(null);

  useEffect(() => {
    if (!scope || !metadata) return;
    const cache = metadata;
    let generation = 0;
    async function load(key: string) {
      const ticket = ++generation;
      if (!active) return;
      try {
        const visits = readRecentFileVisits(key);
        const show = (loading: boolean, error: string | null) => {
          const resolved = new Map(cache);
          setPage(previous => {
            // Keep known rows in place while rechecking a rename or move in the same library.
            const previousRows = loading && previous?.scope === key
              ? new Map(previous.entries.map(row => [row.id, row])) : null;
            const entries = visits.flatMap(({ id, openedAt }) => {
              const node = resolved.get(id) ?? previousRows?.get(id);
              return node ? [{ ...node, openedAt }] : [];
            });
            return { scope: key, entries, loading, error };
          });
        };
        const missing = visits.filter(row => !cache.has(row.id));
        const ids = new Set(visits.map(row => row.id));
        for (const id of cache.keys()) if (!ids.has(id)) cache.delete(id);
        show(missing.length > 0, null);
        const absent: RecentFileVisit[] = [];
        let error: string | null = null;
        for (let i = 0; i < missing.length; i += 4) {
          const batch = missing.slice(i, i + 4);
          const results = await Promise.allSettled(batch.map(row => queryLibraryNodeMetadata(libraryId, row.id)));
          if (generation !== ticket) return;
          for (const [j, result] of results.entries()) {
            if (result.status === 'rejected') {
              error = result.reason instanceof Error ? result.reason.message : '读取最近打开的项目失败';
            } else if (result.value) {
              cache.set(batch[j].id, result.value);
            } else {
              absent.push(batch[j]);
            }
          }
          show(i + batch.length < missing.length, error);
        }
        // An authorized empty node result confirms absence. A failed read leaves the visit available for retry.
        if (absent.length) await removeRecentFileVisits(key, absent);
      } catch (error) {
        if (generation === ticket) setPage({ scope: key, entries: [], loading: false,
          error: error instanceof Error ? error.message : '读取最近打开的项目失败' });
      }
    }
    const unsubscribe = subscribeRecentFileVisits(scope, metadataChanged => {
      if (metadataChanged) cache.clear();
      void load(scope);
    });
    void load(scope);
    return () => { generation++; unsubscribe(); };
  }, [scope, libraryId, active, metadata]);

  const remove = useCallback(async (entry: RecentFileEntry) => {
    if (scope && entry.libraryId === libraryId) await removeRecentFileVisits(scope, [entry]);
  }, [scope, libraryId]);
  const restore = useCallback(async (entry: RecentFileEntry) => {
    if (scope && entry.libraryId === libraryId) await restoreRecentFileVisit(scope, entry);
  }, [scope, libraryId]);
  const refresh = useCallback(() => { if (scope) invalidateRecentFileMetadata(scope); }, [scope]);
  const current = active && page?.scope === scope ? page : null;
  return {
    entries: current?.entries ?? [], loading: current?.loading ?? Boolean(active && scope), error: current?.error ?? null,
    remove, restore, refresh,
  };
}

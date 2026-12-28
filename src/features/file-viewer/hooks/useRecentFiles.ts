import { useCallback, useEffect, useMemo, useState } from 'react';
import { queryLibraryNodeMetadata, type FileLabelResult } from '@/features/file-labels/services/file-label-results.api';
import { libraryWindowScope } from '@/service/library-window-changes';
import {
  invalidateRecentFileMetadata, readRecentFileVisits, removeRecentFileVisits,
  subscribeRecentFileVisits, type RecentFileEntry, type RecentFileVisit,
} from '../services/recent-files';

interface RecentPage {
  scope: string;
  entries: RecentFileEntry[];
  loading: boolean;
  error: string | null;
}

const MAX_REQUESTS = 4;

function readError(error: unknown) {
  return error instanceof Error && error.message ? error.message : '读取最近打开的项目失败';
}

export function useRecentFiles(accountScope: string | null, backendScope: string, libraryId: number, active = true, onInvalidate?: () => void) {
  const scope = libraryWindowScope(accountScope, backendScope, libraryId);
  const metadata = useMemo(() => scope ? {
    cache: new Map<number, { node: FileLabelResult; fresh: boolean }>(),
    inFlight: new Set<Promise<void>>(),
  } : null, [scope]);
  const [page, setPage] = useState<RecentPage | null>(null);

  useEffect(() => {
    if (!scope || !metadata) return;
    const { cache, inFlight } = metadata;
    let generation = 0;
    let frame: number | undefined;
    function cancelFrame() {
      if (frame !== undefined) cancelAnimationFrame(frame);
      frame = undefined;
    }
    async function load(key: string) {
      const ticket = ++generation;
      cancelFrame();
      if (!active) return;
      try {
        const visits = readRecentFileVisits(key);
        const missing = visits.filter(row => !cache.get(row.id)?.fresh);
        const ids = new Set(visits.map(row => row.id));
        for (const id of cache.keys()) if (!ids.has(id)) cache.delete(id);
        const absent: RecentFileVisit[] = [];
        let error: string | null = null;
        const show = (loading: boolean) => {
          const entries = visits.flatMap(({ id, openedAt }) => {
            const node = cache.get(id)?.node;
            return node ? [{ ...node, openedAt }] : [];
          });
          setPage({ scope: key, entries, loading, error });
        };
        show(missing.length > 0);
        if (!missing.length) return;

        // Let same-turn invalidations and StrictMode effect replay retire this load before issuing IPC.
        await Promise.resolve();
        if (generation !== ticket) return;

        const read = async (row: RecentFileVisit) => {
          try {
            const node = await queryLibraryNodeMetadata(libraryId, row.id);
            if (generation !== ticket) return;
            if (node) cache.set(row.id, { node, fresh: true });
            else {
              cache.delete(row.id);
              absent.push(row);
            }
          } catch (reason) {
            if (generation !== ticket) return;
            error = readError(reason);
          }
          // Publish in visit order at most once per frame, even when many requests settle together.
          if (typeof requestAnimationFrame === 'undefined') show(true);
          else if (frame === undefined) frame = requestAnimationFrame(() => {
            frame = undefined;
            if (generation === ticket) show(true);
          });
        };
        // A slow item occupies one slot only. Outstanding reads still count against the limit on refresh.
        const requests: Promise<void>[] = [];
        for (const row of missing) {
          while (inFlight.size >= MAX_REQUESTS) {
            await Promise.race(inFlight);
            if (generation !== ticket) return;
          }
          const request: Promise<void> = read(row).finally(() => inFlight.delete(request));
          inFlight.add(request);
          requests.push(request);
        }
        await Promise.all(requests);
        if (generation !== ticket) return;
        cancelFrame();
        show(false);
        // An authorized empty node result confirms absence. A failed read leaves the visit available for retry.
        if (absent.length) await removeRecentFileVisits(key, absent);
      } catch (error) {
        if (generation === ticket) setPage(previous => ({
          scope: key, entries: previous?.scope === key ? previous.entries : [], loading: false, error: readError(error),
        }));
      }
    }
    const unsubscribe = subscribeRecentFileVisits(scope, metadataChanged => {
      if (metadataChanged) {
        // Keep known rows visible until a fresh read confirms a change or removal.
        for (const item of cache.values()) item.fresh = false;
        onInvalidate?.();
      }
      void load(scope);
    });
    void load(scope);
    return () => { generation++; cancelFrame(); unsubscribe(); };
  }, [scope, libraryId, active, metadata, onInvalidate]);

  const remove = useCallback(async (entries: readonly RecentFileEntry[]) => {
    if (scope && entries.length && entries.every(entry => entry.libraryId === libraryId)) await removeRecentFileVisits(scope, entries);
  }, [scope, libraryId]);
  const refresh = useCallback(() => { if (scope) invalidateRecentFileMetadata(scope); }, [scope]);
  // Keep keyed rows mounted while hidden. Only the active page reads new metadata.
  const current = page?.scope === scope ? page : null;
  return {
    entries: current?.entries ?? [], loading: current?.loading ?? Boolean(active && scope), error: current?.error ?? null,
    remove, refresh,
  };
}

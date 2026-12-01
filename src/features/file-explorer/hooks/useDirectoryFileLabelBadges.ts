import { useEffect, useMemo, useReducer, useState, type RefObject } from 'react';
import { API_CONFIG } from '@/config/api';
import { observeFileLabelNodes } from '@/features/file-labels/services/observe-file-label-nodes';
import { readNodeFileLabelBadges, type FileLabelBadge } from '@/features/tag-management/services/tag.api';
import { runtimeLogger } from '@/utils/runtimeLogger';
import { matchesLibraryMutationScope, subscribeLibraryNodesMutated } from '../services/node-mutation-events';

const BATCH_SIZE = 100;

export function useDirectoryFileLabelBadges(
  container: RefObject<HTMLDivElement>,
  libraryId: number,
  accountScope: string | null,
  enabled: boolean,
) {
  const cache = useMemo(() => ({
    libraryId,
    accountScope,
    badges: new Map<number, readonly FileLabelBadge[]>(),
    fresh: new Set<number>(),
    requests: new Map<number, symbol>(),
    retry: undefined as ReturnType<typeof setTimeout> | undefined,
  }), [accountScope, libraryId]);
  const [nearbyNodes, setNearbyNodes] = useState<{ owner: typeof cache; ids: readonly number[] }>();
  const [version, refresh] = useReducer((current: number) => current + 1, 0);

  useEffect(() => {
    const root = container.current;
    if (!enabled || cache.accountScope === null || !root) return;
    return observeFileLabelNodes(root, ids => setNearbyNodes({ owner: cache, ids }));
  }, [cache, container, enabled]);

  useEffect(() => {
    return () => {
      cache.requests.clear();
      clearTimeout(cache.retry);
      cache.retry = undefined;
    };
  }, [cache, enabled]);

  useEffect(() => subscribeLibraryNodesMutated(event => {
    if (!event.fileLabelsChanged || !matchesLibraryMutationScope(event, cache.accountScope, API_CONFIG.BASE_URL, cache.libraryId)) return;
    if (event.nodeId) {
      cache.fresh.delete(event.nodeId);
      cache.requests.delete(event.nodeId);
    } else {
      cache.fresh.clear();
      cache.requests.clear();
    }
    refresh();
  }), [cache]);

  useEffect(() => {
    if (!enabled || cache.accountScope === null || cache.libraryId <= 0 || nearbyNodes?.owner !== cache) return;
    const missing = nearbyNodes.ids.filter(id => id > 0 && !cache.fresh.has(id) && !cache.requests.has(id));
    for (let i = 0; i < missing.length; i += BATCH_SIZE) {
      const ids = missing.slice(i, i + BATCH_SIZE);
      const request = Symbol();
      ids.forEach(id => cache.requests.set(id, request));
      void readNodeFileLabelBadges(cache.libraryId, ids).then(entries => {
        const byId = new Map(entries.map(entry => [entry.nodeId, entry.tags]));
        let updated = false;
        for (const id of ids) {
          if (cache.requests.get(id) !== request) continue;
          cache.requests.delete(id);
          cache.badges.set(id, byId.get(id) ?? []);
          cache.fresh.add(id);
          updated = true;
        }
        if (updated) refresh();
      }).catch(error => {
        if (!ids.some(id => cache.requests.get(id) === request)) return;
        for (const id of ids) {
          if (cache.requests.get(id) === request) cache.requests.delete(id);
        }
        if (cache.retry === undefined) cache.retry = setTimeout(() => {
          cache.retry = undefined;
          refresh();
        }, 10000);
        runtimeLogger.warn('目录文件标签加载失败:', error);
      });
    }
  }, [cache, enabled, nearbyNodes, version]);

  return cache.badges;
}

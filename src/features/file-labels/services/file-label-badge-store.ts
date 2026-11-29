import { readNodeFileLabelBadges, type FileLabelBadge } from '@/features/tag-management/services/tag.api';
import { runtimeLogger } from '@/utils/runtimeLogger';

const BATCH_SIZE = 100;
const CACHE_LIMIT = 1024;
const MAX_AGE_MS = 15_000;

const emptyBadges: readonly FileLabelBadge[] = [];

export function createFileLabelBadgeStore(libraryId: number) {
  const entries = new Map<number, { tags: readonly FileLabelBadge[]; nextReadAt: number }>();
  const pending = new Map<number, symbol>();
  const queued = new Set<number>();
  const listeners = new Set<() => void>();
  let flushScheduled = false;
  let version = 0;
  let invalidationVersion = 0;

  const publish = () => {
    version += 1;
    listeners.forEach(listener => listener());
  };

  const read = (ids: number[]) => {
    const request = Symbol();
    ids.forEach(id => pending.set(id, request));
    void readNodeFileLabelBadges(libraryId, ids).then(result => {
      const byId = new Map(result.map(entry => [entry.nodeId, entry.tags]));
      const nextReadAt = Date.now() + MAX_AGE_MS;
      let changed = false;
      for (const id of ids) {
        if (pending.get(id) !== request) continue;
        pending.delete(id);
        entries.delete(id);
        entries.set(id, { tags: byId.get(id) ?? emptyBadges, nextReadAt });
        changed = true;
      }
      const excess = entries.size - CACHE_LIMIT;
      if (excess > 0) {
        const oldest = entries.keys();
        for (let index = 0; index < excess; index += 1) entries.delete(oldest.next().value!);
      }
      if (changed) publish();
    }).catch(error => {
      for (const id of ids) {
        if (pending.get(id) !== request) continue;
        pending.delete(id);
      }
      runtimeLogger.warn('读取查看器文件标签失败:', error);
    });
  };

  return {
    badgesByNode: { get: (nodeId: number) => entries.get(nodeId)?.tags },
    getVersion: () => version,
    getInvalidationVersion: () => invalidationVersion,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    ensure(nodeIds: readonly number[]) {
      const now = Date.now();
      for (const id of nodeIds) {
        if (Number.isSafeInteger(id) && id > 0 && !pending.has(id) && (entries.get(id)?.nextReadAt ?? 0) <= now) queued.add(id);
      }
      if (flushScheduled || queued.size === 0) return;
      flushScheduled = true;
      queueMicrotask(() => {
        flushScheduled = false;
        const ids = [...queued];
        queued.clear();
        for (let offset = 0; offset < ids.length; offset += BATCH_SIZE) read(ids.slice(offset, offset + BATCH_SIZE));
      });
    },
    invalidate(nodeId?: number) {
      if (nodeId !== undefined) {
        const entry = entries.get(nodeId);
        if (entry) entry.nextReadAt = 0;
        const wasPending = pending.delete(nodeId);
        if (!entry && !wasPending) return false;
      } else {
        entries.forEach(entry => { entry.nextReadAt = 0; });
        pending.clear();
      }
      invalidationVersion += 1;
      publish();
      return true;
    },
    reset() {
      entries.clear();
      pending.clear();
      queued.clear();
      invalidationVersion += 1;
      publish();
    },
  };
}

export type FileLabelBadgeStore = ReturnType<typeof createFileLabelBadgeStore>;

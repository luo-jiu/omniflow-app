import type { ActivitySummary } from '../types';
import { activityScope, queryActivity, validId } from './activity.api';

const capacity = 2048;
export const freshness = 30_000;
const cache = new Map<string, { expiry: number; value: Promise<ActivitySummary | undefined> }>();
type Pending = { id: number; resolve: (summary?: ActivitySummary) => void };
const batches = new Map<string, Pending[]>();

// A single tick can include many cards, tracks and split panes. Share in-flight
// reads as well as final values, and never republish stale completions after clear.
export function read(scope: string, libraryId: number, id: number, parentWorkId?: number) {
  if (!scope || !validId(id)) return Promise.resolve(undefined);
  const batchKey = scope + '/' + (parentWorkId ?? '');
  const key = batchKey + '/' + id;
  const entry = cache.get(key);
  if (entry && entry.expiry > Date.now()) return entry.value;
  const value: Promise<ActivitySummary | undefined> = new Promise<ActivitySummary | undefined>(resolve => {
    const queue = batches.get(batchKey);
    if (queue) {
      queue.push({ id, resolve });
      return;
    }
    const pending: Pending[] = [{ id, resolve }];
    batches.set(batchKey, pending);
    queueMicrotask(() => {
      batches.delete(batchKey);
      for (let start = 0; start < pending.length; start += 100) {
        const page = pending.slice(start, start + 100);
        void queryActivity(libraryId, page.map(p => p.id), parentWorkId, scope).then(result => {
          const rows = new Map(result.summaries.map(row => [row.workId, { ...row, generation: result.generation, enabled: result.enabled }]));
          page.forEach(p => p.resolve(rows.get(p.id)));
        }, () => page.forEach(p => p.resolve()));
      }
    });
  }).then(row => {
    if (cache.get(key)?.value !== value) return;
    if (!row) cache.delete(key);
    return row;
  });
  cache.set(key, { expiry: Date.now() + freshness, value });
  if (cache.size > capacity) cache.delete(cache.keys().next().value!);
  return value;
}

export function invalidate(scope: string, workId?: number) {
  for (const key of cache.keys()) {
    if (key.startsWith(scope + '/') && (!workId || key === scope + '//' + workId || key.startsWith(scope + '/' + workId + '/'))) {
      cache.delete(key);
    }
  }
}

/** A window without an active channel can miss other windows' changes.
 * Let in-flight readers finish, but recheck the next visible page on return. */
export function expireActivityPage(scope: string) {
  for (const [key, entry] of cache) {
    if (key.startsWith(scope + '/')) entry.expiry = 0;
  }
}

export async function loadActivitySummary(libraryId: number, workId: number, parentWorkId?: number) {
  const scope = activityScope(libraryId);
  const row = await read(scope, libraryId, workId, parentWorkId);
  return scope === activityScope(libraryId) ? row : undefined;
}

if (typeof window !== 'undefined') {
  window.addEventListener?.('omniflow:auth-session-cleared', () => cache.clear());
}

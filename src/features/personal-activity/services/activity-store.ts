import type { ActivitySummary } from '../types';
import { activityRequest, activityScope, validId, type ActivityControl, type ActivityParents } from './activity.api';
import { freshness, read } from './activity-cache';
export { loadActivitySummary } from './activity-cache';
import { notifyActivity, subscribeActivity } from './changes';

export function observeActivity(libraryId: number, ids: readonly number[], parentWorkId: number | undefined,
  apply: (rows: ReadonlyMap<number, ActivitySummary>) => void) {
  const scope = activityScope(libraryId);
  if (!scope || !ids.length) return () => {};
  let sequence = 0;
  let lastRead = 0;
  const refresh = () => {
    if (scope !== activityScope(libraryId)) return;
    lastRead = Date.now();
    const request = ++sequence;
    void Promise.all(ids.map(id => read(scope, libraryId, id, parentWorkId))).then(values => {
      if (sequence !== request || scope !== activityScope(libraryId)) return;
      const next = new Map<number, ActivitySummary>();
      for (const value of values) if (value) next.set(value.workId, value);
      apply(next);
    });
  };
  const stop = subscribeActivity(libraryId, change => {
    if (change.type === 'marks' || (change.workId && !(parentWorkId ? parentWorkId === change.workId : ids.includes(change.workId)))) return;
    // All subscribers invalidate first. Then the microtask coalesces their fresh reads.
    const request = ++sequence;
    queueMicrotask(() => { if (request === sequence) refresh(); });
  });
  const check = () => {
    if (Date.now() - lastRead >= freshness && document.visibilityState === 'visible') refresh();
  };
  const timer = setInterval(check, freshness);
  window.addEventListener('focus', check);
  refresh();
  return () => {
    sequence++;
    stop();
    clearInterval(timer);
    window.removeEventListener('focus', check);
  };
}

export function changedActivity(scope: string, workId?: number, action?: ControlAction) {
  notifyActivity(scope, { type: action ? 'control' : 'progress', workId, action });
}

/** Invalidate the projected cards. A chapter clear never clears its ancestors. */
export function refreshActivityParents(scope: string, { parentWorkId, parentWorkIds }: ActivityParents) {
  const ancestors = new Set(Array.isArray(parentWorkIds) ? parentWorkIds : []);
  if (validId(parentWorkId)) ancestors.add(parentWorkId);
  for (const id of ancestors) if (validId(id)) changedActivity(scope, id);
}

export type ControlAction = 'complete' | 'uncomplete' | 'clear' | 'pause' | 'resume';

export async function controlActivity(libraryId: number, action: ControlAction, workId?: number) {
  const scope = activityScope(libraryId);
  if ((action === 'complete' || action === 'uncomplete' || workId !== undefined) && !validId(workId)) {
    throw new Error('Invalid activity work');
  }
  const result = await activityRequest<ActivityControl>(libraryId, 'control', { action, workId }, scope);
  if (typeof result?.enabled !== 'boolean' || !Number.isSafeInteger(result.generation)) throw new Error('Invalid control response');
  notifyActivity(scope, { type: 'control', workId, action, generation: result.generation });
  refreshActivityParents(scope, result);
  if (action === 'clear' && Array.isArray(result.clearedChapters)) {
    for (const id of result.clearedChapters) if (validId(id)) changedActivity(scope, id, 'clear');
  }
  return result;
}

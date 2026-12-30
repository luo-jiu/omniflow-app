import { ApiResponseError } from '@/service/request/api-error';
import type { ActivityProgress, ActivityTarget } from '../types';
import { activityRequest, activityScope, validId, type ActivityParents } from './activity.api';
import { changedActivity, refreshActivityParents } from './activity-store';
import { freshness, invalidate, loadActivitySummary, trackActivityWrite } from './activity-cache';
import { subscribeActivity } from './changes';

type Baseline = { version: string; generation: number; clearVersion: number; enabled: boolean };
type Session = {
  scope: string;
  version?: string;
  retired?: boolean;
  recheckAt: number;
  baseline: Promise<Baseline | undefined>;
  unsubscribe: () => void;
};
const sessions = new Map<string, Session>();
const sessionKey = ({ libraryId, workId, itemId }: ActivityTarget, sessionId: string) =>
  JSON.stringify([libraryId, workId, itemId, sessionId]);

async function capture(target: ActivityTarget, scope: string) {
  const { libraryId, workId, itemId } = target;
  const [work, source] = await Promise.all([loadActivitySummary(libraryId, workId), loadActivitySummary(libraryId, itemId)]);
  if (!work || !source || work.generation === undefined || work.enabled === undefined || scope !== activityScope(libraryId)) return;
  return { version: source.version, generation: work.generation, clearVersion: work.clearVersion, enabled: work.enabled };
}

/** A tab handoff may reuse a session only once the original file version is known. */
export function getPreparedVersion(target: ActivityTarget, sessionId: string) {
  const session = sessions.get(sessionKey(target, sessionId));
  return session && !session.retired && session.scope === activityScope(target.libraryId) ? session.version : undefined;
}

/** Freeze the file identity and clear epochs before consumption, never when retrying a checkpoint. */
export function prepareActivity(target: ActivityTarget, sessionId: string, expectedVersion?: string) {
  const { libraryId, workId, itemId } = target;
  const scope = activityScope(libraryId);
  if (!scope || !validId(itemId) || !validId(workId) || !sessionId) return;
  const key = sessionKey(target, sessionId);
  if (sessions.has(key)) return;
  const session: Session = {
    scope, recheckAt: Date.now() + freshness,
    baseline: capture(target, scope).catch(() => undefined).then(baseline => {
      if (expectedVersion !== undefined && baseline?.version !== expectedVersion) {
        session.retired = true;
        session.unsubscribe();
        return;
      }
      session.version = baseline?.version;
      return baseline;
    }),
    unsubscribe: subscribeActivity(libraryId, change => {
      if (change.type === 'control' && (!change.workId || change.workId === workId)
        && change.action !== 'complete' && change.action !== 'uncomplete') {
        session.unsubscribe();
        // The recorder gets a new session ID. Keep a tombstone so a late
        // callback cannot relabel old coverage with a fresh clear epoch.
        session.baseline = Promise.resolve(undefined);
        session.retired = true;
      }
    }),
  };
  sessions.set(key, session);
  if (sessions.size > 64) {
    const [first, stale] = sessions.entries().next().value!;
    stale.unsubscribe();
    sessions.delete(first);
  }
}

type Checkpoint = ActivityProgress & Omit<Baseline, 'enabled'> & { eventId: string; occurredAt: string };
type Pending = { scope: string; event: Checkpoint; attempts: number };

// Re-authorize only future progress. Never replay a rejected event with a new
// generation or transfer an old player's clock to a replacement file.
function refreshBaseline(session: Session, target: ActivityTarget, previous: Baseline) {
  session.recheckAt = Date.now() + freshness;
  invalidate(session.scope, target.workId);
  if (target.itemId !== target.workId) invalidate(session.scope, target.itemId);
  session.baseline = capture(target, session.scope).then(next => {
    if (next && next.version !== previous.version) {
      session.retired = true;
      session.unsubscribe();
      return;
    }
    return next ?? previous;
  }).catch(() => previous);
}
const outbox = new Map<string, Pending>();
let retryTimer: ReturnType<typeof setTimeout> | undefined;

async function deliver(pending: Pending): Promise<void> {
  const { scope, event } = pending;
  if (scope !== activityScope(event.libraryId)) return;
  try {
    const receipt = await activityRequest<ActivityParents & { summary: { workId: number } }>(
      event.libraryId, 'event', event, scope);
    if (receipt.summary?.workId !== event.workId) throw new Error('Invalid activity event receipt');
    changedActivity(scope, event.workId);
    refreshActivityParents(scope, receipt);
  } catch (error) {
    // Strict older servers know comic pages but reject the new optional offset.
    // Keep identity, timestamp, dwell evidence and clear epochs intact.
    if (error instanceof ApiResponseError && error.status === 400 && event.anchor.kind === 'comic'
      && event.anchor.offsetRatio !== undefined && event.anchor.offsetRatio >= 0 && event.anchor.offsetRatio <= 1) {
      const anchor = { ...event.anchor };
      delete anchor.offsetRatio;
      return deliver({ ...pending, event: { ...event, anchor } });
    }
    if (error instanceof ApiResponseError && error.status === 409) {
      const session = sessions.get(sessionKey(event, event.sessionId));
      const current = await session?.baseline;
      if (session && current && scope === session.scope && current.generation === event.generation
        && current.clearVersion === event.clearVersion && current.version === event.version) {
        refreshBaseline(session, event, current);
      }
      throw error;
    }
    if (error instanceof ApiResponseError && error.status >= 400 && error.status < 500
      && error.status !== 408 && error.status !== 429) throw error;
    if (++pending.attempts > 12 || scope !== activityScope(event.libraryId)) return;
    outbox.set(event.eventId, pending);
    if (outbox.size > 128) outbox.delete(outbox.keys().next().value!);
    retryTimer ??= setTimeout(retry, Math.min(60_000, 1500 * 2 ** pending.attempts));
  }
}

function retry() {
  clearTimeout(retryTimer);
  retryTimer = undefined;
  for (const [id, pending] of outbox) {
    outbox.delete(id);
    void deliver(pending).catch(() => undefined);
  }
}

async function currentBaseline(target: ActivityTarget, sessionId: string) {
  const key = sessionKey(target, sessionId);
  const session = sessions.get(key);
  if (!session || session.scope !== activityScope(target.libraryId)) return;
  const captured = session.baseline;
  const baseline = await captured;
  if (captured !== session.baseline || session.retired
    || session.scope !== activityScope(target.libraryId)) return;
  if (!baseline) {
    // A failed initial read cannot safely be backdated with an epoch acquired later.
    if (sessions.get(key) === session) {
      session.unsubscribe();
      sessions.delete(key);
    }
    return 'unavailable' as const;
  }
  if (sessions.get(key) !== session) return;
  return { session, baseline };
}

/** A reading dwell must begin after the file and its clear epoch are known. */
export async function prepareReadingActivity(target: ActivityTarget, sessionId: string) {
  prepareActivity(target, sessionId);
  const current = await currentBaseline(target, sessionId);
  if (current === 'unavailable') return 'retry' as const;
  return current?.baseline.enabled ? 'ready' as const : 'blocked' as const;
}

export function reportActivity(progress: ActivityProgress) {
  return trackActivityWrite(progress, submitActivity(progress));
}

async function submitActivity(progress: ActivityProgress) {
  const { sessionId } = progress;
  const occurredAt = new Date().toISOString();
  prepareActivity(progress, sessionId);
  const current = await currentBaseline(progress, sessionId);
  if (!current || current === 'unavailable' || current.session.retired) return;
  const { session, baseline } = current;
  if (!baseline.enabled) {
    if (Date.now() >= session.recheckAt) refreshBaseline(session, progress, baseline);
    return;
  }
  const { version, generation, clearVersion } = baseline;
  const event = { ...progress, eventId: crypto.randomUUID(), occurredAt, version, generation, clearVersion };
  await deliver({ scope: session.scope, event, attempts: 0 });
}

if (typeof window !== 'undefined') {
  window.addEventListener?.('online', retry);
  window.addEventListener?.('omniflow:auth-session-cleared', () => {
    sessions.forEach(session => session.unsubscribe());
    sessions.clear();
    outbox.clear();
    clearTimeout(retryTimer);
    retryTimer = undefined;
  });
}

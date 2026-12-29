import { expireActivityPage, freshness, invalidate } from './activity-cache';
import type { ControlAction } from './activity-store';
import { activityScope, observeActivitySettings, queryActivity, validId } from './activity.api';

export interface ActivityChange {
  type: 'control' | 'progress' | 'marks';
  workId?: number;
  action?: ControlAction;
  generation?: number;
}

type Listener = (change: ActivityChange) => void;
type Subscription = {
  listeners: Set<Listener>; channel?: BroadcastChannel;
  generation?: number; paused?: boolean; checkAfter: number; stop: () => void;
};
const subscriptions = new Map<string, Subscription>();

function openChannel(scope: string) {
  if (typeof window !== 'undefined' && window.BroadcastChannel) {
    try {
      return new window.BroadcastChannel('omniflow.personal-activity.v1.' + scope);
    } catch {
      // Isolated or closing windows can still refresh through the regular query.
      return;
    }
  }
}

function apply(scope: string, change: ActivityChange) {
  const entry = subscriptions.get(scope);
  if (entry && change.type === 'control' && (change.action === 'pause' || change.action === 'resume')
    && change.generation !== undefined) {
    if (!Number.isSafeInteger(change.generation) || change.generation < (entry.generation ?? 0)) return;
    entry.generation = change.generation;
    entry.paused = change.action === 'pause';
    entry.checkAfter = Date.now() + freshness;
  }
  if (change.type !== 'marks') invalidate(scope, change.workId);
  // Handlers can replace their own subscriptions when resetting a playback session.
  if (entry) [...entry.listeners].forEach(listener => listener(change));
}

// Background playback can outlive every visible page. While paused, refresh
// only the switch and never send the work ID, the playhead or any intervals.
export function checkRecordingResume(libraryId: number) {
  const scope = activityScope(libraryId);
  const entry = subscriptions.get(scope);
  if (!entry?.paused || Date.now() < entry.checkAfter) return;
  entry.checkAfter = Date.now() + freshness;
  void queryActivity(libraryId, [], undefined, scope).catch(() => undefined);
}

/** Share invalidations only. Titles, positions, notes and excerpts never travel on a broadcast channel. */
export function notifyActivity(scope: string, change: ActivityChange) {
  apply(scope, change);
  try {
    const channel = subscriptions.get(scope)?.channel;
    if (channel) channel.postMessage(change);
    else {
      const sender = openChannel(scope);
      try { sender?.postMessage(change); } finally { sender?.close(); }
    }
  } catch {
    // Never prompt the user to repeat a committed write if the window closed.
  }
}

export function subscribeActivity(libraryId: number, listener: Listener) {
  const scope = activityScope(libraryId);
  if (!scope) return () => {};
  let entry = subscriptions.get(scope);
  if (!entry) {
    const listeners = new Set<Listener>();
    const channel = openChannel(scope);
    if (channel) channel.onmessage = ({ data }) => {
      if (!data || !['marks', 'progress', 'control'].includes(data.type) || activityScope(libraryId) !== scope
        || (data.workId !== undefined && !validId(data.workId))) return;
      apply(scope, data);
    };
    const stop = observeActivitySettings(scope, ({ enabled, generation }) => {
      // Only a newer, server-confirmed generation may release a local pause.
      // Reuse the normal resume path to discard old samples and reset baselines.
      if (entry?.paused && enabled && generation > (entry.generation ?? 0)) {
        apply(scope, { type: 'control', action: 'resume', generation });
      }
    });
    entry = { listeners, channel, checkAfter: 0, stop };
    subscriptions.set(scope, entry);
  }
  entry.listeners.add(listener);
  return () => {
    if (entry.listeners.delete(listener) && !entry.listeners.size) {
      entry.channel?.close();
      entry.stop();
      subscriptions.delete(scope);
      // Switching visible pages replaces the subscription in the same turn.
      // Only a genuine gap in cross-window notifications requires a refetch.
      if (entry.channel) queueMicrotask(() => {
        if (!subscriptions.has(scope)) expireActivityPage(scope);
      });
    }
  };
}

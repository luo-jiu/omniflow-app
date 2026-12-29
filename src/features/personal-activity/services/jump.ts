import type { ActivityMark } from '../types';
import { activityScope } from './activity.api';

interface Jump {
  scope: string;
  tabId?: string;
  mark: ActivityMark;
  timer: ReturnType<typeof setTimeout>;
}

// Split panes can show two different episodes of the same work. The tab owns
// the seek, even while its viewer is loading or its surface moves into a window.
const pending = new Map<string | undefined, Jump>();
const listeners = new Set<() => void>();

export function subscribeJump(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function peekActivityJump(libraryId: number | null | undefined, workId: number | null | undefined, tabId?: string) {
  const jump = pending.get(tabId);
  if (!jump || !workId || (jump.mark.workId !== workId && jump.mark.itemId !== workId)) return;
  return jump.scope === activityScope(libraryId) ? jump.mark : undefined;
}

function discard(jump: Jump | undefined) {
  if (!jump || pending.get(jump.tabId) !== jump) return;
  clearTimeout(jump.timer);
  pending.delete(jump.tabId);
  return true;
}

export function consumeActivityJump(mark: ActivityMark) {
  const jump = [...pending.values()].find(entry => entry.mark === mark);
  if (discard(jump)) listeners.forEach(listener => listener());
}

// Only an explicit in-player episode change may move a pending seek. A mark
// opened from the workspace already has the exact destination tab.
export function moveActivityJump(mark: ActivityMark, next: string) {
  const jump = [...pending.values()].find(entry => entry.mark === mark);
  if (!jump?.tabId || jump.tabId === next) return;
  pending.delete(jump.tabId);
  discard(pending.get(next));
  jump.tabId = next;
  pending.set(next, jump);
  listeners.forEach(listener => listener());
}

export function requestActivityJump(libraryId: number, mark: ActivityMark, tabId?: string) {
  const scope = activityScope(libraryId);
  if (mark.invalid || !scope) throw new Error('Invalid activity jump');
  discard(pending.get(tabId));
  const cancel = () => {
    if (discard(jump)) listeners.forEach(listener => listener());
  };
  const jump: Jump = { scope, tabId, mark, timer: setTimeout(cancel, 60_000) };
  pending.set(tabId, jump);
  listeners.forEach(listener => listener());
  return cancel;
}

if (typeof window !== 'undefined') {
  window.addEventListener?.('omniflow:auth-session-cleared', () => {
    for (const jump of pending.values()) discard(jump);
    listeners.forEach(listener => listener());
  });
}

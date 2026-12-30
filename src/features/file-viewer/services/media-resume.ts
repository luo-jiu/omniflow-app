import { loadActivitySummary } from '@/features/personal-activity/services/activity-cache';
import { subscribeActivity } from '@/features/personal-activity/services/changes';
import type { ActivityAnchor } from '@/features/personal-activity/types';
import type { MediaActivitySource } from './media-activity';

export type MediaPosition = Pick<ActivityAnchor, 'seconds' | 'endSeconds'> & { resumeSignal?: AbortSignal };

// A manual next/previous target need not be in the visible page. Share its
// in-flight summary with the cards, but never hold playback on a failed read.
export async function loadMediaResume(source: MediaActivitySource | undefined, scope: 'work' | 'item', pending?: AbortController) {
  if (!source) return;
  const { libraryId, workId, itemId, kind } = source;
  const id = scope === 'item' ? itemId : workId;
  // A signed URL or media metadata can arrive after the summary. A concurrent
  // correction cancels only the automatic seek, never play or a manual mark.
  if (pending) {
    if (pending.signal.aborted) return;
    const stop = subscribeActivity(libraryId, change => {
      if (change.type === 'control' && (!change.workId || change.workId === workId)
        && (change.action === 'clear' || change.action === 'complete')) pending.abort();
    });
    pending.signal.addEventListener('abort', stop, { once: true });
  }
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const row = await Promise.race([
      loadActivitySummary(libraryId, id, scope === 'item' ? workId : undefined, true),
      new Promise<undefined>(resolve => { timer = setTimeout(() => resolve(undefined), 1200); }),
    ]);
    if (pending?.signal.aborted || row?.workId !== id || row.itemId !== itemId || row.anchor?.kind !== kind) return;
    if (row.anchor.seconds !== undefined && Number.isFinite(row.anchor.seconds) && row.anchor.seconds > 0) {
      return pending ? { ...row.anchor, resumeSignal: pending.signal } : row.anchor;
    }
  } catch {
    return undefined;
  } finally {
    clearTimeout(timer);
  }
}

export function validMediaPosition(anchor: MediaPosition, duration: number): anchor is MediaPosition & { seconds: number } {
  const { seconds, endSeconds } = anchor;
  return !anchor.resumeSignal?.aborted && Number.isFinite(duration) && duration > 0 && seconds !== undefined && Number.isFinite(seconds)
    && seconds >= 0 && seconds < duration
    && (endSeconds === undefined || (Number.isFinite(endSeconds) && endSeconds > seconds && endSeconds <= duration));
}

export function waitForMediaDuration(media: HTMLMediaElement, signal: AbortSignal): Promise<number> {
  if (signal.aborted || media.error) return Promise.resolve(0);
  if (Number.isFinite(media.duration) && media.duration > 0) return Promise.resolve(media.duration);
  return new Promise(resolve => {
    const finish = (duration: number) => {
      clearTimeout(timer);
      media.removeEventListener('loadedmetadata', check);
      media.removeEventListener('durationchange', check);
      media.removeEventListener('error', cancel);
      signal.removeEventListener('abort', cancel);
      resolve(duration);
    };
    const cancel = () => finish(0);
    const check = () => {
      if (Number.isFinite(media.duration) && media.duration > 0) finish(media.duration);
    };
    const timer = setTimeout(cancel, 8000);
    media.addEventListener('loadedmetadata', check);
    media.addEventListener('durationchange', check);
    media.addEventListener('error', cancel);
    signal.addEventListener('abort', cancel);
  });
}

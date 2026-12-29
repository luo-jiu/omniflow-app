import { loadActivitySummary } from '@/features/personal-activity/services/activity-cache';
import type { ActivityAnchor } from '@/features/personal-activity/types';
import type { MediaActivitySource } from './media-activity';

export type MediaPosition = Pick<ActivityAnchor, 'seconds' | 'endSeconds'>;

// A manual next/previous target need not be in the visible page. Share its
// in-flight summary with the cards, but never hold playback on a failed read.
export async function loadMediaResume(source: MediaActivitySource | undefined, scope: 'work' | 'item') {
  if (!source) return;
  const { libraryId, workId, itemId, kind } = source;
  const id = scope === 'item' ? itemId : workId;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const row = await Promise.race([
      loadActivitySummary(libraryId, id, scope === 'item' ? workId : undefined),
      new Promise<undefined>(resolve => { timer = setTimeout(() => resolve(undefined), 1200); }),
    ]);
    if (row?.workId !== id || row.itemId !== itemId || row.anchor?.kind !== kind) return;
    if (row.anchor.seconds !== undefined && Number.isFinite(row.anchor.seconds) && row.anchor.seconds > 0) return row.anchor;
  } catch {
    return undefined;
  } finally {
    clearTimeout(timer);
  }
}

export function validMediaPosition(anchor: MediaPosition, duration: number): anchor is MediaPosition & { seconds: number } {
  const { seconds, endSeconds } = anchor;
  return Number.isFinite(duration) && duration > 0 && seconds !== undefined && Number.isFinite(seconds)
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

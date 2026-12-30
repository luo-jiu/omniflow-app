import { loadActivitySummary, type ActivitySummary } from '@/features/personal-activity';

/** A trial length is elapsed viewing time, never a position on the timeline. */
export function videoResumeTarget(row: ActivitySummary | undefined, workId: number) {
  if (row?.workId !== workId || !row.itemId || !Number.isSafeInteger(row.itemId) || row.itemId <= 0) return;
  const anchor = row.anchor;
  if (anchor?.kind !== 'video' || anchor.endSeconds !== undefined || anchor.seconds === undefined
    || !Number.isFinite(anchor.seconds) || anchor.seconds <= 0) return;
  // The server only retains an anchor newer than completion, including a rewatch.
  return { itemId: row.itemId, seconds: anchor.seconds };
}

/** Never hold an open indefinitely on an unavailable activity service. */
export async function readVideoSummary(
  libraryId: number, id: number, parentWorkId?: number, fresh = true, localRestore?: Promise<unknown>,
) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      loadActivitySummary(libraryId, id, parentWorkId, fresh).then(async row => {
        if (row && (row.anchor || row.completed || row.clearVersion || row.generation || row.trialSeconds || row.lastUsedAt)) {
          return row;
        }
        // If there is no history, let an eligible device snapshot finish
        // within the same deadline before starting at zero.
        if (localRestore) await localRestore;
      }),
      new Promise<undefined>(resolve => { timer = setTimeout(() => resolve(undefined), 1200); }),
    ]);
  } catch {
    return undefined;
  } finally {
    clearTimeout(timer);
  }
}

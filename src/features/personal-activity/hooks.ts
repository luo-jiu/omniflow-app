import { useEffect, useState, useSyncExternalStore } from 'react';
import { useWorkspaceViewerInput } from '@/contexts/viewer-input.context';
import { activityScope, validId } from './services/activity.api';
import { observeActivity } from './services/activity-store';
import { peekActivityJump, subscribeJump } from './services/jump';
import type { ActivitySummary } from './types';

const empty: ReadonlyMap<number, ActivitySummary> = new Map();

export function useActivitySummaries(libraryId: number | undefined | null, ids: readonly number[], parentWorkId?: number) {
  const scope = activityScope(libraryId);
  const keys = scope ? [...new Set(ids.filter(validId))].join(',') : '';
  const [snapshot, setSnapshot] = useState<{ scope: string; parentWorkId?: number; rows: typeof empty }>();
  useEffect(() => {
    if (!keys || !libraryId) return;
    return observeActivity(libraryId, keys.split(',').map(Number), parentWorkId,
      rows => setSnapshot({ scope, parentWorkId, rows }));
  }, [libraryId, scope, keys, parentWorkId]);
  return scope && snapshot?.scope === scope && snapshot.parentWorkId === parentWorkId ? snapshot.rows : empty;
}

export function useActivityJump(libraryId: number | undefined | null, workId: number | undefined | null) {
  const { tabId } = useWorkspaceViewerInput();
  return useSyncExternalStore(subscribeJump, () => peekActivityJump(libraryId, workId, tabId), () => undefined);
}

import { useLayoutEffect, useMemo } from 'react';
import { matchesLibraryMutationScope, subscribeLibraryNodesMutated } from '@/features/file-explorer/services/node-mutation-events';
import { createFileLabelBadgeStore } from '../services/file-label-badge-store';

export function useWorkspaceFileLabelBadges(libraryId: number, accountScope: string | null, backendScope: string) {
  const scope = useMemo(() => {
    if (!accountScope || !Number.isSafeInteger(libraryId) || libraryId <= 0) return undefined;
    return { accountScope, backendScope, libraryId, store: createFileLabelBadgeStore(libraryId) };
  }, [accountScope, backendScope, libraryId]);

  useLayoutEffect(() => {
    if (!scope) return;
    const { store } = scope;
    const unsubscribe = subscribeLibraryNodesMutated(event => {
      if (!event.fileLabelsChanged || !matchesLibraryMutationScope(event, scope.accountScope, scope.backendScope, scope.libraryId)) return;
      if (store.invalidate(event.nodeId) && event.nodeId !== undefined) store.ensure([event.nodeId]);
    });
    return () => {
      unsubscribe();
      store.reset();
    };
  }, [scope]);
  return scope;
}

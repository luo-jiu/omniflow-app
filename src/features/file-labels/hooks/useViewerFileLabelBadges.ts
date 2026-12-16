import { useEffect, useState, useSyncExternalStore } from 'react';
import { useLibraryWorkspaceControls } from '@/contexts/library-workspace-controls.context';
import { useViewerLayoutWindow } from '@/contexts/viewer-input.context';
import { observeFileLabelNodes } from '../services/observe-file-label-nodes';
import type { FileLabelBadgeStore } from '../services/file-label-badge-store';

const emptyBadges: FileLabelBadgeStore['badgesByNode'] = { get: () => undefined };
const noSubscription = () => () => {};
const emptyVersion = () => 0;

export function useViewerFileLabelBadges(libraryId: number | null, active = true, currentNodeId?: number | null) {
  const { fileLabelBadges } = useLibraryWorkspaceControls();
  const layoutWindow = useViewerLayoutWindow();
  const store = active && fileLabelBadges?.libraryId === libraryId ? fileLabelBadges.store : undefined;
  const [root, containerRef] = useState<HTMLElement | null>(null);
  const [observed, setObserved] = useState<{ root: HTMLElement; store: FileLabelBadgeStore; ids: readonly number[] }>();
  useSyncExternalStore(store?.subscribe ?? noSubscription, store?.getVersion ?? emptyVersion);
  const invalidationVersion = store?.getInvalidationVersion();

  useEffect(() => {
    if (!root || !store) return;
    return observeFileLabelNodes(root, ids => setObserved({ root, store, ids }));
  }, [layoutWindow, root, store]);

  useEffect(() => {
    if (!store) return;
    if (currentNodeId != null) store.ensure([currentNodeId]);
    else if (observed?.root === root && observed.store === store) store.ensure(observed.ids);
  }, [currentNodeId, invalidationVersion, observed, root, store]);

  return { containerRef, badgesByNode: store?.badgesByNode ?? emptyBadges };
}

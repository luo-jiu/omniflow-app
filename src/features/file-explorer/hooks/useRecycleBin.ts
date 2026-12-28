import { useCallback, useEffect, useRef, useState } from 'react';
import { Toast } from '@douyinfe/semi-ui';
import { useViewerAccountScope } from '@/features/file-viewer/session';
import { fetchLibraryOverview, type LibraryOverview } from '@/features/resource-monitor/services/resource-monitor.api';
import type { Translate } from '@/shared/i18n';
import { requestDesktopWindowActivation } from '@/utils/windowActivation';
import { fetchRecycleBinItems, type RecycleBinItem } from '../services/file.api';
import { clearRecycleBinWithViewerCleanup, hardDeleteNodeSubtree } from '../services/node-deletion';
import { getRecycleItemName, getRecycleStorageLocations, getTrashTranslator, showTrashError } from '../trash-presentation';
import { markRepositoryTreeSnapshotDirty } from './useRepositoryTree';
import { useRestoreRecycleBinNode } from './useRestoreRecycleBinNode';
import { useTrashConfirmation } from './useTrashConfirmation';

export function useRecycleBin(libraryId: number, t: Translate) {
  const openConfirm = useTrashConfirmation(t);
  const validLibraryId = Number.isSafeInteger(libraryId) && libraryId > 0;
  const [items, setItems] = useState<RecycleBinItem[]>([]);
  const [loadState, setLoadState] = useState<'loading' | 'ready' | 'failed'>(validLibraryId ? 'loading' : 'ready');
  const [buckets, setBuckets] = useState<LibraryOverview['buckets']>([]);
  const latestLoad = useRef(0);
  const viewerAccountScope = useViewerAccountScope();

  const loadItems = useCallback(async () => {
    const request = ++latestLoad.current;
    setBuckets([]);
    if (!validLibraryId) {
      setItems([]);
      setLoadState('ready');
      return;
    }
    setLoadState('loading');
    try {
      const list = await fetchRecycleBinItems(libraryId);
      if (request !== latestLoad.current) return;
      const records = list.filter(item => item.libraryId === libraryId);
      setItems(records);
      setLoadState('ready');
      // Probe once per list, after access is granted. Bucket health is advisory only.
      if (records.some(item => getRecycleStorageLocations(item).some(loc => loc.storageProvider && loc.storageBucket))) {
        void fetchLibraryOverview(libraryId).then(overview => {
          if (request === latestLoad.current && overview?.libraryId === libraryId && Array.isArray(overview.buckets)) {
            setBuckets(overview.buckets);
          }
        }).catch(() => { /* Keep unverified locations usable if the overview is unavailable. */ });
      }
    } catch (error) {
      if (request !== latestLoad.current) return;
      setItems([]);
      setLoadState('failed');
      showTrashError(error, 'trash.loadFailed');
    }
  }, [libraryId, validLibraryId]);

  useEffect(() => {
    void loadItems();
    return () => { latestLoad.current += 1; };
  }, [loadItems]);

  const handleRestore = useRestoreRecycleBinNode(libraryId, useCallback((nodeId: number) => {
    setItems(prev => prev.filter(item => item.id !== nodeId));
  }, []));

  const handleHardDelete = async (item: RecycleBinItem) => {
    try {
      const result = await hardDeleteNodeSubtree({
        accountScope: viewerAccountScope,
        ancestorId: item.id,
        expectedDescendantCount: item.deletedDescendantCount,
        libraryId,
      });
      setItems(prev => prev.filter(x => x.id !== item.id));
      markRepositoryTreeSnapshotDirty(libraryId);
      if (
        result.draftCleanupFailed
        || result.viewerSessionCleanupFailed
        || result.subtreeCollectionFailed
      ) {
        Toast.warning(getTrashTranslator()('trash.deleteCleanupWarning'));
      } else {
        Toast.success(getTrashTranslator()('trash.deleted'));
      }
    } catch (error) {
      showTrashError(error, 'trash.deleteFailed');
    }
  };

  const openHardDeleteConfirm = (item: RecycleBinItem) => {
    requestDesktopWindowActivation(true);
    openConfirm({ kind: 'delete', name: getRecycleItemName(item) }, () => handleHardDelete(item));
  };

  const handleClearRecycleBin = async () => {
    if (!validLibraryId || items.length === 0) {
      return;
    }
    requestDesktopWindowActivation(true);
    openConfirm({ kind: 'clear', count: items.length }, async () => {
      try {
        const result = await clearRecycleBinWithViewerCleanup({
          accountScope: viewerAccountScope,
          items,
          libraryId,
        });
        setItems([]);
        markRepositoryTreeSnapshotDirty(libraryId);
        if (
          result.draftCleanupFailed
          || result.viewerSessionCleanupFailed
          || result.subtreeCollectionFailed
        ) {
          Toast.warning(getTrashTranslator()('trash.clearCleanupWarning'));
        } else {
          Toast.success(getTrashTranslator()('trash.cleared', { count: result.clearedCount }));
        }
      } catch (error) {
        showTrashError(error, 'trash.clearFailed');
      }
    });
  };

  return {
    items, loading: loadState === 'loading', loadFailed: loadState === 'failed', validLibraryId, loadItems,
    buckets,
    handleRestore, openHardDeleteConfirm, handleClearRecycleBin,
  };
}

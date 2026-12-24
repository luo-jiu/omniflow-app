import { useCallback, useEffect, useState } from 'react';
import { Toast } from '@douyinfe/semi-ui';
import { useViewerAccountScope } from '@/features/file-viewer/session';
import type { Translate } from '@/shared/i18n';
import { requestDesktopWindowActivation } from '@/utils/windowActivation';
import { fetchRecycleBinItems, type RecycleBinItem } from '../services/file.api';
import { clearRecycleBinWithViewerCleanup, hardDeleteNodeSubtree } from '../services/node-deletion';
import { getTrashTranslator, showTrashError } from '../trash-presentation';
import { markRepositoryTreeSnapshotDirty } from './useRepositoryTree';
import { useRestoreRecycleBinNode } from './useRestoreRecycleBinNode';
import { useTrashConfirmation } from './useTrashConfirmation';

export function useRecycleBin(libraryId: number, t: Translate) {
  const openConfirm = useTrashConfirmation(t);
  const [items, setItems] = useState<RecycleBinItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [expandedStorageIds, setExpandedStorageIds] = useState<Set<number>>(() => new Set());

  const validLibraryId = Number.isFinite(libraryId) && libraryId > 0;
  const viewerAccountScope = useViewerAccountScope();

  const loadItems = useCallback(async () => {
    if (!validLibraryId) {
      setItems([]);
      return;
    }
    setLoading(true);
    try {
      const list = await fetchRecycleBinItems(libraryId);
      setItems(list);
    } catch (error) {
      showTrashError(error, 'trash.loadFailed');
    } finally {
      setLoading(false);
    }
  }, [libraryId, validLibraryId]);

  useEffect(() => {
    void loadItems();
  }, [loadItems]);

  const toggleStorageExpanded = useCallback((itemId: number) => {
    setExpandedStorageIds((prev) => {
      const next = new Set(prev);
      if (next.has(itemId)) {
        next.delete(itemId);
      } else {
        next.add(itemId);
      }
      return next;
    });
  }, []);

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
    openConfirm({ kind: 'delete' }, () => handleHardDelete(item));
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
    items, loading, validLibraryId, loadItems,
    expandedStorageIds, toggleStorageExpanded,
    handleRestore, openHardDeleteConfirm, handleClearRecycleBin,
  };
}

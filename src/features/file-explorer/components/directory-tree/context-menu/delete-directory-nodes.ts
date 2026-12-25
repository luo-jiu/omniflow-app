import { Toast } from '@douyinfe/semi-ui';
import { buildFileFullName } from '@/utils/fileTreeSettings';
import { runtimeLogger } from '@/utils/runtimeLogger';
import type { useFileViewer } from '@/hooks/useFileViewer';
import { globalAudioPlayer } from '@/features/file-viewer/services/global-audio-player';
import { softDeleteNodeSubtree } from '@/features/file-explorer/services/node-deletion';
import type { Node as RepositoryNode } from '@/features/file-explorer/hooks/use-repository-tree/types';
import { resolveNodeType } from '../utils/tree-node';
import { openOverlay } from '@/service/overlay/overlay.api';
import type { DirectoryTreeProps } from '../types';
import { translateMenuAction as t, type MenuAction, type MenuLibrary } from './directory-menu-actions';

type DeleteEffects = Pick<DirectoryTreeProps, 'onDeleteSuccess'> & {
  refreshParents?: (ids: number[]) => Promise<boolean>;
  removeDeletedSelection: (deletedNodeIds: ReadonlySet<number>) => void;
};

function deletePrompt(deleteTargets: RepositoryNode[]) {
  const firstTarget = deleteTargets[0];
  const firstName = String(firstTarget?.data?.rawName || firstTarget?.label || firstTarget?.key || '').trim();
  const firstExt = String(firstTarget?.data?.rawExt ?? firstTarget?.ext ?? '').trim();
  const deleteNodeName = deleteTargets.length > 1
    ? firstName
    : (resolveNodeType(firstTarget) === 'file'
      ? buildFileFullName(firstName, firstExt)
      : firstName);
  return {
    deleteCount: deleteTargets.length,
    isFolder: resolveNodeType(firstTarget) === 'dir',
    nodeName: deleteNodeName,
  };
}

export async function deleteDirectoryNodes(
  { targets, inActionScope }: MenuAction, { libraryId, viewerAccountScope, rootNodeId }: MenuLibrary,
  { onDeleteSuccess, refreshParents, removeDeletedSelection }: DeleteEffects,
  { tabs, closeTabByNodeId }: Pick<ReturnType<typeof useFileViewer>, 'tabs' | 'closeTabByNodeId'>,
) {
  try {
    const deleteTargets = targets.roots;
    if (deleteTargets.length === 0) {
      return;
    }
    const confirmResult = await openOverlay('delete-confirm', deletePrompt(deleteTargets));
    if (confirmResult.type !== 'confirm' || !inActionScope()) {
      return;
    }

    runtimeLogger.debug('[删除]', deleteTargets);
    const affectedParentIds = new Set<number>();
    const deletedNodeKeys: string[] = [];
    const deletedNodeIds = new Set<number>();
    let deleteError: unknown = null;
    let draftCleanupFailed = false;

    for (const targetNode of deleteTargets) {
      if (!inActionScope()) return;
      try {
        const parentIdCandidate = Number(targetNode?.parentId);
        const parentId = Number.isFinite(parentIdCandidate) && parentIdCandidate > 0
          ? parentIdCandidate
          : (rootNodeId ?? 0);
        const result = await softDeleteNodeSubtree({
          accountScope: viewerAccountScope,
          ancestorId: Number(targetNode.id),
          libraryId,
          beforeDelete: async () => {
            if (!inActionScope()) throw new Error('Directory menu scope changed');
          },
        });
        result.deletedNodeIds.forEach((nodeId) => deletedNodeIds.add(nodeId));
        draftCleanupFailed = draftCleanupFailed
          || result.draftCleanupFailed
          || result.viewerSessionCleanupFailed
          || result.subtreeCollectionFailed;
        if (parentId > 0) {
          affectedParentIds.add(parentId);
        }
        if (targetNode?.key) {
          deletedNodeKeys.push(String(targetNode.key));
        }
      } catch (error) {
        deleteError = error;
      }
    }

    if (!inActionScope()) return;
    if (deletedNodeKeys.length > 0 && onDeleteSuccess) {
      deletedNodeKeys.forEach((deletedNodeKey) => {
        onDeleteSuccess(null, deletedNodeKey);
      });
    }

    if (deletedNodeKeys.length > 0 && refreshParents && affectedParentIds.size > 0) {
      await refreshParents(Array.from(affectedParentIds));
    }

    if (!inActionScope()) return;
    const playerState = globalAudioPlayer.getState();
    const shouldClearAudio = tabs.some(tab => (
      deletedNodeIds.has(Number(tab.nodeId)) &&
      tab.fileType === 'audio' &&
      tab.fileUrl === playerState.src
    ));

    deletedNodeIds.forEach((deletedNodeId) => {
      closeTabByNodeId(deletedNodeId);
    });
    if (shouldClearAudio) {
      globalAudioPlayer.clear();
    }
    removeDeletedSelection(deletedNodeIds);
    if (deleteError) {
      runtimeLogger.error('删除节点失败:', deleteError);
      if (deletedNodeKeys.length > 0) {
        Toast.error(t('files.feedback.deletePartial', { count: deletedNodeKeys.length }));
      } else {
        Toast.error(t('files.feedback.deleteFailed'));
      }
      return;
    }

    if (draftCleanupFailed) {
      Toast.warning(t('files.feedback.trashLocalCleanup'));
    } else {
      Toast.success(t(deleteTargets.length > 1 ? 'files.feedback.trashMany' : 'files.feedback.trashOne', { count: deleteTargets.length }));
    }
  } catch (error) {
    runtimeLogger.error('删除节点失败:', error);
    Toast.error(t('files.feedback.deleteFailed'));
  }
}

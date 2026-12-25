import { notifyLibraryFilesDeleted } from '@/features/file-viewer/services/file-deletion-events';
import { Toast } from '@douyinfe/semi-ui';
import { CopyCheckNeededError } from '@/modules/transfer-center/services/copy-task.api';
import { libraryTransferPath } from '@/modules/transfer-center/navigation';
import { copyLibraryNode, fetchLibrary, moveNodesBatch } from '../../../services/file.api';
import { formatLibraryPath } from '../../../utils/library-path';
import { notifyLibraryNodesMutated } from '@/features/file-explorer/services/node-mutation-events';
import type { Node as RepositoryNode } from '@/features/file-explorer/hooks/use-repository-tree/types';
import { buildNodeLogicalPath, buildNodeFileName, findNodeByKey, resolveNodeType } from '../utils/tree-node';
import type { DirectoryTreeProps } from '../types';
import { translateMenuAction as t, type MenuAction, type MenuLibrary } from './directory-menu-actions';

export async function transferDirectoryNode(
  { action, node, actionBackend, inActionScope }: MenuAction,
  { libraryId, viewerAccountScope, rootNodeId }: MenuLibrary,
  treeData: RepositoryNode[],
  { libraryTitle, onPickFileDestination }: Pick<DirectoryTreeProps, 'libraryTitle' | 'onPickFileDestination'>,
) {
  const source: RepositoryNode | null = node && findNodeByKey(treeData, node.key);
  if (!source || source.id === rootNodeId) return;
  if (action === 'copy-path' || action === 'copy-library-path') {
    let path = buildNodeLogicalPath(treeData, source, rootNodeId);
    if (action === 'copy-library-path') {
      const name = libraryTitle || (await fetchLibrary(libraryId)).name;
      if (!inActionScope()) return;
      path = formatLibraryPath(name, path);
    }
    await navigator.clipboard.writeText(path);
    if (inActionScope()) Toast.success(t(action === 'copy-library-path' ? 'files.feedback.copiedLibraryPath' : 'files.feedback.copiedRelativePath'));
    return;
  }
  if (!viewerAccountScope || !onPickFileDestination) return;
  const operation = action === 'copy-to' ? 'copy' : 'move';
  const nodeId = source.id;
  const isFolder = resolveNodeType(source) === 'dir';
  const destination = await onPickFileDestination({
    operation,
    currentParentId: source.parentId,
    sourceName: buildNodeFileName(source),
    ...(isFolder && { sourceFolderId: nodeId }),
  });
  if (!destination || !inActionScope()) return;
  const parentId = destination.id;
  const mutationScope = { accountScope: viewerAccountScope, backendScope: actionBackend, libraryId };
  try {
    if (operation === 'copy') {
      const result = await copyLibraryNode({
        libraryId, nodeId, parentId, conflictPolicy: 'auto_rename', ...(isFolder && { recursive: true }),
        ...(destination.libraryId !== libraryId && { targetLibraryId: destination.libraryId }),
      }, () => {
        if (inActionScope()) Toast.info({
          content: <><span>{t('files.feedback.copying')} </span><a href={'#' + libraryTransferPath(libraryId, { section: 'copy' })}>{t('files.feedback.viewCopyProgress')}</a></>,
        });
      });
      notifyLibraryNodesMutated({
        ...mutationScope, libraryId: destination.libraryId, nodeId: result.node.id, parentId, affectedParentIds: [parentId],
      });
    } else {
      const crossLibrary = destination.libraryId !== libraryId;
      if (!crossLibrary && parentId === source.parentId) return;
      const result = await moveNodesBatch({ libraryId, newParentId: parentId, items: [{ nodeId }],
        ...(crossLibrary && { targetLibraryId: destination.libraryId }),
      });
      if (result.movedCount !== 1 || !result.movedNodeIds.includes(nodeId)) {
        Toast.error(t('files.feedback.movedUncertain'));
        return;
      }
      if (crossLibrary && result.transferredNodeIds) {
        notifyLibraryFilesDeleted({ ...mutationScope, nodeIds: result.transferredNodeIds });
        notifyLibraryNodesMutated({ ...mutationScope, affectedParentIds: result.affectedParentIds.filter(id => id !== parentId) });
        notifyLibraryNodesMutated({ ...mutationScope, libraryId: destination.libraryId, nodeId, parentId, affectedParentIds: [parentId] });
      } else {
        notifyLibraryNodesMutated({ ...mutationScope, nodeId, parentId, affectedParentIds: result.affectedParentIds });
      }
    }
    if (inActionScope()) Toast.success(t(operation === 'copy' ? 'files.feedback.copiedTo' : 'files.feedback.movedTo', { path: destination.pathLabel }));
  } catch (error) {
    if (inActionScope() && error instanceof CopyCheckNeededError) {
      Toast.warning({
        content: <><span>{t('files.feedback.copyAwaitingCheck')} </span><a href={error.href}>{t('files.feedback.checkCopy')}</a></>,
        duration: 8,
      });
    } else if (inActionScope()) throw error;
  }
}

import { Toast } from '@douyinfe/semi-ui';
import { createNode } from '../../../services/file.api';
import { runtimeLogger } from '@/utils/runtimeLogger';
import { localizeApiError } from '@/service/request/localize-api-error';
import type { Node as RepositoryNode } from '@/features/file-explorer/hooks/use-repository-tree/types';
import type { useDirectoryUpload } from '../hooks/useDirectoryUpload';
import type { useNodePropertiesOverlay } from '@/features/file-explorer/hooks/useNodePropertiesOverlay';
import type { useCreateFileOverlay } from '@/features/file-explorer/hooks/useCreateFileOverlay';
import type { DirectoryTreeProps } from '../types';
import { translateMenuAction as t, type MenuAction, type MenuLibrary } from './directory-menu-actions';

type CreateDirectory = Pick<DirectoryTreeProps, 'onCreateSuccess' | 'onUploadSuccess'> & {
  creatingDirectoryRef: { current: boolean };
  expandedKeysRef: { readonly current: string[] };
  ensureLazyLoadThenExpand: (node: RepositoryNode) => void;
  renameCreatedDirectory: (nodeKey: string, name: string) => void;
};

type NodeEditors = {
  beginRename: (node: RepositoryNode) => void;
  showNodeProperties: ReturnType<typeof useNodePropertiesOverlay>['showNodeProperties'];
  handlePickUploadFromDesktop: ReturnType<typeof useDirectoryUpload>['handlePickUploadFromDesktop'];
  showCreateFile: ReturnType<typeof useCreateFileOverlay>;
};

export async function editDirectoryNode(
  { action, node }: MenuAction,
  { libraryId, rootNodeId }: MenuLibrary, getMenuScope: () => number,
  { handlePickUploadFromDesktop, showNodeProperties, showCreateFile, beginRename }: NodeEditors,
  { creatingDirectoryRef, expandedKeysRef, ensureLazyLoadThenExpand, renameCreatedDirectory,
    onCreateSuccess, onUploadSuccess }: CreateDirectory,
) {
  if (action === 'upload-file' || action === 'upload-folder') {
    await handlePickUploadFromDesktop(action === 'upload-file' ? 'file' : 'folder', node);
    return;
  }
  if (action === 'new-file') {
    const parentId = node ? Number(node.id) : Number(rootNodeId);
    const scope = getMenuScope();
    const newFile = await showCreateFile(parentId);
    if (newFile && getMenuScope() === scope) {
      onUploadSuccess?.(node || { id: parentId, key: 'root' }, newFile);
    }
  } else if (action === 'new-folder') {
    if (creatingDirectoryRef.current) {
      return;
    }
    const parentId = node ? Number(node.id) : rootNodeId;
    if (!Number.isFinite(parentId) || Number(parentId) <= 0) {
      Toast.warning(t('files.feedback.rootPending'));
      return;
    }

    creatingDirectoryRef.current = true;
    try {
      const newDirectory = await createNode({
        name: t('files.menu.newFolder'),
        parentId: Number(parentId),
        libraryId,
        type: 'dir',
        conflictPolicy: 'auto_rename',
      });
      const parentNode = node || { id: Number(parentId), key: 'root' };
      const newDirectoryKey = `${newDirectory.parentId}:${newDirectory.id}`;

      onCreateSuccess?.(parentNode, newDirectory);
      if (!onCreateSuccess) {
        onUploadSuccess?.(parentNode, newDirectory);
      }
      if (node && !expandedKeysRef.current.includes(String(node.key))) {
        ensureLazyLoadThenExpand(node);
      }
      renameCreatedDirectory(newDirectoryKey, String(newDirectory.name || t('files.menu.newFolder')));
    } catch (error) {
      runtimeLogger.error('新建文件夹失败:', error);
      Toast.error(localizeApiError(error, t, t('files.feedback.createFolderFailed')));
    } finally {
      creatingDirectoryRef.current = false;
    }
  } else if (action === 'rename') {
    if (node) beginRename(node);
  } else if (action === 'props' && node) {
    showNodeProperties(node);
  }
}

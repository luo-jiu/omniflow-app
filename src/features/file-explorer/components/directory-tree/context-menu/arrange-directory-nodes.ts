import { Toast } from '@douyinfe/semi-ui';
import { sortDirectoryChildren } from '../../../services/file.api';
import { runtimeLogger } from '@/utils/runtimeLogger';
import { ApiResponseError } from '@/service/request/api-error';
import { localizeApiError } from '@/service/request/localize-api-error';
import { notifyLibraryNodesMutated } from '@/features/file-explorer/services/node-mutation-events';
import type { Node as RepositoryNode } from '@/features/file-explorer/hooks/use-repository-tree/types';
import { resolveNodeType } from '../utils/tree-node';
import { configureArchiveChildren, applyNodeMode, resolveNodeMode } from './configure-directory-mode';
import { resolveDirectorySort } from './directory-menu-items';
import type { DirectoryTreeProps } from '../types';
import { translateMenuAction as t, type MenuAction, type MenuLibrary } from './directory-menu-actions';

type Arrangement = Pick<DirectoryTreeProps, 'onConfigSuccess'> & {
  collapseConfiguredDirectories: (targets: RepositoryNode[]) => void;
  resolveRootParentId: () => number | null;
  refreshChangedParents: (affectedParentIds: number[]) => Promise<boolean>;
  canRefresh: boolean;
};

export async function arrangeDirectoryNodes(
  { action, node, targets, actionBackend, inActionScope }: MenuAction,
  { libraryId, viewerAccountScope }: MenuLibrary,
  { onConfigSuccess, collapseConfiguredDirectories, resolveRootParentId, refreshChangedParents, canRefresh }: Arrangement,
) {
  const notifyChildrenChanged = (kind: 'sorted' | 'children-configured', parentId: number) => {
    if (viewerAccountScope) notifyLibraryNodesMutated({
      accountScope: viewerAccountScope, backendScope: actionBackend, libraryId, affectedParentIds: [],
      childrenChange: { kind, parentId },
    });
  };
  const sort = resolveDirectorySort(action);
  if (sort) {
    const range = targets.sortRange;
    if (targets.nodes.length > 1 && !range) {
      Toast.warning(t('files.feedback.selectionChanged'));
      return;
    }
    if (!range && node && resolveNodeType(node) !== 'dir') return;
    const parentId = range ? range.parentId : node ? node.id : resolveRootParentId();
    if (parentId === null) return;
    try {
      const result = await sortDirectoryChildren({ ...sort, libraryId, parentId, nodeIds: range?.nodeIds });
      if (!inActionScope()) return;
      if (result.changedCount) notifyChildrenChanged('sorted', parentId);
      if (!await refreshChangedParents([parentId])) return;
      if (inActionScope()) Toast.success(result.changedCount
        ? t('files.feedback.sorted', { count: result.sortedCount }) : t('files.feedback.orderUnchanged'));
    } catch (error) {
      if (!inActionScope()) return;
      if (range && error instanceof ApiResponseError && error.status === 409) {
        Toast.warning(t('files.feedback.selectionChanged'));
        await refreshChangedParents([parentId]);
        return;
      }
      runtimeLogger.error('Directory sort failed', error);
      Toast.error(localizeApiError(error, t, t('files.feedback.sortFailed')));
    }
    return;
  }

  if (action === 'batch-set-built-in-type') {
    return configureArchiveChildren(node, libraryId, inActionScope, (children, updatedCount) => {
      if (updatedCount && node) notifyChildrenChanged('children-configured', node.id);
      collapseConfiguredDirectories(children);
      if (canRefresh && node) return refreshChangedParents([Number(node.id)]);
    });
  }

  const change = resolveNodeMode(action, node, targets.nodes);
  if (change) {
    return applyNodeMode(change, libraryId, inActionScope, (target, config) => {
      const { builtInType, archiveMode } = config;
      onConfigSuccess?.(target.key, config);
      const isDirectory = archiveMode === undefined ? resolveNodeType(target) === 'dir' : String(target.type) === 'dir';
      if (isDirectory && builtInType !== 'DEF' && target.key) collapseConfiguredDirectories([target]);
    });
  }

  runtimeLogger.debug(`👉 [${action}]`, node);
  Toast.warning(t('files.feedback.menuUnavailable'));
}

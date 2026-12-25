import { directoryCommands, isDirectoryMediaFile } from '@/features/file-explorer/directory-commands';
import { isNamespacedContributionId } from '@/features/extensions/contribution-registry';
import { pluginManagementApi } from '@/service/plugins/plugin-management.api';
import { getPluginCommandMenuItems, resolvePluginCommandMenuAction } from '@/features/plugin-commands/command-menu';
import { Toast } from '@douyinfe/semi-ui';
import type { Translate } from '@/shared/i18n';
import type { Node as RepositoryNode } from '@/features/file-explorer/hooks/use-repository-tree/types';
import type { useLibraryDownload } from '@/features/file-explorer/hooks/useLibraryDownload';
import { type TreeMenuSelection, buildNodeFileName, resolveNodeType } from '../utils/tree-node';
import { getDirectoryMenuBulkSelection } from './directory-mode-actions';
import { isAllowedWorkspaceTabAction, isTabNodeAction } from './directory-menu-items';
import type { useDirectoryFileLabelBadges } from '@/features/file-explorer/hooks/useDirectoryFileLabelBadges';
import { buildQuickFileLabelEntries, getQuickFileLabelAction } from '@/features/file-labels/services/file-label-quick-actions';
import type { DirectoryTreeProps, TabContextMenuRequest } from '../types';

type Contributions = Pick<DirectoryTreeProps,
  'onToggleQuickFileLabel' | 'quickFileLabels' | 'onCreateFileLabel' | 'onOpenPluginCommand' | 'onEditFileLabels'>;

export function createDirectoryMenuCommands(
  { onToggleQuickFileLabel, quickFileLabels, onCreateFileLabel, onOpenPluginCommand, onEditFileLabels }: Contributions,
  fileLabelBadges: ReturnType<typeof useDirectoryFileLabelBadges>,
  download: ReturnType<typeof useLibraryDownload>,
  handleAction: (action: string, node: RepositoryNode | null, targets: TreeMenuSelection) => Promise<void>,
  t: Translate,
) {
  return (node: RepositoryNode | null, isFolder: boolean, targets: TreeMenuSelection, tabRequest?: TabContextMenuRequest) => {
    const targetNodeId = Number(node?.id);
    const bulkSelection = getDirectoryMenuBulkSelection(targets.nodes, Boolean(targets.sortRange));
    const targetNodeIds = targets.nodes.map(target => target.id);
    const fileLabelEntries = !tabRequest && targetNodeId > 0 && onToggleQuickFileLabel && quickFileLabels
      ? buildQuickFileLabelEntries(quickFileLabels, label => targetNodeIds.every(id => (
        fileLabelBadges.get(id)?.some(tag => label.presetKey ? tag.presetKey === label.presetKey : tag.id === label.id)
      )))
      : undefined;
    const commandNodeCount = !tabRequest && node && !isFolder && (!bulkSelection || bulkSelection.kind === 'files')
      ? targetNodeIds.length : 0;
    const pluginCommands = onOpenPluginCommand && commandNodeCount > 0
      ? getPluginCommandMenuItems(pluginManagementApi.getSnapshot(), commandNodeCount) : [];

    function execute(command: string, isCurrent: () => boolean) {
      if (tabRequest) {
        if (isAllowedWorkspaceTabAction(command, tabRequest.tabMenu)) {
          tabRequest.onTabAction(command);
          return;
        }
        if (!node || !isTabNodeAction(command)) return;
      }
      if (fileLabelEntries?.some(entry => entry.key === command)) {
        const label = quickFileLabels?.find(tag => getQuickFileLabelAction(tag) === command);
        if (label) return onToggleQuickFileLabel?.({ nodeIds: targetNodeIds, label });
        return;
      }
      const pluginCommandId = resolvePluginCommandMenuAction(command, pluginCommands,
        getPluginCommandMenuItems(pluginManagementApi.getSnapshot(), commandNodeCount));
      if (pluginCommandId) {
        onOpenPluginCommand?.({ id: crypto.randomUUID(), commandId: pluginCommandId, nodeIds: targetNodeIds });
      } else if (directoryCommands.get(command)) {
        return directoryCommands.executeHost(command, undefined, {
          location: node === null ? 'root' : isFolder ? 'folder' : 'file',
          isMediaFile: isDirectoryMediaFile(node),
          dispatch: async action => {
            if (action === 'new-label') {
              onCreateFileLabel?.();
              return;
            }
            if (action === 'download') {
              await download(targets.roots.map(target => ({
                id: target.id, type: resolveNodeType(target), name: buildNodeFileName(target),
                source: tabRequest ? 'view' as const : 'directory-tree' as const,
              })), isCurrent);
              return;
            }
            if (action === 'file-labels' && targetNodeId > 0) {
              onEditFileLabels?.({ nodeIds: targetNodeIds, targetName: targetNodeIds.length === 1 ? buildNodeFileName(node) : undefined });
              return;
            }
            await handleAction(action, node, targets);
          },
        });
      } else if (isNamespacedContributionId(command)) {
        Toast.error(t('files.feedback.menuUnavailable'));
      } else {
        return handleAction(command, node, targets);
      }
    }

    return { bulkSelection, pluginCommands, canCreateFileLabel: Boolean(onCreateFileLabel), fileLabelEntries, execute };
  };
}

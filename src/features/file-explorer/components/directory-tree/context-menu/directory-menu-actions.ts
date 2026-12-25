import { Toast } from '@douyinfe/semi-ui';
import { API_CONFIG } from '@/config/api';
import { runtimeLogger } from '@/utils/runtimeLogger';
import { getTranslator, type Translate } from '@/shared/i18n';
import { getCurrentAppLanguage } from '@/features/user/preferences/app-language';
import { localizeApiError } from '@/service/request/localize-api-error';
import { resolveTreeRefreshTargetId } from '../../../utils/tree-refresh-target';
import type { Node as RepositoryNode } from '@/features/file-explorer/hooks/use-repository-tree/types';
import { type TreeMenuSelection, buildNodeFileName, resolveNodeExt, resolveNodeType } from '../utils/tree-node';
import type { DirectoryTreeProps } from '../types';
import type { DirectoryMenuSession } from './use-directory-menu-session';

export type MenuLibrary = {
  libraryId: number;
  viewerAccountScope: string | null;
  rootNodeId: number | null;
};

export type MenuAction = {
  action: string;
  node: RepositoryNode | null;
  targets: TreeMenuSelection;
  actionBackend: string;
  inActionScope: () => boolean;
};

type RunAction = (request: MenuAction) => Promise<void>;

export const translateMenuAction: Translate = (key, values) => getTranslator(getCurrentAppLanguage())(key, values);

export function createDirectoryActions(
  { getMenuScope, showMigration }: Pick<DirectoryMenuSession, 'getMenuScope' | 'showMigration'>,
  openRawDirectory: (node: RepositoryNode | null, isCurrent: () => boolean) => Promise<void>,
  operations: { transfer: RunAction; remove: RunAction; edit: RunAction; view: RunAction; arrange: RunAction },
) {
  function openSelectedRawDirectory(node: RepositoryNode | null) {
    const scope = getMenuScope();
    return openRawDirectory(node, () => getMenuScope() === scope);
  }

  function handleAction(action: string, node: RepositoryNode | null, targets: TreeMenuSelection) {
    const scope = getMenuScope();
    const actionBackend = API_CONFIG.BASE_URL;
    const inActionScope = () => scope === getMenuScope() && actionBackend === API_CONFIG.BASE_URL;
    const request = { action, node, targets, actionBackend, inActionScope };
    switch (action) {
      case 'copy-path': case 'copy-library-path': case 'copy-to': case 'move-to':
        return operations.transfer(request);
      case 'show-audio-subtitles': case 'hide-audio-subtitles':
      case 'open-in-browser': case 'open-media-tool': case 'refresh':
        return operations.view(request);
      case 'open-raw-folder':
        return openSelectedRawDirectory(node);
      case 'delete':
        return operations.remove(request);
      case 'upload-file': case 'upload-folder': case 'new-file': case 'new-folder': case 'rename': case 'props':
        return operations.edit(request);
      case 'migrate-storage': {
        const nodes = targets.roots.map(target => ({ id: target.id, name: buildNodeFileName(target) }));
        if (nodes.length) showMigration(nodes, scope);
        else Toast.warning(translateMenuAction('files.feedback.cannotMigrate'));
        return Promise.resolve();
      }
      default:
        return operations.arrange(request);
    }
  }
  return { handleAction, openSelectedRawDirectory };
}

type ViewActions = Pick<DirectoryTreeProps, 'onToggleAudioArchiveSubtitles' | 'onOpenFileInBrowser' | 'onOpenMediaTool' | 'onRefreshNode'>;

export async function viewDirectoryNode(
  { action, node }: MenuAction, rootNodeId: number | null,
  { onToggleAudioArchiveSubtitles, onOpenFileInBrowser, onOpenMediaTool, onRefreshNode }: ViewActions,
) {
  const t = translateMenuAction;
  if (action === 'show-audio-subtitles' || action === 'hide-audio-subtitles') {
    if (!node || !onToggleAudioArchiveSubtitles) {
      return;
    }
    try {
      await onToggleAudioArchiveSubtitles(node, action === 'show-audio-subtitles');
      Toast.success(t(action === 'show-audio-subtitles' ? 'files.feedback.hiddenFilesShown' : 'files.feedback.hiddenFilesHidden'));
    } catch (error) {
      runtimeLogger.error('切换音频字幕文件显示失败:', error);
      Toast.error(localizeApiError(error, t, t('files.feedback.hiddenFilesFailed')));
    }
    return;
  }

  if (action === 'open-in-browser') {
    const nodeId = Number(node?.id);
    const fileExt = String(resolveNodeExt(node) || '').trim();
    const fileName = buildNodeFileName(node);
    if (!Number.isFinite(nodeId) || nodeId <= 0 || !fileName) {
      Toast.warning(t('files.feedback.browserUnavailable'));
      return;
    }
    if (!fileExt) {
      Toast.warning(t('files.feedback.browserMissingExt'));
      return;
    }
    try {
      await onOpenFileInBrowser?.({
        fileExt,
        fileName,
        nodeId,
      });
    } catch (error) {
      runtimeLogger.error('在浏览器打开文件失败:', error);
      Toast.error(localizeApiError(error, t, t('files.feedback.browserOpenFailed')));
    }
    return;
  }

  if (action === 'open-media-tool') {
    if (!node || resolveNodeType(node) !== 'file') {
      Toast.warning(t('files.feedback.chooseMedia'));
      return;
    }
    try {
      await onOpenMediaTool?.(node);
    } catch (error) {
      runtimeLogger.error('打开媒体工具失败:', error);
      Toast.error(localizeApiError(error, t, t('files.feedback.mediaOpenFailed')));
    }
    return;
  }

  if (action === 'refresh') {
    if (node && resolveNodeType(node) !== 'dir') {
      return;
    }
    try {
      const id = resolveTreeRefreshTargetId(node ? { id: node.id, type: resolveNodeType(node) } : null, rootNodeId);
      if (!id || !onRefreshNode) throw new Error('目录尚未就绪，暂时无法刷新');
      await onRefreshNode(node || { id, type: 'dir', key: 'root' });
      Toast.success(t('files.feedback.refreshed'));
    } catch (error) {
      runtimeLogger.error('刷新目录失败:', error);
      Toast.error(localizeApiError(error, t, t('files.feedback.refreshFailed')));
    }
    return;
  }
}

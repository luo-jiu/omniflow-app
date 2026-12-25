import type React from 'react';
import { resolveDirectoryMenuIconTheme } from '@/features/appearance/node-icon-assets';
import { Toast } from '@douyinfe/semi-ui';
import { fetchNodeDetailById } from '../../../services/file.api';
import { runtimeLogger } from '@/utils/runtimeLogger';
import type { Translate } from '@/shared/i18n';
import { getCurrentAppLanguage } from '@/features/user/preferences/app-language';
import type { AudioArchiveSubtitleMenuState, Node as RepositoryNode } from '@/features/file-explorer/hooks/use-repository-tree/types';
import { captureTreeMenuSelection, findNodeById, findNodeByKey, resolveNodeType } from '../utils/tree-node';
import type { OverlayBoundaryRect } from '@/components/ui/context-menu';
import { openDirectoryContextMenu } from './directory-menu-presenter';
import type { DirectoryContextMenuNodeSnapshot, OverlayContextMenuPosition } from '@/service/overlay/types';
import type { ThemeView } from '@/features/appearance/theme-view';
import type { DirectoryTreeProps, TabContextMenuRequest } from '../types';
import type { DirectoryMenuSession } from './use-directory-menu-session';
import type { createDirectoryMenuCommands } from './directory-menu-commands';

type Targets = {
  treeDataRef: { readonly current: RepositoryNode[] };
  selectedNodeIdsRef: { readonly current: number[] };
  commitSelection: (ids: number[], anchor: string | null) => void;
  cancelLocate: () => void;
};

type Presentation = Pick<DirectoryTreeProps, 'getAudioArchiveSubtitleMenuState'> & {
  treeContainerRef: React.RefObject<HTMLDivElement>;
  browserModeOpen: boolean;
  appearance: ThemeView | null;
  quickBuiltInTypes: boolean;
  t: Translate;
};

const createContextMenuNodeSnapshot = (node: RepositoryNode | null, subtitleMenu?: AudioArchiveSubtitleMenuState): DirectoryContextMenuNodeSnapshot | null => {
  if (!node) {
    return null;
  }

  const nodeId = Number(node.id);
  const parentId = Number(node.parentId);
  const rawName = String(node.data?.rawName ?? node.label ?? node.key ?? '').trim();
  const rawExt = String(node.data?.rawExt ?? node.ext ?? '').replace(/^\./, '');

  return {
    archiveMode: Number(node.archiveMode ?? 0) === 1 ? 1 : 0,
    builtInType: String(node.builtInType || 'DEF').toUpperCase(),
    data: {
      audioArchiveAudio: node.data?.audioArchiveAudio === true,
      audioArchiveCanToggleSubtitles: subtitleMenu?.enabled,
      audioArchiveSubtitlesVisible: subtitleMenu?.visible,
      parentArchiveMode: Number(node.data?.parentArchiveMode ?? 0) === 1 ? 1 : 0,
      parentBuiltInType: String(node.data?.parentBuiltInType || 'DEF').toUpperCase(),
      rawExt,
      rawName,
    },
    ext: rawExt,
    id: Number.isFinite(nodeId) ? nodeId : undefined,
    isLeaf: node.isLeaf === true,
    key: String(node.key || ''),
    label: rawName,
    mimeType: typeof node.mimeType === 'string' ? node.mimeType : undefined,
    parentId: Number.isFinite(parentId) ? parentId : null,
    type: String(resolveNodeType(node) || node.type || ''),
  };
};

function resolveTreeBoundaryRect(
  treeContainerRef: React.RefObject<HTMLDivElement>, browserModeOpen: boolean,
): OverlayBoundaryRect | null {
  // 非浏览器模式：菜单可进入主工作区，以视口为边界
  if (!browserModeOpen) {
    return { left: 0, right: window.innerWidth, top: 0, bottom: window.innerHeight };
  }
  // 浏览器模式：BrowserView 压在 DOM 之上，菜单必须呆在侧栏内
  const treeViewport = treeContainerRef.current;
  const rect = (treeViewport?.closest('.sidebar-container') ?? treeViewport)?.getBoundingClientRect();
  return rect ? { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom } : null;
}

function resolveMenuPosition(
  clientX: number, clientY: number, boundaryRect: OverlayBoundaryRect | null, browserModeOpen: boolean,
): OverlayContextMenuPosition {
  const MENU_WIDTH = 280;
  const MENU_HEIGHT = 420;
  const MARGIN = 12;
  const boundaryLeft = boundaryRect?.left ?? 0;
  const boundaryRight = boundaryRect?.right ?? window.innerWidth;
  const boundaryBottom = boundaryRect?.bottom ?? window.innerHeight;

  const spaceLeft = clientX - boundaryLeft - MARGIN;
  const spaceRight = boundaryRight - clientX - MARGIN;

  // 非浏览器模式：优先向右（菜单落在 clientX 右侧，即 position 以 Left 结尾）
  // 浏览器模式：优先向左（菜单落在 clientX 左侧，即 position 以 Right 结尾）
  const horizontal = browserModeOpen
    ? (spaceLeft >= MENU_WIDTH ? 'Right' : 'Left')
    : (spaceRight >= MENU_WIDTH ? 'Left' : 'Right');

  const vertical = (boundaryBottom - clientY - MARGIN) >= MENU_HEIGHT ? 'bottom' : 'top';
  return `${vertical}${horizontal}`;
}

export function createDirectoryMenuTargets(
  libraryId: number,
  { dismissDirectoryMenu, request, trackOpening }: Pick<DirectoryMenuSession, 'dismissDirectoryMenu' | 'request' | 'trackOpening'>,
  { treeDataRef, selectedNodeIdsRef, commitSelection, cancelLocate }: Targets,
  { treeContainerRef, browserModeOpen, appearance, quickBuiltInTypes, t, getAudioArchiveSubtitleMenuState }: Presentation,
  prepareCommands: ReturnType<typeof createDirectoryMenuCommands>,
) {
  const showContextMenu = (x: number, y: number, node: RepositoryNode | null, isFolder: boolean, tabRequest?: TabContextMenuRequest) => {
    const present = request();
    const targets = captureTreeMenuSelection(treeDataRef.current, tabRequest ? [] : selectedNodeIdsRef.current, node);
    if (!targets) {
      Toast.warning(t('files.feedback.selectionChanged'));
      return;
    }
    const { execute, bulkSelection, pluginCommands, canCreateFileLabel, fileLabelEntries } = prepareCommands(node, isFolder, targets, tabRequest);
    void present(
      tabRequest,
      () => !tabRequest && !bulkSelection && node ? getAudioArchiveSubtitleMenuState?.(node) : undefined,
      subtitleMenu => openDirectoryContextMenu({
        bulkSelection, pluginCommands, canCreateFileLabel, quickBuiltInTypes, fileLabelEntries,
        tabMenu: tabRequest?.tabMenu,
        workspaceWindowId: tabRequest?.workspaceWindowId,
        isFolder,
        node: createContextMenuNodeSnapshot(node, subtitleMenu),
        x,
        y,
      }, resolveDirectoryMenuIconTheme(appearance), () => {
        const boundaryRect = tabRequest ? null : resolveTreeBoundaryRect(treeContainerRef, browserModeOpen);
        return {
          boundaryRect,
          position: resolveMenuPosition(x, y, boundaryRect, browserModeOpen),
          submenuPreferredHorizontal: browserModeOpen ? 'left' : 'right',
        };
      }, getCurrentAppLanguage()),
      execute,
    );
  };

  const openMenu = (event: React.MouseEvent, node: RepositoryNode | null, isFolder: boolean) => {
    event.preventDefault();
    event.stopPropagation();
    dismissDirectoryMenu();
    let { clientX, clientY } = event;
    if (clientX === 0 && clientY === 0 && event.currentTarget.tagName === 'BUTTON') {
      // Keyboard activation of the toolbar button has no pointer coordinates.
      const bounds = event.currentTarget.getBoundingClientRect();
      clientX = bounds.left;
      clientY = bounds.bottom;
    }
    if (node && !selectedNodeIdsRef.current.includes(node.id)) {
      cancelLocate();
      commitSelection([node.id], node.key);
    }
    showContextMenu(clientX, clientY, node, isFolder);
  };
  const openRootContextMenu: React.MouseEventHandler<HTMLElement> = event => openMenu(event, null, true);

  const handleTreeContextMenu: React.MouseEventHandler<HTMLDivElement> = e => {
    const target = e.target as HTMLElement | null;
    if (target?.closest('[data-directory-tree-section]')) {
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    const optionElement = target?.closest('.semi-tree-option');
    if (optionElement) {
      const labelElement = optionElement.querySelector<HTMLElement>('.tree-node-label[data-node-key]');
      const nodeKey = String(labelElement?.dataset.nodeKey || '').trim();
      if (nodeKey) {
        const fallbackNode = findNodeByKey(treeDataRef.current || [], nodeKey);
        if (fallbackNode) {
          openMenu(e, fallbackNode, String(labelElement?.dataset.nodeFolder) === 'true');
          return;
        }
      }
    }
    // 空白区域右键：打开根目录菜单
    openRootContextMenu(e);
  };

  function openTabContextMenu(tabRequest: TabContextMenuRequest) {
    dismissDirectoryMenu();
    const isOpening = trackOpening();
    void (async () => {
      const tab = tabRequest.tab;
      const nodeId = tab?.nodeId;
      let node: RepositoryNode | null = null;
      if (tab?.libraryId === libraryId && typeof nodeId === 'number' && Number.isSafeInteger(nodeId) && nodeId > 0) {
        node = findNodeById(treeDataRef.current, nodeId);
        if (!node) {
          try {
            const detail = await fetchNodeDetailById(nodeId);
            if (detail.id === nodeId && detail.libraryId === libraryId) {
              node = { ...detail, key: `${detail.parentId}:${detail.id}`, label: detail.name, isLeaf: detail.type === 'file' };
            }
          } catch (error) {
            runtimeLogger.warn('标签对应节点详情不可用:', error);
          }
        }
      }
      if (!isOpening() || !tabRequest.isCurrent()) return;
      showContextMenu(tabRequest.x, tabRequest.y, node, node !== null && resolveNodeType(node) === 'dir', tabRequest);
    })();
  }

  return { openMenu, openRootContextMenu, openTabContextMenu, handleTreeContextMenu };
}

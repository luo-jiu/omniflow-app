import type { MouseEvent, MouseEventHandler, ReactNode, Ref } from 'react';
import type { FileViewerTab } from '@/contexts/file-viewer.context';
import type { PluginCommandOpenRequest } from '@/features/plugin-commands/command-open-request';
import type { WorkspaceTabMenu, WorkspaceTabMenuAction } from '@/service/overlay/types';
import type { TagItem } from '@/features/tag-management/services/tag.api';
import type { PickFileDestination } from '../../hooks/useFileDestinationPicker';
import type { AudioArchiveSubtitleMenuState, Node as RepositoryNode } from '../../hooks/use-repository-tree/types';

export interface TabContextMenuRequest {
  workspaceWindowId?: string;
  x: number;
  y: number;
  tab: FileViewerTab | null;
  tabMenu: WorkspaceTabMenu;
  isCurrent: () => boolean;
  onTabAction: (action: WorkspaceTabMenuAction) => void;
}

export interface DirectoryTreeHandle {
  isEditingNode: () => boolean;
  openTabContextMenu: (request: TabContextMenuRequest) => void;
  isRawDirectoryOpen: (nodeKey: string) => boolean;
  expandSelectedRawDirectory: () => Promise<void> | undefined;
  prepareCollapse: (directoryKeys?: readonly string[]) => ReadonlySet<string> | undefined;
}

export interface DirectoryTreeProps {
  treeRef?: Ref<DirectoryTreeHandle>;
  viewedNodeId?: number | null;
  renderToolbar?: (
    selectedDirectoryKeys: readonly string[] | undefined,
    sectionOpen: boolean,
    openRootContextMenu: MouseEventHandler<HTMLElement>,
  ) => ReactNode;
  libraryTitle?: string;
  trailingSections?: ReactNode;
  treeData: any[];
  rootLoadState?: 'ready' | 'loading' | 'failed';
  onRetryRoot?: () => void;
  expandedKeys: string[];
  onExpand: (keys: string[]) => void;
  onDoubleClick: (e: MouseEvent, node: any) => void;
  // 点击箭头时异步加载子节点
  loadData?: (node: any) => Promise<void>;
  ensureTreeChildForLocate: (parentId: number, childId: number, isCurrent: () => boolean) => Promise<void>;
  expandTreePathForLocate: (keys: string[]) => void;
  revealSidePanel?: () => void;
  sidePanelReady?: boolean;
  // 上传成功后，通知父组件刷新某个节点
  onUploadSuccess?: (parentNode: any, newNode: any) => void;
  // 新建节点需要立即进入行内编辑，不经过上传批量追加队列。
  onCreateSuccess?: (parentNode: any, newNode: any) => void;
  // 删除成功后，通知父组件刷新（通常刷新父节点或整树）
  // deletedNodeKey 是节点的 key，格式为 `${parentId}:${id}`
  onDeleteSuccess?: (parentNode: any, deletedNodeKey: string) => void;
  // 重命名成功后的回调
  onRenameSuccess?: (nodeKey: string, payload: { name: string; ext?: string }) => void;
  // 配置更新成功后的回调（内置类型/归档模式）
  onConfigSuccess?: (nodeKey: string, payload: { builtInType?: string; archiveMode?: number }) => void;
  // 拖拽移动成功后，通知父组件刷新受影响父目录
  onMoveSuccess?: (payload: { affectedParentIds: number[] }) => void | Promise<void>;
  onPickFileDestination?: PickFileDestination;
  onRefreshNode?: (node: any) => void | Promise<void>;
  onToggleAudioArchiveSubtitles?: (node: any, visible: boolean) => void | Promise<void>;
  getAudioArchiveSubtitleMenuState?: (node: RepositoryNode) => Promise<AudioArchiveSubtitleMenuState> | undefined;
  onOpenFileInBrowser?: (payload: {
    fileExt: string;
    fileName: string;
    nodeId: number;
  }) => void | Promise<void>;
  onOpenMediaTool?: (node: any) => void | Promise<void>;
  onOpenPluginCommand?: (request: PluginCommandOpenRequest) => void;
  onCreateFileLabel?: () => void;
  onEditFileLabels?: (request: { nodeIds: number[]; targetName?: string }) => void;
  quickFileLabels?: readonly TagItem[];
  onToggleQuickFileLabel?: (request: { nodeIds: readonly number[]; label: TagItem }) => Promise<void>;
  onSelectionChange?: (payload: {
    firstNode: any | null;
    primaryNode: any | null;
    selectedNodeIds: number[];
  }) => void;
  libraryId: number;
  rootNodeId: number | null;
  // 浏览器模式开关；决定右键菜单展开方向与 boundary
  // - 关闭：菜单延主工作区向右展开（用 window 作 boundary）
  // - 开启：菜单沿侧栏向左展开（用 tree 容器作 boundary，避开 BrowserView）
  browserModeOpen?: boolean;
}

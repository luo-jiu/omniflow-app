import { notifyLibraryFilesDeleted } from '@/features/file-viewer/services/file-deletion-events';
import { directoryCommands, isDirectoryMediaFile } from '@/features/file-explorer/directory-commands';
import { isNamespacedContributionId } from '@/features/extensions/contribution-registry';
import { pluginManagementApi } from '@/service/plugins/plugin-management.api';
import { getPluginCommandMenuItems, resolvePluginCommandMenuAction } from '@/features/plugin-commands/command-menu';
import type { PluginCommandOpenRequest } from '@/features/plugin-commands/command-open-request';
import React, { ReactNode, useCallback, useContext, useEffect, useId, useImperativeHandle, useMemo, useRef, useState } from 'react';
import type { FileViewerTab } from '@/contexts/file-viewer.context';
import { useLibraryWorkspaceControls } from '@/contexts/library-workspace-controls.context';
import { AppearanceViewContext } from '@/features/appearance/appearance.context';
import { resolveDirectoryMenuIconTheme } from '@/features/appearance/node-icon-assets';
import { Tree, Toast, Input } from '@douyinfe/semi-ui';
import { CopyCheckNeededError } from '@/modules/transfer-center/services/copy-task.api';
import { libraryTransferPath } from '@/modules/transfer-center/navigation';
import { API_CONFIG } from '@/config/api';
import { ResourceLabel } from '@/components/business/resource-label';
import { IconChevronRightStroked } from '@douyinfe/semi-icons';
import {
  batchSetArchiveChildrenBuiltInType,
  copyLibraryNode,
  createNode,
  fetchLibrary,
  fetchNodeDetailById,
  getFileLink,
  moveNodesBatch,
  renameNode,
  sortDirectoryChildren,
  updateNodeConfig,
} from "../../services/file.api";
import { buildFileFullName, splitFileBaseNameAndExt } from '@/utils/fileTreeSettings';
import { validateWindowsLikeFileName } from '@/utils/windowsFileName';
import { runtimeLogger } from '@/utils/runtimeLogger';
import { getTranslator, type Translate } from '@/shared/i18n';
import { useI18n } from '@/shared/i18n/react';
import { getCurrentAppLanguage } from '@/features/user/preferences/app-language';
import { ApiResponseError } from '@/service/request/api-error';
import { localizeApiError } from '@/service/request/localize-api-error';
import { resolveTreeRefreshTargetId } from '../../utils/tree-refresh-target';
import { formatLibraryPath } from '../../utils/library-path';
import { useFileViewer } from '@/hooks/useFileViewer';
import { useViewerAccountScope } from '@/features/file-viewer/session';
import { globalAudioPlayer } from '@/features/file-viewer/services/global-audio-player';
import { softDeleteNodeSubtree } from '@/features/file-explorer/services/node-deletion';
import { notifyLibraryNodesMutated } from '@/features/file-explorer/services/node-mutation-events';
import type { PickFileDestination } from '@/features/file-explorer/hooks/useFileDestinationPicker';
import type { AudioArchiveSubtitleMenuState, Node as RepositoryNode } from '@/features/file-explorer/hooks/use-repository-tree/types';
import DirectoryNodeIcon from './DirectoryNodeIcon';
import { ExpandedDirectoryKeysContext } from './directory-icon.context';
import { DirectorySectionBody, DirectorySectionHeading } from './DirectorySection';
import { DirectoryTreeProperties } from './style';
import { useDirectoryTreeIndentMode } from '../../hooks/useDirectoryTreeIndentMode';
import { useBuiltInMenuMode } from '../../hooks/useBuiltInMenuMode';
import { useLibraryDownload } from '@/features/file-explorer/hooks/useLibraryDownload';
import { hasExternalUploadData } from '@/features/file-explorer/services/external-browser-resource-upload.api';
import { TREE_LOCATE_NODE_EVENT, type TreeLocateNodeDetail } from '@/features/file-explorer/services/tree-locate';
import { useDirectoryUpload } from './hooks/useDirectoryUpload';
import {
  type ExternalUploadResolution,
  resolveExternalUpload,
  resolveVisibleTreeNodeAtPoint,
} from './utils/external-upload';
import {
  captureTreeMenuSelection,
  type TreeMenuSelection,
  buildNodeLogicalPath,
  buildNodeFileName,
  collectTreeBranchKeys,
  findNodeById,
  findNodeByKey,
  resolveNodeBaseName,
  resolveNodeExt,
  resolveNodeType,
} from './utils/tree-node';
import { getTreeSelectionPositions, resolveTreeSelection } from './utils/tree-selection';
import { findLoadedTreeLocatePath, resolveTreeLocatePath } from './utils/tree-locate-path';
import type { OverlayBoundaryRect } from '@/components/ui/context-menu';
import { openOverlay } from '@/service/overlay/overlay.api';
import { openDirectoryContextMenu } from './context-menu/directory-menu-presenter';
import { BUILT_IN_TYPE_LABELS, getDirectoryMenuBulkSelection, parseSetBuiltInTypeAction } from './context-menu/directory-mode-actions';
import { isAllowedWorkspaceTabAction, isTabNodeAction, resolveDirectorySort } from './context-menu/directory-menu-items';
import type { TagItem } from '@/features/tag-management/services/tag.api';
import type {
  DirectoryContextMenuNodeSnapshot,
  DirectoryContextMenuResult,
  OverlayContextMenuPosition,
  WorkspaceTabMenu,
  WorkspaceTabMenuAction,
} from '@/service/overlay/types';
import { useNodePropertiesOverlay } from '@/features/file-explorer/hooks/useNodePropertiesOverlay';
import MigrationDialog, { type MigrationDialogNode } from '@/features/file-explorer/components/migration-dialog';
import {
  createFileTransferDownloadUrlClaim,
  rejectFileTransferDownloadUrlClaim,
  registerFileTransferInternalDropClaim,
  resolveFileTransferDownloadUrlClaim,
  warmFileTransferDownloadUrlEnvironment,
} from '@/features/file-transfer/services/file-transfer.api';
import {
  LIBRARY_FILE_BROWSER_DRAG_DATA_TYPE,
  type LibraryFileBrowserDragPayload,
} from '@/features/file-transfer/model/file-transfer';
import { readDraggedTreeNodes, startLibraryTreeDrag } from '@/features/file-transfer/model/library-tree-drag';
import { containTreeExpandDoubleClick } from '@/features/file-explorer/utils/tree-expand-behavior';
import { useCreateFileOverlay } from '@/features/file-explorer/hooks/useCreateFileOverlay';
import { useDirectoryFileLabelBadges } from '@/features/file-explorer/hooks/useDirectoryFileLabelBadges';
import { FileLabelDots } from '@/features/file-labels/components/FileLabelDots';
import { buildQuickFileLabelEntries, getQuickFileLabelAction } from '@/features/file-labels/services/file-label-quick-actions';
import { useLibraryTreeDeletionSelection } from '../../hooks/useLibraryTreeDeletionSelection';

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

interface DirectoryTreeProps {
  treeRef?: React.Ref<DirectoryTreeHandle>;
  viewedNodeId?: number | null;
  renderToolbar?: (
    selectedDirectoryKeys: readonly string[] | undefined,
    sectionOpen: boolean,
    openRootContextMenu: React.MouseEventHandler<HTMLElement>,
  ) => ReactNode;
  libraryTitle?: string;
  trailingSections?: ReactNode;
  treeData: any[];
  expandedKeys: string[];
  onExpand: (keys: string[]) => void;
  onDoubleClick: (e: React.MouseEvent, node: any) => void;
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
  libraryId: number; // 添加 libraryId prop
  rootNodeId: number | null;
  // 浏览器模式开关；决定右键菜单展开方向与 boundary
  // - 关闭：菜单延主工作区向右展开（用 window 作 boundary）
  // - 开启：菜单沿侧栏向左展开（用 tree 容器作 boundary，避开 BrowserView）
  browserModeOpen?: boolean;
}

interface DragPreviewNodeData {
  id?: string | number;
  type?: string | number;
  isLeaf?: boolean;
  label?: string;
  name?: string;
  ext?: string;
  data?: {
    rawName?: string;
    rawExt?: string;
  };
}

const TREE_DRAG_PREVIEW_ATTR = 'data-omniflow-tree-drag-preview';
const TREE_LOCATE_ROW_TIMEOUT_MS = 2000;

const EMPTY_TREE_ICON = <></>;

function removeStaleTreeDragPreviews() {
  document
    .querySelectorAll<HTMLElement>(`[${TREE_DRAG_PREVIEW_ATTR}]`)
    .forEach(element => element.remove());
}

function collectVisibleTreeNodes(nodes: any[], expandedKeySet: ReadonlySet<string>, acc: any[], depth = 0): number {
  let maxDepth = depth;
  nodes.forEach((node) => {
    acc.push(node);
    const children = Array.isArray(node.children) ? node.children : [];
    if (children.length === 0) return;
    if (String(node.type) === 'file') return;
    if (!expandedKeySet.has(String(node.key))) return;
    maxDepth = Math.max(maxDepth, collectVisibleTreeNodes(children, expandedKeySet, acc, depth + 1));
  });
  return maxDepth;
}

function isBuiltInFolderNode(node: any): boolean {
  if (!node || String(node.type) === 'file') return false;
  const builtInType = String(node.builtInType || 'DEF').toUpperCase();
  return builtInType !== 'DEF' && Number(node.archiveMode ?? 0) !== 1;
}

export default function DirectoryTree({
  treeRef,
  viewedNodeId,
  renderToolbar,
  libraryTitle,
  trailingSections,
  treeData,
  expandedKeys,
  onExpand,
  onDoubleClick,
  onUploadSuccess,
  onCreateSuccess,
  onDeleteSuccess,
  onRenameSuccess,
  onConfigSuccess,
  onMoveSuccess,
  onPickFileDestination,
  onRefreshNode,
  onToggleAudioArchiveSubtitles,
  getAudioArchiveSubtitleMenuState,
  onOpenFileInBrowser,
  onOpenMediaTool,
  onOpenPluginCommand,
  onCreateFileLabel,
  onEditFileLabels,
  quickFileLabels,
  onToggleQuickFileLabel,
  onSelectionChange,
  loadData,
  ensureTreeChildForLocate,
  expandTreePathForLocate,
  revealSidePanel,
  sidePanelReady = true,
  libraryId,
  rootNodeId,
  browserModeOpen = false,
}: DirectoryTreeProps) {
  const { closeTabByNodeId, tabs } = useFileViewer();
  const { t } = useI18n();
  const treeExpandIcon = useMemo(() => (
    <span className="tree-expand-icon" role="button" aria-label={t('files.tree.expandOrCollapse')} onDoubleClick={containTreeExpandDoubleClick}>
      <IconChevronRightStroked className="tree-expand-icon-glyph" aria-hidden="true" />
    </span>
  ), [t]);
  const appearance = useContext(AppearanceViewContext);
  const { playbackMeterRef } = useLibraryWorkspaceControls();
  const viewerAccountScope = useViewerAccountScope();
  const [sectionOpen, setSectionOpen] = useState(true);
  const bodyId = useId();

  React.useLayoutEffect(() => {
    setSectionOpen(true);
  }, [libraryId, viewerAccountScope]);

  const menuScopeRef = useRef(0);
  const menuRequestRef = useRef(0);
  const menuSessionRef = useRef<ReturnType<typeof openDirectoryContextMenu> | null>(null);
  const dismissDirectoryMenu = useCallback(() => {
    menuRequestRef.current += 1;
    const session = menuSessionRef.current;
    menuSessionRef.current = null;
    if (session) {
      void session.cancel().catch(error => runtimeLogger.warn('关闭目录右键菜单失败:', error));
    }
  }, []);
  const [migrationDialog, setMigrationDialog] = useState<{
    scope: number;
    libraryId: number;
    nodes: MigrationDialogNode[];
  } | null>(null);
  useEffect(() => {
    pluginManagementApi.start();
    menuScopeRef.current += 1;
    setMigrationDialog(null);
    return () => {
      menuScopeRef.current += 1;
      dismissDirectoryMenu();
    };
  }, [libraryId, viewerAccountScope, rootNodeId, dismissDirectoryMenu]);

  // 外部文件拖拽：悬停高亮 & 延迟展开
  const [dragOverKey, setDragOverKey] = useState<string | null>(null);
  const expandTimerRef = useRef<number | null>(null);

  const showCreateFile = useCreateFileOverlay({ libraryId, accountScope: viewerAccountScope });
  const treeContainerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const viewport = treeContainerRef.current;
    if (!viewport) return;
    // A single wheel tick can emit scroll and scrollend in the same frame.
    // Let the thumb paint before handing the fade-out back to CSS.
    let idleTimer: number | undefined;
    const show = () => {
      if (!viewport.hasAttribute('data-scrolling')) viewport.setAttribute('data-scrolling', '');
      window.clearTimeout(idleTimer);
      idleTimer = window.setTimeout(() => viewport.removeAttribute('data-scrolling'), 80);
    };
    viewport.addEventListener('scroll', show);
    return () => {
      viewport.removeEventListener('scroll', show);
      window.clearTimeout(idleTimer);
      viewport.removeAttribute('data-scrolling');
    };
  }, []);

  // 内联编辑状态（重命名用）
  const [editingKey, setEditingKey] = useState<string | null>(null);
  const [editingName, setEditingName] = useState<string>('');
  const creatingDirectoryRef = useRef(false);
  const [selectedNodeIds, setSelectedNodeIds] = useState<number[]>([]);
  const [selectionAnchorKey, setSelectionAnchorKey] = useState<string | null>(null);
  const selectedNodeIdsRef = useRef<number[]>([]);
  const selectionAnchorKeyRef = useRef<string | null>(null);

  useEffect(() => {
    selectedNodeIdsRef.current = selectedNodeIds;
  }, [selectedNodeIds]);

  useEffect(() => {
    selectionAnchorKeyRef.current = selectionAnchorKey;
  }, [selectionAnchorKey]);

  const commitSelection = useCallback((nextIds: number[], nextAnchor: string | null) => {
    selectedNodeIdsRef.current = nextIds;
    selectionAnchorKeyRef.current = nextAnchor;
    setSelectedNodeIds(nextIds);
    setSelectionAnchorKey(nextAnchor);
  }, []);

  const dragSelectionNodeIdsRef = useRef<number[]>([]);
  const dragCollapsedKeysRef = useRef<string[]>([]);
  const dragExpandedKeysSnapshotRef = useRef<string[]>([]);
  const dragDropHandledRef = useRef(false);
  const dragDropPendingRef = useRef(false);
  const externalDragExpandedKeysSnapshotRef = useRef<string[] | null>(null);

  // Tree 内容容器（可滚动内容层在 wrapper 中）
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  // 右键打开原始目录或定位内部节点时，临时显示其子树。
  const rawOpenAllowedKeysRef = useRef<Set<string>>(new Set());
  const [rawOpenVersion, setRawOpenVersion] = useState(0);

  const treeDataRef = useRef<any[]>(treeData);
  const releaseTreeDrag = useRef<(() => void) | undefined>(undefined);
  useEffect(() => () => releaseTreeDrag.current?.(), [libraryId]);
  const locateRequestRef = useRef(0);
  const pendingRawDirectoryOpensRef = useRef(new Map<string, symbol>());
  const [pendingLocate, setPendingLocate] = useState<{ requestId: number; nodeId: number; key: string } | null>(null);

  const expandedKeysRef = useRef<string[]>(expandedKeys);

  const ROOT_PARENT_ID = Number.isFinite(rootNodeId) && Number(rootNodeId) > 0 ? Number(rootNodeId) : null;

  const resolveRootParentId = () => {
    if (ROOT_PARENT_ID !== null) {
      return ROOT_PARENT_ID;
    }
    Toast.warning(t('files.feedback.rootPending'));
    return null;
  };

  const {
    handleExternalDropOnFolder,
    handlePickUploadFromDesktop,
  } = useDirectoryUpload({
    accountScope: viewerAccountScope,
    libraryId,
    onUploadSuccess,
    resolveParentNodeForAppend: (parentId: number) => {
      if (ROOT_PARENT_ID !== null && parentId === ROOT_PARENT_ID) {
        return {
          id: ROOT_PARENT_ID,
          key: 'root',
          label: '根目录',
          libraryId,
        };
      }
      return findNodeById(treeDataRef.current || [], parentId);
    },
    resolveRootParentId,
    resolveTargetPath: (node: any) => buildNodeLogicalPath(
      treeDataRef.current || [],
      node,
      ROOT_PARENT_ID,
    ),
    rootNodeId: ROOT_PARENT_ID,
  });

  const { showNodeProperties } = useNodePropertiesOverlay({
    libraryId,
    rootNodeId: ROOT_PARENT_ID,
  });

  const download = useLibraryDownload(true, libraryId, viewerAccountScope, rootNodeId ?? undefined);

  React.useLayoutEffect(() => {
    treeDataRef.current = treeData;
  }, [treeData]);

  useEffect(() => {
    void warmFileTransferDownloadUrlEnvironment().catch((error) => {
      runtimeLogger.warn('初始化目录树文件导出服务失败:', error);
    });
  }, []);

  const attachDownloadUrlToTreeDrag = (info: any, draggedNode: any, selectedIds: number[]) => {
    if (selectedIds.length !== 1 || resolveNodeType(draggedNode) !== 'file') {
      return;
    }
    const dragEvent = info?.event || info?.nativeEvent;
    const dataTransfer = dragEvent?.dataTransfer as DataTransfer | undefined;
    if (!dataTransfer) return;

    const nodeId = Number(draggedNode?.id);
    const fileName = buildNodeFileName(draggedNode) || `file-${nodeId}`;
    const claim = createFileTransferDownloadUrlClaim(fileName);
    if (!claim) return;
    const rawMimeType = String(draggedNode?.mimeType || '').trim();
    const mimeType = /^[a-z0-9!#$&^_.+-]+\/[a-z0-9!#$&^_.+-]+$/i.test(rawMimeType)
      ? rawMimeType
      : 'application/octet-stream';

    try {
      registerFileTransferInternalDropClaim({
        claimId: claim.claimId,
        fileName: claim.fileName,
      });
      dataTransfer.setData('DownloadURL', `${mimeType}:${claim.fileName}:${claim.downloadUrl}`);
      const browserDragPayload: LibraryFileBrowserDragPayload = {
        claimId: claim.claimId,
        fileName: claim.fileName,
        mimeType,
      };
      try {
        dataTransfer.setData(
          LIBRARY_FILE_BROWSER_DRAG_DATA_TYPE,
          JSON.stringify(browserDragPayload),
        );
      } catch (error) {
        runtimeLogger.warn('写入目录树内部拖拽声明失败:', error);
      }
      void getFileLink(nodeId, Number(libraryId), 60)
        .then(sourceUrl => resolveFileTransferDownloadUrlClaim({
          claimId: claim.claimId,
          fileName: claim.fileName,
          mimeType,
          sourceUrl,
        }))
        .catch((error) => {
          runtimeLogger.warn('准备目录树文件导出链接失败:', error);
          return rejectFileTransferDownloadUrlClaim({
            claimId: claim.claimId,
            error: error instanceof Error ? error.message : String(error),
            fileName: claim.fileName,
          }).catch(() => false);
        });
    } catch (error) {
      runtimeLogger.warn('写入目录树 DownloadURL 失败:', error);
    }
  };

  const onSelectionChangeRef = useRef(onSelectionChange);
  useEffect(() => {
    onSelectionChangeRef.current = onSelectionChange;
  }, [onSelectionChange]);

  useEffect(() => {
    const handler = onSelectionChangeRef.current;
    if (!handler) {
      return;
    }
    const primaryNodeId = selectedNodeIds[selectedNodeIds.length - 1] ?? null;
    const primaryNode = primaryNodeId
      ? findNodeById(treeDataRef.current || [], Number(primaryNodeId))
      : null;
    const firstNodeId = selectedNodeIds[0];
    const firstNode = firstNodeId === primaryNodeId
      ? primaryNode
      : firstNodeId ? findNodeById(treeDataRef.current || [], firstNodeId) : null;
    handler({
      firstNode,
      primaryNode,
      selectedNodeIds,
    });
  }, [selectedNodeIds, treeData]);

  useLibraryTreeDeletionSelection(viewerAccountScope, libraryId, setSelectedNodeIds, setSelectionAnchorKey);

  // 处理文件放置逻辑
  // 外部文件拖拽
  const isExternalFileDrag = (e: React.DragEvent) => {
    return hasExternalUploadData(e.dataTransfer);
  };

  const hasActiveInternalTreeDrag = () => dragSelectionNodeIdsRef.current.length > 0;

  const isRawOpenAllowed = (nodeKey: string): boolean => rawOpenAllowedKeysRef.current.has(nodeKey);
  const allowRawOpen = useCallback((nodeKey: string) => {
    const allowedKeys = rawOpenAllowedKeysRef.current;
    if (allowedKeys.has(nodeKey)) return;
    allowedKeys.add(nodeKey);
    setRawOpenVersion(v => v + 1);
  }, []);

  React.useLayoutEffect(() => () => {
    locateRequestRef.current += 1;
  }, [libraryId, rootNodeId, viewerAccountScope]);

  const locateNodeInTreeById = useCallback(async (nodeId: number, expandDirectory = false) => {
    const requestId = ++locateRequestRef.current;
    const isCurrent = () => locateRequestRef.current === requestId;
    setPendingLocate(null);
    revealSidePanel?.();

    try {
      if (ROOT_PARENT_ID === null) throw new Error('资料库根目录尚未就绪');
      const ids = await resolveTreeLocatePath({
        nodeId,
        rootId: ROOT_PARENT_ID,
        libraryId,
        isCurrent,
        readNode: fetchNodeDetailById,
      });
      if (!isCurrent() || !ids?.length) return;
      setSectionOpen(true);

      let parentId = ROOT_PARENT_ID;
      for (const id of ids) {
        await ensureTreeChildForLocate(parentId, id, isCurrent);
        if (!isCurrent()) return;
        parentId = id;
      }

      const path = findLoadedTreeLocatePath(treeDataRef.current, ids);
      const targetNode = path?.at(-1);
      if (!path || !targetNode) throw new Error('目标目录路径已变化');

      const ancestors = path.slice(0, -1);
      for (const ancestor of ancestors) {
        if (isBuiltInFolderNode(ancestor)) allowRawOpen(ancestor.key);
      }
      expandTreePathForLocate(ancestors.map(node => node.key));
      if (expandDirectory && resolveNodeType(targetNode) === 'dir') {
        await loadData?.(targetNode);
        if (!isCurrent()) return;
        expandTreePathForLocate([targetNode.key]);
      }
      setPendingLocate({ requestId, nodeId, key: targetNode.key });
    } catch (error) {
      if (!isCurrent()) return;
      runtimeLogger.warn('目录树定位节点失败:', error);
      Toast.warning(getTranslator(getCurrentAppLanguage())('files.feedback.locateMissing'));
    }
  }, [ROOT_PARENT_ID, allowRawOpen, ensureTreeChildForLocate, expandTreePathForLocate, libraryId, loadData, revealSidePanel]);

  const handleLoadData = async (node: any) => {
    if (!loadData) return;
    if (isBuiltInFolderNode(node) && !isRawOpenAllowed(node.key)) {
      return;
    }
    try {
      await loadData(node);
    } catch (error) {
      // Semi 只在加载 Promise 完成时清除转圈。加载状态仍由树数据决定，下次可重试。
      runtimeLogger.warn('展开目录失败:', error);
      const t = getTranslator(getCurrentAppLanguage());
      Toast.error(localizeApiError(error, t, t('files.feedback.expandFailed')));
    }
  };

  const expandedDirectoryKeys = React.useMemo(() => new Set(expandedKeys.map(String)), [expandedKeys]);

  const { renderTreeData, loadedKeys } = React.useMemo(() => {
    // 原始目录的显示范围变化时重新投影树。
    void rawOpenVersion;
    const loadedKeys: string[] = [];

    const patchNodes = (nodes: any[]): any[] => {
      return nodes.map(node => {
        const isRawFolder = isBuiltInFolderNode(node);
        const icon = String(node.type) === 'file'
          ? node.icon
          : <DirectoryNodeIcon nodeKey={String(node.key)} builtInType={node.builtInType} archiveMode={node.archiveMode} />;
        if (isRawFolder && !isRawOpenAllowed(node.key)) {
          return { ...node, icon, isLeaf: true, loaded: false, children: [] };
        }
        if (String(node.type) === 'dir' && node.loaded === true) {
          loadedKeys.push(String(node.key));
        }

        const patchedChildren = node.children && node.children.length > 0
          ? patchNodes(node.children)
          : node.children;

        if (String(node.type) === 'file') {
          if (patchedChildren !== node.children) {
            return { ...node, children: patchedChildren };
          }
          return node;
        }

        // icon 保持 ReactNode，开合变化由只读 Context 投影。
        return {
          ...node,
          icon,
          isLeaf: isRawFolder ? false : node.isLeaf,
          children: patchedChildren,
        };
      });
    };

    return { renderTreeData: patchNodes(treeData), loadedKeys };
  }, [rawOpenVersion, treeData]);

  const indentMode = useDirectoryTreeIndentMode();
  const quickBuiltInTypes = useBuiltInMenuMode() === 'inline';
  const { visibleNodesLinear, maxVisibleDepth } = React.useMemo(() => {
    const visibleNodesLinear: any[] = [];
    const maxVisibleDepth = collectVisibleTreeNodes(renderTreeData, expandedDirectoryKeys, visibleNodesLinear);
    return { visibleNodesLinear, maxVisibleDepth };
  }, [expandedDirectoryKeys, renderTreeData]);
  const fileLabelBadges = useDirectoryFileLabelBadges(treeContainerRef, libraryId, viewerAccountScope, sidePanelReady && sectionOpen);
  const visibleNodesByKey = React.useMemo(() => new Map(
    visibleNodesLinear.map(node => [String(node.key || ''), node]),
  ), [visibleNodesLinear]);
  const selectedDirectoryKeys = React.useMemo(() => {
    if (selectedNodeIds.length === 0) return undefined;
    const selection = new Set(selectedNodeIds);
    return visibleNodesLinear
      .filter(node => node.type === 'dir' && selection.has(node.id))
      .map(node => String(node.key));
  }, [selectedNodeIds, visibleNodesLinear]);
  const selectionPositions = React.useMemo(
    () => getTreeSelectionPositions(visibleNodesLinear, selectedNodeIds),
    [visibleNodesLinear, selectedNodeIds],
  );
  const locateTargetVisible = pendingLocate !== null
    && visibleNodesByKey.get(pendingLocate.key)?.id === pendingLocate.nodeId;

  useEffect(() => {
    if (!pendingLocate) return;
    const timer = window.setTimeout(() => {
      if (locateRequestRef.current !== pendingLocate.requestId) return;
      locateRequestRef.current += 1;
      setPendingLocate(null);
      Toast.warning(getTranslator(getCurrentAppLanguage())('files.feedback.locateNotShown'));
    }, TREE_LOCATE_ROW_TIMEOUT_MS);
    return () => window.clearTimeout(timer);
  }, [pendingLocate]);

  React.useLayoutEffect(() => {
    if (!pendingLocate || !locateTargetVisible || !sidePanelReady || !sectionOpen) return;

    const revealRow = () => {
      if (locateRequestRef.current !== pendingLocate.requestId) return;
      const container = treeContainerRef.current;
      const label = wrapperRef.current?.querySelector<HTMLElement>(
        `[data-file-label-node-id="${pendingLocate.nodeId}"]`,
      );
      if (!container || !label || !container.contains(label) || !container.clientWidth || !container.clientHeight
        || wrapperRef.current?.getAnimations().some(animation => animation.playState === 'running')) {
        frame = window.requestAnimationFrame(revealRow);
        return;
      }
      const labelRect = label.getBoundingClientRect();
      const expandingBranch = label.closest<HTMLElement>('.semi-collapsible-wrapper');
      if (labelRect.height === 0 || (expandingBranch && expandingBranch.clientHeight + 1 < expandingBranch.scrollHeight)) {
        frame = window.requestAnimationFrame(revealRow);
        return;
      }

      const viewport = container.getBoundingClientRect();
      const top = container.scrollTop + labelRect.top - viewport.top - (container.clientHeight - labelRect.height) / 2;
      const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

      locateRequestRef.current += 1;
      commitSelection([pendingLocate.nodeId], pendingLocate.key);
      setPendingLocate(null);
      container.scrollTo({ top: Math.max(0, top), behavior: reducedMotion ? 'instant' : 'smooth' });
    };
    let frame = window.requestAnimationFrame(revealRow);
    return () => window.cancelAnimationFrame(frame);
  }, [commitSelection, locateTargetVisible, pendingLocate, sidePanelReady, sectionOpen]);

  const getVisibleNodesLinear = (): any[] => visibleNodesLinear;

  useEffect(() => {
    expandedKeysRef.current = expandedKeys;
  }, [expandedKeys]);

  const buildParentIdMap = (nodes: any[]): Map<number, number> => {
    const parentMap = new Map<number, number>();
    const dfs = (currentNodes: any[]) => {
      currentNodes.forEach((node) => {
        const nodeId = Number(node?.id);
        if (Number.isFinite(nodeId) && nodeId > 0) {
          const parentId = Number(node?.parentId);
          parentMap.set(nodeId, Number.isFinite(parentId) && parentId > 0 ? parentId : 0);
        }
        if (Array.isArray(node?.children) && node.children.length > 0) {
          dfs(node.children);
        }
      });
    };
    dfs(nodes);
    return parentMap;
  };

  const isDescendantNodeById = (
    nodeId: number,
    maybeAncestorId: number,
    parentMap: Map<number, number>,
  ): boolean => {
    let current = Number(nodeId);
    const visited = new Set<number>();
    while (Number.isFinite(current) && current > 0 && !visited.has(current)) {
      if (current === maybeAncestorId) {
        return true;
      }
      visited.add(current);
      current = Number(parentMap.get(current) || 0);
    }
    return false;
  };

  const normalizeMoveSelection = (candidateNodeIds: number[]): any[] => {
    const deduped = Array.from(new Set(candidateNodeIds.filter(id => Number.isFinite(id) && id > 0)));
    if (deduped.length === 0) return [];

    const visibleNodes = getVisibleNodesLinear();
    const visibleIndexMap = new Map<number, number>();
    const nodeById = new Map<number, any>();
    visibleNodes.forEach((node, index) => {
      const nodeId = Number(node?.id);
      if (!Number.isFinite(nodeId) || nodeId <= 0) return;
      visibleIndexMap.set(nodeId, index);
      nodeById.set(nodeId, node);
    });

    const orderedNodeIds = deduped
      .map((id) => ({ id, index: visibleIndexMap.get(id) ?? Number.MAX_SAFE_INTEGER }))
      .sort((a, b) => a.index - b.index || a.id - b.id)
      .map(item => item.id);

    const parentMap = buildParentIdMap(treeDataRef.current || []);
    const selectedSet = new Set(orderedNodeIds);
    return orderedNodeIds
      .filter((nodeId) => {
        let parentId = Number(parentMap.get(nodeId) || 0);
        const visited = new Set<number>();
        while (Number.isFinite(parentId) && parentId > 0 && !visited.has(parentId)) {
          if (selectedSet.has(parentId)) {
            return false;
          }
          visited.add(parentId);
          parentId = Number(parentMap.get(parentId) || 0);
        }
        return true;
      })
      .map(nodeId => nodeById.get(nodeId))
      .filter(Boolean);
  };

  const handleSelectionIntent = (treeNode: any, event: React.MouseEvent) => {
    if (!treeNode) return;
    const nodeId = Number(treeNode.id);
    if (!Number.isFinite(nodeId) || nodeId <= 0) return;

    const targetKey = String(treeNode.key || '');
    const resolved = resolveTreeSelection({
      visibleNodes: getVisibleNodesLinear()
        .map(item => ({ id: Number(item?.id), key: String(item?.key || '') })),
      targetKey,
      anchorKey: selectionAnchorKeyRef.current,
      selectedNodeIds: selectedNodeIdsRef.current,
      withRange: event.shiftKey,
      withToggle: event.metaKey || event.ctrlKey,
    });
    if (!resolved) return;

    locateRequestRef.current += 1;
    setPendingLocate(null);
    commitSelection(resolved.selectedNodeIds, resolved.anchorKey);
  };

  /**
   * Semi Tree exposes modifier keys only on the native row event. Delegate
   * selection from the tree wrapper so row icons and blank row space behave
   * like the label. Semi's expand switcher stops propagation, so expanding a
   * directory does not unexpectedly change the selection.
   */
  const handleTreeSelectionClick = (event: React.MouseEvent<HTMLDivElement>) => {
    if (event.defaultPrevented) return;
    const target = event.target as HTMLElement | null;
    if (!target) return;
    if (target.closest('[data-directory-tree-section]')) {
      event.stopPropagation();
      return;
    }
    if (target.closest('.semi-tree-option-expand-icon, .semi-tree-option-spin-icon, .semi-tree-option-empty-icon')) {
      return;
    }

    const option = target.closest<HTMLElement>('.semi-tree-option');
    const nodeKey = String(option?.dataset.key || '').trim();
    if (!nodeKey) {
      if (selectedNodeIdsRef.current.length > 0) {
        locateRequestRef.current += 1;
        setPendingLocate(null);
        commitSelection([], null);
      }
      return;
    }

    const treeNode = findNodeByKey(treeDataRef.current || [], nodeKey);
    if (!treeNode) return;
    handleSelectionIntent(treeNode, event);
  };

  const applyTemporaryExpandedKeys = useCallback((keys: string[]) => {
    expandedKeysRef.current = keys;
    onExpand(keys);
  }, [onExpand]);

  const collapseConfiguredDirectory = useCallback((targetNode: any) => {
    if (!targetNode || String(targetNode.type) === 'file' || !targetNode.key) {
      return;
    }

    const currentNode = findNodeByKey(treeDataRef.current || [], targetNode.key) || targetNode;
    const collapseKeys = collectTreeBranchKeys([currentNode], new Set([currentNode.key]));

    if (collapseKeys.size === 0) {
      return;
    }

    let rawOpenAuthorizationChanged = false;
    collapseKeys.forEach((key) => {
      rawOpenAuthorizationChanged = rawOpenAllowedKeysRef.current.delete(key)
        || rawOpenAuthorizationChanged;
    });
    if (rawOpenAuthorizationChanged) {
      setRawOpenVersion(version => version + 1);
    }
    const nextExpandedKeys = expandedKeysRef.current.filter(key => !collapseKeys.has(key));
    if (nextExpandedKeys.length !== expandedKeysRef.current.length) {
      applyTemporaryExpandedKeys(nextExpandedKeys);
    }
  }, [applyTemporaryExpandedKeys]);

  const resetDragCollapseTracking = () => {
    dragCollapsedKeysRef.current = [];
    dragExpandedKeysSnapshotRef.current = [];
    dragDropHandledRef.current = false;
    dragDropPendingRef.current = false;
  };

  const restoreDragCollapsedKeys = () => {
    const snapshot = dragExpandedKeysSnapshotRef.current;
    if (snapshot.length > 0) {
      applyTemporaryExpandedKeys(snapshot);
    }
    resetDragCollapseTracking();
  };

  const prepareDragCollapsedNodes = (candidateSelectionIds: number[]) => {
    const normalizedMoveNodes = normalizeMoveSelection(candidateSelectionIds);
    const expandedSnapshot = expandedKeysRef.current;
    const collapsibleKeys = normalizedMoveNodes
      .filter(node => String(node?.type) === 'dir' && expandedSnapshot.includes(String(node?.key || '')))
      .map(node => String(node.key || ''))
      .filter(Boolean);

    if (collapsibleKeys.length === 0) {
      resetDragCollapseTracking();
      return;
    }

    dragExpandedKeysSnapshotRef.current = expandedSnapshot;
    dragCollapsedKeysRef.current = collapsibleKeys;

    const collapseSet = new Set(collapsibleKeys);
    applyTemporaryExpandedKeys(expandedSnapshot.filter(key => !collapseSet.has(key)));
  };

  const beginExternalDragExpandSession = () => {
    if (externalDragExpandedKeysSnapshotRef.current !== null) {
      return;
    }
    externalDragExpandedKeysSnapshotRef.current = [...expandedKeysRef.current];
  };

  const resetExternalDragExpandSession = () => {
    externalDragExpandedKeysSnapshotRef.current = null;
  };

  const restoreExternalDragExpandedKeys = useCallback(() => {
    const snapshot = externalDragExpandedKeysSnapshotRef.current;
    if (snapshot !== null) {
      applyTemporaryExpandedKeys(snapshot);
    }
    if (expandTimerRef.current) {
      window.clearTimeout(expandTimerRef.current);
      expandTimerRef.current = null;
    }
    resetExternalDragExpandSession();
  }, [applyTemporaryExpandedKeys]);

  const clearExternalUploadHover = (targetKey?: string | null) => {
    setDragOverKey(prev => {
      if (targetKey === undefined) {
        return null;
      }
      return prev === targetKey ? null : prev;
    });
    if (expandTimerRef.current) {
      window.clearTimeout(expandTimerRef.current);
      expandTimerRef.current = null;
    }
  };

  const applyExternalUploadHover = (resolution: ExternalUploadResolution) => {
    setDragOverKey(resolution.targetKey);
    beginExternalDragExpandSession();
  };

  const shouldShowExternalUploadHover = (hoveredNode: any | null, resolution: ExternalUploadResolution): boolean => {
    if (!hoveredNode || !resolution.targetNode || !resolution.targetKey) return false;
    if (String(hoveredNode.type) !== 'dir') return false;
    return String(hoveredNode.key || '') === resolution.targetKey;
  };

  const notifyExternalUploadBlocked = (reason: ExternalUploadResolution['blockedReason']) => {
    if (reason === 'archive') {
      Toast.warning(t('files.feedback.archiveDragUpload'));
    }
  };

  const handleExternalUploadDrop = (e: React.DragEvent, resolution: ExternalUploadResolution) => {
    if (resolution.blockedReason) {
      e.preventDefault();
      e.stopPropagation();
      notifyExternalUploadBlocked(resolution.blockedReason);
      restoreExternalDragExpandedKeys();
      return true;
    }

    if (!resolution.targetNode) {
      clearExternalUploadHover();
      restoreExternalDragExpandedKeys();
      return true;
    }

    e.preventDefault();
    e.stopPropagation();
    try {
      handleExternalDropOnFolder(resolution.targetNode, e);
    } finally {
      clearExternalUploadHover();
      restoreExternalDragExpandedKeys();
    }
    return true;
  };

  const getChildrenByParentId = (parentId: number): any[] => {
    if (ROOT_PARENT_ID !== null && parentId === ROOT_PARENT_ID) {
      return treeData;
    }
    const parentNode = findNodeById(treeData, parentId);
    return parentNode?.children || [];
  };

  const getNextSiblingId = (parentId: number, nodeId: number): number | null => {
    const siblings = getChildrenByParentId(parentId);
    const index = siblings.findIndex((item: any) => item.id === nodeId);
    if (index < 0) return null;
    const next = siblings[index + 1];
    return next?.id ?? null;
  };

  // A read failure after a committed write must not turn a successful move, delete or sort into a failed write.
  const refreshChangedParents = async (affectedParentIds: number[]) => {
    const scope = menuScopeRef.current;
    try {
      await onMoveSuccess?.({ affectedParentIds });
      return true;
    } catch (error) {
      runtimeLogger.warn('Directory refresh failed', error);
      if (scope === menuScopeRef.current) Toast.warning(localizeApiError(error, t, t('files.feedback.refreshFailed')));
      return false;
    }
  };

  const handleTreeDrop = async (info: any) => {
    runtimeLogger.debug('放下节点', info);

    const cancelDragMove = () => {
      dragDropHandledRef.current = false;
      dragDropPendingRef.current = false;
      restoreDragCollapsedKeys();
      dragSelectionNodeIdsRef.current = [];
    };

    const finishDragMove = () => {
      dragDropHandledRef.current = true;
      dragDropPendingRef.current = false;
      resetDragCollapseTracking();
      dragSelectionNodeIdsRef.current = [];
    };

    const dragNode = info?.dragNode as any;
    const dropNode = info?.node as any;
    if (!dragNode || !dropNode) {
      Toast.error(t('files.feedback.dragDataInvalid'));
      cancelDragMove();
      return;
    }

    const dropNodeId = Number(dropNode.id);
    if (!Number.isFinite(dropNodeId)) {
      Toast.error(t('files.feedback.dragNodeInvalid'));
      cancelDragMove();
      return;
    }

    const dropToGap = Boolean(info?.dropToGap);
    const dropPosition = Number(info?.dropPosition ?? 0);
    const dropNodeIndex = Number(String(dropNode.pos || '').split('-').pop() || 0);
    const relativeDropPosition = Number.isFinite(dropNodeIndex)
      ? dropPosition - dropNodeIndex
      : dropPosition;

    let newParentId = Number(dropNode.parentId || 0);
    let beforeNodeId: number | null = null;
    const parentMap = buildParentIdMap(treeDataRef.current || []);

    const draggedNodeId = Number(dragNode.id);
    const activeSelectionIds = normalizeMoveSelection(
      dragSelectionNodeIdsRef.current.length > 0
        ? dragSelectionNodeIdsRef.current
        : (Number.isFinite(draggedNodeId) && draggedNodeId > 0 ? [draggedNodeId] : selectedNodeIds),
    ).map(node => Number(node.id));
    if (activeSelectionIds.length === 0) {
      Toast.warning(t('files.feedback.chooseMove'));
      cancelDragMove();
      return;
    }
    const movingNodeSet = new Set(activeSelectionIds);

    if (dropToGap) {
      const dropParentCandidate = Number(dropNode.parentId);
      newParentId = Number.isFinite(dropParentCandidate) && dropParentCandidate > 0
        ? dropParentCandidate
        : (ROOT_PARENT_ID ?? 0);
      if (relativeDropPosition < 0) {
        let probeId: number | null = dropNodeId;
        while (probeId && movingNodeSet.has(probeId)) {
          probeId = getNextSiblingId(newParentId, probeId);
        }
        beforeNodeId = probeId;
      } else {
        let probeId: number | null = getNextSiblingId(newParentId, dropNodeId);
        while (probeId && movingNodeSet.has(probeId)) {
          probeId = getNextSiblingId(newParentId, probeId);
        }
        beforeNodeId = probeId;
      }
    } else {
      const dropNodeIsFolder = dropNode.isLeaf !== true;
      if (!dropNodeIsFolder) {
        Toast.warning(t('files.feedback.dropOnFolder'));
        cancelDragMove();
        return;
      }
      newParentId = dropNodeId;
      beforeNodeId = null;
    }

    if (!Number.isFinite(newParentId) || newParentId <= 0) {
      const rootParentId = resolveRootParentId();
      if (rootParentId === null) {
        cancelDragMove();
        return;
      }
      newParentId = rootParentId;
    }

    const normalizedMoveNodes = normalizeMoveSelection(activeSelectionIds);
    if (normalizedMoveNodes.length === 0) {
      Toast.warning(t('files.feedback.cannotMoveSelected'));
      cancelDragMove();
      return;
    }

    for (const moveNode of normalizedMoveNodes) {
      const moveNodeId = Number(moveNode.id);
      if (!Number.isFinite(moveNodeId) || moveNodeId <= 0) {
        continue;
      }
      if (newParentId === moveNodeId || isDescendantNodeById(newParentId, moveNodeId, parentMap)) {
        Toast.warning(t('files.feedback.cannotMoveToDescendant'));
        cancelDragMove();
        return;
      }
    }

    const payloadItems = normalizedMoveNodes.map((node) => {
      const nodeName = String(node?.data?.rawName || node?.name || node?.label || '').trim();
      return {
        nodeId: Number(node.id),
        name: nodeName,
      };
    }).filter(item => Number.isFinite(item.nodeId) && item.nodeId > 0);
    if (payloadItems.length === 0) {
      Toast.error(t('files.feedback.moveNameInvalid'));
      cancelDragMove();
      return;
    }

    try {
      const result = await moveNodesBatch({
        items: payloadItems,
        newParentId,
        beforeNodeId,
        libraryId,
      });

      if (onMoveSuccess && result.affectedParentIds.length > 0) {
        await refreshChangedParents(result.affectedParentIds);
      }
      Toast.success(t(payloadItems.length > 1 ? 'files.feedback.movedMany' : 'files.feedback.movedOne', { count: payloadItems.length }));
      finishDragMove();
    } catch (error: any) {
      runtimeLogger.error('移动节点失败:', error);
      Toast.error(localizeApiError(error, t, t('files.feedback.moveFailed')));
      cancelDragMove();
    } finally {
      dragDropPendingRef.current = false;
    }
  };

  const cloneDragPreviewIcon = (nodeInstance: HTMLElement): HTMLElement | null => {
    const sourceIcon = nodeInstance.querySelector<HTMLElement>([
      '.semi-tree-option-icon img',
      '.semi-tree-option-icon .tree-file-type-icon',
      '.semi-tree-option-icon .tree-built-in-type-icon',
      '.tree-file-type-icon',
      '.tree-built-in-type-icon',
    ].join(', '));
    if (!sourceIcon) {
      return null;
    }

    const icon = sourceIcon.cloneNode(true) as HTMLElement;
    icon.removeAttribute('id');
    icon.removeAttribute('title');
    icon.setAttribute('aria-hidden', 'true');
    icon.querySelectorAll('[id]').forEach(element => element.removeAttribute('id'));
    icon.style.boxSizing = 'border-box';
    icon.style.display = 'block';
    icon.style.width = '15px';
    icon.style.height = '15px';
    icon.style.margin = '0';
    icon.style.padding = '0';
    icon.style.flex = '0 0 15px';
    icon.style.objectFit = 'contain';
    return icon;
  };

  const createDragPreview = (
    label: string,
    textColor: string,
    previewWidth: number,
    sourceNode?: HTMLElement,
  ): HTMLElement => {
    const preview = document.createElement('div');
    preview.setAttribute(TREE_DRAG_PREVIEW_ATTR, 'true');
    preview.setAttribute('aria-hidden', 'true');
    preview.style.boxSizing = 'border-box';
    preview.style.position = 'fixed';
    preview.style.top = '-10000px';
    preview.style.left = '-10000px';
    preview.style.zIndex = '-1';
    preview.style.maxWidth = `${previewWidth}px`;
    preview.style.display = 'inline-flex';
    preview.style.alignItems = 'center';
    preview.style.gap = '4px';
    preview.style.padding = '1px';
    preview.style.border = '0';
    preview.style.background = 'transparent';
    preview.style.boxShadow = 'none';
    preview.style.color = textColor;
    preview.style.fontSize = '13px';
    preview.style.fontWeight = '400';
    preview.style.lineHeight = '17px';
    preview.style.whiteSpace = 'nowrap';
    preview.style.pointerEvents = 'none';
    preview.style.setProperty('contain', 'layout style paint');

    const icon = sourceNode ? cloneDragPreviewIcon(sourceNode) : null;
    if (icon) {
      preview.appendChild(icon);
    }

    const text = document.createElement('span');
    text.textContent = label;
    text.style.display = 'block';
    text.style.minWidth = '0';
    text.style.overflow = 'hidden';
    text.style.textOverflow = 'ellipsis';
    text.style.whiteSpace = 'nowrap';
    preview.appendChild(text);
    return preview;
  };

  const renderDraggingNode = (nodeInstance: HTMLElement, nodeData: unknown): HTMLElement => {
    removeStaleTreeDragPreviews();

    try {
      const typedNodeData = (nodeData || {}) as DragPreviewNodeData;
      const draggedNodeId = Number(typedNodeData.id);
      const selectedCount = Number.isFinite(draggedNodeId) && selectedNodeIds.includes(draggedNodeId)
        ? selectedNodeIds.length
        : 1;
      if (selectedCount > 1) {
        const containerWidth = wrapperRef.current?.parentElement?.clientWidth ?? 280;
        const previewWidth = Math.max(180, Math.min(360, Math.floor(containerWidth * 0.9)));
        const textColor = getComputedStyle(nodeInstance).color || '#1f2937';
        return createDragPreview(`${selectedCount} 项`, textColor, previewWidth, nodeInstance);
      }

      const nodeType = resolveNodeType(typedNodeData);
      const baseName = resolveNodeBaseName(typedNodeData);
      const ext = resolveNodeExt(typedNodeData);
      const fallbackLabel = typeof typedNodeData.label === 'string' ? typedNodeData.label : '';
      const displayName = (
        nodeType === 'file'
          ? buildFileFullName(baseName, ext)
          : baseName
      ) || fallbackLabel || '未命名节点';

      const containerWidth = wrapperRef.current?.parentElement?.clientWidth ?? 280;
      const previewWidth = Math.max(180, Math.min(360, Math.floor(containerWidth * 0.9)));
      const textColor = getComputedStyle(nodeInstance).color || '#1f2937';
      return createDragPreview(displayName, textColor, previewWidth, nodeInstance);
    } catch {
      return createDragPreview('移动节点', '#1f2937', 220);
    }
  };

  // 懒加载展开修复：先触发 onDoubleClick 再展开
  const ensureLazyLoadThenExpand = (treeNode: any) => {
    if (isBuiltInFolderNode(treeNode) && !isRawOpenAllowed(treeNode.key)) {
      return;
    }
    try {
      const native = new MouseEvent('dblclick', { bubbles: true, cancelable: true });
      onDoubleClick(native as unknown as React.MouseEvent, treeNode);
    } catch (err) {
      runtimeLogger.warn('onDoubleClick 触发懒加载失败（已忽略）：', err);
    }
    const currentExpandedKeys = expandedKeysRef.current;
    if (!currentExpandedKeys.includes(treeNode.key)) {
      const nextExpandedKeys = Array.from(new Set([...currentExpandedKeys, treeNode.key]));
      expandedKeysRef.current = nextExpandedKeys;
      onExpand(nextExpandedKeys);
    }
  };

  const handleExpand: NonNullable<React.ComponentProps<typeof Tree>['onExpand']> = (keys, { expanded, node }) => {
    const currentExpandedKeys = expandedKeysRef.current;
    if (!expanded && rawOpenAllowedKeysRef.current.delete(String(node.key))) {
      setRawOpenVersion(version => version + 1);
    }

    const blockedNewKeys = new Set<string>();
    for (const key of keys) {
      if (currentExpandedKeys.includes(key)) {
        continue;
      }
      const node = findNodeByKey(renderTreeData, key);
      if (!node) {
        continue;
      }
      if (isBuiltInFolderNode(node) && !isRawOpenAllowed(key)) {
        blockedNewKeys.add(key);
      }
    }

    const filteredKeys = blockedNewKeys.size > 0
      ? keys.filter(key => !blockedNewKeys.has(key))
      : keys;

    if (blockedNewKeys.size > 0) {
      Toast.info(t('files.feedback.rawFolderRequired'));
    }

    expandedKeysRef.current = filteredKeys;
    onExpand(filteredKeys);
  };

  const handleTreeDoubleClick = (e: React.MouseEvent, node: any) => {
    onDoubleClick(e, node);
  };

  const resolveTreeBoundaryRect = (): OverlayBoundaryRect | null => {
    // 非浏览器模式：菜单可进入主工作区，以视口为边界
    if (!browserModeOpen) {
      return {
        left: 0,
        right: window.innerWidth,
        top: 0,
        bottom: window.innerHeight,
      };
    }
    // 浏览器模式：BrowserView 压在 DOM 之上，菜单必须呆在侧栏内
    const treeViewport = treeContainerRef.current;
    const rect = (treeViewport?.closest('.sidebar-container') ?? treeViewport)?.getBoundingClientRect();
    if (!rect) {
      return null;
    }
    return {
      left: rect.left,
      right: rect.right,
      top: rect.top,
      bottom: rect.bottom,
    };
  };

  const resolveMenuPosition = (
    clientX: number,
    clientY: number,
    boundaryRect: OverlayBoundaryRect | null,
  ): OverlayContextMenuPosition => {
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
  };

  const createContextMenuNodeSnapshot = (node: any | null, subtitleMenu?: AudioArchiveSubtitleMenuState): DirectoryContextMenuNodeSnapshot | null => {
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

  // 菜单行为
  const handleAction = async (action: string, node: any, targets?: TreeMenuSelection) => {
    const actionScope = menuScopeRef.current;
    const actionBackend = API_CONFIG.BASE_URL;
    const inActionScope = () => actionScope === menuScopeRef.current && actionBackend === API_CONFIG.BASE_URL;
    const t: Translate = (key, values) => getTranslator(getCurrentAppLanguage())(key, values);
    if (action === 'copy-path' || action === 'copy-library-path' || action === 'copy-to' || action === 'move-to') {
      const source = node && findNodeByKey(treeDataRef.current, node.key);
      if (!source || source.id === ROOT_PARENT_ID) return;
      const backendScope = API_CONFIG.BASE_URL;
      const scope = menuScopeRef.current;
      const isCurrent = () => scope === menuScopeRef.current && API_CONFIG.BASE_URL === backendScope;
      if (action === 'copy-path' || action === 'copy-library-path') {
        let path = buildNodeLogicalPath(treeDataRef.current, source, ROOT_PARENT_ID);
        if (action === 'copy-library-path') {
          const name = libraryTitle || (await fetchLibrary(libraryId)).name;
          if (!isCurrent()) return;
          path = formatLibraryPath(name, path);
        }
        await navigator.clipboard.writeText(path);
        if (isCurrent()) Toast.success(t(action === 'copy-library-path' ? 'files.feedback.copiedLibraryPath' : 'files.feedback.copiedRelativePath'));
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
      if (!destination || !isCurrent()) return;
      const parentId = destination.id;
      const mutationScope = { accountScope: viewerAccountScope, backendScope, libraryId };
      try {
        if (operation === 'copy') {
          const result = await copyLibraryNode({
            libraryId, nodeId, parentId, conflictPolicy: 'auto_rename', ...(isFolder && { recursive: true }),
            ...(destination.libraryId !== libraryId && { targetLibraryId: destination.libraryId }),
          }, () => {
            if (isCurrent()) Toast.info({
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
        if (isCurrent()) Toast.success(t(operation === 'copy' ? 'files.feedback.copiedTo' : 'files.feedback.movedTo', { path: destination.pathLabel }));
      } catch (error) {
        if (isCurrent() && error instanceof CopyCheckNeededError) {
          Toast.warning({
            content: <><span>{t('files.feedback.copyAwaitingCheck')} </span><a href={error.href}>{t('files.feedback.checkCopy')}</a></>,
            duration: 8,
          });
        } else if (isCurrent()) throw error;
      }
      return;
    }

    if (action === 'show-audio-subtitles' || action === 'hide-audio-subtitles') {
      if (!node || !onToggleAudioArchiveSubtitles) {
        return;
      }
      try {
        await onToggleAudioArchiveSubtitles(node, action === 'show-audio-subtitles');
        Toast.success(t(action === 'show-audio-subtitles' ? 'files.feedback.hiddenFilesShown' : 'files.feedback.hiddenFilesHidden'));
      } catch (error: any) {
        runtimeLogger.error('切换音频字幕文件显示失败:', error);
        Toast.error(localizeApiError(error, t, t('files.feedback.hiddenFilesFailed')));
      }
      return;
    }

    if (action === 'open-raw-folder') {
      if (!node || String(node.type) === 'file') {
        return;
      }
      const pendingOpens = pendingRawDirectoryOpensRef.current;
      const request = Symbol();
      pendingOpens.set(node.key, request);
      const menuScope = menuScopeRef.current;
      const isCurrent = () => pendingOpens.get(node.key) === request && menuScopeRef.current === menuScope;
      try {
        const currentNode = findNodeByKey(treeDataRef.current, node.key) || node;
        await loadData?.(currentNode);
        if (!isCurrent()) return;
        allowRawOpen(node.key);
        const currentExpandedKeys = expandedKeysRef.current;
        if (!currentExpandedKeys.includes(node.key)) {
          const nextExpandedKeys = Array.from(new Set([...currentExpandedKeys, node.key]));
          expandedKeysRef.current = nextExpandedKeys;
          onExpand(nextExpandedKeys);
        }
        Toast.success(t('files.feedback.rawFolderOpened'));
      } catch (error: any) {
        if (!isCurrent()) return;
        runtimeLogger.error('打开原始目录失败:', error);
        Toast.error(localizeApiError(error, t, t('files.feedback.rawFolderFailed')));
      } finally {
        if (pendingOpens.get(node.key) === request) pendingOpens.delete(node.key);
      }
      return;
    }

    const sort = resolveDirectorySort(action);
    if (sort) {
      const range = targets?.sortRange;
      if (targets && targets.nodes.length > 1 && !range) {
        Toast.warning(t('files.feedback.selectionChanged'));
        return;
      }
      if (!range && node && resolveNodeType(node) !== 'dir') return;
      const parentId = range ? range.parentId : node ? node.id : resolveRootParentId();
      if (parentId === null) return;
      try {
        const result = await sortDirectoryChildren({ ...sort, libraryId, parentId, nodeIds: range?.nodeIds });
        if (!inActionScope()) return;
        if (viewerAccountScope && result.changedCount) notifyLibraryNodesMutated({
          accountScope: viewerAccountScope, backendScope: actionBackend, libraryId, affectedParentIds: [],
          childrenChange: { kind: 'sorted', parentId },
        });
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
      if (!node || String(node.type) === 'file') {
        Toast.warning(t('files.feedback.batchTypeFoldersOnly'));
        return;
      }
      const currentBuiltInType = String(node?.builtInType || 'DEF').toUpperCase();
      const currentArchiveMode = Number(node?.archiveMode ?? 0) === 1 ? 1 : 0;
      if (currentArchiveMode !== 1 || currentBuiltInType === 'DEF') {
        Toast.warning(t('files.feedback.batchTypeArchiveRequired'));
        return;
      }
      try {
        const result = await batchSetArchiveChildrenBuiltInType(Number(node.id), libraryId);
        if (!inActionScope()) return;
        if (viewerAccountScope && result.updatedCount) notifyLibraryNodesMutated({
          accountScope: viewerAccountScope, backendScope: actionBackend, libraryId, affectedParentIds: [],
          childrenChange: { kind: 'children-configured', parentId: node.id },
        });
        const visibleChildren = Array.isArray(node.children) ? node.children : [];
        visibleChildren.forEach((child: any) => {
          const childIsDir = String(child?.type || '').toLowerCase() === 'dir' || child?.isLeaf !== true;
          if (!childIsDir || !child?.key) {
            return;
          }
          collapseConfiguredDirectory(child);
        });
        if (onMoveSuccess) {
          await refreshChangedParents([Number(node.id)]);
        }
        Toast.success(
          t('files.feedback.batchTypeSucceeded', { total: result.dirChildren, updated: result.updatedCount }),
        );
      } catch (error: any) {
        runtimeLogger.error('批量设置内置类型失败:', error);
        Toast.error(localizeApiError(error, t, t('files.feedback.batchTypeFailed')));
      }
      return;
    }

    const nextBuiltInType = parseSetBuiltInTypeAction(action);
    if (nextBuiltInType && node) {
      const nodes: RepositoryNode[] = targets?.nodes ?? [node];
      const folderOnly = nextBuiltInType === 'VIDEO' || nextBuiltInType === 'AUDIO' || nextBuiltInType === 'GALLERY';
      if (folderOnly && nodes.some(target => resolveNodeType(target) !== 'dir')) {
        Toast.warning(t('files.feedback.typeFolderOnly', { type: t(BUILT_IN_TYPE_LABELS[nextBuiltInType]) }));
        return;
      }
      let failed = 0;
      let changed = 0;
      let lastError: unknown;
      for (const target of nodes) {
        if (!inActionScope()) return;
        if ((target.builtInType || 'DEF').toUpperCase() === nextBuiltInType
          && (nextBuiltInType !== 'DEF' || Number(target.archiveMode ?? 0) === 0)) continue;
        try {
          await updateNodeConfig({ libraryId, id: target.id, builtInType: nextBuiltInType });
          if (!inActionScope()) return;
          onConfigSuccess?.(target.key, { builtInType: nextBuiltInType });
          if (resolveNodeType(target) === 'dir' && nextBuiltInType !== 'DEF') {
            collapseConfiguredDirectory(target);
          }
          changed++;
        } catch (error) {
          failed++;
          lastError = error;
          runtimeLogger.error('设置内置类型失败:', error);
        }
      }
      if (!inActionScope()) return;
      if (failed === nodes.length) {
        Toast.error(localizeApiError(lastError, t, t('files.feedback.typeFailed')));
      } else if (failed > 0) {
        Toast.warning(t('files.feedback.typePartial', { completed: nodes.length - failed, failed }));
      } else if (changed > 0 && nodes.length > 1) {
        Toast.success(t('files.feedback.selectionTypeSet', { type: t(BUILT_IN_TYPE_LABELS[nextBuiltInType]), count: nodes.length }));
      } else if (changed > 0 && nextBuiltInType === 'DEF') {
        Toast.success(t(Number(node.archiveMode) === 1 ? 'files.feedback.typeResetAndArchiveDisabled' : 'files.feedback.typeReset'));
      } else if (changed > 0) {
        Toast.success(t('files.feedback.typeChanged', { type: t(BUILT_IN_TYPE_LABELS[nextBuiltInType]) }));
      }
      return;
    }

    if (node && (action === 'archive-mode-on' || action === 'archive-mode-off')) {
      const nextArchiveMode = action === 'archive-mode-on' ? 1 : 0;
      const currentBuiltInType = String(node?.builtInType || 'DEF').toUpperCase();
      if (nextArchiveMode === 1 && currentBuiltInType === 'DEF') {
        Toast.warning(t('files.feedback.typeRequired'));
        return;
      }
      try {
        await updateNodeConfig({
          libraryId,
          id: node.id,
          builtInType: currentBuiltInType,
          archiveMode: nextArchiveMode,
        });
        if (!inActionScope()) return;
        onConfigSuccess?.(node.key, {
          builtInType: currentBuiltInType,
          archiveMode: nextArchiveMode,
        });
        if (String(node.type) === 'dir' && currentBuiltInType !== 'DEF') {
          collapseConfiguredDirectory(node);
        }
        Toast.success(t(nextArchiveMode === 1 ? 'files.feedback.archiveEnabled' : 'files.feedback.archiveDisabled'));
      } catch (error: any) {
        runtimeLogger.error('设置归档模式失败:', error);
        Toast.error(localizeApiError(error, t, t('files.feedback.archiveFailed')));
      }
      return;
    }

    if (action === 'upload-file') {
      await handlePickUploadFromDesktop('file', node);
      return;
    }

    if (action === 'upload-folder') {
      await handlePickUploadFromDesktop('folder', node);
      return;
    }

    if (action === 'migrate-storage') {
      const nodes = (targets?.roots ?? []).map(target => ({ id: target.id, name: buildNodeFileName(target) }));
      if (!nodes.length) {
        Toast.warning(t('files.feedback.cannotMigrate'));
        return;
      }
      setMigrationDialog({ scope: actionScope, libraryId: Number(libraryId), nodes });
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
      } catch (error: any) {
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
      } catch (error: any) {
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
        const id = resolveTreeRefreshTargetId(node ? { id: node.id, type: resolveNodeType(node) } : null, ROOT_PARENT_ID);
        if (!id || !onRefreshNode) throw new Error('目录尚未就绪，暂时无法刷新');
        await onRefreshNode(node || { id, type: 'dir', key: 'root' });
        Toast.success(t('files.feedback.refreshed'));
      } catch (error: any) {
        runtimeLogger.error('刷新目录失败:', error);
        Toast.error(localizeApiError(error, t, t('files.feedback.refreshFailed')));
      }
      return;
    }

    if (action === 'new-file') {
      const parentId = node ? Number(node.id) : Number(ROOT_PARENT_ID);
      const scope = menuScopeRef.current;
      const newFile = await showCreateFile(parentId);
      if (newFile && menuScopeRef.current === scope) {
        onUploadSuccess?.(node || { id: parentId, key: 'root' }, newFile);
      }
    } else if (action === 'new-folder') {
      if (creatingDirectoryRef.current) {
        return;
      }
      const parentId = node ? Number(node.id) : ROOT_PARENT_ID;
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
        setEditingName(String(newDirectory.name || t('files.menu.newFolder')));
        setEditingKey(newDirectoryKey);
      } catch (error: any) {
        runtimeLogger.error('新建文件夹失败:', error);
        Toast.error(localizeApiError(error, t, t('files.feedback.createFolderFailed')));
      } finally {
        creatingDirectoryRef.current = false;
      }
    } else if (action === 'rename') {
      const currentBaseName = node.data?.rawName || node.label || '';
      const currentExt = node.data?.rawExt ?? node.ext ?? '';
      const editingFullName = node.isLeaf
        ? buildFileFullName(currentBaseName, currentExt)
        : currentBaseName;

      setEditingKey(node.key);
      setEditingName(editingFullName);
    } else if (action === 'props') {
      showNodeProperties(node);
    } else if (action === 'delete') {
      try {
        const deleteTargets = targets?.roots ?? [];
        if (deleteTargets.length === 0) {
          return;
        }

        const firstTarget = deleteTargets[0];
        const firstName = String(firstTarget?.data?.rawName || firstTarget?.label || firstTarget?.key || '').trim();
        const firstExt = String(firstTarget?.data?.rawExt ?? firstTarget?.ext ?? '').trim();
        const deleteNodeName = deleteTargets.length > 1
          ? firstName
          : (resolveNodeType(firstTarget) === 'file'
            ? buildFileFullName(firstName, firstExt)
            : firstName);
        const confirmResult = await openOverlay('delete-confirm', {
          deleteCount: deleteTargets.length,
          isFolder: resolveNodeType(firstTarget) === 'dir',
          nodeName: deleteNodeName,
        });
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
              : (ROOT_PARENT_ID ?? 0);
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

        if (deletedNodeKeys.length > 0 && onMoveSuccess && affectedParentIds.size > 0) {
          await refreshChangedParents(Array.from(affectedParentIds));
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
        setSelectedNodeIds((prev) => {
          const next = prev.filter(id => !deletedNodeIds.has(id));
          selectedNodeIdsRef.current = next;
          return next;
        });
        const anchorKey = selectionAnchorKeyRef.current;
        const anchorNode = anchorKey
          ? findNodeByKey(treeDataRef.current || [], anchorKey)
          : null;
        if (anchorNode && deletedNodeIds.has(Number(anchorNode.id))) {
          selectionAnchorKeyRef.current = null;
          setSelectionAnchorKey(null);
        }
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
    } else {
      // 其他操作暂时模拟
      runtimeLogger.debug(`👉 [${action}]`, node);
      Toast.warning(t('files.feedback.menuUnavailable'));
    }
  };

  // 确认重命名
  const handleRenameConfirm = async (node: any) => {
    const inputName = editingName;
    if (inputName.trim() === '') {
      Toast.warning(t('files.feedback.nameRequired'));
      setEditingKey(null);
      return;
    }

    const isFileNode = node.isLeaf === true;
    const currentBaseName = String(node.data?.rawName || node.label || '');
    const currentExt = String(node.data?.rawExt ?? node.ext ?? '').replace(/^\./, '');
    const currentFullName = isFileNode
      ? buildFileFullName(currentBaseName, currentExt)
      : currentBaseName;

    // 如果名称没变，直接关闭
    if (inputName === currentFullName) {
      setEditingKey(null);
      setEditingName('');
      return;
    }

    const validation = validateWindowsLikeFileName(inputName);
    if (!validation.valid) {
      Toast.warning(t('files.feedback.nameRequired'));
      return;
    }

    const next = isFileNode
      ? splitFileBaseNameAndExt(inputName)
      : { name: inputName, ext: '' };

    if (!next.name) {
      Toast.warning(t('files.feedback.nameRequired'));
      return;
    }

    try {
      await renameNode({
        libraryId,
        id: node.id,
        name: next.name,
        ext: isFileNode ? next.ext : undefined,
      });
      
      Toast.success(getTranslator(getCurrentAppLanguage())('request.rename.succeeded'));
      if (onRenameSuccess) {
        onRenameSuccess(node.key, {
          name: next.name,
          ext: isFileNode ? next.ext : undefined,
        });
      }
      setEditingKey(null);
      setEditingName('');
    } catch (error) {
      runtimeLogger.error('重命名失败:', error);
      const t = getTranslator(getCurrentAppLanguage());
      Toast.error(localizeApiError(error, t, t('request.rename.failed')));
      // 失败了也不一定要关闭，可以让用户继续改或者手动取消
    }
  };

  const handleRenameCancel = () => {
    setEditingKey(null);
    setEditingName('');
  };

  const showContextMenu = (x: number, y: number, node: any, isFolder: boolean, tabRequest?: TabContextMenuRequest) => {
    const menuScope = menuScopeRef.current;
    const opening = menuRequestRef.current;
    const backendScope = API_CONFIG.BASE_URL;
    const targetNodeId = Number(node?.id);
    const targets = captureTreeMenuSelection(treeDataRef.current, tabRequest ? [] : selectedNodeIdsRef.current, node);
    if (!targets) {
      Toast.warning(t('files.feedback.selectionChanged'));
      return;
    }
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

    void (async () => {
      let result: DirectoryContextMenuResult;
      let session: ReturnType<typeof openDirectoryContextMenu> | null = null;

      try {
        const subtitleState = !tabRequest && !bulkSelection && node ? getAudioArchiveSubtitleMenuState?.(node) : undefined;
        const subtitleMenu = subtitleState ? await subtitleState : undefined;
        if (menuRequestRef.current !== opening || API_CONFIG.BASE_URL !== backendScope) return;
        session = openDirectoryContextMenu({
          bulkSelection,
          pluginCommands,
          canCreateFileLabel: Boolean(onCreateFileLabel),
          quickBuiltInTypes,
          fileLabelEntries,
          tabMenu: tabRequest?.tabMenu,
          workspaceWindowId: tabRequest?.workspaceWindowId,
          isFolder,
          node: createContextMenuNodeSnapshot(node, subtitleMenu),
          x,
          y,
        }, resolveDirectoryMenuIconTheme(appearance), () => {
          const boundaryRect = tabRequest ? null : resolveTreeBoundaryRect();
          return {
            boundaryRect,
            position: resolveMenuPosition(x, y, boundaryRect),
            submenuPreferredHorizontal: browserModeOpen ? 'left' : 'right',
          };
        }, getCurrentAppLanguage());
        menuSessionRef.current = session;
        result = await session.result;
      } catch (error: any) {
        if (menuRequestRef.current !== opening || menuSessionRef.current !== session) return;
        menuSessionRef.current = null;
        runtimeLogger.error('打开目录右键菜单失败:', error);
        Toast.error(localizeApiError(error, t, t('files.feedback.menuOpenFailed')));
        return;
      }

      if (menuSessionRef.current !== session) return;
      menuSessionRef.current = null;
      if (result.type !== 'action' || menuScopeRef.current !== menuScope || API_CONFIG.BASE_URL !== backendScope || tabRequest && !tabRequest.isCurrent()) {
        return;
      }

      try {
        if (tabRequest) {
          if (isAllowedWorkspaceTabAction(result.action, tabRequest.tabMenu)) {
            tabRequest.onTabAction(result.action);
            return;
          }
          if (!node || !isTabNodeAction(result.action)) return;
        }
        if (fileLabelEntries?.some(entry => entry.key === result.action)) {
          const label = quickFileLabels?.find(tag => getQuickFileLabelAction(tag) === result.action);
          if (label) await onToggleQuickFileLabel?.({ nodeIds: targetNodeIds, label });
          return;
        }
        const pluginCommandId = resolvePluginCommandMenuAction(result.action, pluginCommands,
          getPluginCommandMenuItems(pluginManagementApi.getSnapshot(), commandNodeCount));
        if (pluginCommandId) {
          onOpenPluginCommand?.({ id: crypto.randomUUID(), commandId: pluginCommandId, nodeIds: targetNodeIds });
        } else if (directoryCommands.get(result.action)) {
          await directoryCommands.executeHost(result.action, undefined, {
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
                })), () => menuScopeRef.current === menuScope && API_CONFIG.BASE_URL === backendScope);
                return;
              }
              if (action === 'file-labels' && targetNodeId > 0) {
                onEditFileLabels?.({ nodeIds: targetNodeIds, targetName: targetNodeIds.length === 1 ? buildNodeFileName(node) : undefined });
                return;
              }
              await handleAction(action, node, targets);
            },
          });
        } else if (isNamespacedContributionId(result.action)) {
          Toast.error(t('files.feedback.menuUnavailable'));
        } else {
          await handleAction(result.action, node, targets);
        }
      } catch (error: any) {
        runtimeLogger.error('执行目录菜单失败:', error);
        Toast.error(localizeApiError(error, t, t('files.feedback.menuActionFailed')));
      }
    })();
  };

  const openMenu = (event: React.MouseEvent, node: any, isFolder: boolean) => {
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
      locateRequestRef.current += 1;
      setPendingLocate(null);
      commitSelection([node.id], node.key);
    }
    showContextMenu(clientX, clientY, node, isFolder);
  };
  const openRootContextMenu: React.MouseEventHandler<HTMLElement> = event => openMenu(event, null, true);

  useImperativeHandle(treeRef, () => ({
    isEditingNode: () => editingKey !== null || creatingDirectoryRef.current,
    isRawDirectoryOpen: isRawOpenAllowed,
    expandSelectedRawDirectory() {
      const selectedIds = selectedNodeIdsRef.current;
      if (selectedIds.length !== 1) return;
      const node = findNodeById(treeDataRef.current, selectedIds[0]);
      if (!node || !visibleNodesByKey.has(node.key) || !isBuiltInFolderNode(node) || isRawOpenAllowed(node.key)) return;
      return handleAction('open-raw-folder', node);
    },
    prepareCollapse(directoryKeys) {
      const branchKeys = directoryKeys === undefined ? undefined
        : collectTreeBranchKeys(treeDataRef.current, new Set(directoryKeys));
      const retain = (key: string) => branchKeys !== undefined && !branchKeys.has(key);
      locateRequestRef.current += 1;
      setPendingLocate(null);
      dismissDirectoryMenu();
      const rawKeys = rawOpenAllowedKeysRef.current;
      const rawCount = rawKeys.size;
      for (const key of rawKeys) {
        if (!retain(key)) rawKeys.delete(key);
      }
      if (rawKeys.size !== rawCount) {
        setRawOpenVersion(version => version + 1);
      }
      const pendingOpens = pendingRawDirectoryOpensRef.current;
      for (const key of pendingOpens.keys()) {
        if (!retain(key)) pendingOpens.delete(key);
      }
      dragExpandedKeysSnapshotRef.current = dragExpandedKeysSnapshotRef.current.filter(retain);
      dragCollapsedKeysRef.current = dragCollapsedKeysRef.current.filter(retain);
      if (!branchKeys) resetExternalDragExpandSession();
      else if (externalDragExpandedKeysSnapshotRef.current) {
        externalDragExpandedKeysSnapshotRef.current = externalDragExpandedKeysSnapshotRef.current.filter(retain);
      }
      clearExternalUploadHover();
      expandedKeysRef.current = expandedKeysRef.current.filter(retain);
      return branchKeys;
    },
    openTabContextMenu(request) {
      dismissDirectoryMenu();
      const opening = menuRequestRef.current;
      void (async () => {
        const tab = request.tab;
        const nodeId = tab?.nodeId;
        let node = null;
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
        if (menuRequestRef.current !== opening || !request.isCurrent()) return;
        showContextMenu(request.x, request.y, node, node !== null && resolveNodeType(node) === 'dir', request);
      })();
    },
  }));

  // 行 label 渲染
  const renderLabel = (label?: ReactNode, treeNode?: any): ReactNode => {
    if (!treeNode) return label;
    const isFolder = String(treeNode.type) === 'dir';
    const isArchiveFolder = isFolder && Number(treeNode.archiveMode ?? 0) === 1;
    const fileName = !isFolder && typeof label === 'string' ? splitFileBaseNameAndExt(label) : null;
    const labels = fileLabelBadges.get(Number(treeNode.id));
    const externalUpload = resolveExternalUpload(treeNode, treeDataRef.current || []);

    // 拖拽悬停：外部文件和内部树节点都支持延时自动展开目录
    const onDragEnter = (e: React.DragEvent) => {
      const isExternalDrag = isExternalFileDrag(e);
      const isInternalTreeDrag = hasActiveInternalTreeDrag();
      if (!isExternalDrag && !isInternalTreeDrag) return;
      if (isExternalDrag && externalUpload.blockedReason) {
        return;
      }
      if (!isFolder && !externalUpload.targetNode) return;

      if (isExternalDrag) {
        e.preventDefault();
        e.stopPropagation();
        if (shouldShowExternalUploadHover(treeNode, externalUpload)) {
          applyExternalUploadHover(externalUpload);
        } else {
          clearExternalUploadHover();
        }
      }

      if (!isFolder || isArchiveFolder) {
        return;
      }

      if (!expandedKeys.includes(treeNode.key)) {
        if (expandTimerRef.current) {
          window.clearTimeout(expandTimerRef.current);
          expandTimerRef.current = null;
        }
        expandTimerRef.current = window.setTimeout(() => {
          ensureLazyLoadThenExpand(treeNode);
        }, 500);
      }
    };
    const onDragOver = (e: React.DragEvent) => {
      if (isExternalFileDrag(e)) {
        if (externalUpload.blockedReason) return;
        if (!isFolder && !externalUpload.targetNode) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = 'copy';
      }
    };
    const onDragLeave = (e: React.DragEvent) => {
      const isExternalDrag = isExternalFileDrag(e);
      const isInternalTreeDrag = hasActiveInternalTreeDrag();
      if (!isExternalDrag && !isInternalTreeDrag) return;
      if (isExternalDrag && externalUpload.blockedReason) return;
      if (!isFolder && !externalUpload.targetNode) return;
      if (isExternalDrag) {
        e.stopPropagation();
        return;
      }
      clearExternalUploadHover(externalUpload.targetKey);
    };
    const onDrop = (e: React.DragEvent) => {
      const isExternalDrag = isExternalFileDrag(e);
      const isInternalTreeDrag = hasActiveInternalTreeDrag();
      if (!isExternalDrag && !isInternalTreeDrag) return;
      clearExternalUploadHover(externalUpload.targetKey);
      if (!isExternalDrag) return;
      handleExternalUploadDrop(e, externalUpload);
    };

    if (editingKey === treeNode.key) {
      const renameInputWidthCh = Math.min(Math.max(editingName.length + 6, 24), 72);

      return (
        <div 
          className="tree-node-label editing" 
          data-node-key={String(treeNode.key || '')}
          data-file-label-node-id={treeNode.id}
          data-node-folder={isFolder ? 'true' : 'false'}
          data-tree-selection={selectionPositions.get(treeNode.key)}
          onClick={e => e.stopPropagation()}
          onDoubleClick={e => e.stopPropagation()}
          style={{ display: 'inline-flex', alignItems: 'center', maxWidth: '100%' }}
        >
          <Input
            className="tree-node-rename-input"
            size="small"
            value={editingName}
            onChange={setEditingName}
            onBlur={() => handleRenameConfirm(treeNode)}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing || e.nativeEvent.keyCode === 229) {
                return;
              }
              if (e.key === 'Enter') {
                (e.target as HTMLInputElement).blur();
              }
              if (e.key === 'Escape') {
                handleRenameCancel();
              }
            }}
            autoFocus
            style={{
              width: `${renameInputWidthCh}ch`,
              maxWidth: '100%',
            }}
            inputStyle={{
              height: 18,
              lineHeight: '18px',
              paddingTop: 0,
              paddingBottom: 0,
            }}
            onFocus={(e) => {
              const input = e.target as HTMLInputElement;
              const value = input.value;
              if (treeNode.isLeaf) {
                const dotIndex = value.lastIndexOf('.');
                // 如果有后缀且不是以点开头
                if (dotIndex > 0) {
                  input.setSelectionRange(0, dotIndex);
                } else {
                  input.select();
                }
              } else {
                input.select();
              }
              requestAnimationFrame(() => {
                input.scrollLeft = 0;
              });
            }}
          />
          <FileLabelDots className="tree-node-label-dots" tags={labels} showTitle={false} />
        </div>
      );
    }

    const isViewed = viewedNodeId != null && treeNode.id === viewedNodeId;
    return (
      <div
        className={`tree-node-label ${dragOverKey === treeNode.key ? 'drag-over' : ''}`}
        data-node-key={String(treeNode.key || '')}
        data-file-label-node-id={treeNode.id}
        data-node-folder={isFolder ? 'true' : 'false'}
        data-viewed-node={isViewed || undefined}
        data-tree-selection={selectionPositions.get(treeNode.key)}
        onDragEnter={onDragEnter}
        onDragOver={onDragOver}
        onDragLeave={onDragLeave}
        onDrop={onDrop}
        onContextMenu={(e) => openMenu(e, treeNode, isFolder)}
      >
        <ResourceLabel
          className={`tree-node-text ${isArchiveFolder ? 'tree-node-text-archive' : ''}`}
          $archived={isArchiveFolder}
        >
          <span className="tree-node-name">{fileName?.name ?? label}</span>
          {fileName?.ext && <span className="tree-node-suffix">.{fileName.ext}</span>}
        </ResourceLabel>
        {isViewed && (
          <svg ref={playbackMeterRef} className="tree-node-playback" aria-hidden="true">
            {[4, 7, 10, 7, 4].map((height, index) => (
              <rect
                key={index}
                x={index * 3}
                y={6 - height / 2}
                height={height}
              />
            ))}
          </svg>
        )}
        <FileLabelDots className="tree-node-label-dots" tags={labels} showTitle={false} />
      </div>
    );
  };

  useEffect(() => {
    const handleLocate = (event: Event) => {
      const customEvent = event as CustomEvent<TreeLocateNodeDetail>;
      const detail = customEvent.detail;
      if (!detail) return;
      if (Number(detail.libraryId) !== Number(libraryId)) return;
      const nodeId = Number(detail.nodeId);
      if (!Number.isSafeInteger(nodeId) || nodeId <= 0) return;

      void locateNodeInTreeById(nodeId, detail.expandDirectory);
    };

    window.addEventListener(TREE_LOCATE_NODE_EVENT, handleLocate as EventListener);
    return () => {
      window.removeEventListener(TREE_LOCATE_NODE_EVENT, handleLocate as EventListener);
    };
  }, [libraryId, locateNodeInTreeById]);

  useEffect(() => {
    removeStaleTreeDragPreviews();
    return () => {
      removeStaleTreeDragPreviews();
    };
  }, []);

  useEffect(() => {
    const endExternalDragSession = () => {
      restoreExternalDragExpandedKeys();
    };

    window.addEventListener('drop', endExternalDragSession);
    window.addEventListener('dragend', endExternalDragSession);

    return () => {
      window.removeEventListener('drop', endExternalDragSession);
      window.removeEventListener('dragend', endExternalDragSession);
    };
  }, [restoreExternalDragExpandedKeys]);

  const resolveExternalUploadAtPointer = (clientX: number, clientY: number): { hoveredNode: any | null; resolution: ExternalUploadResolution } => {
    const container = wrapperRef.current?.parentElement ?? null;
    const hoveredNode = resolveVisibleTreeNodeAtPoint(clientX, clientY, container, visibleNodesByKey);
    const resolution = resolveExternalUpload(hoveredNode, treeDataRef.current || []);
    return { hoveredNode, resolution };
  };

  const handleTreeContainerExternalDragOverCapture = (e: React.DragEvent<HTMLDivElement>) => {
    if (!isExternalFileDrag(e)) {
      return;
    }
    e.preventDefault();
    const { hoveredNode, resolution } = resolveExternalUploadAtPointer(e.clientX, e.clientY);
    if (resolution.targetNode && !resolution.blockedReason) {
      e.dataTransfer.dropEffect = 'copy';
    } else {
      e.dataTransfer.dropEffect = 'none';
    }

    if (shouldShowExternalUploadHover(hoveredNode, resolution)) {
      applyExternalUploadHover(resolution);
    } else {
      clearExternalUploadHover();
    }
  };

  const handleTreeContainerExternalDropCapture = (e: React.DragEvent<HTMLDivElement>) => {
    if (!isExternalFileDrag(e)) {
      return;
    }
    e.preventDefault();
    e.stopPropagation();
    const { resolution } = resolveExternalUploadAtPointer(e.clientX, e.clientY);
    handleExternalUploadDrop(e, resolution);
  };

  const handleTreeContainerExternalDragLeaveCapture = (e: React.DragEvent<HTMLDivElement>) => {
    if (!isExternalFileDrag(e)) {
      return;
    }
    const wrapper = wrapperRef.current;
    const nextTarget = e.relatedTarget as Node | null;
    if (wrapper && nextTarget && wrapper.contains(nextTarget)) {
      return;
    }
    clearExternalUploadHover();
  };

  const tree = (
    <div 
      className="tree-container" 
      ref={treeContainerRef}
      onClick={handleTreeSelectionClick}
      onContextMenu={(e) => {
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
      }}
    >
      <DirectorySectionBody
        className="custom-tree-wrapper"
        id={bodyId}
        data-expanded={sectionOpen}
        data-indent-mode={indentMode}
        style={{ '--tree-visible-depth': maxVisibleDepth } as React.CSSProperties}
        {...(sectionOpen ? {} : { inert: '' })}
        ref={wrapperRef}
        onDragOverCapture={handleTreeContainerExternalDragOverCapture}
        onDragLeaveCapture={handleTreeContainerExternalDragLeaveCapture}
        onDropCapture={handleTreeContainerExternalDropCapture}
      >
        {treeData.length === 0 ? (
          <div style={{ 
            padding: '40px 20px', 
            textAlign: 'center', 
            color: 'var(--semi-color-text-2)', 
            fontSize: '14px'
          }}>
            目录树为空，右键菜单可新建文件或文件夹
          </div>
        ) : (
          <ExpandedDirectoryKeysContext.Provider value={expandedDirectoryKeys}>
          <Tree
            draggable
            onDragStart={(info) => {
              runtimeLogger.debug('开始拖拽', info);
              dragDropHandledRef.current = false;
              dragDropPendingRef.current = false;
              const draggedNode = (info as any)?.node || (info as any)?.dragNode;
              const draggedNodeId = Number(draggedNode?.id);
              if (!Number.isFinite(draggedNodeId) || draggedNodeId <= 0) {
                dragSelectionNodeIdsRef.current = [];
                resetDragCollapseTracking();
                return;
              }
              const dragIds = selectedNodeIds.includes(draggedNodeId) ? [...selectedNodeIds] : [draggedNodeId];
              if (!selectedNodeIds.includes(draggedNodeId)) {
                commitSelection(dragIds, String(draggedNode?.key || ''));
              }
              dragSelectionNodeIdsRef.current = dragIds;
              releaseTreeDrag.current?.();
              const transfer = (info.event as React.DragEvent | undefined)?.dataTransfer;
              if (transfer) {
                releaseTreeDrag.current = startLibraryTreeDrag(transfer, libraryId, () => readDraggedTreeNodes(treeDataRef.current, dragIds));
              }
              attachDownloadUrlToTreeDrag(info, draggedNode, dragIds);
              prepareDragCollapsedNodes(dragIds);
            }}
            onDragEnd={(info) => {
              runtimeLogger.debug('拖拽结束', info);
              releaseTreeDrag.current?.();
              if (!dragDropPendingRef.current && !dragDropHandledRef.current) {
                restoreDragCollapsedKeys();
              }
              if (!dragDropPendingRef.current) {
                resetDragCollapseTracking();
              }
              dragSelectionNodeIdsRef.current = [];
              removeStaleTreeDragPreviews();
            }}
            onDrop={(info) => {
              const dropEvent = ((info as any)?.event || (info as any)?.nativeEvent || null) as React.DragEvent | null;
              if (dropEvent && isExternalFileDrag(dropEvent)) {
                removeStaleTreeDragPreviews();
                return;
              }
              dragDropPendingRef.current = true;
              removeStaleTreeDragPreviews();
              void handleTreeDrop(info);
            }}
            renderDraggingNode={renderDraggingNode}
            className="custom-tree"
            treeData={renderTreeData}
            expandedKeys={expandedKeys}
            value={[]}
            onExpand={handleExpand}
            onSelect={() => {}}
            onDoubleClick={handleTreeDoubleClick}
            loadData={handleLoadData}
            loadedKeys={loadedKeys}
            directory
            icon={EMPTY_TREE_ICON}
            expandIcon={treeExpandIcon}
            renderLabel={renderLabel}
            style={{ padding: '2px 0 2px 0' }}
          />
          </ExpandedDirectoryKeysContext.Provider>
        )}
      </DirectorySectionBody>
      {trailingSections && <div className="tree-trailing-sections" data-directory-tree-section>
        {trailingSections}
      </div>}

      {/* 目录树右键菜单已迁移至 overlay 子窗口（见 docs/overlay-window-architecture.md） */}
      {/* 上传确认弹框已迁移至 overlay 子窗口（见 docs/overlay-window-architecture.md） */}

      {/* 新建文件表单由 useCreateFileOverlay 在独立 overlay 子窗口展示。 */}

      {/* 存储迁移对话框 */}
      {migrationDialog && migrationDialog.libraryId === Number(libraryId) && <MigrationDialog
        key={migrationDialog.nodes.map(node => node.id).join(',')}
        libraryId={migrationDialog.libraryId}
        nodes={migrationDialog.nodes}
        onCancel={() => setMigrationDialog(null)}
        onSuccess={() => {
          if (migrationDialog.scope !== menuScopeRef.current) return;
          setMigrationDialog(null);
        }}
      />}
    </div>
  );
  return <>
    <DirectoryTreeProperties />
    {renderToolbar?.(selectedDirectoryKeys, sectionOpen, openRootContextMenu)}
    {libraryTitle && (
      <header className="tree-library-header" onContextMenu={event => event.preventDefault()}>
        <DirectorySectionHeading title={libraryTitle} suffix={t('files.tree.librarySuffix')} expanded={sectionOpen} controls={bodyId}
          onToggle={() => {
            if (sectionOpen) {
              locateRequestRef.current += 1;
              setPendingLocate(null);
              dismissDirectoryMenu();
            }
            setSectionOpen(!sectionOpen);
          }} />
      </header>
    )}
    {tree}
  </>;
}

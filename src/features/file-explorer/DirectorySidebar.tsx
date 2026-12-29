import { DirectoryTitleSkeleton } from './components/directory-tree/DirectoryTreeSkeleton';
import { DirectorySidebarWrapper } from './components/directory-tree/style';
import DirectoryTree, { type DirectoryTreeHandle } from './components/directory-tree';
import { DirectoryTreeToolbar } from './components/directory-tree/DirectoryTreeToolbar';
import { getLibraryTreeRevision } from './services/file.api';
import { watchLibraryTreeRevision } from './services/watch-library-tree-revision';
import { useRepositoryTree } from './hooks/useRepositoryTree';
import type { NodeRespDTO } from './hooks/useRepositoryTree';
import React from 'react';
import { createPortal } from 'react-dom';
import { Toast } from '@douyinfe/semi-ui';
import { runtimeLogger } from '@/utils/runtimeLogger';
import { useDesktopAutoImport } from './hooks/useDesktopAutoImport';
import { useDirectorySearchOverlay } from './hooks/useDirectorySearchOverlay';
import { TREE_REFRESH_DIRECTORY_EVENT, type TreeRefreshDirectoryDetail } from './services/tree-locate';
import type { FileViewerFileType } from '@/shared/file-viewer-types';
import type { FileViewerOpenOptions } from '@/contexts/file-viewer.context';
import type { PluginCommandOpenRequest } from '@/features/plugin-commands/command-open-request';
import type { TagItem } from '@/features/tag-management/services/tag.api';
import type { PickFileDestination } from './hooks/useFileDestinationPicker';

interface Props {
  libraryId: number;
  libraryTitle?: string;
  titleLoading?: boolean;
  headerTarget?: HTMLElement | null;
  trailingSections?: React.ReactNode;
  onFileOpen?: (
    fileUrl: string,
    fileName: string,
    fileType: FileViewerFileType,
    nodeId: number,
    options?: FileViewerOpenOptions,
  ) => void;
  onOpenFileInBrowser?: (payload: {
    fileExt: string;
    fileName: string;
    nodeId: number;
  }) => void | Promise<void>;
  onOpenMediaTool?: (node: SelectedTreeNode) => void | Promise<void>;
  onOpenPluginCommand?: (request: PluginCommandOpenRequest) => void;
  onPickFileDestination?: PickFileDestination;
  onCreateFileLabel?: () => void;
  onEditFileLabels?: (request: { nodeIds: number[]; targetName?: string }) => void;
  fileLabelScope?: string;
  onRefreshFileLabels?: () => Promise<void>;
  onRefreshOpenPreviews?: (isCurrent: () => boolean, treeRevision: string) => Promise<boolean>;
  auxiliaryWindows?: readonly Window[];
  quickFileLabels?: readonly TagItem[];
  onToggleQuickFileLabel?: (request: { nodeIds: readonly number[]; label: TagItem }) => Promise<void>;
  onSelectionChange?: (payload: {
    firstNode: SelectedTreeNode | null;
    primaryNode: SelectedTreeNode | null;
    rootNodeId: number | null;
    selectedNodeIds: number[];
  }) => void;
  onRootNodeIdChange?: (rootNodeId: number | null) => void;
  revealSidePanel?: () => void;
  sidePanelReady?: boolean;
  viewedNodeId?: number | null;
  browserModeOpen?: boolean;
}

export interface DirectorySidebarHandle {
  openTabContextMenu: DirectoryTreeHandle['openTabContextMenu'];
  openNodePreviewById: (nodeId: number, isRequestCurrent: () => boolean, openInWindow?: Props['onFileOpen'], source?: 'recent') => Promise<void>;
  refreshNodeSubtree: (nodeId: number) => Promise<void>;
}

export interface SelectedTreeNode {
  archiveMode?: number;
  builtInType?: string;
  ext?: string;
  fileSize?: number;
  id: number;
  key: string;
  libraryId: number;
  mimeType?: string;
  name: string;
  parentId: number;
  parentBuiltInType?: string;
  type: 'dir' | 'file';
}

function isNodeRespDTO(value: unknown): value is NodeRespDTO {
  if (!value || typeof value !== 'object') {
    return false;
  }
  const payload = value as Record<string, unknown>;
  return (
    Number.isFinite(Number(payload.id))
    && typeof payload.name === 'string'
    && (payload.type === 'dir' || payload.type === 'file')
    && Number.isFinite(Number(payload.parentId))
    && Number.isFinite(Number(payload.libraryId))
  );
}

const DirectorySidebar = React.forwardRef<DirectorySidebarHandle, Props>(({
  libraryId,
  libraryTitle,
  titleLoading,
  headerTarget,
  trailingSections,
  onFileOpen,
  onOpenFileInBrowser,
  onOpenMediaTool,
  onOpenPluginCommand,
  onPickFileDestination,
  onCreateFileLabel,
  onEditFileLabels,
  fileLabelScope,
  onRefreshFileLabels,
  onRefreshOpenPreviews,
  auxiliaryWindows,
  quickFileLabels,
  onToggleQuickFileLabel,
  onRootNodeIdChange,
  onSelectionChange,
  revealSidePanel,
  sidePanelReady,
  viewedNodeId,
  browserModeOpen = false,
}, ref) => {
  const directoryTreeRef = React.useRef<DirectoryTreeHandle | null>(null);
  const treeRegionRef = React.useRef<HTMLDivElement | null>(null);
  const toolbarRef = React.useRef<HTMLDivElement | null>(null);
  const [directorySelectionActive, setDirectorySelectionActive] = React.useState(false);
  const {
    rootNodeId,
    expandedKeys,
    currentTreeData,
    rootLoadState,
    retryRootLoad,
    handleExpand,
    handleDoubleClick,
    openNodePreviewById,
    loadChildren,
    expandNextTreeLevel,
    collapseTreeLevels,
    expandingTreeLevel,
    ensureTreeChildForLocate,
    expandTreePathForLocate,
    appendNodeUnderParent,
    appendNodesUnderParentsByRepository,
    removeNode,
    updateNodeName,
    commitNodeConfig,
    refreshAfterMove,
    refreshNodeSubtree,
    refreshVisibleTree,
    toggleAudioArchiveSubtitles,
    getAudioArchiveSubtitleMenuState,
  } = useRepositoryTree(libraryId, onFileOpen);
  const controlsVisible = sidePanelReady !== false;
  const { openSearch, searchFallback } = useDirectorySearchOverlay(libraryId, controlsVisible);
  const [selectedRawExpansion, setSelectedRawExpansion] = React.useState<{ key: string; operation: Promise<void> } | null>(null);

  React.useLayoutEffect(() => {
    if (!fileLabelScope || !onRefreshFileLabels || !rootNodeId) return;
    return watchLibraryTreeRevision({
      windowScope: fileLabelScope,
      readRevision: () => getLibraryTreeRevision(libraryId),
      refreshTree: isCurrent => refreshVisibleTree(() => isCurrent() && !directoryTreeRef.current?.isEditingNode()),
      refreshLabels: onRefreshFileLabels,
      refreshOpenPreviews: onRefreshOpenPreviews,
      auxiliaryWindows,
    });
  }, [fileLabelScope, libraryId, onRefreshFileLabels, onRefreshOpenPreviews, auxiliaryWindows, refreshVisibleTree, rootNodeId]);

  React.useLayoutEffect(() => {
    setDirectorySelectionActive(false);
    if (!controlsVisible) return;

    let restoredFocusTarget: Element | null = null;
    const rememberRestoredFocus = () => {
      // Returning from a native WebContentsView can restore the previous input before dispatching the new click.
      restoredFocusTarget = document.activeElement;
    };
    const deactivateSelection = () => {
      restoredFocusTarget = null;
      setDirectorySelectionActive(false);
    };
    const handleInteraction = (event: Event) => {
      const target = event.target;
      const restoringFocus = event.type === 'focusin' && target === restoredFocusTarget;
      restoredFocusTarget = null;
      // Moving from the tree to its toolbar keeps the scope of the current operation.
      if (restoringFocus || !(target instanceof Node) || toolbarRef.current?.contains(target)) return;
      const insideSection = target instanceof Element && target.closest('[data-directory-tree-section]') !== null;
      setDirectorySelectionActive(!insideSection && treeRegionRef.current?.contains(target) === true);
    };

    document.addEventListener('pointerdown', handleInteraction, true);
    document.addEventListener('focusin', handleInteraction, true);
    window.addEventListener('focus', rememberRestoredFocus);
    window.addEventListener('blur', deactivateSelection);
    return () => {
      document.removeEventListener('pointerdown', handleInteraction, true);
      document.removeEventListener('focusin', handleInteraction, true);
      window.removeEventListener('focus', rememberRestoredFocus);
      window.removeEventListener('blur', deactivateSelection);
    };
  }, [controlsVisible, libraryId]);

  React.useEffect(() => {
    onRootNodeIdChange?.(rootNodeId);
  }, [onRootNodeIdChange, rootNodeId]);

  React.useImperativeHandle(ref, () => ({
    refreshNodeSubtree,
    openNodePreviewById,
    openTabContextMenu: (request) => directoryTreeRef.current?.openTabContextMenu(request),
  }), [openNodePreviewById, refreshNodeSubtree]);

  React.useEffect(() => {
    const handler = (event: Event) => {
      const { directoryNodeId } = (event as CustomEvent<TreeRefreshDirectoryDetail>).detail;
      if (directoryNodeId > 0) {
        refreshNodeSubtree(directoryNodeId);
      }
    };
    window.addEventListener(TREE_REFRESH_DIRECTORY_EVENT, handler);
    return () => { window.removeEventListener(TREE_REFRESH_DIRECTORY_EVENT, handler); };
  }, [refreshNodeSubtree]);

  const handleAutoImportNodeCreated = React.useCallback((newNode: unknown) => {
    if (!isNodeRespDTO(newNode)) {
      return;
    }
    appendNodeUnderParent('root', newNode);
  }, [appendNodeUnderParent]);

  const uploadAppendQueueRef = React.useRef<Array<{ repositoryId: number; parentNodeKey: string; newNodeDTO: NodeRespDTO }>>([]);
  const uploadAppendTimerRef = React.useRef<number | null>(null);
  const UPLOAD_APPEND_FLUSH_MS = 240;
  const UPLOAD_APPEND_BATCH_SIZE = 220;

  const flushUploadAppendQueue = React.useCallback(() => {
    uploadAppendTimerRef.current = null;
    if (uploadAppendQueueRef.current.length === 0) {
      return;
    }

    const batch = uploadAppendQueueRef.current.splice(0, UPLOAD_APPEND_BATCH_SIZE);
    const groupedByRepository = new Map<number, Array<{ parentNodeKey: string; newNodeDTO: NodeRespDTO }>>();
    batch.forEach((item) => {
      const bucket = groupedByRepository.get(item.repositoryId) || [];
      bucket.push({ parentNodeKey: item.parentNodeKey, newNodeDTO: item.newNodeDTO });
      groupedByRepository.set(item.repositoryId, bucket);
    });
    groupedByRepository.forEach((items, repositoryId) => {
      appendNodesUnderParentsByRepository(repositoryId, items);
    });

    if (uploadAppendQueueRef.current.length > 0) {
      uploadAppendTimerRef.current = window.setTimeout(flushUploadAppendQueue, UPLOAD_APPEND_FLUSH_MS);
    }
  }, [appendNodesUnderParentsByRepository]);

  const enqueueUploadedNodeAppend = React.useCallback((parentNode: any, newNode: unknown) => {
    if (!isNodeRespDTO(newNode)) {
      return;
    }
    const parentBuiltInType = String(parentNode?.builtInType || 'DEF').toUpperCase();
    const parentArchiveMode = Number(parentNode?.archiveMode ?? 0) === 1 ? 1 : 0;
    if (parentNode?.id && parentBuiltInType === 'AUDIO' && parentArchiveMode === 1) {
      void refreshNodeSubtree(Number(parentNode.id));
      return;
    }

    const parentNodeKey = (!parentNode || parentNode.key === 'root' || (rootNodeId !== null && parentNode.id === rootNodeId))
      ? 'root'
      : String(parentNode.key);

    uploadAppendQueueRef.current.push({
      repositoryId: libraryId,
      parentNodeKey,
      newNodeDTO: newNode,
    });

    if (uploadAppendQueueRef.current.length >= UPLOAD_APPEND_BATCH_SIZE && uploadAppendTimerRef.current !== null) {
      window.clearTimeout(uploadAppendTimerRef.current);
      uploadAppendTimerRef.current = null;
      flushUploadAppendQueue();
      return;
    }

    if (uploadAppendTimerRef.current === null) {
      uploadAppendTimerRef.current = window.setTimeout(flushUploadAppendQueue, UPLOAD_APPEND_FLUSH_MS);
    }
  }, [flushUploadAppendQueue, libraryId, refreshNodeSubtree, rootNodeId]);

  React.useEffect(() => () => {
    if (uploadAppendTimerRef.current !== null) {
      window.clearTimeout(uploadAppendTimerRef.current);
      uploadAppendTimerRef.current = null;
    }
    uploadAppendQueueRef.current.length = 0;
  }, []);

  useDesktopAutoImport({
    libraryId,
    rootNodeId,
    onNodeCreated: handleAutoImportNodeCreated,
  });

  const renderToolbar = (
    directoryKeys: readonly string[] | undefined,
    sectionOpen: boolean,
    openRootContextMenu: React.MouseEventHandler<HTMLElement>,
  ) => {
    if (!headerTarget || !controlsVisible) return null;
    const collapseDirectoryKeys = directorySelectionActive ? directoryKeys : undefined;
    return createPortal(
      <DirectoryTreeToolbar
        groupRef={toolbarRef}
        onOpenCreateMenu={openRootContextMenu}
        onSearch={openSearch}
        onExpand={() => {
          const tree = directoryTreeRef.current;
          if (!tree || !directoryKeys?.length) return;
          const selectedExpansion = tree.expandSelectedRawDirectory();
          if (selectedExpansion) setSelectedRawExpansion({ key: directoryKeys[0], operation: selectedExpansion });
          const operation = selectedExpansion ?? expandNextTreeLevel({
            directoryKeys,
            isRawDirectoryOpen: tree.isRawDirectoryOpen,
          });
          void operation.catch(error => {
            runtimeLogger.warn('逐级展开目录树失败:', error);
            Toast.warning('部分目录未能展开，可再次点击重试');
          }).finally(() => {
            if (selectedExpansion) {
              setSelectedRawExpansion(current => current?.operation === selectedExpansion ? null : current);
            }
          });
        }}
        onCollapse={() => {
          const tree = directoryTreeRef.current;
          if (!tree || collapseDirectoryKeys?.length === 0) return;
          const branchKeys = tree.prepareCollapse(collapseDirectoryKeys);
          setSelectedRawExpansion(current => current && (!branchKeys || branchKeys.has(current.key)) ? null : current);
          collapseTreeLevels(branchKeys);
        }}
        expanding={expandingTreeLevel || selectedRawExpansion !== null}
        expandDisabled={!sectionOpen || !directoryKeys?.length}
        collapseAll={collapseDirectoryKeys === undefined}
        collapseDisabled={!sectionOpen || collapseDirectoryKeys?.length === 0 || currentTreeData.length === 0}
      />,
      headerTarget,
    );
  };

  return (
    <DirectorySidebarWrapper data-directory-selection-active={directorySelectionActive}>
      {searchFallback}
      <div className="sidebar-container" ref={treeRegionRef}>
        {titleLoading && <DirectoryTitleSkeleton aria-hidden="true" />}
        <DirectoryTree
          treeRef={directoryTreeRef}
          viewedNodeId={viewedNodeId}
          renderToolbar={renderToolbar}
          treeData={currentTreeData}
          rootLoadState={rootLoadState}
          onRetryRoot={retryRootLoad}
          libraryTitle={libraryTitle}
          trailingSections={trailingSections}
          onOpenPluginCommand={onOpenPluginCommand}
          onPickFileDestination={onPickFileDestination}
          onCreateFileLabel={onCreateFileLabel}
          onEditFileLabels={onEditFileLabels}
          quickFileLabels={quickFileLabels}
          onToggleQuickFileLabel={onToggleQuickFileLabel}
          expandedKeys={expandedKeys}
          onExpand={handleExpand}
          onDoubleClick={handleDoubleClick}
          loadData={loadChildren}
          ensureTreeChildForLocate={ensureTreeChildForLocate}
          expandTreePathForLocate={expandTreePathForLocate}
          revealSidePanel={revealSidePanel}
          sidePanelReady={sidePanelReady}
          onUploadSuccess={(parentNode, newNode) => {
            enqueueUploadedNodeAppend(parentNode, newNode);
          }}
          onCreateSuccess={(parentNode, newNode) => {
            if (!isNodeRespDTO(newNode)) {
              return;
            }
            const parentNodeKey = (
              !parentNode
              || parentNode.key === 'root'
              || (rootNodeId !== null && Number(parentNode.id) === Number(rootNodeId))
            )
              ? 'root'
              : String(parentNode.key);
            appendNodeUnderParent(parentNodeKey, newNode);
          }}
          onDeleteSuccess={(_parentNode, deletedNodeKey) => {
            removeNode(deletedNodeKey);
          }}
          onRenameSuccess={(nodeKey, payload) => {
            updateNodeName(nodeKey, payload);
          }}
          onConfigSuccess={commitNodeConfig}
          onMoveSuccess={({ affectedParentIds }) => refreshAfterMove(affectedParentIds)}
          onRefreshNode={async (node) => {
            const targetNodeId = Number(node?.id);
            if (!Number.isFinite(targetNodeId) || targetNodeId <= 0) {
              return;
            }
            await Promise.all([refreshNodeSubtree(targetNodeId), targetNodeId === rootNodeId && onRefreshFileLabels?.()]);
          }}
          onToggleAudioArchiveSubtitles={toggleAudioArchiveSubtitles}
          getAudioArchiveSubtitleMenuState={getAudioArchiveSubtitleMenuState}
          onOpenFileInBrowser={onOpenFileInBrowser}
          onOpenMediaTool={(node) => {
            onOpenMediaTool?.({
              archiveMode: Number(node.archiveMode ?? 0),
              builtInType: String(node.builtInType || 'DEF'),
              ext: node.data?.rawExt ? String(node.data.rawExt) : node.ext ? String(node.ext) : undefined,
              id: Number(node.id),
              fileSize: node.fileSize,
              parentBuiltInType: node.data?.parentBuiltInType,
              key: String(node.key || ''),
              libraryId: Number(node.libraryId || libraryId),
              mimeType: node.mimeType ? String(node.mimeType) : undefined,
              name: String(node.data?.rawName || node.name || node.label || ''),
              parentId: Number(node.parentId || 0),
              type: node.type === 'dir' ? 'dir' : 'file',
            });
          }}
          onSelectionChange={(payload) => {
            const toSelectedNode = (node: typeof payload.primaryNode): SelectedTreeNode | null => node
              ? {
                archiveMode: Number(node.archiveMode ?? 0),
                builtInType: String(node.builtInType || 'DEF'),
                ext: node.ext ? String(node.ext) : undefined,
                id: Number(node.id),
                key: String(node.key || ''),
                libraryId: Number(node.libraryId || libraryId),
                mimeType: node.mimeType ? String(node.mimeType) : undefined,
                name: String(node.name || ''),
                parentId: Number(node.parentId || 0),
                type: node.type === 'dir' ? 'dir' : 'file',
              }
              : null;
            onSelectionChange?.({
              firstNode: toSelectedNode(payload.firstNode),
              primaryNode: toSelectedNode(payload.primaryNode),
              rootNodeId,
              selectedNodeIds: payload.selectedNodeIds,
            });
          }}
          libraryId={libraryId}
          rootNodeId={rootNodeId}
          browserModeOpen={browserModeOpen}
        />
      </div>
    </DirectorySidebarWrapper>
  );
});

DirectorySidebar.displayName = 'DirectorySidebar';

export default DirectorySidebar;

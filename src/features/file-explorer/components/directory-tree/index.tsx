import React, { useContext, useEffect, useId, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { Tree, Toast } from '@douyinfe/semi-ui';
import { IconChevronRightStroked } from '@douyinfe/semi-icons';
import { ThemeButton } from '@/components/ui/theme-foundation';
import { useLibraryWorkspaceControls } from '@/contexts/library-workspace-controls.context';
import { AppearanceViewContext } from '@/features/appearance/appearance.context';
import { useFileViewer } from '@/hooks/useFileViewer';
import { useViewerAccountScope } from '@/features/file-viewer/session';
import { useI18n } from '@/shared/i18n/react';
import { localizeApiError } from '@/service/request/localize-api-error';
import { runtimeLogger } from '@/utils/runtimeLogger';
import { useBuiltInMenuMode } from '../../hooks/useBuiltInMenuMode';
import { useCreateFileOverlay } from '../../hooks/useCreateFileOverlay';
import { useDirectoryFileLabelBadges } from '../../hooks/useDirectoryFileLabelBadges';
import { useDirectoryTreeIndentMode } from '../../hooks/useDirectoryTreeIndentMode';
import { useLibraryDownload } from '../../hooks/useLibraryDownload';
import { useNodePropertiesOverlay } from '../../hooks/useNodePropertiesOverlay';
import type { Node as RepositoryNode } from '../../hooks/use-repository-tree/types';
import { containTreeExpandDoubleClick } from '../../utils/tree-expand-behavior';
import { createDirectoryTreeLabel } from './DirectoryTreeLabel';
import { DirectoryTreeSkeleton } from './DirectoryTreeSkeleton';
import { ExpandedDirectoryKeysContext } from './directory-icon.context';
import { DirectorySectionBody, DirectorySectionHeading } from './DirectorySection';
import { DirectoryTreeProperties } from './style';
import MigrationDialog from '../migration-dialog';
import type { DirectoryTreeProps } from './types';
import { useDirectoryRename } from './hooks/useDirectoryRename';
import { useDirectoryUpload } from './hooks/useDirectoryUpload';
import { buildNodeLogicalPath, collectTreeBranchKeys, findNodeById } from './utils/tree-node';
import { useDirectoryExpansion, isBuiltInFolderNode } from './hooks/useDirectoryExpansion';
import { useDirectoryLocate, useDirectoryLocateEvents, useRevealLocatedRow } from './hooks/useDirectoryLocate';
import { useDirectorySelection } from './hooks/useDirectorySelection';
import { useTreeDragSession, useTreeDragDownloadUrl } from './drag/tree-drag-session';
import { createTreeMoveHandlers } from './drag/tree-move';
import { createTreeDragPreview } from './drag/tree-drag-preview';
import { useTreeDropTargets } from './drag/useTreeDropTargets';
import { useDirectoryMenuSession } from './context-menu/use-directory-menu-session';
import { createDirectoryMenuTargets } from './context-menu/directory-menu-targets';
import { createDirectoryMenuCommands } from './context-menu/directory-menu-commands';
import { createDirectoryActions, viewDirectoryNode } from './context-menu/directory-menu-actions';
import { editDirectoryNode } from './context-menu/edit-directory-node';
import { arrangeDirectoryNodes } from './context-menu/arrange-directory-nodes';
import { transferDirectoryNode } from './context-menu/transfer-directory-node';
import { deleteDirectoryNodes } from './context-menu/delete-directory-nodes';
import { FileLabelDots } from '@/features/file-labels/components/FileLabelDots';

export type { DirectoryTreeHandle, TabContextMenuRequest } from './types';

const EMPTY_TREE_ICON = <></>;

function DirectoryRootPlaceholder({ rootLoadState, onRetryRoot }: Pick<DirectoryTreeProps, 'rootLoadState' | 'onRetryRoot'>) {
  const { t } = useI18n();
  if (rootLoadState === 'loading') return <DirectoryTreeSkeleton />;
  return (
    <div style={{ padding: '40px 20px', textAlign: 'center', color: 'var(--semi-color-text-2)', fontSize: '14px' }}>
      {rootLoadState === 'failed' ? (
        <div role="alert">
          <div>{t('files.tree.loadFailed')}</div>
          <ThemeButton style={{ marginTop: 8 }} onClick={onRetryRoot}>{t('common.retry')}</ThemeButton>
        </div>
      ) : t('files.tree.empty')}
    </div>
  );
}

export default function DirectoryTree({
  treeRef,
  viewedNodeId,
  renderToolbar,
  libraryTitle,
  trailingSections,
  treeData,
  rootLoadState,
  onRetryRoot,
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

  const menuSession = useDirectoryMenuSession(libraryId, viewerAccountScope, rootNodeId, t);
  const { getMenuScope, dismissDirectoryMenu, migrationDialog } = menuSession;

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

  const { beginRename, renameCreatedDirectory, edit } = useDirectoryRename(libraryId, onRenameSuccess, t);
  const creatingDirectoryRef = useRef(false);

  // Tree 内容容器（可滚动内容层在 wrapper 中）
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const treeDataRef = useRef<RepositoryNode[]>(treeData);
  const treeDrag = useTreeDragSession(libraryId, treeDataRef);
  const expandedKeysRef = useRef<string[]>(expandedKeys);

  const rootParentId = rootNodeId !== null && Number.isFinite(rootNodeId) && rootNodeId > 0 ? rootNodeId : null;

  const resolveRootParentId = () => {
    if (rootParentId !== null) {
      return rootParentId;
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
    resolveParentNodeForAppend: parentId => {
      if (rootParentId !== null && parentId === rootParentId) {
        return { id: rootParentId, key: 'root', label: '根目录', libraryId };
      }
      return findNodeById(treeDataRef.current || [], parentId);
    },
    resolveRootParentId,
    resolveTargetPath: node => buildNodeLogicalPath(treeDataRef.current || [], node, rootParentId),
    rootNodeId: rootParentId,
  });

  const { showNodeProperties } = useNodePropertiesOverlay({
    libraryId,
    rootNodeId: rootParentId,
  });

  const download = useLibraryDownload(true, libraryId, viewerAccountScope, rootNodeId ?? undefined);

  React.useLayoutEffect(() => {
    treeDataRef.current = treeData;
  }, [treeData]);

  useTreeDragDownloadUrl();

  const {
    allowRawOpen, applyTemporaryExpandedKeys, collapseConfiguredDirectories, ensureLazyLoadThenExpand,
    expandedDirectoryKeys, handleExpand, handleLoadData, handleTreeDoubleClick, isRawOpenAllowed,
    loadedKeys, maxVisibleDepth, openRawDirectory, renderTreeData, retainRawDirectories,
    visibleNodesByKey, visibleNodesLinear,
  } = useDirectoryExpansion(
    { treeData, expandedKeys, onExpand, onDoubleClick, loadData }, treeDataRef, expandedKeysRef, t,
  );
  const { cancelLocate, locateNodeInTreeById, pendingLocate } = useDirectoryLocate({
    libraryId, rootNodeId, ensureTreeChildForLocate, expandTreePathForLocate, revealSidePanel, loadData,
  }, viewerAccountScope, treeDataRef, allowRawOpen, setSectionOpen);
  const {
    selectedNodeIds, selectedNodeIdsRef, commitSelection, removeDeletedSelection,
    selectionPositions, selectedDirectoryKeys, handleTreeSelectionClick,
  } = useDirectorySelection(
    { treeData, libraryId, onSelectionChange }, viewerAccountScope, treeDataRef,
    { visibleNodesLinear, visibleNodesByKey }, cancelLocate,
  );

  const indentMode = useDirectoryTreeIndentMode();
  const quickBuiltInTypes = useBuiltInMenuMode() === 'inline';
  const fileLabelBadges = useDirectoryFileLabelBadges(treeContainerRef, libraryId, viewerAccountScope, sidePanelReady && sectionOpen);
  useRevealLocatedRow(pendingLocate, visibleNodesByKey, commitSelection, {
    treeContainerRef, wrapperRef, sidePanelReady, sectionOpen,
  });
  useEffect(() => {
    expandedKeysRef.current = expandedKeys;
  }, [expandedKeys]);

  // 变更写入成功后，刷新失败只提示读取问题，避免用户重复发起移动、删除或排序。
  const refreshChangedParents = async (affectedParentIds: number[]) => {
    const scope = getMenuScope();
    try {
      await onMoveSuccess?.({ affectedParentIds });
      return true;
    } catch (error) {
      runtimeLogger.warn('Directory refresh failed', error);
      if (scope === getMenuScope()) Toast.warning(localizeApiError(error, t, t('files.feedback.refreshFailed')));
      return false;
    }
  };
  const refreshParents = onMoveSuccess && refreshChangedParents;

  const dragExpansion = { expandedKeysRef, applyTemporaryExpandedKeys };
  const { onTreeDragStart, onTreeDragEnd, onTreeDrop } = createTreeMoveHandlers(
    treeDrag, dragExpansion,
    { visibleNodesLinear, selectedNodeIds, commitSelection },
    { treeData, rootParentId, resolveRootParentId, refresh: refreshParents, t },
  );
  const renderDraggingNode = createTreeDragPreview(wrapperRef, selectedNodeIds);

  const menuLibrary = { libraryId, viewerAccountScope, rootNodeId: rootParentId };
  const { handleAction, openSelectedRawDirectory } = createDirectoryActions(menuSession, openRawDirectory, {
    transfer: request => transferDirectoryNode(request, menuLibrary, treeDataRef.current, {
      libraryTitle, onPickFileDestination,
    }),
    remove: request => deleteDirectoryNodes(request, menuLibrary, {
      onDeleteSuccess, removeDeletedSelection, refreshParents,
    }, { tabs, closeTabByNodeId }),
    edit: request => editDirectoryNode(request, menuLibrary, getMenuScope, {
      beginRename, showNodeProperties, handlePickUploadFromDesktop, showCreateFile,
    }, {
      creatingDirectoryRef, expandedKeysRef, ensureLazyLoadThenExpand, renameCreatedDirectory, onCreateSuccess, onUploadSuccess,
    }),
    view: request => viewDirectoryNode(request, rootParentId, {
      onToggleAudioArchiveSubtitles, onOpenFileInBrowser, onOpenMediaTool, onRefreshNode,
    }),
    arrange: request => arrangeDirectoryNodes(request, menuLibrary, {
      onConfigSuccess, collapseConfiguredDirectories, resolveRootParentId, refreshChangedParents, canRefresh: Boolean(onMoveSuccess),
    }),
  });

  const prepareMenuCommands = createDirectoryMenuCommands({
    onToggleQuickFileLabel, quickFileLabels, onCreateFileLabel, onOpenPluginCommand, onEditFileLabels,
  }, fileLabelBadges, download, handleAction, t);
  const { openMenu, openRootContextMenu, openTabContextMenu, handleTreeContextMenu } = createDirectoryMenuTargets(
    libraryId, menuSession, { treeDataRef, selectedNodeIdsRef, commitSelection, cancelLocate },
    { treeContainerRef, browserModeOpen, appearance, quickBuiltInTypes, t, getAudioArchiveSubtitleMenuState },
    prepareMenuCommands,
  );

  useDirectoryLocateEvents(libraryId, locateNodeInTreeById);
  const {
    dragOverKey, rowDragHandlers, retainDragDirectories,
    handleTreeContainerExternalDragOverCapture, handleTreeContainerExternalDropCapture,
    handleTreeContainerExternalDragLeaveCapture,
  } = useTreeDropTargets(treeDrag, dragExpansion, {
    wrapperRef, visibleNodesByKey, expandedKeys, ensureLazyLoadThenExpand, handleExternalDropOnFolder, t,
  });

  function cancelLocateAndDismissMenu() {
    cancelLocate();
    dismissDirectoryMenu();
  }

  useImperativeHandle(treeRef, () => ({
    isEditingNode: () => edit.key !== null || creatingDirectoryRef.current,
    isRawDirectoryOpen: isRawOpenAllowed,
    expandSelectedRawDirectory() {
      const selectedIds = selectedNodeIdsRef.current;
      if (selectedIds.length !== 1) return;
      const node = findNodeById(treeDataRef.current, selectedIds[0]);
      if (!node || !visibleNodesByKey.has(node.key) || !isBuiltInFolderNode(node) || isRawOpenAllowed(node.key)) return;
      return openSelectedRawDirectory(node);
    },
    prepareCollapse(directoryKeys) {
      const branchKeys = directoryKeys === undefined ? undefined
        : collectTreeBranchKeys(treeDataRef.current, new Set(directoryKeys));
      const retain = (key: string) => branchKeys !== undefined && !branchKeys.has(key);
      cancelLocateAndDismissMenu();
      retainRawDirectories(retain);
      retainDragDirectories(retain, !branchKeys);
      expandedKeysRef.current = expandedKeysRef.current.filter(retain);
      return branchKeys;
    },
    openTabContextMenu,
  }));

  const renderLabel = createDirectoryTreeLabel({
    edit, selectionPositions, viewedNodeId, playbackMeterRef, dragOverKey, rowDragHandlers, openMenu,
    renderBadges: id => <FileLabelDots className="tree-node-label-dots" tags={fileLabelBadges.get(id)} showTitle={false} />,
  });

  const tree = (
    <div
      className="tree-container"
      ref={treeContainerRef}
      onClick={handleTreeSelectionClick}
      onContextMenu={handleTreeContextMenu}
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
          <DirectoryRootPlaceholder rootLoadState={rootLoadState} onRetryRoot={onRetryRoot} />
        ) : (
          <ExpandedDirectoryKeysContext.Provider value={expandedDirectoryKeys}>
            <Tree
              draggable
              onDragStart={onTreeDragStart}
              onDragEnd={onTreeDragEnd}
              onDrop={onTreeDrop}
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

      {/* 存储迁移对话框 */}
      {migrationDialog && migrationDialog.libraryId === Number(libraryId) && <MigrationDialog
        key={migrationDialog.nodes.map(node => node.id).join(',')}
        libraryId={migrationDialog.libraryId}
        nodes={migrationDialog.nodes}
        onCancel={menuSession.cancelMigration}
        onSuccess={menuSession.completeMigration}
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
            if (sectionOpen) cancelLocateAndDismissMenu();
            setSectionOpen(!sectionOpen);
          }} />
      </header>
    )}
    {tree}
  </>;
}

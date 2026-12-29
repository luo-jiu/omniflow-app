import { AppearanceViewContext } from '@/features/appearance/appearance.context';
import { WallpaperContext } from '@/features/appearance/wallpaper.context';
import { workspaceShell } from '@/shells/registry';
import { WorkspaceToolbar } from '@/shells/WorkspaceToolbar';
import { useWorkspaceTransferContent } from '@/features/workspace-tabs/workspace-transfer-content';
import { FileLabelTransferSessions } from '@/features/file-labels/services/file-label-transfer';
import { useFilePreviewRetention } from '@/features/file-labels/hooks/useFilePreviewRetention';
import RecentFilesPage from '@/features/library-workspace/RecentFilesPage';
import { useI18n } from '@/shared/i18n/react';
import { DirectorySectionAction } from '@/features/file-explorer/components/directory-tree/DirectorySection';
import { useWorkspaceFileTransfer } from '@/features/workspace-tabs/use-workspace-file-transfer';
import { useLibraryTabWindows } from './workspace/use-library-tab-windows';
import { WorkspaceContent } from '@/features/workspace-tabs/WorkspaceContent';
import { WorkspaceBackdrop, type WorkspaceBackdropTarget } from '@/features/workspace-tabs/WorkspaceBackdrop';
import { WorkspacePageMenu } from '@/features/workspace-tabs/WorkspacePageMenu';
import { WorkspaceSlot } from '@/features/workspace-tabs/workspace-surfaces';
import { afterLocalEdits } from '@/features/file-viewer/services/local-text-edits';
import { WorkspaceRail, WorkspaceWindowBody, type WorkspaceWindowProps } from '@/features/workspace-tabs/WorkspaceWindowView';
import { focusedContent, locateWorkspaceTab, visibleWorkspaceContentIds } from '@/features/workspace-tabs/layout';
import AuxiliaryWorkspaceWindow from './AuxiliaryWorkspaceWindow';
import { useBrowserCapture, useBrowserPanes } from './workspace/use-browser-panes';
import AppMain from "@/components/business/app-main";
import OutlineIcon from '@/components/ui/outline-icon';
import { FileLabelDisplayPreferences, FileLabelResults } from '@/features/file-labels/components/FileLabelResults';
import { FileLabelSidebar } from '@/features/file-labels/components/FileLabelSidebar';
import { useViewerLabelPicker } from './workspace/use-viewer-label-picker';
import { useFileDestinationPicker } from '@/features/file-explorer/hooks/useFileDestinationPicker';
import { destinationFolderCreator } from '@/features/file-explorer/services/destination-folder';
import { usePanelLabelManagement } from './workspace/use-workspace-label-actions';
import { useWorkspaceFileLabelBadges } from '@/features/file-labels/hooks/useWorkspaceFileLabelBadges';
import { getFileLabelOrderKey } from '@/features/file-labels/services/file-label-quick-actions';
import { useLibraryFileLabels } from './useLibraryFileLabels';
import { useLibraryTitle } from './useLibraryTitle';
import { DirectorySidebar, type DirectorySidebarHandle } from "@/features/file-explorer";
import React from "react";
import { createPortal } from "react-dom";
import { useParams, useNavigate, useLocation } from "react-router-dom";
import { FileViewerProvider } from "@/contexts/FileViewerContext";
import { LibraryWorkspaceControlsContext } from "@/contexts/library-workspace-controls.context";
import { MediaRegistryProvider } from "@/contexts/MediaRegistryContext";
import { useMediaEntries } from "@/hooks/useMediaRegistry";
import { MediaHubButton } from "@/components/business/media-hub-popover/MediaHubButton";
import { useFileViewer } from "@/hooks/useFileViewer";
import { IconArrowLeft } from "@douyinfe/semi-icons";
import { Avatar } from '@douyinfe/semi-ui';
import { subscribeWebUrlRequests } from '@/features/embedded-browser/services/embedded-browser-navigation';
import { useToolSession } from '@/features/tool-workspace/retained-workspace-store';
import { useAuth } from '@/hooks/useAuth';
import { lazyWorkspaceView } from '@/features/library-workspace/lazy-workspace-view';
import RetainedWorkspacePane from '@/features/library-workspace/RetainedWorkspacePane';
import { AGENT_WORKSPACE_MIN_WIDTH } from '@/features/agent/agent-session-directory-layout';
import { useFilePreviewCommands, useOpenViewerRefresh } from './workspace/use-file-preview-commands';
import { useAgentFileLink, useBrowserDownloadReveal, useMediaReveal } from './workspace/use-workspace-links';
import { openLocalTabs } from '@/features/workspace-tabs/open-local-files';
import { locateNodeInDirectoryTree } from '@/features/file-explorer/services/tree-locate';
import { createAgentOwnerScope } from '@/shared/agent/agent-owner-scope';
import { useTreeSelection } from './workspace/use-tree-selection';
import { API_CONFIG } from '@/config/api';
import { useBrowserTabs } from './workspace/use-browser-tabs';
import { ToolWorkspaceOutlet } from "@/features/tool-workspace/retained-workspaces";
import { useWorkspaceToolCommands } from './workspace/use-workspace-tool-commands';
import SystemWorkspace, { type SystemWorkspaceView } from "@/features/system-workspace";
import { systemWorkspaceMeta } from "@/features/system-workspace/registry";
import { useWorkspaceMode, useWorkspacePersistence, useSystemWorkspaceReturn } from './workspace/use-workspace-mode';
import { getMaxSidePanelWidth } from './layout-constants';
import {
  ArchiveReturnIconSlot,
  ContentArea,
  ContentBody,
  ContentToolbar,
  DetailWrapper,
  ResizeHandle,
  SidePanel,
  SidePanelFooter,
  SidePanelHeader,
  SidePanelHeaderDragSpace,
  SidePanelTree,
  SidebarCollapseIcon,
  TitlebarSidePanelToggleButton,
  TitlebarSidePanelToggleDragGuard,
  TitlebarSidePanelToggleHost,
  ToolbarSidePanelMotionProperty,
} from './layout-styles';
import { useSidePanelMotion } from './useSidePanelMotion';
import { useWorkspaceSidePanel } from './workspace/use-workspace-side-panel';
import { isLabelTab, marksId, panelTabId, recentId } from '@/features/library-workspace/panel-tabs';
import { useFileNavigation } from './workspace/use-file-navigation';
import { usePanelNavigation, usePanelTabItems } from './workspace/use-panel-navigation';
import { useMarkNavigation } from './workspace/use-mark-navigation';
import { useTabClose } from './workspace/use-tab-close';
import { useWorkspaceTabMenu } from './workspace/use-workspace-tab-menu';
import { useBrowserAddress, useBrowserFaviconOwner, useBrowserPageState } from './workspace/use-browser-address';

const MarksPage = lazyWorkspaceView(() => import('@/features/personal-activity/marks/MarksPage'));
const AgentWorkspace = lazyWorkspaceView(() => import('@/features/agent/AgentWorkspace'));

const LibraryDetailContent: React.FC<{ libraryId: number }> = ({ libraryId }) => {
  const { t } = useI18n();
  const recentTitle = t('recent.title');
  const { user } = useAuth();
  const { title: libraryTitle, loading: titleLoading } = useLibraryTitle(libraryId);
  const displayName = user?.nickname || user?.username || t('shell.library.anonymous');
  const backendScope = API_CONFIG.BASE_URL;
  const agentOwnerScope = React.useMemo(
    () => createAgentOwnerScope(backendScope, user?.id),
    [backendScope, user?.id],
  );
  const fileOwner = useFileViewer();
  const {
    setFileUrl,
    tabs,
    activeTabId,
    reloadActiveTab,
    activateTab,
    closeTab,
  } = fileOwner;
  const mediaEntries = useMediaEntries();
  const navigate = useNavigate();
  const location = useLocation();
  const sidePanelRef = React.useRef<HTMLDivElement>(null);
  const directorySidebarRef = React.useRef<DirectorySidebarHandle | null>(null);
  const [directoryHeaderTarget, setDirectoryHeaderTarget] = React.useState<HTMLDivElement | null>(null);
  const handleBrowserDownloadImportSuccess = React.useCallback(async ({ targetFolder }: { targetFolder: { id: number } }) => {
    await directorySidebarRef.current?.refreshNodeSubtree(targetFolder.id);
  }, []);
  const {
    initialWorkspaceState, browserModeOpen, workspaceDisplayMode, searchMode, modeSetters,
    systemWorkspaceReturnMode, setSystemWorkspaceReturnMode, transitions,
  } = useWorkspaceMode(libraryId);
  const { showSearchHome, openFileWorkspace, openToolsWorkspace, showSystemWorkspace } = transitions;
  const {
    sidePanelWidth, sidePanelCollapsed, sidePanelMotionSyncSignal, detailWrapperWidth, sidePanelResizing,
    sidePanelVisualWidth, videoWideModeActive, detailWrapperRef, observeSidePanelWidth, toggleSidePanelCollapsed,
    revealSidePanel, setVideoWideMode, syncSidePanelCollapsed, restoreSidePanelWidth, cleanupResizeListeners,
    handleResizeMouseDown, expandSidePanelForAgent,
  } = useWorkspaceSidePanel(libraryId, sidePanelRef);
  const capture = useBrowserCapture(libraryId, initialWorkspaceState.browserResourcePanelVisible);
  const { visible: browserResourcePanelVisible, restoreWidth: restoreBrowserCaptureWidth } = capture;
  const { treeSelection, setTreeSelection, clearTreeSelection, treeRootNodeId, setTreeRootNodeId } =
    useTreeSelection(libraryId, agentOwnerScope);
  const { firstNode: firstSelectedTreeNode, primaryNode: selectedTreeNode, selectedNodeIds: selectedTreeNodeIds } = treeSelection;
  // 文件与系统 tab 共用资源库导航入口，内容模式仍由各自的 owner 管理。
  const isFileWorkspaceActive = workspaceDisplayMode === 'file-viewer' || workspaceDisplayMode === 'system';
  const { workspace, panels, routeOpen, closeContentsRef } = useLibraryTabWindows(tabs, activeTabId, fileOwner.commitTabOrder);
  const { panelTabs, setPanelTabs, workspaceTabIds, mainGroup, mainContentId } = panels;
  const { current: layoutRef } = workspace;
  const browser = useBrowserTabs(initialWorkspaceState, workspace.primaryContentRef, workspaceDisplayMode === 'browser');
  const { browserTabs, browserDataById, activeBrowserTabId } = browser;
  const hlsOwner = JSON.stringify([agentOwnerScope?.backendScope, agentOwnerScope?.accountScope, libraryId]);
  const toolSession = useToolSession(hlsOwner, libraryId);
  const sidePanelMotion = useSidePanelMotion(
    sidePanelRef, sidePanelCollapsed, sidePanelMotionSyncSignal,
  );

  const address = useBrowserAddress(browser.navigation, modeSetters,
    initialWorkspaceState.browserInput, libraryId);
  const { browserInput, openWebUrl, openEmbeddedBrowser, revealBrowserMedia, handleOpenFileInBrowser } = address;
  const faviconCacheOwnerKey = useBrowserFaviconOwner(user?.id, user?.username);
  React.useLayoutEffect(() => observeSidePanelWidth(workspaceDisplayMode), [observeSidePanelWidth, workspaceDisplayMode]);

  React.useEffect(() => subscribeWebUrlRequests(openWebUrl), [openWebUrl]);
  React.useEffect(syncSidePanelCollapsed, [syncSidePanelCollapsed]);
  React.useEffect(restoreSidePanelWidth, [restoreSidePanelWidth]);

  React.useEffect(restoreBrowserCaptureWidth, [restoreBrowserCaptureWidth]);
  React.useEffect(() => cleanupResizeListeners, [cleanupResizeListeners]);

  const { activateWorkspaceFileTab, activeTab, handleFileOpen, handleArchiveReturn, returnToArchive,
    showBackToArchive, activeGalleryGridReturn, registerGalleryGridReturn, galleryReturns } =
    useFileNavigation({ tabs, setFileUrl, activateTab }, mainContentId, routeOpen, openFileWorkspace);

  useBrowserPageState(address.pageState, faviconCacheOwnerKey);
  const revealMedia = useMediaReveal(
    libraryId, location, navigate, mediaEntries, { tabs, activateTab, routeOpen, openFileWorkspace },
    browserDataById, revealBrowserMedia,
  );
  const { openPanelTab, openRecentFiles, onSelectContent } = usePanelNavigation(
    panels, routeOpen, workspaceDisplayMode, location.search, setSystemWorkspaceReturnMode,
    showSystemWorkspace, openFileWorkspace, activateWorkspaceFileTab,
  );
  const openLabelKeys = React.useMemo(() => panelTabs.filter(isLabelTab), [panelTabs]);
  const fileLabels = useLibraryFileLabels(libraryId, openLabelKeys);
  const marksWindow = locateWorkspaceTab(workspace.layout, marksId)?.windowId ?? 'main';
  const marks = useMarkNavigation(marksWindow, fileLabels.scopeKey, workspaceTabIds, tabs, directorySidebarRef,
    routeOpen, origin => openPanelTab('marks', origin), handleFileOpen, activateWorkspaceFileTab);
  const backToMarks = marks.back(mainContentId, 'main');
  const viewerReturnLabel = backToMarks ? t('marks.back')
    : activeGalleryGridReturn ? t('shell.workspace.returnGallery') : t('shell.workspace.returnParent');
  const refreshOpenPreviews = useOpenViewerRefresh(tabs, fileLabels.accountScope, fileLabels.scopeKey, libraryId, backendScope);
  const auxiliaryFileWindows = React.useMemo(() => workspace.windowIds.flatMap(id => {
    const host = workspace.auxiliary.current.get(id)?.window;
    return host && !host.closed ? [host] : [];
  }), [workspace.auxiliary, workspace.windowIds]);
  const { destinationPicker, pickFileDestination } = useFileDestinationPicker(
    libraryId, fileLabels.accountScope ? fileLabels.scopeKey : null, libraryTitle,
    destinationFolderCreator(fileLabels.accountScope, backendScope),
  );
  const nativeViewsObscured = destinationPicker !== null;
  const labelsByKey = React.useMemo(() => new Map(fileLabels.labels.map(tag => [getFileLabelOrderKey(tag), tag])), [fileLabels.labels]);
  const fileLabelBadges = useWorkspaceFileLabelBadges(libraryId, fileLabels.accountScope, API_CONFIG.BASE_URL);
  const activeFileLabel = fileLabels.labels.find(label => panelTabId(getFileLabelOrderKey(label)) === mainContentId);
  const fileLabelResultsActive = isFileWorkspaceActive && !!activeFileLabel;
  const [viewToolbarHost, setViewToolbarHost] = React.useState<HTMLDivElement | null>(null);
  const shell = workspaceShell(React.useContext(AppearanceViewContext)?.shellId);
  const { custom } = React.useContext(WallpaperContext);
  // Classic with its native default retains local album lighting.
  const windowLighting = shell.immersiveViewers || custom;
  const [backdrops, setBackdrops] = React.useState<Record<string, WorkspaceBackdropTarget>>({});
  const registerBackdrop = React.useCallback((id: string, target: WorkspaceBackdropTarget | null) => {
    setBackdrops(current => {
      const next = { ...current };
      if (target) next[id] = target;
      else delete next[id];
      return next;
    });
  }, []);
  const playbackMeterRef = React.useRef<SVGSVGElement>(null);
  const { localFiles, openWorkspaceNodePreview, cancelNodePreview } = useFilePreviewCommands(
    workspace, { scopeKey: fileLabels.scopeKey, mainContentId, isFileWorkspaceActive, browserModeOpen, nativeViewsObscured },
    directorySidebarRef, handleFileOpen,
    (files, windowId, target) => openLocalTabs(fileOwner, files, t('shell.workspace.local'), layoutRef.current, windowId, target),
    openFileWorkspace, t,
  );
  const { openFileLabelResults, openFileLabelPicker, toggleQuickFileLabel,
    fileLabelPickerFallback, createFileLabel, viewerFileLabelPicker } = useViewerLabelPicker(
    libraryId, fileLabels, fileLabelBadges, openPanelTab, isFileWorkspaceActive, workspace.windowIds.length,
  );
  const libraryWorkspaceControls = React.useMemo(() => ({
    nativeViewsObscured,
    openWebUrl,
    registerGalleryGridReturn,
    archiveViewToolbarHost: viewToolbarHost,
    playbackMeterRef: sidePanelCollapsed ? undefined : playbackMeterRef,
    setVideoWideMode,
    fileLabelPicker: viewerFileLabelPicker,
    fileLabelBadges,
  }), [fileLabelBadges, nativeViewsObscured, openWebUrl, registerGalleryGridReturn, setVideoWideMode, sidePanelCollapsed, viewerFileLabelPicker, viewToolbarHost]);

  const restoreAfterSystemWorkspaceClose = useSystemWorkspaceReturn(
    systemWorkspaceReturnMode, browserTabs.length, openEmbeddedBrowser, transitions,
  );
  const { closePanelTabs, closeContents } = useTabClose(
    panels, workspace, { tabs, closeTab }, fileLabels.scopeKey, workspaceDisplayMode, systemWorkspaceReturnMode,
    activateWorkspaceFileTab, restoreAfterSystemWorkspaceClose,
  );
  const labelSessions = React.useMemo(() => new FileLabelTransferSessions(fileLabels.scopeKey), [fileLabels.scopeKey]);
  const transfer = useWorkspaceTransferContent({
    account: fileLabels.accountScope, libraryId, files: fileOwner, workspace, labels: labelsByKey, labelSessions,
    addLabel: tag => {
      fileLabels.rememberLabel(tag);
      const key = getFileLabelOrderKey(tag);
      setPanelTabs(current => current.includes(key) ? current : [...current, key]);
    },
    removeLabels: closePanelTabs,
    showMain: label => {
      openFileWorkspace();
      if (label) modeSetters.setWorkspaceDisplayMode('system');
    },
  });
  const incomingFileTab = useWorkspaceFileTransfer({
    workspace, account: fileLabels.accountScope, libraryId, backend: API_CONFIG.BASE_URL,
    receiving: !browserModeOpen && (isFileWorkspaceActive || workspaceTabIds.length === 0), ...transfer,
  });

  const { refreshFileLabels, renameLabel, showLabelProperties, confirmDeleteLabel, fileLabelManagementFallback } =
    usePanelLabelManagement(libraryTitle, fileLabels, closePanelTabs);
  const systemWorkspaceTabItems = usePanelTabItems(
    panels, workspaceDisplayMode, labelsByKey, openPanelTab, closePanelTabs, recentTitle, t,
  );
  closeContentsRef.current = closeContents;
  const { openWorkspaceTabContextMenu, labelReloads, marksRevision, refreshRecent, pageRefreshes } = useWorkspaceTabMenu(
    workspace, { tabs, reloadActiveTab }, fileLabels.scopeKey, openLabelKeys, directorySidebarRef,
    closeContentsRef, onSelectContent, localFiles.pick,
  );
  const openLegacySystemRoute = React.useCallback((route: string) => {
    afterLocalEdits(undefined, () => navigate(route));
  }, [navigate]);

  const {
    pluginCommandRequest, openPluginCommandWorkspace, openMediaProcessingWorkspace,
    openLibraryMediaProcessingWorkspace, openHlsDownloadWorkspace, openMpdDownloadWorkspace,
  } = useWorkspaceToolCommands(libraryId, toolSession, openToolsWorkspace, clearTreeSelection);
  const browserPanes = useBrowserPanes(browser.panes, address.controls, capture, workspaceDisplayMode, browserModeOpen, {
    libraryId, userId: user?.id, backendScope: agentOwnerScope?.backendScope, faviconCacheOwnerKey,
  });
  const { nativeBrowserSurface } = browserPanes;
  useWorkspacePersistence(libraryId, {
    activeBrowserTabId, browserInput, browserModeOpen, browserResourcePanelVisible, browserTabs,
    searchDraft: initialWorkspaceState.searchDraft, searchMode, workspaceDisplayMode,
  }, modeSetters.setWorkspaceDisplayMode);
  const downloadPreferenceKey = agentOwnerScope
    ? JSON.stringify(['browser-download-directory', agentOwnerScope.backendScope, agentOwnerScope.accountScope, libraryId])
    : null;
  const revealBrowserDownload = useBrowserDownloadReveal(libraryId, location, navigate, treeRootNodeId);
  const handleAgentOpenFileLink = useAgentFileLink(
    libraryId, localFiles, routeOpen, setFileUrl, expandSidePanelForAgent, openFileWorkspace,
  );

  const refreshAgentDirectory = React.useCallback((directoryId: number) => (
    directorySidebarRef.current?.refreshNodeSubtree(directoryId)
  ), []);

  const [auxToolbars, setAuxToolbars] = React.useState<Record<string, HTMLDivElement | null>>({});
  const visibleContents = React.useMemo(
    () => visibleWorkspaceContentIds(workspace.layout, isFileWorkspaceActive),
    [isFileWorkspaceActive, workspace.layout],
  );
  const recentWindow = locateWorkspaceTab(workspace.layout, recentId)?.windowId ?? 'main';
  const recentHome = isFileWorkspaceActive && !mainGroup && recentWindow === 'main';
  const recentActive = recentHome || visibleContents.has(recentId);
  const hasRecentTab = panelTabs.includes('recent');
  const retainRecent = useFilePreviewRetention(recentActive, hasRecentTab ? 'tab' : 'home');
  const toolbarForContent = (id: string) => {
    if (recentHome && id === recentId) return viewToolbarHost;
    const place = locateWorkspaceTab(workspace.layout, id);
    if (!place || !visibleContents.has(id) || focusedContent(place.tab) !== id) return null;
    return place.windowId === 'main' ? viewToolbarHost : auxToolbars[place.windowId] ?? null;
  };
  const renderSurface = (id: string, children: React.ReactNode) => {
    const place = locateWorkspaceTab(workspace.layout, id);
    const win = place?.windowId ?? 'main';
    const refresh = pageRefreshes.get(id);
    const visible = (recentHome && id === recentId) || visibleContents.has(id);
    return <WorkspaceContent id={id} windowId={win} host={workspace.auxiliary.current.get(win)?.window ?? window}
      immersiveViewers={shell.immersiveViewers}
      backdrop={windowLighting && visible && place && !place.tab.split ? backdrops[win] : null}
      focused={(recentHome && id === recentId) || (visibleContents.has(id) && !!place && focusedContent(place.tab) === id)}
      surfaces={workspace.surfaces} toolbar={toolbarForContent(id)} routeOpen={routeOpen}>
      {refresh ? <WorkspacePageMenu active={visible} id={id} libraryId={libraryId}
        onRefresh={refresh} onOpenLocal={() => void localFiles.pick(win)}>{children}</WorkspacePageMenu> : children}
    </WorkspaceContent>;
  };
  const primaryWindowProps: WorkspaceWindowProps = { owner: workspace, windowId: 'main', files: tabs,
    panels: systemWorkspaceTabItems, onCloseContents: closeContents, onSelect: onSelectContent, onContextMenu: openWorkspaceTabContextMenu };
  const renderRecentFiles = (windowId: string, active: boolean, toolbar: HTMLDivElement | null, retainPreviews = active) => (
    <RecentFilesPage libraryId={libraryId} accountScope={fileLabels.accountScope} backendScope={backendScope}
      renderToolbar={controls => active && toolbar && createPortal(controls, toolbar)}
      onReveal={node => locateNodeInDirectoryTree({ libraryId, nodeId: node.id })}
      active={active} retainPreviews={retainPreviews} onOpen={nodeId => openWorkspaceNodePreview(nodeId, windowId, 'recent')} />
  );
  const setAuxToolbar = React.useCallback((id: string, node: HTMLDivElement | null) => {
    setAuxToolbars(state => {
      if (state[id] === node || (!state[id] && !node)) return state;
      const next = { ...state };
      if (node) next[id] = node;
      else delete next[id];
      return next;
    });
  }, []);

  const detailWrapperStyle = {
    '--side-panel-visual-width': `${sidePanelVisualWidth}px`,
  } as React.CSSProperties;

  return (
    <>
      <ToolbarSidePanelMotionProperty />
      <LibraryWorkspaceControlsContext.Provider value={libraryWorkspaceControls}>
        <DetailWrapper
          data-shell-part="frame"
          ref={detailWrapperRef}
          className={sidePanelResizing ? 'is-side-panel-resizing' : ''}
          style={detailWrapperStyle}
        >
      <WorkspaceBackdrop windowId="main" register={registerBackdrop} />
      <TitlebarSidePanelToggleHost data-shell-part="toggle">
        <TitlebarSidePanelToggleButton
          type="button"
          className={sidePanelCollapsed ? 'is-active' : ''}
          disabled={videoWideModeActive}
          onClick={toggleSidePanelCollapsed}
          title={videoWideModeActive ? t('shell.workspace.wideMode') : (sidePanelCollapsed ? t('shell.workspace.showTree') : t('shell.workspace.hideTree'))}
          aria-label={videoWideModeActive ? t('shell.workspace.wideModeAria') : (sidePanelCollapsed ? t('shell.workspace.showTree') : t('shell.workspace.hideTree'))}
          aria-pressed={sidePanelCollapsed}
        >
          <SidebarCollapseIcon />
        </TitlebarSidePanelToggleButton>
      </TitlebarSidePanelToggleHost>
      <SidePanel data-shell-part="sidebar" ref={sidePanelRef}>
        <SidePanelHeader ref={setDirectoryHeaderTarget}>
          <SidePanelHeaderDragSpace aria-hidden="true" />
        </SidePanelHeader>
        <SidePanelTree data-shell-part="tree">
          <DirectorySidebar
            ref={directorySidebarRef}
            libraryId={libraryId}
            viewedNodeId={activeTab?.libraryId === libraryId ? activeTab.nodeId : null}
            libraryTitle={libraryTitle}
            titleLoading={titleLoading}
            headerTarget={directoryHeaderTarget}
            revealSidePanel={revealSidePanel}
            sidePanelReady={!sidePanelCollapsed && !sidePanelMotion.pending}
            onFileOpen={handleFileOpen}
            onOpenMediaTool={openLibraryMediaProcessingWorkspace}
            onOpenPluginCommand={openPluginCommandWorkspace}
            onPickFileDestination={pickFileDestination}
            onEditFileLabels={openFileLabelPicker}
            onCreateFileLabel={fileLabels.accountScope ? createFileLabel : undefined}
            fileLabelScope={fileLabels.accountScope ? fileLabels.scopeKey : undefined}
            onRefreshFileLabels={refreshFileLabels}
            onRefreshOpenPreviews={refreshOpenPreviews}
            auxiliaryWindows={auxiliaryFileWindows}
            quickFileLabels={fileLabels.quickLabels}
            onToggleQuickFileLabel={toggleQuickFileLabel}
            onRootNodeIdChange={setTreeRootNodeId}
            onSelectionChange={({ firstNode, primaryNode, selectedNodeIds }) => {
              setTreeSelection({ firstNode, primaryNode, selectedNodeIds });
            }}
            onOpenFileInBrowser={handleOpenFileInBrowser}
            browserModeOpen={browserModeOpen}
            trailingSections={<>
              <DirectorySectionAction title={recentTitle}
                active={isFileWorkspaceActive && (!mainGroup || mainContentId === recentId)} onOpen={openRecentFiles} />
              {fileLabels.accountScope && <DirectorySectionAction title={t('marks.title')}
                active={isFileWorkspaceActive && mainContentId === marksId} onOpen={() => openPanelTab('marks')} />}
              {fileLabels.accountScope && (
                <FileLabelSidebar
                  key={fileLabels.scopeKey}
                  libraryId={libraryId}
                  labels={fileLabels.labels}
                  disabledLabels={fileLabels.disabledLabels}
                  onEnable={fileLabels.enableLabel}
                  activeLabelId={fileLabelResultsActive ? activeFileLabel?.id ?? null : null}
                  onSelect={openFileLabelResults}
                  onReorder={fileLabels.reorderLabel}
                  onCreate={createFileLabel}
                  onRename={renameLabel}
                  onProperties={showLabelProperties}
                  onDelete={confirmDeleteLabel}
                  hasMore={fileLabels.hasMore}
                  onLoadMore={fileLabels.loadMore}
                />
              )}
            </>}
          />
        </SidePanelTree>

        <SidePanelFooter data-shell-part="footer">
          <div className="footer-left">
            <button
              className="footer-btn"
              onClick={() => afterLocalEdits(undefined, () => navigate('/libraries'))}
              title={t('shell.workspace.backToLibraries')}
            >
              <OutlineIcon name="home" variant="rounded" />
            </button>
            <button
              className="footer-btn"
              onClick={() => openPanelTab('uploads')}
              title={t('shell.system.uploads.title')}
            >
              {systemWorkspaceMeta.uploads.icon}
            </button>
            <button
              className="footer-btn"
              onClick={() => openPanelTab('recycle-bin')}
              title={t('shell.system.recycle-bin.title')}
            >
              {systemWorkspaceMeta['recycle-bin'].icon}
            </button>
            <button
              className="footer-btn"
              onClick={() => openPanelTab('settings')}
              title={t('shell.system.settings.title')}
            >
              {systemWorkspaceMeta.settings.icon}
            </button>
          </div>
          <div className="footer-right">
            <button
              className="footer-btn footer-avatar-btn"
              onClick={() => openPanelTab('profile')}
              title={displayName}
            >
              <Avatar
                size="extra-small"
                src={user?.avatar}
                style={{
                  backgroundColor: user ? 'var(--app-accent)' : 'var(--semi-color-fill-2)',
                }}
              >
                {displayName?.[0]?.toUpperCase() || '?'}
              </Avatar>
            </button>
          </div>
        </SidePanelFooter>
      </SidePanel>
      {sidePanelVisualWidth > 0 ? <ResizeHandle data-shell-part="resize" onMouseDown={handleResizeMouseDown} /> : null}

      <ContentArea data-shell-part="content" ref={workspace.primaryContentRef}>
        {incomingFileTab}
        {localFiles.drop}
        <ContentToolbar className="primary-content-toolbar">
          <WorkspaceToolbar shellId={shell.id}
            navigation={<>
              <button
                type="button"
                className={`toolbar-action-btn ${workspaceDisplayMode === 'search-home' ? 'is-active' : ''}`}
                onClick={() => showSearchHome()}
                title={t('shell.workspace.openAgent')}
                aria-label={t('shell.workspace.openAgent')}
              >
                <OutlineIcon name="agent" selected={workspaceDisplayMode === 'search-home'} />
              </button>
              {browserModeOpen ? (
                <button
                  type="button"
                  className="toolbar-action-btn"
                  onClick={openFileWorkspace}
                  title={t('shell.workspace.openFiles')}
                  aria-label={t('shell.workspace.openFiles')}
                >
                  <OutlineIcon name="folder" />
                </button>
              ) : workspaceDisplayMode === 'file-viewer' && (backToMarks || activeGalleryGridReturn || showBackToArchive) ? (
                <button
                  type="button"
                  className="toolbar-action-btn is-archive-return"
                  onClick={backToMarks ?? activeGalleryGridReturn?.onReturn ?? handleArchiveReturn}
                  disabled={!backToMarks && activeGalleryGridReturn?.disabled}
                  title={viewerReturnLabel}
                  aria-label={viewerReturnLabel}
                >
                  <ArchiveReturnIconSlot aria-hidden="true">
                    <IconArrowLeft />
                  </ArchiveReturnIconSlot>
                </button>
              ) : (
                <button
                  type="button"
                  className={`toolbar-action-btn ${isFileWorkspaceActive ? 'is-active' : ''}`}
                  onClick={openFileWorkspace}
                  title={t('shell.workspace.openFiles')}
                  aria-label={t('shell.workspace.openFiles')}
                >
                  <OutlineIcon name="folder" selected={isFileWorkspaceActive} />
                </button>
              )}
              <button
                type="button"
                className={`toolbar-action-btn ${workspaceDisplayMode === 'tools' ? 'is-active' : ''}`}
                onClick={openToolsWorkspace}
                title={t('shell.workspace.openTools')}
              >
                <OutlineIcon name="tools" selected={workspaceDisplayMode === 'tools'} />
              </button>
              {!browserModeOpen ? (
                <button
                  type="button"
                  className={`toolbar-action-btn ${workspaceDisplayMode === 'browser' ? 'is-active' : ''}`}
                  onClick={openEmbeddedBrowser}
                  title={t('shell.workspace.openBrowser')}
                >
                  <OutlineIcon name="browser" selected={workspaceDisplayMode === 'browser'} />
                </button>
              ) : null}
            </>}
            tabs={browserPanes.rail}
            view={<div className="workspace-view-toolbar-host" ref={setViewToolbarHost} />}
            media={mediaEntries.length > 0 ? (
              <MediaHubButton key={nativeBrowserSurface ? 'native' : 'inline'}
                entries={mediaEntries} title={t('shell.workspace.playing')} nativeSurface={nativeBrowserSurface}
                onActivate={revealMedia} />
            ) : null}
          />
        </ContentToolbar>
        {!browserModeOpen && isFileWorkspaceActive && (workspaceTabIds.length > 0 || workspace.windowIds.length > 0) &&
          <WorkspaceRail {...primaryWindowProps} />}
        {browserPanes.navigation}
        {browserPanes.credentials}
        <ContentBody>
          <div className={`workspace-pane ${isFileWorkspaceActive ? 'active' : 'inactive'}`} aria-hidden={!isFileWorkspaceActive}>
            {/* Reuse the same recent surface on the empty main window unless another window owns it. */}
            <WorkspaceWindowBody {...primaryWindowProps} empty={recentWindow === 'main'
              ? <WorkspaceSlot id={recentId} surfaces={workspace.surfaces} />
              : <WorkspacePageMenu id={recentId} libraryId={libraryId} active={isFileWorkspaceActive && !mainGroup}
                onRefresh={refreshRecent} onOpenLocal={() => void localFiles.pick('main')}>
                {renderRecentFiles('main', isFileWorkspaceActive, viewToolbarHost)}
              </WorkspacePageMenu>} />
          </div>
          <div hidden style={{ display: 'none' }} ref={workspace.surfaces.setParking} />
          <AppMain hideTabsBar presentation={{ visible: visibleContents, render: renderSurface }} />
          {browserPanes.history}
          {browserPanes.renderMain(sidePanelMotionSyncSignal, nativeViewsObscured, {
            savePreferenceKey: downloadPreferenceKey, onRefreshDirectory: refreshAgentDirectory,
            onOpenHlsDownloadWorkspace: openHlsDownloadWorkspace, onOpenMpdDownloadWorkspace: openMpdDownloadWorkspace,
            onOpenMediaProcessing: openMediaProcessingWorkspace,
          })}
            <RetainedWorkspacePane
              key={JSON.stringify([agentOwnerScope?.backendScope, agentOwnerScope?.accountScope, libraryId])}
              active={workspaceDisplayMode === 'search-home'}
            >
              <AgentWorkspace
                layoutMotionPending={sidePanelMotion.pending}
                layoutMeasurementPending={sidePanelMotion.pending || sidePanelResizing}
                layoutTargetWidth={sidePanelMotion.pending
                  && !sidePanelResizing && detailWrapperWidth > 0
                  ? sidePanelCollapsed ? detailWrapperWidth
                    : detailWrapperWidth - Math.min(sidePanelWidth, getMaxSidePanelWidth(
                    detailWrapperWidth, window.innerWidth, AGENT_WORKSPACE_MIN_WIDTH,
                  )) : undefined}
                onOpenFileLink={handleAgentOpenFileLink}
                libraryId={libraryId}
                onRefreshDirectory={refreshAgentDirectory}
                ownerScope={agentOwnerScope}
                rootNodeId={treeRootNodeId}
                firstSelectedTreeNode={firstSelectedTreeNode}
                selectedNodeIds={selectedTreeNodeIds}
                selectedTreeNode={selectedTreeNode}
              />
            </RetainedWorkspacePane>
          <ToolWorkspaceOutlet session={toolSession} visible={workspaceDisplayMode === 'tools'}
            pluginCommandRequest={pluginCommandRequest} selectedNodeIds={selectedTreeNodeIds}
            onRefreshDirectory={refreshAgentDirectory} rootNodeId={treeRootNodeId} selectedTreeNode={selectedTreeNode} />
          {(hasRecentTab || retainRecent) && renderSurface(recentId, renderRecentFiles(
            recentWindow, recentActive, toolbarForContent(recentId), retainRecent,
          ))}
          {fileLabels.accountScope && panelTabs.includes('marks') && renderSurface(marksId,
            <RetainedWorkspacePane active={visibleContents.has(marksId)}>
              <MarksPage key={fileLabels.scopeKey} active={visibleContents.has(marksId)}
                libraryId={libraryId} revision={marksRevision} onOpen={marks.open} />
            </RetainedWorkspacePane>)}
          {panelTabs.filter(tab => tab !== 'recent' && tab !== 'marks' && !isLabelTab(tab)).map(view =>
            <React.Fragment key={panelTabId(view)}>{renderSurface(panelTabId(view),
              <RetainedWorkspacePane active={visibleContents.has(panelTabId(view))}>
                <SystemWorkspace activeView={view as SystemWorkspaceView} libraryId={libraryId}
                  onClose={() => closeContents([panelTabId(view)])} onOpenLegacyRoute={openLegacySystemRoute}
                  onOpenView={next => openPanelTab(next, locateWorkspaceTab(layoutRef.current, panelTabId(view))?.windowId)} />
              </RetainedWorkspacePane>)}</React.Fragment>)}
          {openLabelKeys.length > 0 && <FileLabelDisplayPreferences libraryId={libraryId} accountScope={fileLabels.accountScope}>
            {openLabelKeys.map(key => {
              const label = labelsByKey.get(key);
              if (!label) return null;
              const id = panelTabId(key);
              const visible = visibleContents.has(id);
              const windowId = locateWorkspaceTab(workspace.layout, id)?.windowId ?? 'main';
              const toolbar = toolbarForContent(id);
              return <React.Fragment key={id}>{renderSurface(id, <RetainedWorkspacePane active={visible}>
                <FileLabelResults
                  transfers={labelSessions}
                  libraryId={libraryId}
                  accountScope={fileLabels.accountScope}
                  label={label}
                  revision={fileLabels.revision + (labelReloads.get(id) ?? 0)}
                  renderToolbar={controls => visible && toolbar && createPortal(controls, toolbar)}
                  onOpen={node => openWorkspaceNodePreview(node.id, windowId)}
                  onNavigate={() => cancelNodePreview(windowId)}
                  onReveal={node => locateNodeInDirectoryTree({ libraryId, nodeId: node.id })}
                  onRemove={nodeIds => fileLabels.removeLabel(nodeIds, label.id)}
                />
              </RetainedWorkspacePane>)}</React.Fragment>;
            })}
          </FileLabelDisplayPreferences>}
        </ContentBody>
      </ContentArea>
      {browserPanes.renderAuxiliary({
        toolOwner: hlsOwner, onRefreshDirectory: refreshAgentDirectory, rootNodeId: treeRootNodeId,
        downloadPreferenceKey, onRevealDownload: revealBrowserDownload,
      })}
      {workspace.windowIds.map(id => {
        const win = workspace.auxiliary.current.get(id)?.window;
        if (!win || win.closed) return null;
        const strip = workspace.layout.windows[id];
        const selected = strip?.tabs.find(group => group.id === strip.activeId);
        const currentId = selected && focusedContent(selected);
        const target = tabs.find(tab => tab.id === currentId)?.returnTarget;
        const returnMarks = marks.back(currentId, id);
        const goBack = currentId ? galleryReturns[currentId]?.onReturn : undefined;
        return <AuxiliaryWorkspaceWindow key={id} {...primaryWindowProps} windowId={id} target={win}
          returnToMarks={Boolean(returnMarks)} returnToGallery={Boolean(goBack)}
          onReturn={returnMarks ?? goBack ?? (target ? () => returnToArchive(target, id) : undefined)}
          registerBackdrop={registerBackdrop} onToolbar={setAuxToolbar}/>;
      })}
      {fileLabelPickerFallback}
      {destinationPicker}
      {fileLabelManagementFallback}
      {/* Electron applies app regions in document order, so this guard follows the toolbar. */}
      <TitlebarSidePanelToggleDragGuard aria-hidden="true" />
      {browserPanes.renderDownloads({
        preferenceKey: downloadPreferenceKey, onReveal: revealBrowserDownload, onImportSuccess: handleBrowserDownloadImportSuccess,
      })}
        </DetailWrapper>
      </LibraryWorkspaceControlsContext.Provider>
    </>
  );
};

const LibraryDetail: React.FC = () => {
  const { id = "" } = useParams<{ id: string }>();
  const libraryId = Number(id);
  const cacheKey = `library:${id}`;

  return (
    <FileViewerProvider key={cacheKey} cacheKey={cacheKey} libraryId={Number.isFinite(libraryId) && libraryId > 0 ? libraryId : null}>
      <MediaRegistryProvider>
        <LibraryDetailContent key={id} libraryId={libraryId} />
      </MediaRegistryProvider>
    </FileViewerProvider>
  );
};

export default LibraryDetail;

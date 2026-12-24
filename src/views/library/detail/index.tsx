import { AppearanceViewContext } from '@/features/appearance/appearance.context';
import { WallpaperContext } from '@/features/appearance/wallpaper.context';
import { workspaceShell } from '@/shells/registry';
import { WorkspaceToolbar } from '@/shells/WorkspaceToolbar';
import { useWorkspaceTransferContent } from '@/features/workspace-tabs/workspace-transfer-content';
import { FileLabelTransferSessions } from '@/features/file-labels/services/file-label-transfer';
import { useFilePreviewRetention } from '@/features/file-labels/hooks/useFilePreviewRetention';
import RecentFilesPage from '@/features/library-workspace/RecentFilesPage';
import { invalidateRecentFileMetadata } from '@/features/file-viewer/services/recent-files';
import { useI18n } from '@/shared/i18n/react';
import { getTranslator } from '@/shared/i18n';
import { getCurrentAppLanguage } from '@/features/user/preferences/app-language';
import { DirectorySectionAction } from '@/features/file-explorer/components/directory-tree/DirectorySection';
import { useWorkspaceFileTransfer } from '@/features/workspace-tabs/use-workspace-file-transfer';
import { useBrowserMemoryPolicy } from '@/features/embedded-browser/use-browser-memory-saver';
import { useWorkspaceTabWindows } from '@/features/workspace-tabs/use-workspace-tab-windows';
import { WorkspaceContent } from '@/features/workspace-tabs/WorkspaceContent';
import { WorkspaceBackdrop, type WorkspaceBackdropTarget } from '@/features/workspace-tabs/WorkspaceBackdrop';
import { WorkspacePageMenu } from '@/features/workspace-tabs/WorkspacePageMenu';
import { WorkspaceSlot } from '@/features/workspace-tabs/workspace-surfaces';
import { afterLocalEdits } from '@/features/file-viewer/services/local-text-edits';
import { WorkspaceRail, WorkspaceWindowBody, type WorkspaceWindowProps } from '@/features/workspace-tabs/WorkspaceWindowView';
import { focusedContent, activateWorkspaceTab, beginWorkspaceSplit, getWorkspaceSplitState, locateWorkspaceTab, openWorkspaceContent, reconcileWorkspaceTabs, replaceWorkspaceContent, removeWorkspaceSplit, swapWorkspaceSplit, visibleWorkspaceContentIds } from '@/features/workspace-tabs/layout';
import { controlWorkspaceTabWindow } from '@/service/workspace-tab-windows';
import AuxiliaryWorkspaceWindow from './AuxiliaryWorkspaceWindow';
import AuxiliaryBrowserWindow from './AuxiliaryBrowserWindow';
import BrowserTabRail, { type BrowserRailProps } from './BrowserTabRail';
import BrowserNavigationBar from './BrowserNavigationBar';
import { BrowserSiteInfoButton } from '@/features/embedded-browser/site-info/BrowserSiteInfoButton';
import { useBrowserAddressEditing } from './use-browser-address-editing';
import BrowserHistoryPage from '@/features/embedded-browser/history/BrowserHistoryPage';
import { useBrowserHistoryShortcut } from './use-browser-history-shortcut';
import AppMain from "@/components/business/app-main";
import OutlineIcon from '@/components/ui/outline-icon';
import { readTransferSelection } from '@/modules/transfer-center/navigation';
import { FileLabelDisplayPreferences, FileLabelResults } from '@/features/file-labels/components/FileLabelResults';
import { FileLabelSidebar } from '@/features/file-labels/components/FileLabelSidebar';
import { FileLabelSwatch } from '@/components/ui/file-label-swatch';
import { useFileLabelPicker } from '@/features/file-labels/hooks/useFileLabelPicker';
import { useFileDestinationPicker } from '@/features/file-explorer/hooks/useFileDestinationPicker';
import { useFileLabelManagementDialogs } from '@/features/file-labels/hooks/useFileLabelManagementDialogs';
import { useWorkspaceFileLabelBadges } from '@/features/file-labels/hooks/useWorkspaceFileLabelBadges';
import { getFileLabelOrderKey, type FileLabelOrderKey } from '@/features/file-labels/services/file-label-quick-actions';
import { findFileLabelPreset } from '@/shared/file-label-presets';
import type { TagItem } from '@/features/tag-management/services/tag.api';
import { useLibraryFileLabels } from './useLibraryFileLabels';
import { useLibraryTitle } from './useLibraryTitle';
import { reconcileOpenViewerNodes } from '@/features/file-viewer/services/reconcile-open-viewers';
import type { FileTabsBarExtraTab } from "@/components/business/app-main/FileTabsBar";
import {
  DirectorySidebar,
  type DirectorySidebarHandle,
  type SelectedTreeNode,
} from "@/features/file-explorer";
import React from "react";
import { createPortal } from "react-dom";
import { useParams, useNavigate, useLocation } from "react-router-dom";
import { FileViewerProvider } from "@/contexts/FileViewerContext";
import { LibraryWorkspaceControlsContext, type GalleryGridReturnAction, type WorkspaceFileLabelPicker } from "@/contexts/library-workspace-controls.context";
import { MediaRegistryProvider } from "@/contexts/MediaRegistryContext";
import { useMediaEntries } from "@/hooks/useMediaRegistry";
import type { MediaEntry } from "@/contexts/media-registry.context";
import { MediaHubButton } from "@/components/business/media-hub-popover/MediaHubButton";
import { useFileViewer } from "@/hooks/useFileViewer";
import { IconArrowLeft } from "@douyinfe/semi-icons";
import BrowserBookmarkBar from "./BrowserBookmarkBar";
import { Avatar, Toast } from '@douyinfe/semi-ui';
import { beginDocumentDragSession } from '@/components/ui/document-drag-session';
import EmbeddedBrowserPanel, { type EmbeddedBrowserHandle } from "@/features/embedded-browser/components/EmbeddedBrowserPanel";
import { subscribeBrowserHistoryShortcut, subscribeBrowserPageTabs, subscribeWebUrlRequests } from '@/features/embedded-browser/services/embedded-browser-navigation';
import { normalizeWebUrl } from '@/shared/web-url';
import BrowserCredentialBars from "@/features/embedded-browser/passwords/components/BrowserCredentialBars";
import BrowserWorkspaceDownloads from './BrowserWorkspaceDownloads';
import BrowserToolbarActions from './BrowserToolbarActions';
import BrowserCaptureAside from './BrowserCaptureAside';
import { forgetCapturePanelTab } from '@/features/embedded-browser/resources/model/capture-panel-session';
import { useToolSession } from '@/features/tool-workspace/retained-workspace-store';
import { useBrowserToolbarBookmark } from './browser-toolbar-bookmark';
import type { EmbeddedBrowserCapturedResource } from "@/features/embedded-browser/resources/types";
import type {
  HlsWorkspaceSource, MpdWorkspaceSource,
} from "@/features/tool-workspace/types";
import {
  createBrowserBookmark,
  deleteBrowserBookmark,
  fetchBrowserBookmarkTree,
  matchBrowserBookmark,
  moveBrowserBookmark,
  updateBrowserBookmark,
  type BrowserBookmarkItem,
  type BrowserBookmarkMatchResult,
} from "@/features/embedded-browser/services/browser-bookmark.api";
import {
  collectURLBookmarkItems,
  getDefaultBookmarkTitle,
  getPersistableBookmarkIconUrl,
  isURLBookmark,
} from "@/features/embedded-browser/bookmarks/tree";
import {
  cacheResolvedFaviconDataUrl,
} from "@/features/embedded-browser/services/favicon-cache";
import { useBookmarkFaviconLoader } from './use-bookmark-favicon-loader';
import { getFileLink } from '@/features/file-explorer/services/file.api';
import { resolveBrowserFileMapping } from '@/features/browser-file-mappings/services/browser-file-mapping.api';
import { useAuth } from '@/hooks/useAuth';
import { lazyWorkspaceView } from '@/features/library-workspace/lazy-workspace-view';
import RetainedWorkspacePane from '@/features/library-workspace/RetainedWorkspacePane';
import { AGENT_WORKSPACE_MIN_WIDTH } from '@/features/agent/agent-session-directory-layout';
import type { AgentFileLink } from '@/shared/agent/agent-file-link';
import { resolveAgentLibraryPath } from '@/features/agent/services/agent-library.api';
import { openLocalTabs } from '@/features/workspace-tabs/open-local-files';
import { useLocalFileCommands } from '@/features/workspace-tabs/use-local-file-commands';
import { locateNodeInDirectoryTree, type TreeLocateNodeDetail } from '@/features/file-explorer/services/tree-locate';
import { resolvePreviewFileType } from '@/utils/preview-file-type';
import { createAgentOwnerScope } from '@/shared/agent/agent-owner-scope';
import { subscribeLibraryFilesDeleted } from '@/features/file-viewer/services/file-deletion-events';
import { matchesLibraryMutationScope, subscribeLibraryNodesMutated } from '@/features/file-explorer/services/node-mutation-events';
import { API_CONFIG } from '@/config/api';
import BrowserSettingsWorkspace, { type BrowserSettingsSection } from './BrowserSettingsWorkspace';
import { ToolWorkspaceOutlet } from "@/features/tool-workspace/retained-workspaces";
import type { PluginCommandOpenRequest } from '@/features/plugin-commands/command-open-request';
import { pluginCommandApi } from '@/service/plugins/plugin-command.api';
import type { WorkspaceTabMenuAction } from '@/service/overlay/types';
import SystemWorkspace, {
  type SystemWorkspaceReturnMode,
  type SystemWorkspaceView,
} from "@/features/system-workspace";
import { systemWorkspaceMeta } from "@/features/system-workspace/registry";
import { isDisposingLibraryWorkspace } from "@/features/workspace-resource-release";
import {
  loadLibraryDetailWorkspaceState,
  saveLibraryDetailWorkspaceState,
  type BrowserTab,
  type BrowserInternalTabKind,
  isBrowserInternalTab,
  type LibraryDetailWorkspaceState,
  type SearchWorkspaceMode,
  type WorkspaceDisplayMode,
} from "@/features/library-workspace/workspace-state";
import type { FileViewerFileType } from '@/shared/file-viewer-types';
import { resolveFileTabId, type FileViewerOpenOptions } from '@/contexts/file-viewer.context';
import { resolveFileViewerReturnOptions } from '@/contexts/file-viewer-return-target';
import {
  MIN_SIDE_PANEL_WIDTH,
  SIDE_PANEL_COLLAPSE_ANIMATION_MS,
  getMaxSidePanelWidth,
  loadBrowserResourcePanelWidth,
  loadSidePanelWidth,
  saveBrowserResourcePanelWidth,
  saveSidePanelWidth,
} from './layout-constants';
import {
  ArchiveReturnIconSlot,
  BrowserWorkspace,
  BrowserWorkspaceMain,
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
import {
  createBrowserInternalTab,
  createEmptyBrowserTab,
  updateBrowserTabList,
  applyBrowserPageState,
  getBrowserContentTitle,
  placeBrowserPageTab,
} from './browser-tabs';
import {
  getBookmarkIconDisplaySignature,
  type BookmarkIconDisplayEntry,
} from './bookmark-visual-helpers';

const AgentWorkspace = lazyWorkspaceView(() => import('@/features/agent/AgentWorkspace'));

type LibraryPanelTab = SystemWorkspaceView | FileLabelOrderKey | 'recent';


function isLabelTab(tab: LibraryPanelTab | null): tab is FileLabelOrderKey {
  return typeof tab === 'number' || Boolean(findFileLabelPreset(tab));
}

function panelTabId(tab: LibraryPanelTab) {
  return isLabelTab(tab) ? `file-label:${tab}` : `system:${tab}`;
}

const LibraryDetailContent: React.FC<{ libraryId: number }> = ({ libraryId }) => {
  const { t } = useI18n();
  const recentTitle = t('recent.title');
  const { user } = useAuth();
  const libraryTitle = useLibraryTitle(libraryId);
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
  const [downloadButtonHost, setDownloadButtonHost] = React.useState<HTMLSpanElement | null>(null);
  const [downloadPickerId, setDownloadPickerId] = React.useState<string | null>(null);
  const workspaceCacheKey = React.useMemo(() => `library:${libraryId}`, [libraryId]);
  const initialWorkspaceState = React.useMemo(
    () => loadLibraryDetailWorkspaceState(workspaceCacheKey),
    [workspaceCacheKey],
  );
  const browserRef = React.useRef<EmbeddedBrowserHandle | null>(null);
  const bookmarkIconSyncKeyRef = React.useRef('');
  const [sidePanelWidth, setSidePanelWidth] = React.useState<number>(() => loadSidePanelWidth(libraryId));
  const [sidePanelCollapsed, setSidePanelCollapsed] = React.useState(false);
  const [sidePanelMotionSyncSignal, setSidePanelMotionSyncSignal] = React.useState(0);
  const [detailWrapperWidth, setDetailWrapperWidth] = React.useState(0);
  const [sidePanelResizing, setSidePanelResizing] = React.useState(false);
  const [sidePanelVisualWidth, setSidePanelVisualWidthState] = React.useState<number>(() => (
    loadSidePanelWidth(libraryId)
  ));
  const [browserResourcePanelVisible, setBrowserResourcePanelVisible] = React.useState(Boolean(initialWorkspaceState.browserResourcePanelVisible));
  const [browserResourcePanelWidth, setBrowserResourcePanelWidth] = React.useState<number>(() => (
    loadBrowserResourcePanelWidth(libraryId)
  ));
  const [browserModeOpen, setBrowserModeOpen] = React.useState(initialWorkspaceState.browserModeOpen);
  const [browserTabs, setBrowserTabs] = React.useState<BrowserTab[]>(initialWorkspaceState.browserTabs);
  const [bookmarks, setBookmarks] = React.useState<BrowserBookmarkItem[]>([]);
  const bookmarkRequestVersion = React.useRef(0);
  const [bookmarkIconDisplayUrls, setBookmarkIconDisplayUrls] = React.useState<Record<number, BookmarkIconDisplayEntry>>({});
  const [bookmarkBarVisible, setBookmarkBarVisible] = React.useState(true);
  const [pendingBrowserFileOpenByTabId, setPendingBrowserFileOpenByTabId] = React.useState<Record<string, {
    fileName: string;
    sourceUrl: string;
  }>>({});
  const [browserInput, setBrowserInput] = React.useState(initialWorkspaceState.browserInput);
  const [searchMode, setSearchMode] = React.useState<SearchWorkspaceMode>(initialWorkspaceState.searchMode);
  const [searchDraft] = React.useState(initialWorkspaceState.searchDraft);
  const [treeSelection, setTreeSelection] = React.useState<{
    firstNode: SelectedTreeNode | null;
    primaryNode: SelectedTreeNode | null;
    selectedNodeIds: number[];
  }>({ firstNode: null, primaryNode: null, selectedNodeIds: [] });
  const { firstNode: firstSelectedTreeNode, primaryNode: selectedTreeNode, selectedNodeIds: selectedTreeNodeIds } = treeSelection;
  const [pluginCommandRequest, setPluginCommandRequest] = React.useState<PluginCommandOpenRequest | null>(null);
  React.useEffect(() => subscribeLibraryFilesDeleted(event => {
    if (!matchesLibraryMutationScope(event, agentOwnerScope?.accountScope ?? null, API_CONFIG.BASE_URL, libraryId)) return;
    const clearDeleted = (node: SelectedTreeNode | null) => node && event.nodeIds.includes(node.id) ? null : node;
    setTreeSelection(previous => {
      const firstNode = clearDeleted(previous.firstNode);
      const primaryNode = clearDeleted(previous.primaryNode);
      return firstNode === previous.firstNode && primaryNode === previous.primaryNode
        ? previous : { ...previous, firstNode, primaryNode };
    });
  }), [agentOwnerScope, libraryId]);
  React.useEffect(() => subscribeLibraryNodesMutated(event => {
    if (event.fileLabelsChanged || !matchesLibraryMutationScope(event, agentOwnerScope?.accountScope ?? null, API_CONFIG.BASE_URL, libraryId)) return;
    const updateNode = (node: SelectedTreeNode | null) => node && node.id === event.nodeId ? {
      ...node,
      name: event.name ?? node.name,
      ext: event.ext ?? node.ext,
      parentId: event.parentId ?? node.parentId,
    } : node;
    setTreeSelection(previous => {
      const firstNode = updateNode(previous.firstNode);
      const primaryNode = updateNode(previous.primaryNode);
      return firstNode === previous.firstNode && primaryNode === previous.primaryNode
        ? previous : { ...previous, firstNode, primaryNode };
    });
  }), [agentOwnerScope, libraryId]);
  const [treeRootNodeId, setTreeRootNodeId] = React.useState<number | null>(null);
  const [workspaceDisplayMode, setWorkspaceDisplayMode] = React.useState<WorkspaceDisplayMode>(initialWorkspaceState.workspaceDisplayMode);
  // 文件与系统 tab 共用资源库导航入口，内容模式仍由各自的 owner 管理。
  const isFileWorkspaceActive = workspaceDisplayMode === 'file-viewer' || workspaceDisplayMode === 'system';
  const [panelTabs, setPanelTabs] = React.useState<LibraryPanelTab[]>([]);
  const [systemWorkspaceReturnMode, setSystemWorkspaceReturnMode] = React.useState<SystemWorkspaceReturnMode>('search-home');
  const workspaceTabIds = React.useMemo(() => [
    ...tabs.map(tab => tab.id),
    ...panelTabs.map(panelTabId),
  ], [panelTabs, tabs]);
  const closeContentsRef = React.useRef<(ids: string[]) => void>(() => {});
  const workspace = useWorkspaceTabWindows(workspaceTabIds, activeTabId, ids => closeContentsRef.current(ids), fileOwner.commitTabOrder);
  const browserTabIds = React.useMemo(() => browserTabs.map(tab => tab.id), [browserTabs]);
  const closeBrowserContentsRef = React.useRef<(ids: string[], closeNative?: boolean) => void>(() => {});
  const openedBrowserViews = React.useRef(new Set<string>());
  const browserWindows = useWorkspaceTabWindows(browserTabIds, initialWorkspaceState.activeBrowserTabId,
    ids => closeBrowserContentsRef.current(ids), ordered => {
      setBrowserTabs(current => {
        const sorted = new Map(current.map(tab => [tab.id, tab]));
        const moved = ordered.flatMap(id => sorted.has(id) ? [sorted.get(id)!] : []);
        const order = new Set(ordered);
        let i = 0;
        return current.map(tab => order.has(tab.id) ? moved[i++] : tab);
      });
    }, workspace.primaryContentRef);
  useBrowserMemoryPolicy(browserWindows.layout, workspaceDisplayMode === 'browser');
  const { current: browserLayoutRef, change: changeBrowserLayout } = browserWindows;
  const activeBrowserTabId = browserWindows.layout.windows.main.activeId;
  const selectBrowserContent = React.useCallback((tabId: string, windowId = 'main') => {
    changeBrowserLayout(layout => openWorkspaceContent(layout, windowId, tabId));
  }, [changeBrowserLayout]);
  const browserDataById = React.useMemo(() => new Map(browserTabs.map(tab => [tab.id, tab])), [browserTabs]);
  const browserTabsFor = (id: string) => (browserWindows.layout.windows[id]?.tabs ?? []).flatMap(
    group => browserDataById.get(group.id) ?? [],
  );
  const { current: layoutRef, change: changeLayout } = workspace;
  const routeOpen = React.useCallback((id: string, windowId = 'main', replaceId?: string | null) => {
    changeLayout(layout => replaceId ? replaceWorkspaceContent(layout, windowId, replaceId, id) : openWorkspaceContent(layout, windowId, id));
    const target = locateWorkspaceTab(layoutRef.current, id)?.windowId ?? windowId;
    if (target !== windowId) controlWorkspaceTabWindow(target, 'focus');
    return target;
  }, [changeLayout, layoutRef]);
  const mainGroup = workspace.layout.windows.main.tabs.find(group => group.id === workspace.layout.windows.main.activeId);
  const mainContentId = mainGroup ? focusedContent(mainGroup) : null;

  const hlsOwner = JSON.stringify([agentOwnerScope?.backendScope, agentOwnerScope?.accountScope, libraryId]);
  const toolSession = useToolSession(hlsOwner, libraryId);
  const [videoWideModeActive, setVideoWideModeActive] = React.useState(false);
  const latestWorkspaceStateRef = React.useRef<LibraryDetailWorkspaceState>(initialWorkspaceState);
  const latestPanelWidthRef = React.useRef<number>(sidePanelWidth);
  const sidePanelCollapsedRef = React.useRef<boolean>(sidePanelCollapsed);
  const sidePanelVisualWidthRef = React.useRef<number>(sidePanelVisualWidth);
  const maxSidePanelWidthRef = React.useRef(Number.POSITIVE_INFINITY);
  const videoWideModeRestoreRef = React.useRef<{
    sidePanelCollapsed: boolean;
    sidePanelWidth: number;
  } | null>(null);
  const detailWrapperRef = React.useRef<HTMLDivElement>(null);
  const sidePanelMotion = useSidePanelMotion(
    sidePanelRef, sidePanelCollapsed, sidePanelMotionSyncSignal,
  );
  const resizeMoveHandlerRef = React.useRef<((event: MouseEvent) => void) | null>(null);
  const resizeUpHandlerRef = React.useRef<(() => void) | null>(null);
  const sidePanelResizePreviewFrameRef = React.useRef<number | null>(null);
  const pendingSidePanelVisualWidthRef = React.useRef(sidePanelVisualWidth);
  const sidePanelDocumentDragReleaseRef = React.useRef<(() => void) | null>(null);

  const activeBrowserTab = React.useMemo(() => {
    if (!activeBrowserTabId) {
      return null;
    }
    return browserTabs.find((tab) => tab.id === activeBrowserTabId) ?? null;
  }, [activeBrowserTabId, browserTabs]);
  const { urlAtFocus, onEditingChange } = useBrowserAddressEditing(activeBrowserTab?.url ?? '', setBrowserInput);
  const bookmarkMatch = useBrowserToolbarBookmark(activeBrowserTab?.url ?? '', bookmarks);
  const lastPrimaryBrowserTab = React.useRef(activeBrowserTabId);
  React.useLayoutEffect(() => {
    if (lastPrimaryBrowserTab.current === activeBrowserTabId) return;
    lastPrimaryBrowserTab.current = activeBrowserTabId;
    setBrowserInput(activeBrowserTab?.url ?? '');
    setBookmarkBarVisible(Boolean(activeBrowserTab && !isBrowserInternalTab(activeBrowserTab) && !activeBrowserTab.url));
  }, [activeBrowserTab, activeBrowserTabId]);
  const activeBrowserTabIsInternal = isBrowserInternalTab(activeBrowserTab);
  const nativeBrowserSurface = browserModeOpen && !activeBrowserTabIsInternal;
  const [browserSettingsSections, setBrowserSettingsSections] = React.useState<Record<string, { section: BrowserSettingsSection | null; cookieUrl?: string }>>({});
  const renderBrowserSettings = (id: string) => <BrowserSettingsWorkspace section={browserSettingsSections[id]?.section ?? null} cookieUrl={browserSettingsSections[id]?.cookieUrl}
    onSectionChange={section => setBrowserSettingsSections(previous => ({ ...previous, [id]: { section } }))} />;
  const getPreferredBrowserPageTabId = React.useCallback(() => {
    const activePageTabId = (
      activeBrowserTabId
      && browserTabs.some((tab) => tab.id === activeBrowserTabId && !isBrowserInternalTab(tab))
    )
      ? activeBrowserTabId
      : null;
    if (activePageTabId) {
      return activePageTabId;
    }
    for (const { id } of browserLayoutRef.current.windows.main.tabs.slice().reverse()) {
      if (browserTabs.some(tab => tab.id === id && !isBrowserInternalTab(tab))) return id;
    }
    return null;
  }, [activeBrowserTabId, browserTabs, browserLayoutRef]);

  const faviconCacheOwnerKey = React.useMemo(() => {
    const userId = Number(user?.id);
    if (Number.isFinite(userId) && userId > 0) {
      return `user:${userId}`;
    }
    const username = String(user?.username || '').trim();
    return username ? `user:${username}` : '';
  }, [user?.id, user?.username]);

  const getResolvedBookmarkDisplayIcon = React.useCallback((item: BrowserBookmarkItem) => {
    const entry = bookmarkIconDisplayUrls[item.id];
    if (!entry || entry.signature !== getBookmarkIconDisplaySignature(item)) {
      return undefined;
    }
    return entry;
  }, [bookmarkIconDisplayUrls]);

  const invalidateBookmarkDisplayIcon = React.useCallback((bookmarkId: number) => {
    setBookmarkIconDisplayUrls((current) => {
      if (!current[bookmarkId]) {
        return current;
      }
      const next = { ...current };
      delete next[bookmarkId];
      return next;
    });
  }, []);

  const cleanupResizeListeners = React.useCallback(() => {
    if (resizeMoveHandlerRef.current) {
      document.removeEventListener("mousemove", resizeMoveHandlerRef.current);
      resizeMoveHandlerRef.current = null;
    }
    if (resizeUpHandlerRef.current) {
      document.removeEventListener("mouseup", resizeUpHandlerRef.current);
      resizeUpHandlerRef.current = null;
    }
    if (sidePanelResizePreviewFrameRef.current !== null) {
      cancelAnimationFrame(sidePanelResizePreviewFrameRef.current);
      sidePanelResizePreviewFrameRef.current = null;
    }
    sidePanelDocumentDragReleaseRef.current?.();
    sidePanelDocumentDragReleaseRef.current = null;
  }, []);

  const applySidePanelVisualWidthPreview = React.useCallback((nextWidth: number) => {
    detailWrapperRef.current?.style.setProperty('--side-panel-visual-width', `${nextWidth}px`);
  }, []);

  const flushSidePanelVisualWidthPreview = React.useCallback(() => {
    if (sidePanelResizePreviewFrameRef.current !== null) {
      cancelAnimationFrame(sidePanelResizePreviewFrameRef.current);
      sidePanelResizePreviewFrameRef.current = null;
    }
    applySidePanelVisualWidthPreview(pendingSidePanelVisualWidthRef.current);
  }, [applySidePanelVisualWidthPreview]);

  const previewSidePanelVisualWidth = React.useCallback((nextWidth: number) => {
    const normalizedWidth = Math.min(maxSidePanelWidthRef.current, Math.max(0, Math.floor(nextWidth)));
    sidePanelVisualWidthRef.current = normalizedWidth;
    pendingSidePanelVisualWidthRef.current = normalizedWidth;
    if (sidePanelResizePreviewFrameRef.current === null) {
      sidePanelResizePreviewFrameRef.current = requestAnimationFrame(() => {
        sidePanelResizePreviewFrameRef.current = null;
        applySidePanelVisualWidthPreview(pendingSidePanelVisualWidthRef.current);
      });
    }
  }, [applySidePanelVisualWidthPreview]);

  const setSidePanelVisualWidth = React.useCallback((nextWidth: number) => {
    const normalizedWidth = Math.min(maxSidePanelWidthRef.current, Math.max(0, Math.floor(nextWidth)));
    sidePanelVisualWidthRef.current = normalizedWidth;
    pendingSidePanelVisualWidthRef.current = normalizedWidth;
    // Start transitions with the React commit, after rendering the new layout.
    // Imperative writes here let that render consume the animation's first frames.
    setSidePanelVisualWidthState(normalizedWidth);
  }, []);

  React.useLayoutEffect(() => {
    const wrapper = detailWrapperRef.current;
    if (!wrapper) return;
    const updateLimit = () => {
      const width = wrapper.getBoundingClientRect().width;
      if (width <= 0) return;
      setDetailWrapperWidth(width);
      maxSidePanelWidthRef.current = getMaxSidePanelWidth(
        width,
        window.innerWidth,
        workspaceDisplayMode === 'search-home' ? AGENT_WORKSPACE_MIN_WIDTH : 0,
      );
      wrapper.style.setProperty('--side-panel-max-width', `${maxSidePanelWidthRef.current}px`);
      // Constrain the display without overwriting the saved expanded width.
      setSidePanelVisualWidth(sidePanelCollapsedRef.current ? 0 : latestPanelWidthRef.current);
    };
    updateLimit();
    const observer = new ResizeObserver(updateLimit);
    observer.observe(wrapper);
    return () => observer.disconnect();
  }, [setSidePanelVisualWidth, workspaceDisplayMode]);

  const toggleSidePanelCollapsed = React.useCallback(() => {
    cleanupResizeListeners();
    setSidePanelResizing(false);
    const nextCollapsed = !sidePanelCollapsedRef.current;
    sidePanelCollapsedRef.current = nextCollapsed;
    setSidePanelCollapsed(nextCollapsed);
    setSidePanelMotionSyncSignal(current => current + 1);
    if (nextCollapsed) {
      setSidePanelVisualWidth(0);
      return;
    }
    const restoredWidth = Math.max(MIN_SIDE_PANEL_WIDTH, latestPanelWidthRef.current || sidePanelWidth);
    setSidePanelWidth(restoredWidth);
    latestPanelWidthRef.current = restoredWidth;
    setSidePanelVisualWidth(restoredWidth);
  }, [cleanupResizeListeners, setSidePanelVisualWidth, sidePanelWidth]);

  const revealSidePanel = React.useCallback(() => {
    if (sidePanelCollapsedRef.current && !videoWideModeRestoreRef.current) {
      toggleSidePanelCollapsed();
    }
  }, [toggleSidePanelCollapsed]);

  const setVideoWideMode = React.useCallback((enabled: boolean) => {
    cleanupResizeListeners();
    setSidePanelResizing(false);

    if (enabled) {
      if (videoWideModeRestoreRef.current) {
        return;
      }
      setVideoWideModeActive(true);
      videoWideModeRestoreRef.current = {
        sidePanelCollapsed: sidePanelCollapsedRef.current,
        sidePanelWidth: latestPanelWidthRef.current || MIN_SIDE_PANEL_WIDTH,
      };
      if (!sidePanelCollapsedRef.current) {
        sidePanelCollapsedRef.current = true;
        setSidePanelCollapsed(true);
        setSidePanelMotionSyncSignal((current) => current + 1);
        setSidePanelVisualWidth(0);
      }
      return;
    }

    const restore = videoWideModeRestoreRef.current;
    if (!restore) {
      setVideoWideModeActive(false);
      return;
    }
    videoWideModeRestoreRef.current = null;
    setVideoWideModeActive(false);
    setSidePanelMotionSyncSignal((current) => current + 1);
    if (restore.sidePanelCollapsed) {
      sidePanelCollapsedRef.current = true;
      setSidePanelCollapsed(true);
      setSidePanelVisualWidth(0);
      return;
    }
    const restoredWidth = Math.max(
      MIN_SIDE_PANEL_WIDTH,
      restore.sidePanelWidth || latestPanelWidthRef.current || MIN_SIDE_PANEL_WIDTH,
    );
    sidePanelCollapsedRef.current = false;
    setSidePanelCollapsed(false);
    setSidePanelWidth(restoredWidth);
    latestPanelWidthRef.current = restoredWidth;
    setSidePanelVisualWidth(restoredWidth);
  }, [cleanupResizeListeners, setSidePanelVisualWidth]);

  const openWebUrl = React.useCallback((input: string, windowId = 'main') => {
    const url = normalizeWebUrl(input);
    if (!url) return;
    const next = createEmptyBrowserTab();
    setBrowserTabs((prev) => [...prev, { ...next.tab, title: url, url }]);
    selectBrowserContent(next.id, windowId);
    if (windowId !== 'main') return;
    setBrowserModeOpen(true);
    setBookmarkBarVisible(false);
    setWorkspaceDisplayMode('browser');
    setBrowserInput(url);
    setSearchMode('web');
  }, [selectBrowserContent]);

  React.useEffect(() => subscribeWebUrlRequests(openWebUrl), [openWebUrl]);

  const [galleryReturns, setGalleryReturns] = React.useState<Record<string, GalleryGridReturnAction>>({});
  const registerGalleryGridReturn = React.useCallback((action: GalleryGridReturnAction) => {
    setGalleryReturns(current => ({ ...current, [action.tabId]: action }));
    return () => setGalleryReturns(current => {
      if (current[action.tabId] !== action) return current;
      const next = { ...current };
      delete next[action.tabId];
      return next;
    });
  }, []);

  React.useEffect(() => {
    sidePanelCollapsedRef.current = sidePanelCollapsed;
  }, [sidePanelCollapsed]);

  React.useEffect(() => {
    const restored = loadSidePanelWidth(libraryId);
    latestPanelWidthRef.current = restored;
    setSidePanelWidth(restored);
    if (!sidePanelCollapsedRef.current) {
      setSidePanelVisualWidth(restored);
    }
  }, [libraryId, setSidePanelVisualWidth]);

  React.useEffect(() => {
    const restoredWidth = loadBrowserResourcePanelWidth(libraryId);
    setBrowserResourcePanelWidth(restoredWidth);
  }, [libraryId]);

  React.useEffect(() => {
    return () => {
      cleanupResizeListeners();
    };
  }, [cleanupResizeListeners]);

  React.useEffect(() => {
    const validBookmarkIds = new Set(collectURLBookmarkItems(bookmarks).map((item) => item.id));
    setBookmarkIconDisplayUrls((current) => {
      let changed = false;
      const nextEntries: Record<number, BookmarkIconDisplayEntry> = {};
      Object.entries(current).forEach(([rawId, entry]) => {
        const bookmarkId = Number(rawId);
        if (validBookmarkIds.has(bookmarkId)) {
          nextEntries[bookmarkId] = entry;
          return;
        }
        changed = true;
      });
      return changed ? nextEntries : current;
    });
  }, [bookmarks]);

  const handleResizeMouseDown = React.useCallback((e: React.MouseEvent) => {
    e.preventDefault();
    cleanupResizeListeners();
    setSidePanelResizing(true);
    setSidePanelCollapsed(false);
    sidePanelCollapsedRef.current = false;
    const startX = e.clientX;
    const startWidth = sidePanelRef.current?.getBoundingClientRect().width || sidePanelWidth;
    pendingSidePanelVisualWidthRef.current = startWidth;

    const onMouseMove = (ev: MouseEvent) => {
      if (!sidePanelRef.current) return;
      const maxWidth = maxSidePanelWidthRef.current;
      const newWidth = Math.min(Math.max(startWidth + ev.clientX - startX, MIN_SIDE_PANEL_WIDTH), maxWidth);
      previewSidePanelVisualWidth(newWidth);
      if (newWidth > 0) latestPanelWidthRef.current = newWidth;
    };

    const onMouseUp = () => {
      const finalWidth = Math.min(maxSidePanelWidthRef.current, Math.floor(latestPanelWidthRef.current));
      pendingSidePanelVisualWidthRef.current = finalWidth;
      flushSidePanelVisualWidthPreview();
      setSidePanelVisualWidth(finalWidth);
      if (finalWidth > 0) {
        setSidePanelWidth(finalWidth);
        saveSidePanelWidth(libraryId, finalWidth);
      }
      setSidePanelResizing(false);
      cleanupResizeListeners();
    };

    resizeMoveHandlerRef.current = onMouseMove;
    resizeUpHandlerRef.current = onMouseUp;
    sidePanelDocumentDragReleaseRef.current = beginDocumentDragSession('col-resize');
    document.addEventListener("mousemove", onMouseMove);
    document.addEventListener("mouseup", onMouseUp);
  }, [
    cleanupResizeListeners,
    flushSidePanelVisualWidthPreview,
    libraryId,
    previewSidePanelVisualWidth,
    setSidePanelVisualWidth,
    sidePanelWidth,
  ]);

  const handleFileOpen = async (
    fileUrl: string,
    fileName: string,
    fileType: FileViewerFileType,
    nodeId: number,
    options?: FileViewerOpenOptions,
    origin = 'main',
  ) => {
    const windowId = routeOpen(resolveFileTabId(fileUrl, nodeId), origin);
    if (windowId === 'main') {
      setBrowserModeOpen(false);
      setWorkspaceDisplayMode('file-viewer');
    }
    setFileUrl(fileUrl, fileName, fileType, nodeId, options);
  };

  const activeTab = React.useMemo(() => {
    return tabs.find(tab => tab.id === mainContentId) ?? null;
  }, [mainContentId, tabs]);

  const archiveReturnTarget = activeTab?.returnTarget ?? null;
  const activeGalleryGridReturn = mainContentId ? galleryReturns[mainContentId] : null;
  const showBackToArchive = (
    (activeTab?.fileType === 'asmr' && archiveReturnTarget?.fileType === 'asmr_archive')
    || (activeTab?.fileType === 'comic' && archiveReturnTarget?.fileType === 'comic_archive')
    || (activeTab?.fileType === 'comic_archive' && archiveReturnTarget?.fileType === 'comic_archive')
    || (activeTab?.fileType === 'video' && archiveReturnTarget?.fileType === 'video_archive')
    || (activeTab?.fileType === 'video_archive' && archiveReturnTarget?.fileType === 'video_archive')
    || ((activeTab?.fileType === 'gallery' || activeTab?.fileType === 'gallery_archive')
      && archiveReturnTarget?.fileType === 'gallery_archive')
  );
  const viewerReturnLabel = activeGalleryGridReturn ? t('shell.workspace.returnGallery') : t('shell.workspace.returnParent');

  const handleArchiveReturn = React.useCallback(() => {
    if (!archiveReturnTarget) {
      return;
    }
    const options = resolveFileViewerReturnOptions(archiveReturnTarget, tabs);
    routeOpen(resolveFileTabId(archiveReturnTarget.fileUrl, archiveReturnTarget.nodeId), 'main');
    setFileUrl(
      archiveReturnTarget.fileUrl,
      archiveReturnTarget.fileName,
      archiveReturnTarget.fileType,
      archiveReturnTarget.nodeId,
      options,
    );
  }, [archiveReturnTarget, routeOpen, setFileUrl, tabs]);

  const showSearchHome = React.useCallback((nextMode?: SearchWorkspaceMode) => {
    setBrowserModeOpen(false);
    if (nextMode) {
      setSearchMode(nextMode);
    }
    setWorkspaceDisplayMode('search-home');
  }, []);

  const normalizeBrowserUrl = React.useCallback((input: string) => {
    const trimmed = String(input || '').trim();
    if (!trimmed) {
      return '';
    }
    if (!/\s/.test(trimmed) && /^[a-zA-Z][a-zA-Z\d+\-.]*:/.test(trimmed)) {
      return trimmed;
    }
    if (!/\s/.test(trimmed) && /^(localhost|(\d{1,3}\.){3}\d{1,3})(:\d+)?([/?#].*)?$/i.test(trimmed)) {
      return `http://${trimmed}`;
    }
    if (!/\s/.test(trimmed) && /^[^\s]+\.[^\s]+/.test(trimmed)) {
      return `https://${trimmed}`;
    }
    return `https://www.google.com/search?q=${encodeURIComponent(trimmed)}`;
  }, []);

  const reloadBookmarks = React.useCallback(async () => {
    const version = ++bookmarkRequestVersion.current;
    try {
      const tree = await fetchBrowserBookmarkTree();
      if (version === bookmarkRequestVersion.current) setBookmarks(tree);
    } catch (error: any) {
      if (version === bookmarkRequestVersion.current) Toast.error(error?.message || '书签加载失败');
    }
  }, []);

  const observeIcon = useBookmarkFaviconLoader(faviconCacheOwnerKey, bookmarks, setBookmarks, setBookmarkIconDisplayUrls);
  const sharedBookmarkBar = {
    bookmarks, observeIcon, getDisplayIcon: getResolvedBookmarkDisplayIcon, faviconCacheOwnerKey, reloadBookmarks,
    invalidateDisplayIcon: invalidateBookmarkDisplayIcon,
  };

  const changeBrowserBookmark = React.useCallback(async (tab: BrowserTab, match: BrowserBookmarkMatchResult) => {
    const current = await matchBrowserBookmark(tab.url);
    if (current.matched !== match.matched || current.bookmark?.id !== match.bookmark?.id) {
      // Reflect edits from another window before changing the bookmark the user saw.
      await reloadBookmarks();
      return null;
    }
    if (current.bookmark && current.matched) {
      await deleteBrowserBookmark(current.bookmark.id);
      await reloadBookmarks();
      return null;
    }
    const created = await createBrowserBookmark({
      kind: 'url', url: tab.url, title: getDefaultBookmarkTitle(tab.url, getBrowserContentTitle(tab)),
      iconUrl: getPersistableBookmarkIconUrl(tab.iconSourceUrl) || null,
    });
    if (tab.iconUrl) {
      const dataUrl = tab.iconUrl;
      setBookmarkIconDisplayUrls(current => ({
        ...current, [created.id]: { dataUrl, signature: getBookmarkIconDisplaySignature(created) },
      }));
    }
    await reloadBookmarks();
    return created;
  }, [reloadBookmarks]);

  const moveSavedBookmark = React.useCallback(async (id: number, parentId: number | null) => {
    await moveBrowserBookmark(id, { parentId });
    await reloadBookmarks();
  }, [reloadBookmarks]);

  const toggleBrowserResourcePanel = React.useCallback(() => {
    setBrowserResourcePanelVisible(current => !current);
  }, []);

  const openBookmarkURL = React.useCallback((item: BrowserBookmarkItem) => {
    if (!isURLBookmark(item)) {
      return;
    }
    const rawTargetUrl = item.url || '';
    const nextUrl = normalizeBrowserUrl(rawTargetUrl);
    if (!nextUrl) {
      Toast.warning('当前书签缺少有效网址');
      return;
    }
    const existingTabId = getPreferredBrowserPageTabId();
    let targetTabId = existingTabId;
    if (!targetTabId) {
      const next = createEmptyBrowserTab();
      targetTabId = next.id;
      setBrowserTabs((prev) => [
        ...prev,
        {
          ...next.tab,
          title: item.title || nextUrl,
          titleSource: item.title ? 'bookmark' : 'url',
          url: nextUrl,
        },
      ]);
    } else {
      setBrowserTabs((prev) => updateBrowserTabList(prev, targetTabId!, (tab) => ({
        ...tab,
        title: item.title || nextUrl,
        titleSource: item.title ? 'bookmark' : 'url',
        url: nextUrl,
      })));
    }
    selectBrowserContent(targetTabId);
    setBrowserInput(nextUrl);
    setBrowserModeOpen(true);
    setBookmarkBarVisible(false);
    setWorkspaceDisplayMode('browser');
    setSearchMode('web');
    // A newly created page opens from its URL on mount. An existing page needs
    // an explicit navigation, even when it was previously in the background.
    if (existingTabId) window.requestAnimationFrame(() => {
      if (browserLayoutRef.current.windows.main.activeId === existingTabId) {
        browserRef.current?.navigate(existingTabId, nextUrl);
      }
    });
  }, [browserLayoutRef, getPreferredBrowserPageTabId, normalizeBrowserUrl, selectBrowserContent]);


  const applyBrowserTabUpdate = React.useCallback((tabId: string, updater: (tab: BrowserTab) => BrowserTab) => {
    setBrowserTabs((prev) => updateBrowserTabList(prev, tabId, updater));
  }, []);

  React.useEffect(() => window.electronEmbeddedBrowser.onStateChange((payload) => {
    if (!payload.tabId) return;
    if (payload.details === 'page-favicon-updated' && payload.iconUrl) {
      cacheResolvedFaviconDataUrl({
        ownerKey: faviconCacheOwnerKey,
        dataUrl: payload.iconUrl,
        iconUrl: payload.iconSourceUrl,
        pageUrl: payload.url,
      });
    }
    applyBrowserTabUpdate(payload.tabId, (tab) => applyBrowserPageState(tab, payload));
    if (urlAtFocus.current === null && payload.tabId === activeBrowserTabId && payload.state === 'ready' && payload.url) {
      setBrowserInput(payload.url);
    }
  }), [activeBrowserTabId, applyBrowserTabUpdate, faviconCacheOwnerKey, urlAtFocus]);

  const createAndActivateBrowserTab = React.useCallback((windowId = 'main', showWorkspace = true) => {
    const next = createEmptyBrowserTab();
    setBrowserTabs(prev => [...prev, next.tab]);
    selectBrowserContent(next.id, windowId);
    if (windowId === 'main' && showWorkspace) {
      setBrowserModeOpen(true);
      setBookmarkBarVisible(true);
      setWorkspaceDisplayMode('browser');
      setBrowserInput('');
      setSearchMode('web');
    }
    return next.id;
  }, [selectBrowserContent]);

  const openEmbeddedBrowser = React.useCallback(() => {
    if (!activeBrowserTab) {
      createAndActivateBrowserTab();
      return;
    }
    setBrowserModeOpen(true);
    setBookmarkBarVisible(!isBrowserInternalTab(activeBrowserTab) && !activeBrowserTab.url);
    setWorkspaceDisplayMode('browser');
    setBrowserInput(activeBrowserTab.url);
  }, [activeBrowserTab, createAndActivateBrowserTab]);

  const revealBrowserMedia = React.useCallback((tabId: string) => {
    const tab = browserDataById.get(tabId);
    if (!tab || isBrowserInternalTab(tab)) return;
    const windowId = locateWorkspaceTab(browserLayoutRef.current, tabId)?.windowId ?? 'main';
    selectBrowserContent(tabId, windowId);
    if (windowId !== 'main') {
      controlWorkspaceTabWindow(windowId, 'focus');
      return;
    }
    setBrowserModeOpen(true);
    setWorkspaceDisplayMode('browser');
    setBookmarkBarVisible(false);
    setBrowserInput(tab.url);
    setSearchMode('web');
  }, [browserDataById, browserLayoutRef, selectBrowserContent]);

  const openFileWorkspace = React.useCallback(() => {
    setBrowserModeOpen(false);
    setWorkspaceDisplayMode('file-viewer');
  }, []);

  const revealMedia = React.useCallback((entry: MediaEntry) => {
    if (entry.libraryId != null && entry.libraryId !== libraryId) {
      afterLocalEdits(undefined, () => navigate(`/libraries/${entry.libraryId}`, { state: { mediaEntryId: entry.entryId, mediaTabId: entry.tabId } }));
    } else if (entry.source === 'browser') {
      revealBrowserMedia(entry.tabId);
    } else {
      const windowId = routeOpen(entry.tabId);
      activateTab(entry.tabId);
      if (windowId === 'main') openFileWorkspace();
    }
  }, [activateTab, libraryId, navigate, openFileWorkspace, revealBrowserMedia, routeOpen]);

  React.useEffect(() => {
    const state = location.state;
    if (!state?.mediaEntryId) return;
    const entry = mediaEntries.find(item => item.entryId === state.mediaEntryId
      && item.tabId === state.mediaTabId && item.libraryId === libraryId);
    if (entry) {
      const loaded = entry.source === 'browser' ? browserDataById.has(entry.tabId) : tabs.some(tab => tab.id === entry.tabId);
      if (!loaded) return;
      revealMedia(entry);
    }
    navigate(location.pathname + location.search, { replace: true, state: null });
  }, [browserDataById, libraryId, location, mediaEntries, navigate, revealMedia, tabs]);

  const openToolsWorkspace = React.useCallback(() => {
    setBrowserModeOpen(false);
    setWorkspaceDisplayMode('tools');
  }, []);

  const openPanelTab = React.useCallback((view: LibraryPanelTab, windowId = 'main') => {
    const targetWindow = routeOpen(panelTabId(view), windowId);
    setPanelTabs(current => current.includes(view) ? current : [...current, view]);
    if (targetWindow !== 'main') return;
    setSystemWorkspaceReturnMode((currentReturnMode) => {
      if (workspaceDisplayMode === 'system') {
        return currentReturnMode;
      }
      return workspaceDisplayMode;
    });
    setBrowserModeOpen(false);
    setWorkspaceDisplayMode('system');
  }, [routeOpen, workspaceDisplayMode]);

  React.useEffect(() => {
    if (readTransferSelection(new URLSearchParams(location.search))) openPanelTab('uploads');
  }, [location.search, openPanelTab]);

  const openLabelKeys = React.useMemo(() => panelTabs.filter(isLabelTab), [panelTabs]);
  const fileLabels = useLibraryFileLabels(libraryId, openLabelKeys);
  const previewTabs = React.useRef(tabs);
  previewTabs.current = tabs;
  const refreshOpenPreviews = React.useCallback(async (isCurrent: () => boolean) => {
    if (!fileLabels.accountScope || !isCurrent()) return false;
    invalidateRecentFileMetadata(fileLabels.scopeKey);
    return reconcileOpenViewerNodes({ accountScope: fileLabels.accountScope, backendScope, libraryId },
      () => previewTabs.current, () => isCurrent() && API_CONFIG.BASE_URL === backendScope);
  }, [backendScope, fileLabels.accountScope, fileLabels.scopeKey, libraryId]);
  const auxiliaryFileWindows = React.useMemo(() => workspace.windowIds.flatMap(id => {
    const host = workspace.auxiliary.current.get(id)?.window;
    return host && !host.closed ? [host] : [];
  }), [workspace.auxiliary, workspace.windowIds]);
  const { destinationPicker, pickFileDestination } = useFileDestinationPicker(
    libraryId, fileLabels.accountScope ? fileLabels.scopeKey : null, libraryTitle,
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
  const pendingNodePreviews = React.useRef(new Map<string, symbol>());
  const localFiles = useLocalFileCommands({
    workspace,
    receiving: !browserModeOpen && isFileWorkspaceActive,
    menuEnabled: !browserModeOpen,
    blocked: nativeViewsObscured,
    onOpen(files, windowId, target) {
      const result = openLocalTabs(fileOwner, files, t('shell.workspace.local'), layoutRef.current, windowId, target);
      if (!result) return;
      pendingNodePreviews.current.delete(result.windowId);
      changeLayout(() => result.layout);
      if (result.windowId === 'main') openFileWorkspace();
      if (windowId !== result.windowId) controlWorkspaceTabWindow(result.windowId, 'focus');
    },
  });
  React.useLayoutEffect(() => {
    const requests = pendingNodePreviews.current;
    return () => requests.clear();
  }, [fileLabels.scopeKey]);
  React.useLayoutEffect(() => {
    const requests = pendingNodePreviews.current;
    return () => { requests.delete('main'); };
  }, [isFileWorkspaceActive, mainContentId]);

  const openWorkspaceNodePreview = (nodeId: number, windowId: string, source?: 'recent') => {
    const request = Symbol();
    const requests = pendingNodePreviews.current;
    const origin = layoutRef.current.windows[windowId]?.activeId;
    requests.set(windowId, request);
    const isCurrent = () => requests.get(windowId) === request && layoutRef.current.windows[windowId]?.activeId === origin;
    void directorySidebarRef.current?.openNodePreviewById(nodeId, isCurrent, (url, name, type, id, options) =>
      handleFileOpen(url, name, type, id, options, windowId), source).catch(error => {
      if (isCurrent()) Toast.error(error instanceof Error ? error.message : t('shell.workspace.openRecentFailed'));
    }).finally(() => { if (requests.get(windowId) === request) requests.delete(windowId); });
  };
  const openFileLabelResults = (tag: TagItem) => {
    if (tag.libraryId !== libraryId) return;
    fileLabels.rememberLabel(tag);
    openPanelTab(getFileLabelOrderKey(tag));
  };
  const openRecentFiles = () => {
    if (!mainGroup && !panelTabs.includes('recent')) openFileWorkspace();
    else openPanelTab('recent');
  };
  const { openFileLabelPicker, toggleQuickFileLabel, fileLabelPickerFallback } = useFileLabelPicker({
    libraryId,
    scopeKey: fileLabels.scopeKey,
    onChanged: fileLabels.onChanged,
    onCreated: fileLabels.onCreated,
    onSelect: openFileLabelResults,
  });
  const createFileLabel = React.useCallback(() => openFileLabelPicker({ nodeIds: [], startCreating: true }), [openFileLabelPicker]);
  const viewerFileLabelScope = React.useRef<string | null>(null);
  React.useLayoutEffect(() => {
    viewerFileLabelScope.current = fileLabels.accountScope && (isFileWorkspaceActive || workspace.windowIds.length > 0)
      ? fileLabels.scopeKey : null;
    return () => { viewerFileLabelScope.current = null; };
  }, [fileLabels.accountScope, fileLabels.scopeKey, isFileWorkspaceActive, workspace.windowIds.length]);
  const viewerFileLabelPicker = React.useMemo<WorkspaceFileLabelPicker | undefined>(() => {
    if (!fileLabelBadges) return undefined;
    const { store } = fileLabelBadges;
    const isActive = () => viewerFileLabelScope.current === fileLabels.scopeKey;
    return {
      libraryId,
      quickLabels: fileLabels.quickLabels,
      isQuickLabelChecked(nodeId, label) {
        return isActive() && Boolean(store.badgesByNode.get(nodeId)?.some(tag => label.presetKey
          ? tag.presetKey === label.presetKey : tag.id === label.id));
      },
      async toggleQuickLabel(nodeId, label) {
        if (!isActive()) return;
        await toggleQuickFileLabel({ nodeIds: [nodeId], label });
        if (isActive()) store.ensure([nodeId]);
      },
      prefetch(nodeId) {
        if (isActive()) store.ensure([nodeId]);
      },
      open(target, targetName) {
        if (!isActive()) return;
        return openFileLabelPicker({ nodeIds: typeof target === 'number' ? [target] : target, targetName });
      },
    };
  }, [fileLabelBadges, fileLabels.quickLabels, fileLabels.scopeKey, libraryId, openFileLabelPicker, toggleQuickFileLabel]);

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

  const activateWorkspaceFileTab = React.useCallback((tabId: string) => {
    activateTab(tabId);
    setBrowserModeOpen(false);
    setWorkspaceDisplayMode('file-viewer');
  }, [activateTab]);

  const restoreAfterSystemWorkspaceClose = React.useCallback(() => {
    if (systemWorkspaceReturnMode === 'browser' && browserTabs.length > 0) {
      openEmbeddedBrowser();
      return;
    }
    if (systemWorkspaceReturnMode === 'tools') {
      setBrowserModeOpen(false);
      setWorkspaceDisplayMode('tools');
      return;
    }
    if (systemWorkspaceReturnMode === 'search-home') showSearchHome();
    else openFileWorkspace();
  }, [
    browserTabs.length,
    openEmbeddedBrowser,
    openFileWorkspace,
    showSearchHome,
    systemWorkspaceReturnMode,
  ]);

  const activeWorkspaceTabId = isFileWorkspaceActive ? mainContentId : null;
  const recentWorkspaceTabs = React.useRef<{ scopeKey: string; ids: string[] }>();
  React.useLayoutEffect(() => {
    const previous = recentWorkspaceTabs.current;
    const open = new Set(workspaceTabIds);
    const ids = previous?.scopeKey === fileLabels.scopeKey
      ? previous.ids.filter(id => id !== activeWorkspaceTabId && open.has(id))
      : [];
    if (activeWorkspaceTabId && open.has(activeWorkspaceTabId)) ids.unshift(activeWorkspaceTabId);
    recentWorkspaceTabs.current = { scopeKey: fileLabels.scopeKey, ids };
  }, [activeWorkspaceTabId, fileLabels.scopeKey, workspaceTabIds]);

  const closePanelTabs = React.useCallback((targets: readonly LibraryPanelTab[], closing = new Set(targets.map(panelTabId))) => {
    const remaining = panelTabs.filter(tab => !targets.includes(tab));
    if (remaining.length === panelTabs.length) return;
    setPanelTabs(current => current.filter(tab => !targets.includes(tab)));
    if (workspaceDisplayMode !== 'system' || !mainContentId || !closing.has(mainContentId)) return;
    const mainIds = new Set(layoutRef.current.windows.main.tabs.flatMap(group => group.right ? [group.left, group.right] : [group.left]));
    const recent = recentWorkspaceTabs.current;
    const history = recent?.scopeKey === fileLabels.scopeKey ? recent.ids : [];
    const remainingPanels = remaining.map(panelTabId).filter(id => mainIds.has(id));
    const openFiles = new Set(tabs.map(tab => tab.id).filter(id => mainIds.has(id) && !closing.has(id)));
    const sibling = mainGroup?.right && (mainGroup.left === mainContentId ? mainGroup.right : mainGroup.left);
    const previous = sibling && !closing.has(sibling) ? sibling : history.find(id => remainingPanels.includes(id) || openFiles.has(id));
    if (previous && openFiles.has(previous) && (previous === sibling || remainingPanels.length > 0 || systemWorkspaceReturnMode === 'file-viewer')) {
      activateWorkspaceFileTab(previous);
    } else if (remainingPanels.length === 0) {
      restoreAfterSystemWorkspaceClose();
    }
  }, [mainContentId, mainGroup, layoutRef, activateWorkspaceFileTab, fileLabels.scopeKey, panelTabs, restoreAfterSystemWorkspaceClose, systemWorkspaceReturnMode, tabs, workspaceDisplayMode]);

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
      if (label) setWorkspaceDisplayMode('system');
    },
  });
  const incomingFileTab = useWorkspaceFileTransfer({
    workspace, account: fileLabels.accountScope, libraryId, backend: API_CONFIG.BASE_URL,
    receiving: !browserModeOpen && (isFileWorkspaceActive || workspaceTabIds.length === 0), ...transfer,
  });

  // Catalog changes may settle after the user has switched tabs or left the library.
  const livePanelCloser = React.useRef<{ scope: string; close: typeof closePanelTabs }>();
  React.useLayoutEffect(() => {
    livePanelCloser.current = { scope: fileLabels.scopeKey, close: closePanelTabs };
    return () => { livePanelCloser.current = undefined; };
  }, [fileLabels.scopeKey, closePanelTabs]);
  const { scopeKey: labelScopeKey, refreshFromServer } = fileLabels;
  const closeDeletedLabels = React.useCallback((ids: readonly number[]) => {
    const live = livePanelCloser.current;
    if (live?.scope === labelScopeKey) live.close(ids);
  }, [labelScopeKey]);
  const refreshFileLabels = React.useCallback(async () => {
    const removed = await refreshFromServer();
    if (removed?.length) closeDeletedLabels(removed);
  }, [closeDeletedLabels, refreshFromServer]);
  const { renameLabel, showLabelProperties, confirmDeleteLabel, fileLabelManagementFallback } = useFileLabelManagementDialogs({
    scopeKey: fileLabels.scopeKey,
    libraryTitle,
    onRename: fileLabels.renameLabel,
    onDelete: async tag => {
      if (await fileLabels.deleteLabel(tag)) closeDeletedLabels([tag.id]);
    },
  });

  const systemWorkspaceTabItems = React.useMemo<FileTabsBarExtraTab[]>(() => (
    panelTabs.flatMap(tab => {
      const label = isLabelTab(tab) ? labelsByKey.get(tab) : undefined;
      const systemView = tab === 'recent' || isLabelTab(tab) ? undefined : systemWorkspaceMeta[tab];
      const title = tab === 'recent' ? recentTitle : label?.name ?? (systemView && t(systemView.titleKey));
      if (!title) return [];
      return [{
        id: panelTabId(tab),
        title,
        icon: tab === 'recent' ? <OutlineIcon name="recent-files" variant="rounded" inheritColor />
          : label ? <FileLabelSwatch color={label.color} presetKey={label.presetKey} /> : systemView?.icon,
        compactIcon: Boolean(label),
        active: workspaceDisplayMode === 'system' && mainContentId === panelTabId(tab),
        onActivate: () => openPanelTab(tab),
        onClose: () => closePanelTabs([tab]),
      }];
    })
  ), [mainContentId, closePanelTabs, labelsByKey, openPanelTab, panelTabs, recentTitle, t, workspaceDisplayMode]);

  const closeContents = (ids: string[]) => afterLocalEdits(ids, () => {
    const closing = new Set(ids);
    tabs.filter(tab => closing.has(tab.id)).forEach(tab => closeTab(tab.id));
    const panels = panelTabs.filter(tab => closing.has(panelTabId(tab)));
    if (panels.length) closePanelTabs(panels, closing);
    const recent = recentWorkspaceTabs.current;
    if (closing.has(mainContentId ?? '') && recent?.scopeKey === fileLabels.scopeKey) {
      const surviving = recent.ids.find(id => !closing.has(id) && locateWorkspaceTab(layoutRef.current, id)?.windowId === 'main');
      if (surviving && !mainGroup?.split) {
        const located = locateWorkspaceTab(layoutRef.current, surviving);
        if (located) changeLayout(layout => activateWorkspaceTab(layout, 'main', located.tab.id));
      }
    }
  });
  closeContentsRef.current = closeContents;

  const onSelectContent = (id: string, windowId: string) => {
    const panel = panelTabs.find(tab => panelTabId(tab) === id);
    if (panel === undefined) {
      if (windowId === 'main') activateWorkspaceFileTab(id);
      else activateTab(id);
    } else if (windowId === 'main') {
      setBrowserModeOpen(false);
      setWorkspaceDisplayMode('system');
    }
  };
  const recentId = panelTabId('recent');
  const [labelReloads, setLabelReloads] = React.useState<ReadonlyMap<string, number>>(() => new Map());
  const refreshRecent = () => invalidateRecentFileMetadata(fileLabels.scopeKey);
  const pageRefreshes = new Map<string, () => void>([[recentId, refreshRecent]]);
  for (const tab of tabs) pageRefreshes.set(tab.id, () => reloadActiveTab(tab.id));
  const labelIds = openLabelKeys.map(panelTabId);
  for (const id of labelIds) {
    // Only invalidate this result set. Closed labels need no retained revision.
    pageRefreshes.set(id, () => setLabelReloads(previous => {
      const next = new Map(labelIds.map(key => [key, previous.get(key) ?? 0]));
      next.set(id, (previous.get(id) ?? 0) + 1);
      return next;
    }));
  }
  const liveTabMenu = React.useRef({ open: true, onSelectContent });
  liveTabMenu.current = { open: true, onSelectContent };
  React.useLayoutEffect(() => {
    liveTabMenu.current.open = true;
    return () => { liveTabMenu.current.open = false; };
  }, []);
  const openWorkspaceTabContextMenu: WorkspaceWindowProps['onContextMenu'] = (event, item, windowId) => {
    const original = layoutRef.current.windows[windowId];
    const group = original?.tabs.find(tab => tab.id === item?.id);
    if (!original?.tabs.length) return;
    const targetId = group && focusedContent(group);
    const file = tabs.find(tab => tab.id === targetId);
    const refresh = targetId ? pageRefreshes.get(targetId) : undefined;
    const isCurrent = () => {
      if (!liveTabMenu.current.open) return false;
      const current = layoutRef.current.windows[windowId];
      if (!group) return Boolean(current?.tabs.length);
      const match = current?.tabs.find(tab => tab.id === group.id);
      return !!match && match.left === group.left && match.right === group.right && match.split === group.split
        && focusedContent(match) === targetId;
    };
    const act = (action: WorkspaceTabMenuAction) => {
      if (!isCurrent()) return;
      if (action === 'open-local-files') {
        void localFiles.pick(windowId);
        return;
      }
      if (action === 'refresh-tab') {
        refresh?.();
        return;
      }
      if (group && (action === 'split-tab' || action === 'unsplit-tab' || action === 'swap-split')) {
        const update = action === 'split-tab' ? beginWorkspaceSplit : action === 'swap-split' ? swapWorkspaceSplit : removeWorkspaceSplit;
        changeLayout(layout => update(layout, windowId, group.id));
        const win = layoutRef.current.windows[windowId];
        const active = win.tabs.find(tab => tab.id === win.activeId);
        if (active) liveTabMenu.current.onSelectContent(focusedContent(active), windowId);
        return;
      }
      const selected = layoutRef.current.windows[windowId].tabs.filter(tab =>
        action === 'close-all-tabs' || (action === 'close-other-tabs' ? tab.id !== group?.id : tab.id === group?.id));
      closeContentsRef.current(selected.flatMap(tab => tab.right ? [tab.left, tab.right] : [tab.left]));
    };
    void directorySidebarRef.current?.openTabContextMenu({
      x: event.clientX, y: event.clientY, workspaceWindowId: windowId === 'main' ? undefined : windowId,
      tab: group?.split ? null : file ?? null,
      tabMenu: { hasTarget: !!group, canRefresh: !!refresh, hasOtherTabs: original.tabs.length > 1, splitState: group && getWorkspaceSplitState(group) },
      isCurrent, onTabAction: act,
    });
  };

  const openLegacySystemRoute = React.useCallback((route: string) => {
    afterLocalEdits(undefined, () => navigate(route));
  }, [navigate]);

  const openMediaProcessingWorkspace = React.useCallback((resources: EmbeddedBrowserCapturedResource[]) => {
    if (!resources.length) {
      return;
    }
    toolSession.send({ kind: 'resources', resources });
    setBrowserModeOpen(false);
    setWorkspaceDisplayMode('tools');
  }, [toolSession]);

  const openLibraryMediaProcessingWorkspace = React.useCallback((node: SelectedTreeNode) => {
    if (node.libraryId !== toolSession.libraryId) return;
    toolSession.send({ kind: 'library-file', node });
    setBrowserModeOpen(false);
    setWorkspaceDisplayMode('tools');
  }, [toolSession]);

  const openPluginCommandWorkspace = React.useCallback((request: PluginCommandOpenRequest) => {
    setPluginCommandRequest(request);
    setBrowserModeOpen(false);
    setWorkspaceDisplayMode('tools');
  }, []);

  React.useEffect(() => {
    setPluginCommandRequest(null);
    setTreeSelection({ firstNode: null, primaryNode: null, selectedNodeIds: [] });
    return () => { void pluginCommandApi.releaseLibrary(libraryId).catch(() => undefined); };
  }, [libraryId]);

  const openHlsDownloadWorkspace = React.useCallback((sources: HlsWorkspaceSource[]) => {
    if (!sources.length) return;
    toolSession.send({ kind: 'hls-download', sources });
    setBrowserModeOpen(false);
    setWorkspaceDisplayMode('tools');
  }, [toolSession]);

  const openMpdDownloadWorkspace = React.useCallback((sources: MpdWorkspaceSource[]) => {
    if (!sources.length) return;
    toolSession.send({ kind: 'mpd-download', sources });
    setBrowserModeOpen(false);
    setWorkspaceDisplayMode('tools');
  }, [toolSession]);

  const openBrowserInternalPage = React.useCallback((kind: BrowserInternalTabKind, windowId = 'main', section?: BrowserSettingsSection | null, cookieUrl?: string) => {
    const group = browserLayoutRef.current.windows[windowId];
    if (!group) return;
    const existing = group.tabs.map(item => browserDataById.get(item.id)).find(tab => tab?.kind === kind);
    const tab = existing ?? createBrowserInternalTab(kind);
    if (!existing) setBrowserTabs(prev => [...prev, tab]);
    if (kind === 'settings' && section !== undefined) setBrowserSettingsSections(current => ({ ...current, [tab.id]: { section, cookieUrl } }));
    selectBrowserContent(tab.id, windowId);
    if (windowId === 'main') {
      setBrowserModeOpen(true);
      setWorkspaceDisplayMode('browser');
      setSearchMode('web');
    }
  }, [browserDataById, browserLayoutRef, selectBrowserContent]);

  const openMainHistory = React.useCallback(() => openBrowserInternalPage('history'), [openBrowserInternalPage]);
  useBrowserHistoryShortcut(workspaceDisplayMode === 'browser' ? window : null, openMainHistory, workspace.primaryContentRef);
  React.useEffect(() => subscribeBrowserHistoryShortcut(tabId => {
    const layout = browserLayoutRef.current;
    const windowId = locateWorkspaceTab(layout, tabId)?.windowId;
    if (!windowId || layout.windows[windowId]?.activeId !== tabId) return;
    if (windowId === 'main' && workspaceDisplayMode !== 'browser') return;
    openBrowserInternalPage('history', windowId);
  }), [browserLayoutRef, openBrowserInternalPage, workspaceDisplayMode]);

  function renderHistoryTabs(windowId: string, activeId: string | null) {
    return browserTabsFor(windowId).filter(tab => tab.kind === 'history').map(tab => {
      const active = tab.id === activeId;
      return <div key={JSON.stringify([tab.id, agentOwnerScope?.backendScope, user?.id])}
        className={active ? 'workspace-pane active' : undefined} hidden={!active}
        style={active ? { display: 'flex', flex: 1, minWidth: 0, minHeight: 0 } : { display: 'none' }}>
        <BrowserHistoryPage libraryId={libraryId} tabId={tab.id} active={active} onOpenUrl={url => openWebUrl(url, windowId)}
          onNewTab={() => createAndActivateBrowserTab(windowId)} />
      </div>;
    });
  }

  const closeBrowserContents = React.useCallback((ids: string[], closeNative = true) => {
    const closing = new Set(ids);
    changeBrowserLayout(layout => reconcileWorkspaceTabs(layout, Object.values(layout.windows)
      .flatMap(window => window.tabs.filter(tab => !closing.has(tab.id)).map(tab => tab.id))));
    for (const id of closing) {
      forgetCapturePanelTab(id);
      openedBrowserViews.current.delete(id);
      if (closeNative && !isBrowserInternalTab(browserDataById.get(id))) void window.electronEmbeddedBrowser.closeTab(id);
    }
    setBrowserTabs(prev => prev.filter(tab => !closing.has(tab.id)));
    setBrowserSettingsSections(previous => Object.fromEntries(Object.entries(previous).filter(([id]) => !closing.has(id))));
    setPendingBrowserFileOpenByTabId(prev => Object.fromEntries(Object.entries(prev).filter(([id]) => !closing.has(id))));
  }, [browserDataById, changeBrowserLayout]);
  closeBrowserContentsRef.current = closeBrowserContents;

  const closeBrowserTab = React.useCallback((tabId: string, closeNative = true) => {
    const layout = browserLayoutRef.current;
    const windowId = locateWorkspaceTab(layout, tabId)?.windowId;
    if (!windowId) return;
    closeBrowserContentsRef.current([tabId], closeNative);
    if (windowId === 'main' && layout.windows.main.tabs.length === 1) {
      // A script can close a background page while the user is in another workspace.
      createAndActivateBrowserTab('main', closeNative);
    }
  }, [browserLayoutRef, createAndActivateBrowserTab]);

  React.useEffect(() => subscribeBrowserPageTabs(event => {
    if (event.type === 'close') {
      closeBrowserTab(event.tabId, false);
      return;
    }
    const layout = browserLayoutRef.current;
    if (locateWorkspaceTab(layout, event.tabId)) return;
    const placed = placeBrowserPageTab(layout, event);
    if (!placed) {
      void window.electronEmbeddedBrowser.closeTab(event.tabId);
      return;
    }
    // The main process owns navigation and has already created the guest.
    openedBrowserViews.current.add(event.tabId);
    setBrowserTabs(previous => [...previous, placed.tab]);
    changeBrowserLayout(() => placed.layout);
    if (event.background || placed.windowId !== 'main') return;
    setBrowserModeOpen(true);
    setWorkspaceDisplayMode('browser');
    setSearchMode('web');
  }), [browserLayoutRef, changeBrowserLayout, closeBrowserTab]);

  const clearPendingBrowserFileOpen = React.useCallback((tabId: string) => {
    setPendingBrowserFileOpenByTabId((prev) => {
      if (!prev[tabId]) {
        return prev;
      }
      const next = { ...prev };
      delete next[tabId];
      return next;
    });
  }, []);

  const submitBrowserInput = React.useCallback((rawValue: string, targetTabId?: string | null) => {
    const nextUrl = normalizeBrowserUrl(rawValue);
    if (!nextUrl) {
      return;
    }
    const resolvedTabId = targetTabId ?? getPreferredBrowserPageTabId() ?? createAndActivateBrowserTab();
    setBrowserInput(nextUrl);
    setBrowserModeOpen(true);
    setBookmarkBarVisible(false);
    setWorkspaceDisplayMode('browser');
    applyBrowserTabUpdate(resolvedTabId, (tab) => ({
      ...tab,
      kind: 'page',
      url: nextUrl,
      title: getBrowserContentTitle(tab) || nextUrl,
      titleSource: getBrowserContentTitle(tab) ? tab.titleSource ?? 'page' : 'url',
    }));
    browserRef.current?.navigate(resolvedTabId, nextUrl);
  }, [applyBrowserTabUpdate, createAndActivateBrowserTab, getPreferredBrowserPageTabId, normalizeBrowserUrl]);

  const submitBrowserDraft = React.useCallback((draftValue: string) => {
    submitBrowserInput(draftValue);
  }, [submitBrowserInput]);

  const handleOpenFileInBrowser = React.useCallback(async (payload: {
    fileExt: string;
    fileName: string;
    nodeId: number;
  }) => {
    const normalizedExt = String(payload.fileExt || '').trim().replace(/^\./, '').toLowerCase();
    if (!normalizedExt) {
      Toast.warning('当前文件缺少后缀映射信息');
      return;
    }

    try {
      const mapping = await resolveBrowserFileMapping(normalizedExt);
      let sourceUrl = '';
      try {
        sourceUrl = await getFileLink(payload.nodeId, libraryId, 300);
      } catch (error: any) {
        Toast.error(error?.message || '获取文件链接失败，请刷新后重试');
        return;
      }
      const next = createEmptyBrowserTab();

      setBrowserTabs((prev) => [
        ...prev,
        {
          ...next.tab,
          title: payload.fileName,
          url: mapping.siteUrl,
        },
      ]);
      setPendingBrowserFileOpenByTabId((prev) => ({
        ...prev,
        [next.id]: {
          fileName: payload.fileName,
          sourceUrl,
        },
      }));
      selectBrowserContent(next.id);
      setBrowserModeOpen(true);
      setWorkspaceDisplayMode('browser');
      setSearchMode('web');
      setBrowserInput(mapping.siteUrl);
    } catch (error: any) {
      if (String(error?.message || '').includes('resource not found')) {
        Toast.warning(`未找到 .${normalizedExt} 的浏览器打开映射，请先到设置中配置`);
        return;
      }
      Toast.error(error?.message || '在浏览器打开失败');
    }
  }, [libraryId, selectBrowserContent]);

  const reloadBrowser = React.useCallback(() => {
    if (!activeBrowserTab?.url) {
      setBrowserInput('');
      setBookmarkBarVisible(true);
    }
    browserRef.current?.reload();
  }, [activeBrowserTab?.url]);

  React.useEffect(() => {
    void reloadBookmarks();
    return () => { bookmarkRequestVersion.current += 1; };
  }, [reloadBookmarks]);

  React.useEffect(() => {
    if (browserModeOpen && activeBrowserTab?.url && bookmarkBarVisible) {
      setBookmarkBarVisible(false);
    }
  }, [activeBrowserTab?.url, bookmarkBarVisible, browserModeOpen]);

  React.useEffect(() => {
    const displayIconUrl = String(activeBrowserTab?.iconUrl || '').trim();
    const sourceIconUrl = getPersistableBookmarkIconUrl(activeBrowserTab?.iconSourceUrl);
    const bookmark = bookmarkMatch.bookmark;
    if (!bookmarkMatch.matched || !bookmark?.id || (!displayIconUrl && !sourceIconUrl)) {
      return;
    }
    if (displayIconUrl) {
      setBookmarkIconDisplayUrls((current) => (
        current[bookmark.id]?.dataUrl === displayIconUrl
        && current[bookmark.id]?.signature === getBookmarkIconDisplaySignature(bookmark)
          ? current
          : {
            ...current,
            [bookmark.id]: {
              dataUrl: displayIconUrl,
              signature: getBookmarkIconDisplaySignature(bookmark),
            },
          }
      ));
    }
    if (!sourceIconUrl || bookmark.iconUrl === sourceIconUrl) {
      return;
    }
    const syncKey = `${bookmark.id}:${sourceIconUrl}`;
    if (bookmarkIconSyncKeyRef.current === syncKey) {
      return;
    }
    bookmarkIconSyncKeyRef.current = syncKey;
    void updateBrowserBookmark(bookmark.id, { iconUrl: sourceIconUrl })
      .then(() => {
        setBookmarkIconDisplayUrls((current) => {
          const nextSignature = getBookmarkIconDisplaySignature({
            iconUrl: sourceIconUrl,
            url: bookmark.url,
          });
          const currentEntry = current[bookmark.id];
          if (!currentEntry?.dataUrl || currentEntry.signature === nextSignature) {
            return current;
          }
          return {
            ...current,
            [bookmark.id]: {
              ...currentEntry,
              signature: nextSignature,
            },
          };
        });
        void reloadBookmarks();
      })
      .catch(() => undefined);
  }, [activeBrowserTab?.iconSourceUrl, activeBrowserTab?.iconUrl, bookmarkMatch, reloadBookmarks]);

  React.useEffect(() => {
    if (browserModeOpen) {
      return;
    }
    if (workspaceDisplayMode === 'browser') {
      setWorkspaceDisplayMode('file-viewer');
    }
  }, [browserModeOpen, workspaceDisplayMode]);

  React.useEffect(() => {
    const nextWorkspaceState: LibraryDetailWorkspaceState = {
      activeBrowserTabId,
      browserInput,
      browserModeOpen,
      browserResourcePanelVisible,
      browserTabs,
      searchDraft,
      searchMode,
      workspaceDisplayMode,
    };
    latestWorkspaceStateRef.current = nextWorkspaceState;
    saveLibraryDetailWorkspaceState(workspaceCacheKey, nextWorkspaceState);
  }, [
    activeBrowserTabId,
    browserInput,
    browserModeOpen,
    browserResourcePanelVisible,
    browserTabs,
    searchDraft,
    searchMode,
    workspaceCacheKey,
    workspaceDisplayMode,
  ]);

  React.useEffect(() => {
    return () => {
      if (!isDisposingLibraryWorkspace(libraryId)) {
        saveLibraryDetailWorkspaceState(workspaceCacheKey, latestWorkspaceStateRef.current);
      }
    };
  }, [
    libraryId,
    workspaceCacheKey,
  ]);

  const browserRailProps = (windowId: string): BrowserRailProps => {
    const group = browserWindows.layout.windows[windowId];
    return {
      tabs: browserTabsFor(windowId), activeId: group?.activeId ?? null, cacheOwnerKey: faviconCacheOwnerKey,
      onSelect: id => selectBrowserContent(id, windowId),
      onClose: closeBrowserTab,
      onAdd: () => createAndActivateBrowserTab(windowId),
      onStart: (event, id) => browserWindows.start(event, id, windowId),
    };
  };
  const downloadPreferenceKey = agentOwnerScope
    ? JSON.stringify(['browser-download-directory', agentOwnerScope.backendScope, agentOwnerScope.accountScope, libraryId])
    : null;
  const revealBrowserDownload = React.useCallback((target: TreeLocateNodeDetail) => {
    if (target.libraryId === libraryId) {
      locateNodeInDirectoryTree(target);
      return;
    }
    afterLocalEdits(undefined, () => navigate(`/libraries/${target.libraryId}`, { state: { revealBrowserDownload: target } }));
  }, [libraryId, navigate]);

  React.useEffect(() => {
    const target = location.state?.revealBrowserDownload;
    if (!treeRootNodeId || target?.libraryId !== libraryId || !Number.isSafeInteger(target.nodeId)) return;
    locateNodeInDirectoryTree(target);
    navigate(location.pathname + location.search + location.hash, { replace: true, state: null });
  }, [libraryId, location, navigate, treeRootNodeId]);

  const handleAgentOpenFileLink = React.useCallback((link: AgentFileLink) => {
    const requestedLibrary = libraryId;
    void (async () => {
      try {
        if (link.scope === 'local') {
          localFiles.openPaths([link.path]);
          return;
        } else {
          const node = await resolveAgentLibraryPath(requestedLibrary, link.path);
          if (Number(window.location.hash.match(/libraries\/(\d+)/u)?.[1]) !== requestedLibrary) return;
          sidePanelCollapsedRef.current = false;
          setSidePanelCollapsed(false);
          setSidePanelVisualWidth(latestPanelWidthRef.current);
          setSidePanelMotionSyncSignal(current => current + 1);
          locateNodeInDirectoryTree({ libraryId: requestedLibrary, nodeId: node.id });
          if (node.type === 'dir') return;
          if (node.type === 'file') {
            const url = await getFileLink(node.id, requestedLibrary);
            if (Number(window.location.hash.match(/libraries\/(\d+)/u)?.[1]) !== requestedLibrary) return;
            const name = node.ext && !node.name.endsWith(`.${node.ext}`) ? `${node.name}.${node.ext}` : node.name;
            routeOpen(resolveFileTabId(url, node.id));
            setFileUrl(url, name, resolvePreviewFileType(undefined, node.ext, name), node.id);
          }
        }
        setBrowserModeOpen(false);
        setWorkspaceDisplayMode('file-viewer');
      } catch { Toast.error(getTranslator(getCurrentAppLanguage())('shell.workspace.missingFile')); }
    })();
  }, [libraryId, localFiles, routeOpen, setFileUrl, setSidePanelVisualWidth]);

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
              {fileLabels.accountScope && (
                <FileLabelSidebar
                  key={fileLabels.scopeKey}
                  libraryId={libraryId}
                  labels={fileLabels.labels}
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
              ) : workspaceDisplayMode === 'file-viewer' && (activeGalleryGridReturn || showBackToArchive) ? (
                <button
                  type="button"
                  className="toolbar-action-btn is-archive-return"
                  onClick={activeGalleryGridReturn?.onReturn ?? handleArchiveReturn}
                  disabled={activeGalleryGridReturn?.disabled}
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
            tabs={browserModeOpen ? <BrowserTabRail {...browserRailProps('main')} /> : null}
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
        {nativeBrowserSurface ? (
          <BrowserNavigationBar tab={activeBrowserTab} input={browserInput} onInput={setBrowserInput}
            siteInfo={activeBrowserTab?.url && <BrowserSiteInfoButton tabId={activeBrowserTab.id} url={activeBrowserTab.url}
              title={getBrowserContentTitle(activeBrowserTab)} onSettings={(section, cookieUrl) => openBrowserInternalPage('settings', 'main', section ?? null, cookieUrl)} />}
            bookmarkBar={bookmarkBarVisible && !activeBrowserTab?.url ? (
              <BrowserBookmarkBar key={activeBrowserTabId} {...sharedBookmarkBar} ownerDocument={document} onOpen={openBookmarkURL}
                currentPage={{ url: browserInput, title: getBrowserContentTitle(activeBrowserTab), iconSourceUrl: activeBrowserTab?.iconSourceUrl }} />
            ) : null}
            onEditingChange={onEditingChange} onSubmit={submitBrowserDraft} onReload={reloadBrowser}>
            <BrowserToolbarActions key={activeBrowserTabId} tab={activeBrowserTab} bookmark={bookmarkMatch}
              bookmarks={bookmarks} onMoveBookmark={moveSavedBookmark} onBookmark={changeBrowserBookmark} onDownloadButton={setDownloadButtonHost}
              captureVisible={browserResourcePanelVisible} onToggleCapture={toggleBrowserResourcePanel}
              onHistory={openMainHistory} onSettings={() => openBrowserInternalPage('settings')} />
          </BrowserNavigationBar>
        ) : null}
        {workspaceDisplayMode === 'browser' && !activeBrowserTabIsInternal &&
          <BrowserCredentialBars key={activeBrowserTabId} tabId={activeBrowserTabId} />}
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
          {renderHistoryTabs('main', workspaceDisplayMode === 'browser' ? activeBrowserTabId : null)}
          {workspaceDisplayMode === 'browser' && activeBrowserTab?.kind !== 'history' ? (
            <div className="workspace-pane active">
              <BrowserWorkspace>
                <BrowserWorkspaceMain>
                  {activeBrowserTab?.kind === 'settings' ? (
                    renderBrowserSettings(activeBrowserTab.id)
                  ) : (
                    <EmbeddedBrowserPanel
                      ref={browserRef}
                      openedTabs={openedBrowserViews.current}
                      activeTabId={activeBrowserTabId}
                      boundsSyncDurationMs={SIDE_PANEL_COLLAPSE_ANIMATION_MS}
                      boundsSyncSignal={sidePanelMotionSyncSignal}
                      currentUrl={
                        activeBrowserTab?.url ?? ''
                      }
                      pendingFileOpen={
                        activeBrowserTabId
                          ? pendingBrowserFileOpenByTabId[activeBrowserTabId] ?? null
                          : null
                      }
                      onPendingFileOpenHandled={clearPendingBrowserFileOpen}
                      suspendForLibraryPicker={nativeViewsObscured}
                      onSubmitDraft={submitBrowserDraft}
                    />
                  )}
                </BrowserWorkspaceMain>
                {browserResourcePanelVisible && !activeBrowserTabIsInternal ? (
                  <BrowserCaptureAside key={libraryId + ':' + activeBrowserTabId} width={browserResourcePanelWidth} libraryId={libraryId} savePreferenceKey={downloadPreferenceKey}
                    onRefreshDirectory={refreshAgentDirectory}
                    onResize={width => { setBrowserResourcePanelWidth(width); saveBrowserResourcePanelWidth(libraryId, width); }}
                    activeTabId={activeBrowserTabId} currentPageUrl={activeBrowserTab?.url ?? ''}
                    onOpenHlsDownloadWorkspace={openHlsDownloadWorkspace} onOpenMpdDownloadWorkspace={openMpdDownloadWorkspace}
                    onOpenMediaProcessing={openMediaProcessingWorkspace} />
                ) : null}
              </BrowserWorkspace>
            </div>
          ) : null}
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
          {panelTabs.filter(tab => tab !== 'recent' && !isLabelTab(tab)).map(view =>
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
                  onNavigate={() => { pendingNodePreviews.current.delete(windowId); }}
                  onReveal={node => locateNodeInDirectoryTree({ libraryId, nodeId: node.id })}
                  onRemove={nodeIds => fileLabels.removeLabel(nodeIds, label.id)}
                />
              </RetainedWorkspacePane>)}</React.Fragment>;
            })}
          </FileLabelDisplayPreferences>}
        </ContentBody>
      </ContentArea>
      {browserWindows.windowIds.map(windowId => {
        const target = browserWindows.auxiliary.current.get(windowId)?.window;
        if (!target || target.closed) return null;
        const rail = browserRailProps(windowId);
        return <AuxiliaryBrowserWindow toolOwner={hlsOwner} key={windowId} onRefreshDirectory={refreshAgentDirectory} target={target} windowId={windowId} libraryId={libraryId}
          rail={rail} openedTabs={openedBrowserViews.current} normalizeUrl={normalizeBrowserUrl}
          onNavigate={(id, url, title) => applyBrowserTabUpdate(id, tab => ({
            ...tab, url, title: title || url, titleSource: title ? 'bookmark' : 'url',
          }))}
          pendingFileOpen={rail.activeId ? pendingBrowserFileOpenByTabId[rail.activeId] : undefined}
          onFileHandled={clearPendingBrowserFileOpen}
          bookmarkBar={sharedBookmarkBar} onMoveBookmark={moveSavedBookmark} onBookmark={changeBrowserBookmark} onHistory={() => openBrowserInternalPage('history', windowId)}
          onSettings={(section, cookieUrl) => openBrowserInternalPage('settings', windowId, section, cookieUrl)}
          downloadPreferenceKey={downloadPreferenceKey} onRevealDownload={target => {
            controlWorkspaceTabWindow('main', 'focus');
            revealBrowserDownload(target);
          }}
          historyTabs={renderHistoryTabs(windowId, rail.activeId)}
          rootNodeId={treeRootNodeId} settings={rail.activeId ? renderBrowserSettings(rail.activeId) : null} />;
      })}
      {workspace.windowIds.map(id => {
        const win = workspace.auxiliary.current.get(id)?.window;
        if (!win || win.closed) return null;
        const strip = workspace.layout.windows[id];
        const selected = strip?.tabs.find(group => group.id === strip.activeId);
        const currentId = selected && focusedContent(selected);
        const file = tabs.find(tab => tab.id === currentId);
        const goBack = currentId ? galleryReturns[currentId]?.onReturn : undefined;
        return <AuxiliaryWorkspaceWindow key={id} {...primaryWindowProps} windowId={id} target={win}
          returnToGallery={Boolean(goBack)}
          onReturn={goBack ?? (file?.returnTarget ? () => {
            const target = file.returnTarget!;
            const options = resolveFileViewerReturnOptions(target, tabs);
            routeOpen(resolveFileTabId(target.fileUrl, target.nodeId), id);
            setFileUrl(target.fileUrl, target.fileName, target.fileType, target.nodeId, options);
          } : undefined)}
          registerBackdrop={registerBackdrop} onToolbar={setAuxToolbar}/>;
      })}
      {fileLabelPickerFallback}
      {destinationPicker}
      {fileLabelManagementFallback}
      {/* Electron applies app regions in document order, so this guard follows the toolbar. */}
      <TitlebarSidePanelToggleDragGuard aria-hidden="true" />
      <BrowserWorkspaceDownloads
        libraryId={libraryId}
        preferenceKey={downloadPreferenceKey}
        buttonHost={workspaceDisplayMode === 'browser' ? downloadButtonHost : null}
        pickerId={downloadPickerId}
        onPickerChange={setDownloadPickerId}
        onReveal={revealBrowserDownload}
        onImportSuccess={handleBrowserDownloadImportSuccess}
      />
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

import { capturedInputs, useMediaProcessingQueue } from '@/features/tool-workspace/media-processing-queue';
import type { HlsMediaSelection } from '../../../../electron/service/embedded-browser/processing/hls-media-selection';
import { useWorkspaceTransferContent } from '@/features/workspace-tabs/workspace-transfer-content';
import { FileLabelTransferSessions } from '@/features/file-labels/services/file-label-transfer';
import RecentFilesPage from '@/features/library-workspace/RecentFilesPage';
import { invalidateRecentFileMetadata } from '@/features/file-viewer/services/recent-files';
import { useI18n } from '@/shared/i18n/react';
import { getTranslator } from '@/shared/i18n';
import { getCurrentAppLanguage } from '@/features/user/preferences/app-language';
import { DirectorySectionAction } from '@/features/file-explorer/components/directory-tree/DirectorySection';
import { useWorkspaceFileTransfer } from '@/features/workspace-tabs/use-workspace-file-transfer';
import { useWorkspaceTabWindows } from '@/features/workspace-tabs/use-workspace-tab-windows';
import { WorkspaceContent } from '@/features/workspace-tabs/WorkspaceContent';
import { WorkspaceRail, WorkspaceWindowBody, type WorkspaceWindowProps } from '@/features/workspace-tabs/WorkspaceWindowView';
import { focusedContent, activateWorkspaceTab, beginWorkspaceSplit, getWorkspaceSplitState, locateWorkspaceTab, openWorkspaceContent, replaceWorkspaceContent, removeWorkspaceSplit, swapWorkspaceSplit } from '@/features/workspace-tabs/layout';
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
import { useMediaEntries, useMediaRegistry } from "@/hooks/useMediaRegistry";
import MediaHubPopover from "@/components/business/media-hub-popover";
import { useFileViewer } from "@/hooks/useFileViewer";
import { IconArrowLeft } from "@douyinfe/semi-icons";
import BrowserBookmarkBar from "./BrowserBookmarkBar";
import { Avatar, Popover, Toast } from '@douyinfe/semi-ui';
import { beginDocumentDragSession } from '@/components/ui/document-drag-session';
import EmbeddedBrowserPanel, { type EmbeddedBrowserHandle } from "@/features/embedded-browser/components/EmbeddedBrowserPanel";
import { subscribeBrowserHistoryShortcut, subscribeWebUrlRequests } from '@/features/embedded-browser/services/embedded-browser-navigation';
import { normalizeWebUrl } from '@/shared/web-url';
import BrowserCredentialBars from "@/features/embedded-browser/passwords/components/BrowserCredentialBars";
import BrowserWorkspaceDownloads from './BrowserWorkspaceDownloads';
import BrowserToolbarActions from './BrowserToolbarActions';
import BrowserCaptureAside from './BrowserCaptureAside';
import { useBrowserToolbarBookmark } from './browser-toolbar-bookmark';
import type {
  EmbeddedBrowserHlsDownloadPlan,
  EmbeddedBrowserHlsManifest,
} from "../../../../electron/service/embedded-browser/contracts/hls";
import type { EmbeddedBrowserMpdDownloadPlan } from "@/features/embedded-browser/resources/model/embedded-browser-mpd-manifest";
import type { EmbeddedBrowserMpdManifest } from "@/features/embedded-browser/resources/model/embedded-browser-mpd-manifest";
import type { EmbeddedBrowserCapturedResource } from "@/features/embedded-browser/resources/types";
import type {
  ToolWorkspaceLibraryMediaRequest,
  ToolWorkspaceMediaRequest,
} from "@/features/tool-workspace/types";
import {
  createBrowserBookmark,
  deleteBrowserBookmark,
  fetchBrowserBookmarkTree,
  matchBrowserBookmark,
  updateBrowserBookmark,
  type BrowserBookmarkItem,
  type BrowserBookmarkMatchResult,
} from "@/features/embedded-browser/services/browser-bookmark.api";
import {
  collectURLBookmarkItems,
  getDefaultBookmarkTitle,
  getPersistableBookmarkIconUrl,
  isURLBookmark,
  replaceBookmarkIconInTree,
} from "@/features/embedded-browser/bookmarks/tree";
import {
  cacheResolvedFaviconDataUrl,
} from "@/features/embedded-browser/services/favicon-cache";
import { getFileLink } from '@/features/file-explorer/services/file.api';
import { resolveBrowserFileMapping } from '@/features/browser-file-mappings/services/browser-file-mapping.api';
import { getAppPopupContainer } from '@/utils/popup-container';
import { getDesktopPlatform } from '@/platform';
import { useAuth } from '@/hooks/useAuth';
import { lazyWorkspaceView } from '@/features/library-workspace/lazy-workspace-view';
import RetainedWorkspacePane from '@/features/library-workspace/RetainedWorkspacePane';
import { AGENT_WORKSPACE_MIN_WIDTH } from '@/features/agent/agent-session-directory-layout';
import type { AgentFileLink } from '@/shared/agent/agent-file-link';
import { resolveAgentLibraryPath } from '@/features/agent/services/agent-library.api';
import { localPreviewUrl } from '@/features/file-viewer/services/local-preview';
import { locateNodeInDirectoryTree, type TreeLocateNodeDetail } from '@/features/file-explorer/services/tree-locate';
import { resolvePreviewFileType } from '@/utils/preview-file-type';
import { createAgentOwnerScope } from '@/shared/agent/agent-owner-scope';
import { subscribeLibraryFilesDeleted } from '@/features/file-viewer/services/file-deletion-events';
import { matchesLibraryMutationScope, subscribeLibraryNodesMutated } from '@/features/file-explorer/services/node-mutation-events';
import { API_CONFIG } from '@/config/api';
import BrowserSettingsWorkspace, { type BrowserSettingsSection } from './BrowserSettingsWorkspace';
import ToolWorkspace from "@/features/tool-workspace";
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
  const isWindows = getDesktopPlatform() === 'windows';
  const displayName = user?.nickname || user?.username || t('shell.library.anonymous');
  const agentOwnerScope = React.useMemo(
    () => createAgentOwnerScope(API_CONFIG.BASE_URL, user?.id),
    [user?.id],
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
  const mediaRegistry = useMediaRegistry();
  const navigate = useNavigate();
  const location = useLocation();
  const sidePanelRef = React.useRef<HTMLDivElement>(null);
  const directorySidebarRef = React.useRef<DirectorySidebarHandle | null>(null);
  const [directoryHeaderTarget, setDirectoryHeaderTarget] = React.useState<HTMLDivElement | null>(null);
  const handleBrowserDownloadImportSuccess = React.useCallback(async ({ targetFolder }: { targetFolder: { id: number } }) => {
    await directorySidebarRef.current?.refreshNodeSubtree(targetFolder.id);
  }, []);
  const [downloadButtonHost, setDownloadButtonHost] = React.useState<HTMLSpanElement | null>(null);
  const [capturePickerOpen, setCapturePickerOpen] = React.useState(false);
  const [downloadPickerId, setDownloadPickerId] = React.useState<string | null>(null);
  const workspaceCacheKey = React.useMemo(() => `library:${libraryId}`, [libraryId]);
  const initialWorkspaceState = React.useMemo(
    () => loadLibraryDetailWorkspaceState(workspaceCacheKey),
    [workspaceCacheKey],
  );
  const browserRef = React.useRef<EmbeddedBrowserHandle | null>(null);
  const bookmarkIconHydrateKeysRef = React.useRef<Set<string>>(new Set());
  const bookmarkIconSyncKeyRef = React.useRef('');
  const [sidePanelWidth, setSidePanelWidth] = React.useState<number>(() => loadSidePanelWidth(libraryId));
  const [sidePanelCollapsed, setSidePanelCollapsed] = React.useState(false);
  const [sidePanelMotionSyncSignal, setSidePanelMotionSyncSignal] = React.useState(0);
  const [detailWrapperWidth, setDetailWrapperWidth] = React.useState(0);
  const [sidePanelResizing, setSidePanelResizing] = React.useState(false);
  const [sidePanelVisualWidth, setSidePanelVisualWidthState] = React.useState<number>(() => (
    loadSidePanelWidth(libraryId)
  ));
  const [browserResourcePanelVisible, setBrowserResourcePanelVisible] = React.useState(false);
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
  const closeBrowserContentsRef = React.useRef<(ids: string[]) => void>(() => {});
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

  const mediaQueue = useMediaProcessingQueue();
  const { dispatch: dispatchMediaQueue } = mediaQueue;
  const [mediaProcessingRequest, setMediaProcessingRequest] = React.useState<ToolWorkspaceMediaRequest | null>(null);
  const [libraryMediaProcessingRequest, setLibraryMediaProcessingRequest] = React.useState<ToolWorkspaceLibraryMediaRequest | null>(null);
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
    setBrowserResourcePanelVisible(false);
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
      void window.electronEmbeddedBrowser.deactivate();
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
    void window.electronEmbeddedBrowser.deactivate();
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

  const sharedBookmarkBar = {
    bookmarks, getDisplayIcon: getResolvedBookmarkDisplayIcon, faviconCacheOwnerKey, reloadBookmarks,
    invalidateDisplayIcon: invalidateBookmarkDisplayIcon,
  };

  const changeBrowserBookmark = React.useCallback(async (tab: BrowserTab, match: BrowserBookmarkMatchResult) => {
    const current = await matchBrowserBookmark(tab.url);
    if (current.matched !== match.matched || current.bookmark?.id !== match.bookmark?.id) {
      // Reflect edits from another window before changing the bookmark the user saw.
      await reloadBookmarks();
      return;
    }
    if (current.bookmark && current.matched) {
      await deleteBrowserBookmark(current.bookmark.id);
    } else {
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
    }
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

  const createAndActivateBrowserTab = React.useCallback((windowId = 'main') => {
    const next = createEmptyBrowserTab();
    setBrowserTabs(prev => [...prev, next.tab]);
    selectBrowserContent(next.id, windowId);
    if (windowId === 'main') {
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

  const openFileWorkspace = React.useCallback(() => {
    setBrowserModeOpen(false);
    void window.electronEmbeddedBrowser.deactivate();
    setWorkspaceDisplayMode('file-viewer');
  }, []);


  const openToolsWorkspace = React.useCallback(() => {
    setBrowserModeOpen(false);
    setWorkspaceDisplayMode('tools');
    void window.electronEmbeddedBrowser.deactivate();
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
    void window.electronEmbeddedBrowser.deactivate();
  }, [routeOpen, workspaceDisplayMode]);

  const openLabelKeys = React.useMemo(() => panelTabs.filter(isLabelTab), [panelTabs]);
  const fileLabels = useLibraryFileLabels(libraryId, openLabelKeys);
  const previewTabs = React.useRef(tabs);
  previewTabs.current = tabs;
  const backendScope = API_CONFIG.BASE_URL;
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
  const nativeViewsObscured = capturePickerOpen || downloadPickerId !== null || destinationPicker !== null;
  const labelsByKey = React.useMemo(() => new Map(fileLabels.labels.map(tag => [getFileLabelOrderKey(tag), tag])), [fileLabels.labels]);
  const fileLabelBadges = useWorkspaceFileLabelBadges(libraryId, fileLabels.accountScope, API_CONFIG.BASE_URL);
  const activeFileLabel = fileLabels.labels.find(label => panelTabId(getFileLabelOrderKey(label)) === mainContentId);
  const fileLabelResultsActive = isFileWorkspaceActive && !!activeFileLabel;
  const [viewToolbarHost, setViewToolbarHost] = React.useState<HTMLDivElement | null>(null);
  const pendingNodePreviews = React.useRef(new Map<string, symbol>());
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
      open(nodeId, targetName) {
        if (!isActive()) return;
        return openFileLabelPicker({ nodeIds: [nodeId], targetName });
      },
    };
  }, [fileLabelBadges, fileLabels.quickLabels, fileLabels.scopeKey, libraryId, openFileLabelPicker, toggleQuickFileLabel]);

  const libraryWorkspaceControls = React.useMemo(() => ({
    nativeViewsObscured,
    openWebUrl,
    registerGalleryGridReturn,
    archiveViewToolbarHost: viewToolbarHost,
    setVideoWideMode,
    fileLabelPicker: viewerFileLabelPicker,
    fileLabelBadges,
  }), [fileLabelBadges, nativeViewsObscured, openWebUrl, registerGalleryGridReturn, setVideoWideMode, viewerFileLabelPicker, viewToolbarHost]);

  const activateWorkspaceFileTab = React.useCallback((tabId: string) => {
    activateTab(tabId);
    setBrowserModeOpen(false);
    setWorkspaceDisplayMode('file-viewer');
    void window.electronEmbeddedBrowser.deactivate();
  }, [activateTab]);

  const restoreAfterSystemWorkspaceClose = React.useCallback(() => {
    if (systemWorkspaceReturnMode === 'browser' && browserTabs.length > 0) {
      openEmbeddedBrowser();
      return;
    }
    if (systemWorkspaceReturnMode === 'tools') {
      setBrowserModeOpen(false);
      setWorkspaceDisplayMode('tools');
      void window.electronEmbeddedBrowser.deactivate();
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

  const closeContents = (ids: string[]) => {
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
  };
  closeContentsRef.current = closeContents;

  const onSelectContent = (id: string, windowId: string) => {
    const panel = panelTabs.find(tab => panelTabId(tab) === id);
    if (panel === undefined) {
      if (windowId === 'main') activateWorkspaceFileTab(id);
      else activateTab(id);
    } else if (windowId === 'main') {
      setBrowserModeOpen(false);
      setWorkspaceDisplayMode('system');
      void window.electronEmbeddedBrowser.deactivate();
    }
  };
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
    const isCurrent = () => {
      if (!liveTabMenu.current.open) return false;
      const current = layoutRef.current.windows[windowId];
      if (!group) return Boolean(current?.tabs.length);
      const match = current?.tabs.find(tab => tab.id === group.id);
      return !!match && match.left === group.left && match.right === group.right && match.split === group.split;
    };
    const act = (action: WorkspaceTabMenuAction) => {
      if (!isCurrent()) return;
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
      tab: group && !group.split ? tabs.find(tab => tab.id === group.left) ?? null : null,
      tabMenu: { hasTarget: !!group, hasOtherTabs: original.tabs.length > 1, splitState: group && getWorkspaceSplitState(group) },
      isCurrent, onTabAction: act,
    });
  };

  const openLegacySystemRoute = React.useCallback((route: string) => {
    navigate(route);
  }, [navigate]);

  const openMediaProcessingWorkspace = React.useCallback((resources: EmbeddedBrowserCapturedResource[]) => {
    if (!resources.length) {
      return;
    }
    dispatchMediaQueue({ type: 'add', inputs: capturedInputs(resources) });
    setMediaProcessingRequest({ id: Date.now(), kind: 'resources' });
    setBrowserModeOpen(false);
    setWorkspaceDisplayMode('tools');
    void window.electronEmbeddedBrowser.deactivate();
  }, [dispatchMediaQueue]);

  const openLibraryMediaProcessingWorkspace = React.useCallback((node: SelectedTreeNode) => {
    setLibraryMediaProcessingRequest({
      id: Date.now(),
      node,
    });
    setBrowserModeOpen(false);
    setWorkspaceDisplayMode('tools');
    void window.electronEmbeddedBrowser.deactivate();
  }, []);

  const openPluginCommandWorkspace = React.useCallback((request: PluginCommandOpenRequest) => {
    setPluginCommandRequest(request);
    setBrowserModeOpen(false);
    setWorkspaceDisplayMode('tools');
    void window.electronEmbeddedBrowser.deactivate();
  }, []);

  React.useEffect(() => {
    setPluginCommandRequest(null);
    setTreeSelection({ firstNode: null, primaryNode: null, selectedNodeIds: [] });
    return () => { void pluginCommandApi.releaseLibrary(libraryId).catch(() => undefined); };
  }, [libraryId]);

  const openHlsDownloadWorkspace = React.useCallback((
    resource: EmbeddedBrowserCapturedResource,
    manifest: EmbeddedBrowserHlsManifest,
    plan: EmbeddedBrowserHlsDownloadPlan,
    selection?: HlsMediaSelection,
  ) => {
    setMediaProcessingRequest({
      id: Date.now(),
      kind: 'hls-download',
      selection,
      manifest,
      plan,
      resource,
    });
    setBrowserModeOpen(false);
    setWorkspaceDisplayMode('tools');
    void window.electronEmbeddedBrowser.deactivate();
  }, []);

  const openMpdDownloadWorkspace = React.useCallback((
    resource: EmbeddedBrowserCapturedResource,
    manifest: EmbeddedBrowserMpdManifest,
    plan: EmbeddedBrowserMpdDownloadPlan,
  ) => {
    setMediaProcessingRequest({
      id: Date.now(),
      kind: 'mpd-download',
      manifest,
      plan,
      resource,
    });
    setBrowserModeOpen(false);
    setWorkspaceDisplayMode('tools');
    void window.electronEmbeddedBrowser.deactivate();
  }, []);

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
        <BrowserHistoryPage tabId={tab.id} active={active} onOpenUrl={url => openWebUrl(url, windowId)}
          onNewTab={() => createAndActivateBrowserTab(windowId)} />
      </div>;
    });
  }

  const closeBrowserContents = React.useCallback((ids: string[]) => {
    const closing = new Set(ids);
    for (const id of closing) {
      openedBrowserViews.current.delete(id);
      if (!isBrowserInternalTab(browserDataById.get(id))) void window.electronEmbeddedBrowser.closeTab(id);
    }
    setBrowserTabs(prev => prev.filter(tab => !closing.has(tab.id)));
    setBrowserSettingsSections(previous => Object.fromEntries(Object.entries(previous).filter(([id]) => !closing.has(id))));
    setPendingBrowserFileOpenByTabId(prev => Object.fromEntries(Object.entries(prev).filter(([id]) => !closing.has(id))));
  }, [browserDataById]);
  closeBrowserContentsRef.current = closeBrowserContents;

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

  const handleToolbarRefresh = React.useCallback(() => {
    if (browserModeOpen) {
      if (!activeBrowserTab?.url) {
        setBrowserInput('');
        setBookmarkBarVisible(true);
      }
      browserRef.current?.reload();
      return;
    }
    if (mainContentId) reloadActiveTab(mainContentId);
  }, [activeBrowserTab?.url, browserModeOpen, mainContentId, reloadActiveTab]);

  const fileRefreshButton = !browserModeOpen && workspaceDisplayMode !== 'search-home'
    && workspaceDisplayMode !== 'tools' ? (
    <button
      type="button"
      className="toolbar-action-btn"
      onClick={handleToolbarRefresh}
      title={t('shell.workspace.refreshTab')}
      disabled={!activeTab}
    >
      <OutlineIcon name="refresh" />
    </button>
  ) : null;

  React.useEffect(() => {
    void reloadBookmarks();
    return () => { bookmarkRequestVersion.current += 1; };
  }, [reloadBookmarks]);

  React.useEffect(() => {
    const candidates = collectURLBookmarkItems(bookmarks)
      .filter((item) => {
        return Boolean(item.url) && bookmarkIconDisplayUrls[item.id]?.signature !== getBookmarkIconDisplaySignature(item);
      })
      .slice(0, 24);
    if (!candidates.length) {
      return;
    }
    let cancelled = false;
    void (async () => {
      let updated = false;
      for (const item of candidates) {
        const cacheKey = `${item.id}:${item.url || ''}:${item.iconUrl || ''}`;
        if (bookmarkIconHydrateKeysRef.current.has(cacheKey)) {
          continue;
        }
        bookmarkIconHydrateKeysRef.current.add(cacheKey);
        try {
          const result = await window.electronEmbeddedBrowser.resolveFavicon({
            iconUrl: item.iconUrl || undefined,
            pageUrl: item.url || undefined,
          });
          if (cancelled || !result?.dataUrl) {
            continue;
          }
          cacheResolvedFaviconDataUrl({
            ownerKey: faviconCacheOwnerKey,
            dataUrl: result.dataUrl,
            iconUrl: result.iconUrl || item.iconUrl,
            pageUrl: item.url,
          });
          setBookmarkIconDisplayUrls((current) => ({
            ...current,
            [item.id]: {
              dataUrl: result.dataUrl,
              signature: getBookmarkIconDisplaySignature(item),
            },
          }));
          const sourceIconUrl = getPersistableBookmarkIconUrl(result.iconUrl);
          if (!sourceIconUrl || sourceIconUrl === item.iconUrl) {
            continue;
          }
          await updateBrowserBookmark(item.id, { iconUrl: sourceIconUrl });
          if (cancelled) {
            return;
          }
          updated = true;
          setBookmarkIconDisplayUrls((current) => ({
            ...current,
            [item.id]: {
              dataUrl: result.dataUrl,
              signature: getBookmarkIconDisplaySignature({
                iconUrl: sourceIconUrl,
                url: item.url,
              }),
            },
          }));
          setBookmarks((current) => replaceBookmarkIconInTree(current, item.id, sourceIconUrl));
        } catch {
          // Keep the old value visible for troubleshooting; the next URL/icon change will retry.
          bookmarkIconHydrateKeysRef.current.delete(cacheKey);
        }
      }
      if (updated && !cancelled) {
        void reloadBookmarks();
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [bookmarkIconDisplayUrls, bookmarks, faviconCacheOwnerKey, reloadBookmarks]);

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
      void window.electronEmbeddedBrowser.deactivate();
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
      onClose: id => {
        closeBrowserContents([id]);
        if (windowId === 'main' && group.tabs.length === 1) createAndActivateBrowserTab();
      },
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
    navigate(`/libraries/${target.libraryId}`, { state: { revealBrowserDownload: target } });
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
          routeOpen(resolveFileTabId(localPreviewUrl(link.path)));
          setFileUrl(localPreviewUrl(link.path), link.path.split(/[\\/]/u).pop() || link.path, 'other', null, { tabTypeLabel: '本机' });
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
        void window.electronEmbeddedBrowser.deactivate();
      } catch { Toast.error(getTranslator(getCurrentAppLanguage())('shell.workspace.missingFile')); }
    })();
  }, [libraryId, routeOpen, setFileUrl, setSidePanelVisualWidth]);

  const refreshAgentDirectory = React.useCallback((directoryId: number) => (
    directorySidebarRef.current?.refreshNodeSubtree(directoryId)
  ), []);

  const [auxToolbars, setAuxToolbars] = React.useState<Record<string, HTMLDivElement | null>>({});
  const visibleContents = React.useMemo(() => {
    const ids = new Set<string>();
    for (const [id, win] of Object.entries(workspace.layout.windows)) {
      if (id === 'main' && !isFileWorkspaceActive) continue;
      const tab = win.tabs.find(item => item.id === win.activeId);
      if (tab) { ids.add(tab.left); if (tab.right) ids.add(tab.right); }
    }
    return ids;
  }, [isFileWorkspaceActive, workspace.layout]);
  const toolbarForContent = (id: string) => {
    const place = locateWorkspaceTab(workspace.layout, id);
    if (!place || !visibleContents.has(id) || focusedContent(place.tab) !== id) return null;
    return place.windowId === 'main' ? viewToolbarHost : auxToolbars[place.windowId] ?? null;
  };
  const renderSurface = (id: string, children: React.ReactNode) => {
    const place = locateWorkspaceTab(workspace.layout, id);
    const win = place?.windowId ?? 'main';
    return <WorkspaceContent id={id} windowId={win} host={workspace.auxiliary.current.get(win)?.window ?? window}
      focused={visibleContents.has(id) && !!place && focusedContent(place.tab) === id}
      surfaces={workspace.surfaces} toolbar={toolbarForContent(id)} routeOpen={routeOpen}>{children}</WorkspaceContent>;
  };
  const primaryWindowProps: WorkspaceWindowProps = { owner: workspace, windowId: 'main', files: tabs,
    panels: systemWorkspaceTabItems, onCloseContents: closeContents, onSelect: onSelectContent, onContextMenu: openWorkspaceTabContextMenu };
  const recentId = panelTabId('recent');
  const renderRecentFiles = (windowId: string, active: boolean) => (
    <RecentFilesPage libraryId={libraryId} accountScope={fileLabels.accountScope} backendScope={backendScope}
      active={active} onOpen={nodeId => openWorkspaceNodePreview(nodeId, windowId, 'recent')} />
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
          ref={detailWrapperRef}
          className={sidePanelResizing ? 'is-side-panel-resizing' : ''}
          style={detailWrapperStyle}
        >
      <TitlebarSidePanelToggleHost>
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
      <SidePanel ref={sidePanelRef}>
        <SidePanelHeader ref={setDirectoryHeaderTarget}>
          <SidePanelHeaderDragSpace aria-hidden="true" />
        </SidePanelHeader>
        <SidePanelTree>
          <DirectorySidebar
            ref={directorySidebarRef}
            libraryId={libraryId}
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

        <SidePanelFooter>
          <div className="footer-left">
            <button
              className="footer-btn"
              onClick={() => navigate("/libraries")}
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
        {sidePanelVisualWidth > 0 ? <ResizeHandle onMouseDown={handleResizeMouseDown} /> : null}
      </SidePanel>

      <ContentArea ref={workspace.primaryContentRef}>
        {incomingFileTab}
        <ContentToolbar className="primary-content-toolbar">
          <div className="toolbar-left">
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
            {isWindows ? fileRefreshButton : null}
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
          </div>
          <div className="toolbar-spacer">
            {browserModeOpen ? (
              <BrowserTabRail {...browserRailProps('main')} />
            ) : null}
          </div>
          <div className="toolbar-right">
            {mediaEntries.length > 0 ? (
              <Popover
                trigger="click"
                showArrow={false}
                position="bottomRight"
                spacing={6}
                getPopupContainer={getAppPopupContainer}
                content={
                  <MediaHubPopover
                    entries={mediaEntries}
                    onActivate={(tabId) => {
                      const win = routeOpen(tabId);
                      activateTab(tabId);
                      if (win === 'main') openFileWorkspace();
                    }}
                    onToggle={(entry) => {
                      if (entry.isPlaying) {
                        mediaRegistry.pause(entry.entryId);
                      } else {
                        void mediaRegistry.play(entry.entryId);
                      }
                    }}
                    onSeek={(entry, time) => {
                      mediaRegistry.seek(entry.entryId, time);
                    }}
                    onDismiss={(entry) => {
                      mediaRegistry.dismiss(entry.entryId);
                    }}
                  />
                }
              >
                <button
                  type="button"
                  className="toolbar-action-btn"
                  title={t('shell.workspace.playing')}
                >
                  <OutlineIcon name="media-hub" variant="rounded" />
                </button>
              </Popover>
            ) : null}
            <div className="workspace-view-toolbar-host" ref={setViewToolbarHost} />
            {!isWindows ? fileRefreshButton : null}
          </div>
        </ContentToolbar>
        {!browserModeOpen && isFileWorkspaceActive && (workspaceTabIds.length > 0 || workspace.windowIds.length > 0) &&
          <WorkspaceRail {...primaryWindowProps} />}
        {browserModeOpen && !activeBrowserTabIsInternal ? (
          <>
            <BrowserNavigationBar tab={activeBrowserTab} input={browserInput} onInput={setBrowserInput}
              siteInfo={activeBrowserTab?.url && <BrowserSiteInfoButton tabId={activeBrowserTab.id} url={activeBrowserTab.url}
                title={getBrowserContentTitle(activeBrowserTab)} onSettings={(section, cookieUrl) => openBrowserInternalPage('settings', 'main', section ?? null, cookieUrl)} />}
              onEditingChange={onEditingChange} onSubmit={submitBrowserDraft} onReload={handleToolbarRefresh}>
              <BrowserToolbarActions key={activeBrowserTabId} tab={activeBrowserTab} bookmark={bookmarkMatch}
                onBookmark={changeBrowserBookmark} onDownloadButton={setDownloadButtonHost}
                captureVisible={browserResourcePanelVisible} onToggleCapture={toggleBrowserResourcePanel}
                onHistory={openMainHistory} onSettings={() => openBrowserInternalPage('settings')} />
            </BrowserNavigationBar>
            {bookmarkBarVisible && !activeBrowserTab?.url ? (
              <BrowserBookmarkBar key={activeBrowserTabId} {...sharedBookmarkBar} ownerDocument={document} onOpen={openBookmarkURL}
                currentPage={{ url: browserInput, title: getBrowserContentTitle(activeBrowserTab), iconSourceUrl: activeBrowserTab?.iconSourceUrl }} />
            ) : null}
          </>
        ) : null}
        {workspaceDisplayMode === 'browser' && !activeBrowserTabIsInternal &&
          <BrowserCredentialBars key={activeBrowserTabId} tabId={activeBrowserTabId} />}
        <ContentBody>
          <div className={`workspace-pane ${isFileWorkspaceActive ? 'active' : 'inactive'}`} aria-hidden={!isFileWorkspaceActive}>
            <WorkspaceWindowBody {...primaryWindowProps} empty={isFileWorkspaceActive && renderRecentFiles('main', true)} />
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
                  <BrowserCaptureAside key={libraryId + ':' + activeBrowserTabId} width={browserResourcePanelWidth} libraryId={libraryId}
                    onPickerChange={setCapturePickerOpen} onRefreshDirectory={refreshAgentDirectory}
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
          {workspaceDisplayMode === 'tools' ? (
            <div className="workspace-pane active">
              <ToolWorkspace
                pluginCommandRequest={pluginCommandRequest}
                selectedNodeIds={selectedTreeNodeIds}
                libraryMediaProcessingRequest={libraryMediaProcessingRequest}
                libraryId={libraryId}
                mediaQueue={mediaQueue}
                mediaProcessingRequest={mediaProcessingRequest}
                onRefreshDirectory={refreshAgentDirectory}
                rootNodeId={treeRootNodeId}
                selectedTreeNode={selectedTreeNode}
              />
            </div>
          ) : null}
          {panelTabs.includes('recent') && renderSurface(recentId, renderRecentFiles(
            locateWorkspaceTab(workspace.layout, recentId)?.windowId ?? 'main', visibleContents.has(recentId),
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
                  revision={fileLabels.revision}
                  renderToolbar={controls => visible && toolbar && createPortal(controls, toolbar)}
                  onOpen={node => openWorkspaceNodePreview(node.id, windowId)}
                  onNavigate={() => { pendingNodePreviews.current.delete(windowId); }}
                  onReveal={node => locateNodeInDirectoryTree({ libraryId, nodeId: node.id })}
                  onRemove={node => fileLabels.removeLabel(node.id, label.id)}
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
        return <AuxiliaryBrowserWindow key={windowId} onRefreshDirectory={refreshAgentDirectory} target={target} windowId={windowId} libraryId={libraryId}
          rail={rail} openedTabs={openedBrowserViews.current} normalizeUrl={normalizeBrowserUrl}
          onNavigate={(id, url, title) => applyBrowserTabUpdate(id, tab => ({
            ...tab, url, title: title || url, titleSource: title ? 'bookmark' : 'url',
          }))}
          pendingFileOpen={rail.activeId ? pendingBrowserFileOpenByTabId[rail.activeId] : undefined}
          onFileHandled={clearPendingBrowserFileOpen}
          bookmarkBar={sharedBookmarkBar} onBookmark={changeBrowserBookmark} onHistory={() => openBrowserInternalPage('history', windowId)}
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
          onRefresh={file ? () => reloadActiveTab(file.id) : undefined}
          returnToGallery={Boolean(goBack)}
          onReturn={goBack ?? (file?.returnTarget ? () => {
            const target = file.returnTarget!;
            const options = resolveFileViewerReturnOptions(target, tabs);
            routeOpen(resolveFileTabId(target.fileUrl, target.nodeId), id);
            setFileUrl(target.fileUrl, target.fileName, target.fileType, target.nodeId, options);
          } : undefined)}
          onToolbar={setAuxToolbar}/>;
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

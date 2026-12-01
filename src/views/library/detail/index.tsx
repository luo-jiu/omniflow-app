import WelcomeView from '@/features/file-viewer/components/welcome-view';
import { useWorkspaceTabWindows } from '@/features/workspace-tabs/use-workspace-tab-windows';
import { WorkspaceContent } from '@/features/workspace-tabs/WorkspaceContent';
import { WorkspaceRail, WorkspaceWindowBody, type WorkspaceWindowProps } from '@/features/workspace-tabs/WorkspaceWindowView';
import { focusedContent, activateWorkspaceTab, beginWorkspaceSplit, getWorkspaceSplitState, locateWorkspaceTab, openWorkspaceContent, replaceWorkspaceContent, removeWorkspaceSplit, swapWorkspaceSplit } from '@/features/workspace-tabs/layout';
import { controlWorkspaceTabWindow } from '@/service/workspace-tab-windows';
import AuxiliaryWorkspaceWindow from './AuxiliaryWorkspaceWindow';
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
import {
  IconPlus,
  IconClose,
  IconArrowLeft,
  IconArrowRight,
  IconMore,
  IconEdit,
} from "@douyinfe/semi-icons";
import { Avatar, Input, Modal, Popover, Select, Toast } from '@douyinfe/semi-ui';
import ContextMenu, { type ContextMenuItem } from "@/components/ui/context-menu";
import { beginDocumentDragSession } from '@/components/ui/document-drag-session';
import EmbeddedBrowserPanel, { type EmbeddedBrowserHandle } from "@/features/embedded-browser/components/EmbeddedBrowserPanel";
import { subscribeWebUrlRequests } from '@/features/embedded-browser/services/embedded-browser-navigation';
import { normalizeWebUrl } from '@/shared/web-url';
import EmbeddedBrowserAutoFillBar from "@/features/embedded-browser/passwords/components/EmbeddedBrowserAutoFillBar";
import EmbeddedBrowserPasswordSaveBar from "@/features/embedded-browser/passwords/components/EmbeddedBrowserPasswordSaveBar";
import { subscribeCredentialAutoFilled, subscribeCredentialCaptured } from "@/features/embedded-browser/passwords/services/embedded-browser-password.api";
import BrowserWorkspaceDownloads from './BrowserWorkspaceDownloads';
import EmbeddedBrowserResourcePanel from "@/features/embedded-browser/resources/components/EmbeddedBrowserResourcePanel";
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
  moveBrowserBookmark,
  updateBrowserBookmark,
  type BrowserBookmarkItem,
  type BrowserBookmarkKind,
  type BrowserBookmarkMatchResult,
} from "@/features/embedded-browser/services/browser-bookmark.api";
import {
  buildBookmarkParentOptions,
  collectBookmarkFolderIds,
  collectURLBookmarkItems,
  getDefaultBookmarkTitle,
  getPersistableBookmarkIconUrl,
  isURLBookmark,
  replaceBookmarkIconInTree,
  resolveVisibleBookmarkCount,
  ROOT_BOOKMARK_PARENT_VALUE,
} from "@/features/embedded-browser/bookmarks/tree";
import {
  cacheResolvedFaviconDataUrl,
} from "@/features/embedded-browser/services/favicon-cache";
import { getFileLink } from '@/features/file-explorer/services/file.api';
import { resolveBrowserFileMapping } from '@/features/browser-file-mappings/services/browser-file-mapping.api';
import { getAppPopupContainer } from '@/utils/popup-container';
import { getDesktopPlatform } from '@/platform';
import { useAuth } from '@/hooks/useAuth';
import AgentWorkspace from '@/features/agent/AgentWorkspace';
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
  type LibraryDetailWorkspaceState,
  type SearchWorkspaceMode,
  type WorkspaceDisplayMode,
} from "@/features/library-workspace/workspace-state";
import type { FileViewerFileType } from '@/shared/file-viewer-types';
import { resolveFileTabId, type FileViewerOpenOptions } from '@/contexts/file-viewer.context';
import { resolveFileViewerReturnOptions } from '@/contexts/file-viewer-return-target';
import {
  BOOKMARK_TOOLBAR_HORIZONTAL_PADDING,
  MAX_BROWSER_RESOURCE_PANEL_WIDTH,
  MIN_BROWSER_RESOURCE_PANEL_WIDTH,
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
  BookmarkContextMenuLayer,
  BookmarkManagerContent,
  BookmarkToolbar,
  BrowserWorkspace,
  BrowserWorkspaceAside,
  BrowserWorkspaceAsideResizeHandle,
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
  createBrowserSettingsTab,
  createEmptyBrowserTab,
  isBrowserSettingsTab,
  reorderBrowserTabs,
  updateBrowserTabList,
} from './browser-tabs';
import {
  BookmarkVisual,
  BrowserTabVisual,
} from './bookmark-visuals';
import {
  getBookmarkIconDisplaySignature,
  getBookmarkManagerMeta,
  type BookmarkIconDisplayEntry,
} from './bookmark-visual-helpers';

type LibraryPanelTab = SystemWorkspaceView | FileLabelOrderKey;

function isLabelTab(tab: LibraryPanelTab | null): tab is FileLabelOrderKey {
  return typeof tab === 'number' || Boolean(findFileLabelPreset(tab));
}

function panelTabId(tab: LibraryPanelTab) {
  return isLabelTab(tab) ? `file-label:${tab}` : `system:${tab}`;
}

type BookmarkContextMenuState = {
  item: BrowserBookmarkItem | null;
  x: number;
  y: number;
} | null;

type BookmarkDropTarget = {
  bookmarkId: number | null;
  position: 'before' | 'after' | 'inside' | 'end';
} | null;

type BookmarkMenuDropTarget = {
  bookmarkId: number;
  parentId: number | null;
  position: 'before' | 'after' | 'inside';
} | null;

type BookmarkEditDraft = {
  item: BrowserBookmarkItem | null;
  kind: BrowserBookmarkKind;
  parentId: number | null;
  title: string;
  url: string;
  iconUrl: string;
} | null;

const LibraryDetailContent: React.FC<{ libraryId: number }> = ({ libraryId }) => {
  const { user } = useAuth();
  const libraryTitle = useLibraryTitle(libraryId);
  const isWindows = getDesktopPlatform() === 'windows';
  const displayName = user?.nickname || user?.username || '未登录';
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
  const browserResourcePanelRef = React.useRef<HTMLDivElement>(null);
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
  const browserTabsListRef = React.useRef<HTMLDivElement | null>(null);
  const browserTabButtonRefMap = React.useRef<Map<string, HTMLButtonElement>>(new Map());
  const bookmarkToolbarRef = React.useRef<HTMLDivElement | null>(null);
  const bookmarkBarListRef = React.useRef<HTMLDivElement | null>(null);
  const bookmarkButtonRefMap = React.useRef<Map<number, HTMLButtonElement>>(new Map());
  const bookmarkMenuItemRefMap = React.useRef<Map<number, HTMLDivElement>>(new Map());
  const pendingBrowserTabDragRef = React.useRef<{ started: boolean; tabId: string } | null>(null);
  const browserTabMouseMoveListenerRef = React.useRef<((event: MouseEvent) => void) | null>(null);
  const browserTabMouseUpListenerRef = React.useRef<((event: MouseEvent) => void) | null>(null);
  const browserTabClickBlockUntilRef = React.useRef(0);
  const bookmarkIconHydrateKeysRef = React.useRef<Set<string>>(new Set());
  const bookmarkIconSyncKeyRef = React.useRef('');
  const pendingBookmarkDragRef = React.useRef<{ bookmarkId: number; started: boolean } | null>(null);
  const bookmarkMouseMoveListenerRef = React.useRef<((event: MouseEvent) => void) | null>(null);
  const bookmarkMouseUpListenerRef = React.useRef<((event: MouseEvent) => void) | null>(null);
  const bookmarkClickBlockUntilRef = React.useRef(0);
  const pendingBookmarkMenuDragRef = React.useRef<{ bookmarkId: number; parentId: number | null; started: boolean } | null>(null);
  const bookmarkMenuMouseMoveListenerRef = React.useRef<((event: MouseEvent) => void) | null>(null);
  const bookmarkMenuMouseUpListenerRef = React.useRef<((event: MouseEvent) => void) | null>(null);
  const bookmarkMenuClickBlockUntilRef = React.useRef(0);
  const previousActiveBrowserTabIdRef = React.useRef<string | null>(null);
  const previousBrowserTabCountRef = React.useRef(0);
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
  const [activeBrowserTabId, setActiveBrowserTabId] = React.useState<string | null>(initialWorkspaceState.activeBrowserTabId);
  const [draggingBrowserTabId, setDraggingBrowserTabId] = React.useState<string | null>(null);
  const [browserTabsScrollMode, setBrowserTabsScrollMode] = React.useState(false);
  const [bookmarks, setBookmarks] = React.useState<BrowserBookmarkItem[]>([]);
  const [bookmarkIconDisplayUrls, setBookmarkIconDisplayUrls] = React.useState<Record<number, BookmarkIconDisplayEntry>>({});
  const [bookmarkMatch, setBookmarkMatch] = React.useState<BrowserBookmarkMatchResult>({ matched: false, bookmark: null });
  const [bookmarkBarVisible, setBookmarkBarVisible] = React.useState(true);
  const [visibleBookmarkCount, setVisibleBookmarkCount] = React.useState<number>(999);
  const [bookmarkContextMenu, setBookmarkContextMenu] = React.useState<BookmarkContextMenuState>(null);
  const [bookmarkEditDraft, setBookmarkEditDraft] = React.useState<BookmarkEditDraft>(null);
  const [bookmarkManagerOpen, setBookmarkManagerOpen] = React.useState(false);
  const [collapsedBookmarkFolderIds, setCollapsedBookmarkFolderIds] = React.useState<number[]>([]);
  const [draggingBookmarkId, setDraggingBookmarkId] = React.useState<number | null>(null);
  const [bookmarkDropTarget, setBookmarkDropTarget] = React.useState<BookmarkDropTarget>(null);
  const [bookmarkMenuDropTarget, setBookmarkMenuDropTarget] = React.useState<BookmarkMenuDropTarget>(null);
  const [pendingBrowserFileOpenByTabId, setPendingBrowserFileOpenByTabId] = React.useState<Record<string, {
    fileName: string;
    sourceUrl: string;
  }>>({});
  const [browserTabDropTarget, setBrowserTabDropTarget] = React.useState<{
    position: 'before' | 'after';
    tabId: string;
  } | null>(null);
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
  const { current: layoutRef, change: changeLayout } = workspace;
  const routeOpen = React.useCallback((id: string, windowId = 'main', replaceId?: string | null) => {
    changeLayout(layout => replaceId ? replaceWorkspaceContent(layout, windowId, replaceId, id) : openWorkspaceContent(layout, windowId, id));
    const target = locateWorkspaceTab(layoutRef.current, id)?.windowId ?? windowId;
    if (target !== windowId) controlWorkspaceTabWindow(target, 'focus');
    return target;
  }, [changeLayout, layoutRef]);
  const mainGroup = workspace.layout.windows.main.tabs.find(group => group.id === workspace.layout.windows.main.activeId);
  const mainContentId = mainGroup ? focusedContent(mainGroup) : null;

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
  const latestBrowserResourcePanelWidthRef = React.useRef<number>(browserResourcePanelWidth);
  const detailWrapperRef = React.useRef<HTMLDivElement>(null);
  const sidePanelMotion = useSidePanelMotion(
    sidePanelRef, sidePanelCollapsed, sidePanelMotionSyncSignal,
  );
  const resizeMoveHandlerRef = React.useRef<((event: MouseEvent) => void) | null>(null);
  const resizeUpHandlerRef = React.useRef<(() => void) | null>(null);
  const browserResourcePanelResizeMoveHandlerRef = React.useRef<((event: MouseEvent) => void) | null>(null);
  const browserResourcePanelResizeUpHandlerRef = React.useRef<(() => void) | null>(null);
  const sidePanelResizePreviewFrameRef = React.useRef<number | null>(null);
  const pendingSidePanelVisualWidthRef = React.useRef(sidePanelVisualWidth);
  const sidePanelDocumentDragReleaseRef = React.useRef<(() => void) | null>(null);
  const browserResourcePanelDocumentDragReleaseRef = React.useRef<(() => void) | null>(null);

  const activeBrowserTab = React.useMemo(() => {
    if (!activeBrowserTabId) {
      return null;
    }
    return browserTabs.find((tab) => tab.id === activeBrowserTabId) ?? null;
  }, [activeBrowserTabId, browserTabs]);
  const activeBrowserTabIsSettings = isBrowserSettingsTab(activeBrowserTab);
  const [browserSettingsSection, setBrowserSettingsSection] = React.useState<BrowserSettingsSection | null>(null);
  const [pendingCredential, setPendingCredential] = React.useState<{
    credentialRequestId: string
    domain: string
    username: string
    tabId: string
  } | null>(null);
  React.useEffect(() => {
    return subscribeCredentialCaptured((payload) => {
      if (payload.tabId && payload.tabId === activeBrowserTabId) {
        setPendingCredential({
          credentialRequestId: payload.credentialRequestId,
          domain: payload.domain,
          username: payload.username,
          tabId: payload.tabId,
        })
      }
    })
  }, [activeBrowserTabId])
  const [autoFilledCredential, setAutoFilledCredential] = React.useState<{
    tabId: string
    domain: string
    filledUsername: string
    alternatives: Array<{ id: string; username: string }>
  } | null>(null);
  React.useEffect(() => {
    return subscribeCredentialAutoFilled((payload) => {
      if (payload.tabId && payload.tabId === activeBrowserTabId) {
        setAutoFilledCredential({
          tabId: payload.tabId,
          domain: payload.domain,
          filledUsername: payload.filledUsername,
          alternatives: payload.alternatives,
        })
      }
    })
  }, [activeBrowserTabId])
  React.useEffect(() => {
    setPendingCredential(null)
    setAutoFilledCredential(null)
  }, [activeBrowserTabId])
  const getPreferredBrowserPageTabId = React.useCallback(() => {
    const activePageTabId = (
      activeBrowserTabId
      && browserTabs.some((tab) => tab.id === activeBrowserTabId && !isBrowserSettingsTab(tab))
    )
      ? activeBrowserTabId
      : null;
    if (activePageTabId) {
      return activePageTabId;
    }
    for (let index = browserTabs.length - 1; index >= 0; index -= 1) {
      const candidate = browserTabs[index];
      if (!isBrowserSettingsTab(candidate)) {
        return candidate.id;
      }
    }
    return null;
  }, [activeBrowserTabId, browserTabs]);

  const faviconCacheOwnerKey = React.useMemo(() => {
    const userId = Number(user?.id);
    if (Number.isFinite(userId) && userId > 0) {
      return `user:${userId}`;
    }
    const username = String(user?.username || '').trim();
    return username ? `user:${username}` : '';
  }, [user?.id, user?.username]);

  const bookmarkFolderIds = React.useMemo(() => collectBookmarkFolderIds(bookmarks), [bookmarks]);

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

  const bookmarkParentOptions = React.useMemo(
    () => buildBookmarkParentOptions(bookmarks, bookmarkEditDraft?.item ?? null),
    [bookmarkEditDraft?.item, bookmarks],
  );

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

  const cleanupBrowserResourcePanelResizeListeners = React.useCallback(() => {
    if (browserResourcePanelResizeMoveHandlerRef.current) {
      document.removeEventListener("mousemove", browserResourcePanelResizeMoveHandlerRef.current);
      browserResourcePanelResizeMoveHandlerRef.current = null;
    }
    if (browserResourcePanelResizeUpHandlerRef.current) {
      document.removeEventListener("mouseup", browserResourcePanelResizeUpHandlerRef.current);
      browserResourcePanelResizeUpHandlerRef.current = null;
    }
    browserResourcePanelDocumentDragReleaseRef.current?.();
    browserResourcePanelDocumentDragReleaseRef.current = null;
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

  const openWebUrl = React.useCallback((input: string) => {
    const url = normalizeWebUrl(input);
    if (!url) return;
    const next = createEmptyBrowserTab();
    setBrowserTabs((prev) => [...prev, { ...next.tab, title: url, url }]);
    setActiveBrowserTabId(next.id);
    setBrowserModeOpen(true);
    setBookmarkBarVisible(false);
    setWorkspaceDisplayMode('browser');
    setBrowserInput(url);
    setSearchMode('web');
  }, []);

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
    latestBrowserResourcePanelWidthRef.current = restoredWidth;
    setBrowserResourcePanelWidth(restoredWidth);
    setBrowserResourcePanelVisible(false);
  }, [libraryId]);

  React.useEffect(() => {
    return () => {
      cleanupResizeListeners();
    };
  }, [cleanupResizeListeners]);

  React.useEffect(() => {
    return () => {
      cleanupBrowserResourcePanelResizeListeners();
    };
  }, [cleanupBrowserResourcePanelResizeListeners]);

  React.useEffect(() => {
    setCollapsedBookmarkFolderIds((current) => current.filter((id) => bookmarkFolderIds.includes(id)));
  }, [bookmarkFolderIds]);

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

  const handleBrowserResourcePanelResizeMouseDown = React.useCallback((event: React.MouseEvent) => {
    event.preventDefault();
    cleanupBrowserResourcePanelResizeListeners();
    const startX = event.clientX;
    const startWidth = browserResourcePanelRef.current?.offsetWidth || browserResourcePanelWidth;

    const onMouseMove = (moveEvent: MouseEvent) => {
      if (!browserResourcePanelRef.current) {
        return;
      }
      const nextWidth = Math.max(
        MIN_BROWSER_RESOURCE_PANEL_WIDTH,
        Math.min(
          MAX_BROWSER_RESOURCE_PANEL_WIDTH,
          startWidth - (moveEvent.clientX - startX),
        ),
      );
      browserResourcePanelRef.current.style.width = `${nextWidth}px`;
      latestBrowserResourcePanelWidthRef.current = nextWidth;
    };

    const onMouseUp = () => {
      const finalWidth = Math.floor(latestBrowserResourcePanelWidthRef.current);
      setBrowserResourcePanelWidth(finalWidth);
      saveBrowserResourcePanelWidth(libraryId, finalWidth);
      cleanupBrowserResourcePanelResizeListeners();
    };

    browserResourcePanelResizeMoveHandlerRef.current = onMouseMove;
    browserResourcePanelResizeUpHandlerRef.current = onMouseUp;
    browserResourcePanelDocumentDragReleaseRef.current = beginDocumentDragSession('col-resize');
    document.addEventListener("mousemove", onMouseMove);
    document.addEventListener("mouseup", onMouseUp);
  }, [
    browserResourcePanelWidth,
    cleanupBrowserResourcePanelResizeListeners,
    libraryId,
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
  const viewerReturnLabel = activeGalleryGridReturn ? '返回图集' : '返回上一级';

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
    try {
      const tree = await fetchBrowserBookmarkTree();
      setBookmarks(tree);
    } catch (error: any) {
      Toast.error(error?.message || '书签加载失败');
    }
  }, []);

  const refreshBookmarkMatch = React.useCallback(async (rawUrl: string) => {
    const normalizedUrl = String(rawUrl || '').trim();
    if (!normalizedUrl) {
      setBookmarkMatch({ matched: false, bookmark: null });
      return;
    }
    try {
      const result = await matchBrowserBookmark(normalizedUrl);
      setBookmarkMatch(result);
    } catch {
      setBookmarkMatch({ matched: false, bookmark: null });
    }
  }, []);

  const openBookmarkEdit = React.useCallback((item: BrowserBookmarkItem) => {
    setBookmarkEditDraft({
      item,
      kind: item.kind,
      parentId: item.parentId ?? null,
      title: item.title || '',
      url: item.url || '',
      iconUrl: getPersistableBookmarkIconUrl(item.iconUrl),
    });
  }, []);

  const openBookmarkCreate = React.useCallback((kind: BrowserBookmarkKind, parentId: number | null = null) => {
    const activeUrl = activeBrowserTab?.url || browserInput;
    if (parentId != null) {
      setCollapsedBookmarkFolderIds((current) => current.filter((id) => id !== parentId));
    }
    setBookmarkEditDraft({
      item: null,
      kind,
      parentId,
      title: kind === 'url' && activeUrl ? getDefaultBookmarkTitle(activeUrl, activeBrowserTab?.title) : '',
      url: kind === 'url' ? activeUrl : '',
      iconUrl: kind === 'url' && activeUrl ? getPersistableBookmarkIconUrl(activeBrowserTab?.iconSourceUrl) : '',
    });
  }, [activeBrowserTab, browserInput]);

  const closeBookmarkContextMenu = React.useCallback(() => {
    setBookmarkContextMenu(null);
  }, []);

  const saveBookmarkEditDraft = React.useCallback(async () => {
    if (!bookmarkEditDraft) {
      return;
    }
    const title = bookmarkEditDraft.title.trim();
    if (!title) {
      Toast.warning('请输入书签名称');
      return;
    }
    const normalizedUrl = bookmarkEditDraft.url.trim();
    const normalizedIconUrl = getPersistableBookmarkIconUrl(bookmarkEditDraft.iconUrl);
    if (bookmarkEditDraft.kind === 'url' && !normalizedUrl) {
      Toast.warning('请输入网址');
      return;
    }
    const shouldInvalidateDisplayIcon = Boolean(
      bookmarkEditDraft.kind === 'url'
      && bookmarkEditDraft.item
      && (
        normalizedUrl !== String(bookmarkEditDraft.item.url || '').trim()
        || normalizedIconUrl !== getPersistableBookmarkIconUrl(bookmarkEditDraft.item.iconUrl)
      )
    );
    try {
      if (bookmarkEditDraft.item) {
        await updateBrowserBookmark(bookmarkEditDraft.item.id, {
          title,
          ...(bookmarkEditDraft.kind === 'url' ? { url: normalizedUrl } : {}),
          iconUrl: normalizedIconUrl,
        });
        const currentParentId = bookmarkEditDraft.item.parentId ?? null;
        if (bookmarkEditDraft.parentId !== currentParentId) {
          await moveBrowserBookmark(bookmarkEditDraft.item.id, {
            parentId: bookmarkEditDraft.parentId,
          });
        }
        Toast.success('书签已更新');
      } else {
        await createBrowserBookmark({
          parentId: bookmarkEditDraft.parentId,
          kind: bookmarkEditDraft.kind,
          title,
          url: bookmarkEditDraft.kind === 'url' ? normalizedUrl : null,
          iconUrl: normalizedIconUrl || null,
        });
        Toast.success(bookmarkEditDraft.kind === 'folder' ? '文件夹已创建' : '书签已创建');
      }
      if (shouldInvalidateDisplayIcon && bookmarkEditDraft.item) {
        invalidateBookmarkDisplayIcon(bookmarkEditDraft.item.id);
      }
      setBookmarkEditDraft(null);
      await reloadBookmarks();
      await refreshBookmarkMatch(activeBrowserTab?.url || '');
    } catch (error: any) {
      Toast.error(error?.message || '书签保存失败');
    }
  }, [activeBrowserTab, bookmarkEditDraft, invalidateBookmarkDisplayIcon, refreshBookmarkMatch, reloadBookmarks]);

  const removeBookmark = React.useCallback(async (item: BrowserBookmarkItem) => {
    try {
      await deleteBrowserBookmark(item.id);
      Toast.success('书签已删除');
      await reloadBookmarks();
      await refreshBookmarkMatch(activeBrowserTab?.url || '');
    } catch (error: any) {
      Toast.error(error?.message || '书签删除失败');
    }
  }, [activeBrowserTab, refreshBookmarkMatch, reloadBookmarks]);

  const toggleActiveBookmark = React.useCallback(async () => {
    const activeUrl = activeBrowserTab?.url || browserInput;
    const normalizedUrl = String(activeUrl || '').trim();
    if (!normalizedUrl) {
      Toast.warning('当前没有可收藏的网址');
      return;
    }
    try {
      const title = getDefaultBookmarkTitle(normalizedUrl, activeBrowserTab?.title);
      const created = await createBrowserBookmark({
        kind: 'url',
        title,
        url: normalizedUrl,
        iconUrl: getPersistableBookmarkIconUrl(activeBrowserTab?.iconSourceUrl) || null,
      });
      if (activeBrowserTab?.iconUrl) {
        setBookmarkIconDisplayUrls((current) => ({
          ...current,
          [created.id]: {
            dataUrl: activeBrowserTab.iconUrl as string,
            signature: getBookmarkIconDisplaySignature(created),
          },
        }));
      }
      setBookmarkMatch({ matched: true, bookmark: created });
      Toast.success(bookmarkMatch.matched ? '已追加到书签栏' : '已加入书签栏');
      await reloadBookmarks();
    } catch (error: any) {
      Toast.error(error?.message || '收藏操作失败');
    }
  }, [activeBrowserTab, bookmarkMatch.matched, browserInput, reloadBookmarks]);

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
          url: nextUrl,
        },
      ]);
      void window.electronEmbeddedBrowser.openTab(targetTabId);
    } else {
      setBrowserTabs((prev) => updateBrowserTabList(prev, targetTabId!, (tab) => ({
        ...tab,
        title: item.title || tab.title || nextUrl,
        url: nextUrl,
      })));
    }
    setActiveBrowserTabId(targetTabId);
    setBrowserInput(nextUrl);
    setBrowserModeOpen(true);
    setBookmarkBarVisible(false);
    setWorkspaceDisplayMode('browser');
    setSearchMode('web');
    window.requestAnimationFrame(() => {
      if (targetTabId) {
        browserRef.current?.navigate(targetTabId, nextUrl);
      }
    });
  }, [getPreferredBrowserPageTabId, normalizeBrowserUrl]);

  const buildBookmarkContextMenuItems = React.useCallback((item: BrowserBookmarkItem | null): ContextMenuItem[] => {
    const items: ContextMenuItem[] = [];
    if (item) {
      items.push({
        key: 'edit',
        label: '编辑',
        icon: <IconEdit />,
        onClick: () => openBookmarkEdit(item),
      });
      if (item.kind === 'folder') {
        items.push({
          key: 'new-url-inside',
          label: '新建书签',
          onClick: () => openBookmarkCreate('url', item.id),
        });
        items.push({
          key: 'new-folder-inside',
          label: '新建文件夹',
          onClick: () => openBookmarkCreate('folder', item.id),
        });
      }
      items.push({ key: 'divider-item', type: 'divider' });
      items.push({
        key: 'delete',
        label: '删除',
        danger: true,
        onClick: () => {
          void removeBookmark(item);
        },
      });
    } else {
      items.push({
        key: 'new-url',
        label: '新建书签',
        onClick: () => openBookmarkCreate('url'),
      });
      items.push({
        key: 'new-folder',
        label: '新建文件夹',
        onClick: () => openBookmarkCreate('folder'),
      });
    }
    items.push({ key: 'divider-manager', type: 'divider' });
    items.push({
      key: 'manager',
      label: '书签管理',
      onClick: () => setBookmarkManagerOpen(true),
    });
    return items;
  }, [openBookmarkCreate, openBookmarkEdit, removeBookmark]);

  const toggleBookmarkFolderCollapsed = React.useCallback((folderId: number) => {
    setCollapsedBookmarkFolderIds((current) => (
      current.includes(folderId)
        ? current.filter((id) => id !== folderId)
        : [...current, folderId]
    ));
  }, []);

  const expandAllBookmarkFolders = React.useCallback(() => {
    setCollapsedBookmarkFolderIds([]);
  }, []);

  const collapseAllBookmarkFolders = React.useCallback(() => {
    setCollapsedBookmarkFolderIds(bookmarkFolderIds);
  }, [bookmarkFolderIds]);

  const detachBookmarkDragListeners = React.useCallback(() => {
    if (bookmarkMouseMoveListenerRef.current) {
      window.removeEventListener('mousemove', bookmarkMouseMoveListenerRef.current);
      bookmarkMouseMoveListenerRef.current = null;
    }
    if (bookmarkMouseUpListenerRef.current) {
      window.removeEventListener('mouseup', bookmarkMouseUpListenerRef.current);
      bookmarkMouseUpListenerRef.current = null;
    }
  }, []);

  const clearBookmarkDragState = React.useCallback(() => {
    pendingBookmarkDragRef.current = null;
    setDraggingBookmarkId(null);
    setBookmarkDropTarget(null);
    detachBookmarkDragListeners();
  }, [detachBookmarkDragListeners]);

  const detachBookmarkMenuDragListeners = React.useCallback(() => {
    if (bookmarkMenuMouseMoveListenerRef.current) {
      window.removeEventListener('mousemove', bookmarkMenuMouseMoveListenerRef.current);
      bookmarkMenuMouseMoveListenerRef.current = null;
    }
    if (bookmarkMenuMouseUpListenerRef.current) {
      window.removeEventListener('mouseup', bookmarkMenuMouseUpListenerRef.current);
      bookmarkMenuMouseUpListenerRef.current = null;
    }
  }, []);

  const clearBookmarkMenuDragState = React.useCallback(() => {
    pendingBookmarkMenuDragRef.current = null;
    setBookmarkMenuDropTarget(null);
    setBookmarkDropTarget(null);
    detachBookmarkMenuDragListeners();
  }, [detachBookmarkMenuDragListeners]);

  const resolveBookmarkDropTarget = React.useCallback((
    clientX: number,
    draggedBookmarkId: number,
  ): BookmarkDropTarget => {
    const visibleRoots = bookmarks.slice(0, Math.min(visibleBookmarkCount, bookmarks.length));
    const candidateItems = visibleRoots.filter((item) => item.id !== draggedBookmarkId);
    if (candidateItems.length === 0) {
      return null;
    }

    let nearest: { bookmarkId: number; distance: number; position: 'before' | 'after' | 'inside' } | null = null;
    for (const item of candidateItems) {
      const button = bookmarkButtonRefMap.current.get(item.id);
      if (!button) {
        continue;
      }
      const rect = button.getBoundingClientRect();
      const midpoint = rect.left + rect.width / 2;
      const folderInsideLeft = rect.left + rect.width * 0.28;
      const folderInsideRight = rect.right - rect.width * 0.28;
      const position: 'before' | 'after' | 'inside' = item.kind === 'folder' && clientX >= folderInsideLeft && clientX <= folderInsideRight
        ? 'inside'
        : (clientX < midpoint ? 'before' : 'after');
      const distance = position === 'inside'
        ? Math.abs(clientX - midpoint) * 0.25
        : (clientX >= rect.left && clientX <= rect.right
          ? Math.abs(clientX - midpoint) * 0.5
          : Math.min(Math.abs(clientX - rect.left), Math.abs(clientX - rect.right)) + rect.width / 2);
      if (!nearest || distance < nearest.distance) {
        nearest = { bookmarkId: item.id, distance, position };
      }
    }
    return nearest ? { bookmarkId: nearest.bookmarkId, position: nearest.position } : null;
  }, [bookmarks, visibleBookmarkCount]);

  const moveRootBookmark = React.useCallback(async (
    draggedBookmarkId: number,
    target: Exclude<BookmarkDropTarget, null>,
  ) => {
    try {
      await moveBrowserBookmark(draggedBookmarkId, {
        parentId: target.position === 'inside' ? target.bookmarkId : null,
        beforeId: target.position === 'before' ? target.bookmarkId : null,
        afterId: target.position === 'after' || target.position === 'end' ? target.bookmarkId : null,
      });
      await reloadBookmarks();
    } catch (error: any) {
      Toast.error(error?.message || '书签移动失败');
    }
  }, [reloadBookmarks]);

  const resolveBookmarkBarDropTarget = React.useCallback((
    clientX: number,
    clientY: number,
    draggedBookmarkId: number,
  ): BookmarkDropTarget => {
    const container = bookmarkBarListRef.current;
    if (!container) {
      return null;
    }
    const rect = container.getBoundingClientRect();
    const verticalMargin = 16;
    const horizontalMargin = 12;
    if (
      clientY < rect.top - verticalMargin
      || clientY > rect.bottom + verticalMargin
      || clientX < rect.left - horizontalMargin
      || clientX > rect.right + horizontalMargin
    ) {
      return null;
    }

    const visibleRoots = bookmarks.slice(0, Math.min(visibleBookmarkCount, bookmarks.length));
    const candidateItems = visibleRoots.filter((item) => item.id !== draggedBookmarkId);
    if (!candidateItems.length) {
      return { bookmarkId: null, position: 'end' };
    }

    const nearest = resolveBookmarkDropTarget(clientX, draggedBookmarkId);
    if (nearest) {
      return nearest;
    }
    const lastVisible = candidateItems[candidateItems.length - 1];
    return {
      bookmarkId: lastVisible?.id ?? null,
      position: 'end',
    };
  }, [bookmarks, resolveBookmarkDropTarget, visibleBookmarkCount]);

  const resolveBookmarkMenuDropTarget = React.useCallback((
    clientX: number,
    clientY: number,
    parentId: number | null,
    siblings: BrowserBookmarkItem[],
    draggedBookmarkId: number,
  ): BookmarkMenuDropTarget => {
    const candidateItems = siblings.filter((item) => item.id !== draggedBookmarkId);
    if (!candidateItems.length) {
      return null;
    }
    let nearest: { bookmarkId: number; distance: number; position: 'before' | 'after' | 'inside' } | null = null;
    let minTop = Number.POSITIVE_INFINITY;
    let maxBottom = Number.NEGATIVE_INFINITY;
    let minLeft = Number.POSITIVE_INFINITY;
    let maxRight = Number.NEGATIVE_INFINITY;
    for (const item of candidateItems) {
      const element = bookmarkMenuItemRefMap.current.get(item.id);
      if (!element) {
        continue;
      }
      const rect = element.getBoundingClientRect();
      minTop = Math.min(minTop, rect.top);
      maxBottom = Math.max(maxBottom, rect.bottom);
      minLeft = Math.min(minLeft, rect.left);
      maxRight = Math.max(maxRight, rect.right);
      const midpoint = rect.top + rect.height / 2;
      const folderInsideLeft = rect.left + rect.width * 0.24;
      const folderInsideRight = rect.right - rect.width * 0.2;
      const position: 'before' | 'after' | 'inside' = item.kind === 'folder'
        && clientX >= folderInsideLeft
        && clientX <= folderInsideRight
        && clientY >= rect.top
        && clientY <= rect.bottom
        ? 'inside'
        : (clientY < midpoint ? 'before' : 'after');
      const distance = position === 'inside'
        ? Math.abs(clientY - midpoint) * 0.2
        : (clientY >= rect.top && clientY <= rect.bottom
          ? Math.abs(clientY - midpoint) * 0.5
          : Math.min(Math.abs(clientY - rect.top), Math.abs(clientY - rect.bottom)) + rect.height / 2);
      if (!nearest || distance < nearest.distance) {
        nearest = { bookmarkId: item.id, distance, position };
      }
    }
    if (!Number.isFinite(minTop) || !Number.isFinite(maxBottom) || !Number.isFinite(minLeft) || !Number.isFinite(maxRight)) {
      return null;
    }
    const verticalMargin = 10;
    const horizontalMargin = 16;
    if (
      clientY < minTop - verticalMargin
      || clientY > maxBottom + verticalMargin
      || clientX < minLeft - horizontalMargin
      || clientX > maxRight + horizontalMargin
    ) {
      return null;
    }
    return nearest ? { bookmarkId: nearest.bookmarkId, parentId, position: nearest.position } : null;
  }, []);

  const moveBookmarkWithinFolder = React.useCallback(async (
    draggedBookmarkId: number,
    target: Exclude<BookmarkMenuDropTarget, null>,
  ) => {
    try {
      await moveBrowserBookmark(draggedBookmarkId, {
        parentId: target.position === 'inside' ? target.bookmarkId : target.parentId,
        beforeId: target.position === 'before' ? target.bookmarkId : null,
        afterId: target.position === 'after' ? target.bookmarkId : null,
      });
      await reloadBookmarks();
    } catch (error: any) {
      Toast.error(error?.message || '书签移动失败');
    }
  }, [reloadBookmarks]);

  const buildBookmarkFolderMenuItems = React.useCallback((items: BrowserBookmarkItem[], parentId: number | null = null): ContextMenuItem[] => {
    if (!items.length) {
      return [{ key: 'empty', type: 'title', label: '空文件夹' }];
    }
    return items.map((item) => {
      const renderDraggableItem = (content: React.ReactNode, onSelect?: () => void) => {
        const isDropTarget = bookmarkMenuDropTarget?.bookmarkId === item.id && bookmarkMenuDropTarget.parentId === parentId;
        const boxShadow = isDropTarget && bookmarkMenuDropTarget?.position !== 'inside'
          ? (bookmarkMenuDropTarget?.position === 'before'
            ? 'inset 0 2px 0 var(--semi-color-primary)'
            : 'inset 0 -2px 0 var(--semi-color-primary)')
          : undefined;
        const background = isDropTarget && bookmarkMenuDropTarget?.position === 'inside'
          ? 'var(--semi-color-primary-light-default)'
          : undefined;
        const border = isDropTarget && bookmarkMenuDropTarget?.position === 'inside'
          ? '1px solid var(--semi-color-primary)'
          : '1px solid transparent';
        return (
          <div
            ref={(element) => {
              if (element) {
                bookmarkMenuItemRefMap.current.set(item.id, element);
              } else {
                bookmarkMenuItemRefMap.current.delete(item.id);
              }
            }}
            style={{ background, border, borderRadius: 8, boxShadow }}
            onClickCapture={() => {
              if (!onSelect) {
                return;
              }
              if (Date.now() < bookmarkMenuClickBlockUntilRef.current) {
                return;
              }
              onSelect();
            }}
            onClick={() => {
              // noop: click is handled in capture phase so the wrapped menu item
              // cannot swallow it before navigation fires.
            }}
            onMouseDown={(event) => {
              if (event.button !== 0) {
                return;
              }
              pendingBookmarkMenuDragRef.current = {
                bookmarkId: item.id,
                parentId,
                started: false,
              };
              setBookmarkMenuDropTarget(null);
              detachBookmarkMenuDragListeners();

              const handleMouseMove = (moveEvent: MouseEvent) => {
                const pending = pendingBookmarkMenuDragRef.current;
                if (!pending || pending.bookmarkId !== item.id) {
                  return;
                }
                if (!pending.started) {
                  if (Math.abs(moveEvent.clientY - event.clientY) < 6) {
                    return;
                  }
                  pending.started = true;
                  bookmarkMenuClickBlockUntilRef.current = Date.now() + 180;
                }
                const rootDropTarget = resolveBookmarkBarDropTarget(moveEvent.clientX, moveEvent.clientY, item.id);
                setBookmarkDropTarget(rootDropTarget);
                if (rootDropTarget) {
                  setBookmarkMenuDropTarget(null);
                  return;
                }
                setBookmarkMenuDropTarget(resolveBookmarkMenuDropTarget(moveEvent.clientX, moveEvent.clientY, parentId, items, item.id));
              };

              const handleMouseUp = (upEvent: MouseEvent) => {
                const pending = pendingBookmarkMenuDragRef.current;
                if (pending?.started) {
                  const rootDropTarget = resolveBookmarkBarDropTarget(upEvent.clientX, upEvent.clientY, item.id);
                  if (rootDropTarget) {
                    void moveRootBookmark(item.id, rootDropTarget);
                    clearBookmarkMenuDragState();
                    return;
                  }
                  const finalDropTarget = resolveBookmarkMenuDropTarget(upEvent.clientX, upEvent.clientY, parentId, items, item.id);
                  if (finalDropTarget) {
                    void moveBookmarkWithinFolder(item.id, finalDropTarget);
                  }
                }
                clearBookmarkMenuDragState();
              };

              bookmarkMenuMouseMoveListenerRef.current = handleMouseMove;
              bookmarkMenuMouseUpListenerRef.current = handleMouseUp;
              window.addEventListener('mousemove', handleMouseMove);
              window.addEventListener('mouseup', handleMouseUp);
            }}
          >
            {content}
          </div>
        );
      };

      if (item.kind === 'folder') {
        return {
          key: `folder:${item.id}`,
          label: <span title={item.title || '未命名文件夹'}>{item.title || '未命名文件夹'}</span>,
          icon: <span className="bookmark-folder-glyph" aria-hidden="true" />,
          children: buildBookmarkFolderMenuItems(item.children || [], item.id),
          render: renderDraggableItem,
        };
      }
      return {
        key: `url:${item.id}`,
        label: <span title={item.title || item.url || '未命名书签'}>{item.title || item.url || '未命名书签'}</span>,
        icon: <BookmarkVisual cacheOwnerKey={faviconCacheOwnerKey} displayIcon={getResolvedBookmarkDisplayIcon(item)} item={item} />,
        render: (content) => renderDraggableItem(content, () => openBookmarkURL(item)),
      };
    });
  }, [
    bookmarkMenuDropTarget,
    clearBookmarkMenuDragState,
    detachBookmarkMenuDragListeners,
    faviconCacheOwnerKey,
    getResolvedBookmarkDisplayIcon,
    moveBookmarkWithinFolder,
    moveRootBookmark,
    openBookmarkURL,
    resolveBookmarkBarDropTarget,
    resolveBookmarkMenuDropTarget,
  ]);

  const applyBrowserTabUpdate = React.useCallback((tabId: string, updater: (tab: BrowserTab) => BrowserTab) => {
    setBrowserTabs((prev) => updateBrowserTabList(prev, tabId, updater));
  }, []);

  React.useEffect(() => window.electronEmbeddedBrowser.onStateChange((payload) => {
    if (!payload.tabId) return;
    if (payload.iconUrl) {
      cacheResolvedFaviconDataUrl({
        ownerKey: faviconCacheOwnerKey,
        dataUrl: payload.iconUrl,
        iconUrl: payload.iconSourceUrl,
        pageUrl: payload.url,
      });
    }
    applyBrowserTabUpdate(payload.tabId, (tab) => ({
      ...tab,
      canGoBack: payload.canGoBack ?? tab.canGoBack,
      canGoForward: payload.canGoForward ?? tab.canGoForward,
      iconSourceUrl: payload.iconSourceUrl || tab.iconSourceUrl,
      iconUrl: payload.iconUrl || tab.iconUrl,
      isLoading: payload.isLoading ?? tab.isLoading,
      title: payload.title || tab.title || tab.url || '新标签页',
      url: payload.url ?? tab.url,
    }));
    if (payload.tabId === activeBrowserTabId && payload.state === 'ready' && payload.url) {
      setBrowserInput(payload.url);
    }
  }), [activeBrowserTabId, applyBrowserTabUpdate, faviconCacheOwnerKey]);

  const createAndActivateBrowserTab = React.useCallback(() => {
    const next = createEmptyBrowserTab();
    setBrowserTabs((prev) => [...prev, next.tab]);
    setActiveBrowserTabId(next.id);
    setBrowserModeOpen(true);
    setBookmarkBarVisible(true);
    setWorkspaceDisplayMode('browser');
    setBrowserInput('');
    setSearchMode('web');
    void window.electronEmbeddedBrowser.openTab(next.id);
    return next.id;
  }, []);

  const openEmbeddedBrowser = React.useCallback(() => {
    if (browserTabs.length > 0) {
      const fallbackTabId = activeBrowserTabId ?? browserTabs[browserTabs.length - 1]?.id ?? null;
      const fallbackTab = browserTabs.find((tab) => tab.id === fallbackTabId) ?? null;
      const fallbackIsSettings = isBrowserSettingsTab(fallbackTab);
      setBrowserModeOpen(true);
      setBookmarkBarVisible(Boolean(fallbackTab && !fallbackIsSettings && !fallbackTab.url));
      setWorkspaceDisplayMode('browser');
      setActiveBrowserTabId(fallbackTabId);
      setBrowserInput(fallbackIsSettings ? '' : (fallbackTab?.url ?? ''));
      if (fallbackTabId) {
        if (fallbackIsSettings) {
          void window.electronEmbeddedBrowser.deactivate();
        } else {
          void window.electronEmbeddedBrowser.activateTab(fallbackTabId);
        }
      }
      return;
    }
    createAndActivateBrowserTab();
  }, [activeBrowserTabId, browserTabs, createAndActivateBrowserTab]);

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
  const { destinationPicker, pickFileDestination } = useFileDestinationPicker(
    libraryId, fileLabels.accountScope ? fileLabels.scopeKey : null, libraryTitle,
  );
  const nativeViewsObscured = downloadPickerId !== null || destinationPicker !== null;
  const labelsByKey = React.useMemo(() => new Map(fileLabels.labels.map(tag => [getFileLabelOrderKey(tag), tag])), [fileLabels.labels]);
  const fileLabelBadges = useWorkspaceFileLabelBadges(libraryId, fileLabels.accountScope, API_CONFIG.BASE_URL);
  const activeFileLabel = fileLabels.labels.find(label => panelTabId(getFileLabelOrderKey(label)) === mainContentId);
  const fileLabelResultsActive = isFileWorkspaceActive && !!activeFileLabel;
  const [viewToolbarHost, setViewToolbarHost] = React.useState<HTMLDivElement | null>(null);
  const pendingLabelPreview = React.useRef<symbol>();
  const cancelLabelPreview = React.useCallback(() => {
    pendingLabelPreview.current = undefined;
  }, []);
  React.useLayoutEffect(() => cancelLabelPreview, [cancelLabelPreview, fileLabelResultsActive, fileLabels.scopeKey, activeFileLabel?.id]);

  const openFileLabelPreview = (nodeId: number, windowId: string) => {
    const request = Symbol();
    pendingLabelPreview.current = request;
    const isCurrent = () => pendingLabelPreview.current === request;
    void directorySidebarRef.current?.openNodePreviewById(nodeId, isCurrent, (url, name, type, id, options) =>
      handleFileOpen(url, name, type, id, options, windowId)).catch(error => {
      if (isCurrent()) Toast.error(error instanceof Error ? error.message : '无法打开，请确认文件仍在资料库中');
    });
  };
  const openFileLabelResults = (tag: TagItem) => {
    if (tag.libraryId !== libraryId) return;
    fileLabels.rememberLabel(tag);
    openPanelTab(getFileLabelOrderKey(tag));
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

  const restoreAfterSystemWorkspaceClose = React.useCallback((hasFileTabs: boolean) => {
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
    if (systemWorkspaceReturnMode === 'file-viewer' && hasFileTabs) {
      openFileWorkspace();
      return;
    }
    showSearchHome();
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
      restoreAfterSystemWorkspaceClose(openFiles.size > 0);
    }
  }, [mainContentId, mainGroup, layoutRef, activateWorkspaceFileTab, fileLabels.scopeKey, panelTabs, restoreAfterSystemWorkspaceClose, systemWorkspaceReturnMode, tabs, workspaceDisplayMode]);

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
      const title = isLabelTab(tab) ? label?.name : systemWorkspaceMeta[tab].title;
      if (!title) return [];
      return [{
        id: panelTabId(tab),
        title,
        icon: label ? <FileLabelSwatch color={label.color} presetKey={label.presetKey} /> : undefined,
        compactIcon: Boolean(label),
        active: workspaceDisplayMode === 'system' && mainContentId === panelTabId(tab),
        onActivate: () => openPanelTab(tab),
        onClose: () => closePanelTabs([tab]),
      }];
    })
  ), [mainContentId, closePanelTabs, labelsByKey, openPanelTab, panelTabs, workspaceDisplayMode]);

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
    setMediaProcessingRequest({
      id: Date.now(),
      kind: 'resources',
      resources,
    });
    setBrowserModeOpen(false);
    setWorkspaceDisplayMode('tools');
    void window.electronEmbeddedBrowser.deactivate();
  }, []);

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
  ) => {
    setMediaProcessingRequest({
      id: Date.now(),
      kind: 'hls-download',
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

  const activateBrowserTab = React.useCallback((tabId: string) => {
    setActiveBrowserTabId(tabId);
    setBrowserModeOpen(true);
    setWorkspaceDisplayMode('browser');
    const targetTab = browserTabs.find((tab) => tab.id === tabId) ?? null;
    const targetIsSettings = isBrowserSettingsTab(targetTab);
    setBookmarkBarVisible(Boolean(targetTab && !targetIsSettings && !targetTab.url));
    setBrowserInput(targetIsSettings ? '' : (targetTab?.url ?? ''));
    if (targetIsSettings) {
      void window.electronEmbeddedBrowser.deactivate();
      return;
    }
    void window.electronEmbeddedBrowser.activateTab(tabId);
  }, [browserTabs]);

  const openBrowserSettings = React.useCallback(() => {
    const existingTab = browserTabs.find((tab) => isBrowserSettingsTab(tab)) ?? null;
    if (existingTab) {
      activateBrowserTab(existingTab.id);
      return;
    }
    const settingsTab = createBrowserSettingsTab();
    setBrowserTabs((prev) => [...prev, settingsTab]);
    setActiveBrowserTabId(settingsTab.id);
    setBrowserModeOpen(true);
    setBookmarkBarVisible(false);
    setWorkspaceDisplayMode('browser');
    setBrowserInput('');
    setSearchMode('web');
    void window.electronEmbeddedBrowser.deactivate();
  }, [activateBrowserTab, browserTabs]);

  const closeBrowserTab = React.useCallback((tabId: string) => {
    const closingTab = browserTabs.find((tab) => tab.id === tabId);
    if (!closingTab) return;

    const nextTabs = browserTabs.filter((tab) => tab.id !== tabId);
    const fallback = nextTabs[nextTabs.length - 1];
    setBrowserTabs((prev) => prev.filter((tab) => tab.id !== tabId));
    if (!fallback) {
      createAndActivateBrowserTab();
    } else if (activeBrowserTabId === tabId) {
      activateBrowserTab(fallback.id);
    }
    setPendingBrowserFileOpenByTabId((prev) => {
      if (!prev[tabId]) {
        return prev;
      }
      const next = { ...prev };
      delete next[tabId];
      return next;
    });
    if (!isBrowserSettingsTab(closingTab)) {
      void window.electronEmbeddedBrowser.closeTab(tabId);
    }
  }, [activateBrowserTab, activeBrowserTabId, browserTabs, createAndActivateBrowserTab]);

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

  const reorderBrowserTabList = React.useCallback((
    draggedTabId: string,
    targetTabId: string,
    position: 'before' | 'after',
  ) => {
    setBrowserTabs((prev) => reorderBrowserTabs(prev, draggedTabId, targetTabId, position));
  }, []);

  const submitBrowserInput = React.useCallback((rawValue: string, targetTabId?: string | null) => {
    const resolvedTabId = targetTabId ?? getPreferredBrowserPageTabId();
    if (!resolvedTabId) {
      return;
    }
    const nextUrl = normalizeBrowserUrl(rawValue);
    if (!nextUrl) {
      return;
    }
    setBrowserInput(nextUrl);
    setBrowserModeOpen(true);
    setBookmarkBarVisible(false);
    setWorkspaceDisplayMode('browser');
    applyBrowserTabUpdate(resolvedTabId, (tab) => ({
      ...tab,
      kind: 'page',
      url: nextUrl,
      title: (tab.url && tab.title) || nextUrl,
    }));
    browserRef.current?.navigate(resolvedTabId, nextUrl);
  }, [applyBrowserTabUpdate, getPreferredBrowserPageTabId, normalizeBrowserUrl]);

  const handleBrowserSubmit = React.useCallback((event: React.FormEvent) => {
    event.preventDefault();
    submitBrowserInput(browserInput);
  }, [browserInput, submitBrowserInput]);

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
      setActiveBrowserTabId(next.id);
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
  }, [libraryId]);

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
      title="刷新当前标签页"
      disabled={!activeTab}
    >
      <OutlineIcon name="refresh" />
    </button>
  ) : null;

  const handleBrowserBack = React.useCallback(() => {
    if (!activeBrowserTabId) {
      return;
    }
    void window.electronEmbeddedBrowser.goBack(activeBrowserTabId);
  }, [activeBrowserTabId]);

  const handleBrowserForward = React.useCallback(() => {
    if (!activeBrowserTabId) {
      return;
    }
    void window.electronEmbeddedBrowser.goForward(activeBrowserTabId);
  }, [activeBrowserTabId]);

  const detachBrowserTabDragListeners = React.useCallback(() => {
    if (browserTabMouseMoveListenerRef.current) {
      window.removeEventListener('mousemove', browserTabMouseMoveListenerRef.current);
      browserTabMouseMoveListenerRef.current = null;
    }
    if (browserTabMouseUpListenerRef.current) {
      window.removeEventListener('mouseup', browserTabMouseUpListenerRef.current);
      browserTabMouseUpListenerRef.current = null;
    }
  }, []);

  const clearBrowserTabDragState = React.useCallback(() => {
    pendingBrowserTabDragRef.current = null;
    setDraggingBrowserTabId(null);
    setBrowserTabDropTarget(null);
    detachBrowserTabDragListeners();
  }, [detachBrowserTabDragListeners]);

  const resolveBrowserTabDropTarget = React.useCallback((
    clientX: number,
    draggedTabId: string,
  ): { position: 'before' | 'after'; tabId: string } | null => {
    const candidateTabs = browserTabs.filter((tab) => tab.id !== draggedTabId);
    if (candidateTabs.length === 0) {
      return null;
    }

    let nearest: { distance: number; position: 'before' | 'after'; tabId: string } | null = null;
    for (const tab of candidateTabs) {
      const button = browserTabButtonRefMap.current.get(tab.id);
      if (!button) {
        continue;
      }
      const rect = button.getBoundingClientRect();
      const midpoint = rect.left + rect.width / 2;
      const position: 'before' | 'after' = clientX < midpoint ? 'before' : 'after';
      const distance = clientX >= rect.left && clientX <= rect.right
        ? Math.abs(clientX - midpoint) * 0.5
        : Math.min(Math.abs(clientX - rect.left), Math.abs(clientX - rect.right)) + rect.width / 2;
      if (!nearest || distance < nearest.distance) {
        nearest = { distance, position, tabId: tab.id };
      }
    }

    return nearest ? { tabId: nearest.tabId, position: nearest.position } : null;
  }, [browserTabs]);

  const handleBrowserTabsWheel = React.useCallback((event: React.WheelEvent<HTMLDivElement>) => {
    if (!event.shiftKey) {
      return;
    }
    const container = browserTabsListRef.current;
    if (!container) {
      return;
    }
    if (container.scrollWidth <= container.clientWidth + 1) {
      return;
    }
    const delta = Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY;
    if (!Number.isFinite(delta) || Math.abs(delta) < 0.1) {
      return;
    }
    event.preventDefault();
    container.scrollLeft += delta;
  }, []);

  React.useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Shift') {
        setBrowserTabsScrollMode(true);
      }
    };
    const handleKeyUp = (event: KeyboardEvent) => {
      if (event.key === 'Shift') {
        setBrowserTabsScrollMode(false);
      }
    };
    const handleWindowBlur = () => {
      setBrowserTabsScrollMode(false);
    };

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
    window.addEventListener('blur', handleWindowBlur);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
      window.removeEventListener('blur', handleWindowBlur);
    };
  }, []);

  React.useEffect(() => {
    void reloadBookmarks();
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
          setBookmarkMatch((current) => {
            if (!current.bookmark || current.bookmark.id !== item.id) {
              return current;
            }
            return {
              ...current,
              bookmark: {
                ...current.bookmark,
                iconUrl: sourceIconUrl,
              },
            };
          });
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
    void refreshBookmarkMatch(activeBrowserTab?.url || '');
  }, [activeBrowserTab?.url, refreshBookmarkMatch]);

  React.useEffect(() => {
    if (browserModeOpen && activeBrowserTab?.url && bookmarkBarVisible) {
      setBookmarkBarVisible(false);
    }
  }, [activeBrowserTab?.url, bookmarkBarVisible, browserModeOpen]);

  React.useEffect(() => {
    const displayIconUrl = String(activeBrowserTab?.iconUrl || '').trim();
    const sourceIconUrl = getPersistableBookmarkIconUrl(activeBrowserTab?.iconSourceUrl);
    const bookmark = bookmarkMatch.bookmark;
    if (displayIconUrl) {
      cacheResolvedFaviconDataUrl({
        ownerKey: faviconCacheOwnerKey,
        dataUrl: displayIconUrl,
        iconUrl: sourceIconUrl,
        pageUrl: activeBrowserTab?.url,
      });
    }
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
        setBookmarkMatch((current) => {
          if (!current.bookmark || current.bookmark.id !== bookmark.id) {
            return current;
          }
          return {
            ...current,
            bookmark: {
              ...current.bookmark,
              iconUrl: sourceIconUrl,
            },
          };
        });
        void reloadBookmarks();
      })
      .catch(() => undefined);
  }, [activeBrowserTab?.iconSourceUrl, activeBrowserTab?.iconUrl, activeBrowserTab?.url, bookmarkMatch, faviconCacheOwnerKey, reloadBookmarks]);

  React.useEffect(() => {
    const toolbar = bookmarkToolbarRef.current;
    const container = bookmarkBarListRef.current;
    if (!toolbar && !container) {
      return;
    }
    const syncVisibleCount = () => {
      const availableWidth = Math.max(
        0,
        Number((toolbar ?? container)?.clientWidth || 0) - BOOKMARK_TOOLBAR_HORIZONTAL_PADDING,
      );
      setVisibleBookmarkCount(resolveVisibleBookmarkCount(bookmarks, availableWidth));
    };
    const resizeObserver = new ResizeObserver(syncVisibleCount);
    if (toolbar) {
      resizeObserver.observe(toolbar);
    }
    if (container) {
      resizeObserver.observe(container);
    }
    syncVisibleCount();
    window.addEventListener('resize', syncVisibleCount);
    return () => {
      resizeObserver.disconnect();
      window.removeEventListener('resize', syncVisibleCount);
    };
  }, [
    activeBrowserTab?.url,
    bookmarkBarVisible,
    bookmarks,
    browserModeOpen,
    browserResourcePanelVisible,
    browserResourcePanelWidth,
  ]);

  React.useEffect(() => {
    const container = bookmarkBarListRef.current;
    if (!container) {
      return;
    }
    if (container.scrollWidth <= container.clientWidth + 1) {
      return;
    }
    setVisibleBookmarkCount((current) => {
      const renderedCount = Math.min(current, bookmarks.length);
      return Math.max(0, renderedCount - 1);
    });
  }, [
    bookmarks,
    visibleBookmarkCount,
    bookmarkBarVisible,
    browserModeOpen,
    browserResourcePanelVisible,
    browserResourcePanelWidth,
  ]);

  React.useEffect(() => {
    if (!bookmarkContextMenu) {
      return;
    }
    const close = () => setBookmarkContextMenu(null);
    window.addEventListener('click', close);
    window.addEventListener('blur', close);
    return () => {
      window.removeEventListener('click', close);
      window.removeEventListener('blur', close);
    };
  }, [bookmarkContextMenu]);

  React.useEffect(() => {
    if (!browserModeOpen || !activeBrowserTabId) {
      previousActiveBrowserTabIdRef.current = activeBrowserTabId;
      previousBrowserTabCountRef.current = browserTabs.length;
      return;
    }
    const activeTabChanged = previousActiveBrowserTabIdRef.current !== activeBrowserTabId;
    const tabCountIncreased = browserTabs.length > previousBrowserTabCountRef.current;
    previousActiveBrowserTabIdRef.current = activeBrowserTabId;
    previousBrowserTabCountRef.current = browserTabs.length;
    if (!activeTabChanged && !tabCountIncreased) {
      return;
    }
    const button = browserTabButtonRefMap.current.get(activeBrowserTabId);
    if (!button) {
      return;
    }
    window.requestAnimationFrame(() => {
      button.scrollIntoView({
        behavior: 'smooth',
        block: 'nearest',
        inline: 'nearest',
      });
    });
  }, [activeBrowserTabId, browserModeOpen, browserTabs.length]);

  React.useEffect(() => {
    if (browserModeOpen) {
      return;
    }
    if (workspaceDisplayMode === 'browser') {
      setWorkspaceDisplayMode(activeTabId ? 'file-viewer' : 'search-home');
    }
  }, [activeTabId, browserModeOpen, workspaceDisplayMode]);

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
      clearBrowserTabDragState();
      clearBookmarkDragState();
      clearBookmarkMenuDragState();
      if (!isDisposingLibraryWorkspace(libraryId)) {
        saveLibraryDetailWorkspaceState(workspaceCacheKey, latestWorkspaceStateRef.current);
      }
      void window.electronEmbeddedBrowser.deactivate();
    };
  }, [
    clearBookmarkDragState,
    clearBookmarkMenuDragState,
    clearBrowserTabDragState,
    libraryId,
    workspaceCacheKey,
  ]);

  const visibleBookmarks = bookmarks.slice(0, Math.min(visibleBookmarkCount, bookmarks.length));
  const overflowBookmarks = bookmarks.slice(visibleBookmarks.length);

  const renderBookmarkButton = (item: BrowserBookmarkItem) => {
    const isFolder = item.kind === 'folder';
    const dropClass = bookmarkDropTarget?.bookmarkId === item.id && draggingBookmarkId !== item.id
      ? ` drop-${bookmarkDropTarget.position}`
      : '';
    const button = (
      <button
        key={item.id}
        ref={(element) => {
          if (element) {
            bookmarkButtonRefMap.current.set(item.id, element);
          } else {
            bookmarkButtonRefMap.current.delete(item.id);
          }
        }}
        type="button"
        className={`bookmark-item${draggingBookmarkId === item.id ? ' dragging' : ''}${dropClass}`}
        title={item.title}
        onContextMenu={(event) => {
          event.preventDefault();
          event.stopPropagation();
          setBookmarkContextMenu({ item, x: event.clientX, y: event.clientY });
        }}
        onMouseDown={(event) => {
          if (event.button !== 0) {
            return;
          }
          pendingBookmarkDragRef.current = {
            bookmarkId: item.id,
            started: false,
          };
          setBookmarkDropTarget(null);
          detachBookmarkDragListeners();

          const handleMouseMove = (moveEvent: MouseEvent) => {
            const pending = pendingBookmarkDragRef.current;
            if (!pending || pending.bookmarkId !== item.id) {
              return;
            }
            if (!pending.started) {
              if (Math.abs(moveEvent.clientX - event.clientX) < 6) {
                return;
              }
              pending.started = true;
              setDraggingBookmarkId(item.id);
              bookmarkClickBlockUntilRef.current = Date.now() + 180;
            }
            setBookmarkDropTarget(resolveBookmarkDropTarget(moveEvent.clientX, item.id));
          };

          const handleMouseUp = (upEvent: MouseEvent) => {
            const pending = pendingBookmarkDragRef.current;
            if (pending?.started) {
              const finalDropTarget = resolveBookmarkDropTarget(upEvent.clientX, item.id);
              if (finalDropTarget) {
                void moveRootBookmark(item.id, finalDropTarget);
              }
            }
            clearBookmarkDragState();
          };

          bookmarkMouseMoveListenerRef.current = handleMouseMove;
          bookmarkMouseUpListenerRef.current = handleMouseUp;
          window.addEventListener('mousemove', handleMouseMove);
          window.addEventListener('mouseup', handleMouseUp);
        }}
        onClick={() => {
          if (Date.now() < bookmarkClickBlockUntilRef.current) {
            return;
          }
          if (!isFolder) {
            openBookmarkURL(item);
          }
        }}
      >
        <BookmarkVisual cacheOwnerKey={faviconCacheOwnerKey} displayIcon={getResolvedBookmarkDisplayIcon(item)} item={item} />
        <span className="bookmark-title">{item.title || item.url || '未命名'}</span>
      </button>
    );

    if (!isFolder) {
      return button;
    }
    return (
      <Popover
        key={item.id}
        trigger="click"
        showArrow={false}
        position="bottomLeft"
        spacing={6}
        getPopupContainer={getAppPopupContainer}
          content={
            <ContextMenu
              items={buildBookmarkFolderMenuItems(item.children || [], item.id)}
              className="directory-context-menu bookmark-folder-context-menu"
            />
          }
        >
        {button}
      </Popover>
    );
  };

  const moveBookmarkInManager = async (
    item: BrowserBookmarkItem,
    siblings: BrowserBookmarkItem[],
    index: number,
    direction: 'up' | 'down',
    parentId: number | null,
  ) => {
    const target = direction === 'up' ? siblings[index - 1] : siblings[index + 1];
    if (!target) {
      return;
    }
    try {
      await moveBrowserBookmark(item.id, {
        parentId,
        beforeId: direction === 'up' ? target.id : null,
        afterId: direction === 'down' ? target.id : null,
      });
      await reloadBookmarks();
    } catch (error: any) {
      Toast.error(error?.message || '书签移动失败');
    }
  };

  const renderBookmarkManagerRows = (
    items: BrowserBookmarkItem[],
    depth = 0,
    parentId: number | null = null,
  ): React.ReactNode => {
    if (!items.length && depth === 0) {
      return <div className="bookmark-manager-empty">暂无书签</div>;
    }
    return items.map((item, index) => (
      <React.Fragment key={item.id}>
        <div className="bookmark-manager-row" style={{ paddingLeft: 8 + depth * 18 }}>
          {item.kind === 'folder' ? (
            <button
              type="button"
              className="bookmark-manager-disclosure"
              onClick={() => toggleBookmarkFolderCollapsed(item.id)}
              title={collapsedBookmarkFolderIds.includes(item.id) ? '展开文件夹' : '收起文件夹'}
            >
              <span className={`bookmark-manager-disclosure-icon ${collapsedBookmarkFolderIds.includes(item.id) ? '' : 'expanded'}`}>
                <IconArrowRight size="small" />
              </span>
            </button>
          ) : (
            <span className="bookmark-manager-disclosure placeholder" aria-hidden="true" />
          )}
          <BookmarkVisual cacheOwnerKey={faviconCacheOwnerKey} displayIcon={getResolvedBookmarkDisplayIcon(item)} item={item} />
          <div className="bookmark-manager-body">
            <span className="bookmark-manager-title" title={item.title || item.url || ''}>
              {item.title || item.url || '未命名'}
            </span>
            <span className="bookmark-manager-meta" title={item.kind === 'folder' ? '' : item.url || ''}>
              {getBookmarkManagerMeta(item)}
            </span>
          </div>
          <span className="bookmark-manager-actions">
            {item.kind === 'folder' ? (
              <>
                <button
                  type="button"
                  className="bookmark-manager-action"
                  onClick={() => openBookmarkCreate('url', item.id)}
                >
                  新建书签
                </button>
                <button
                  type="button"
                  className="bookmark-manager-action"
                  onClick={() => openBookmarkCreate('folder', item.id)}
                >
                  新建文件夹
                </button>
              </>
            ) : null}
            <button
              type="button"
              className="bookmark-manager-action"
              disabled={index === 0}
              onClick={() => {
                void moveBookmarkInManager(item, items, index, 'up', parentId);
              }}
            >
              上移
            </button>
            <button
              type="button"
              className="bookmark-manager-action"
              disabled={index >= items.length - 1}
              onClick={() => {
                void moveBookmarkInManager(item, items, index, 'down', parentId);
              }}
            >
              下移
            </button>
            <button
              type="button"
              className="bookmark-manager-action"
              onClick={() => openBookmarkEdit(item)}
            >
              编辑
            </button>
            <button
              type="button"
              className="bookmark-manager-action danger"
              onClick={() => {
                void removeBookmark(item);
              }}
            >
              删除
            </button>
          </span>
        </div>
        {item.children?.length && !collapsedBookmarkFolderIds.includes(item.id)
          ? renderBookmarkManagerRows(item.children, depth + 1, item.id)
          : null}
      </React.Fragment>
    ));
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
      } catch { Toast.error('无法打开文件：目标不存在或当前不可访问'); }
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
          title={videoWideModeActive ? '宽屏模式下请在播放器内退出宽屏' : (sidePanelCollapsed ? '展开目录树' : '折叠目录树')}
          aria-label={videoWideModeActive ? '宽屏模式下目录树按钮暂不可用' : (sidePanelCollapsed ? '展开目录树' : '折叠目录树')}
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
            quickFileLabels={fileLabels.quickLabels}
            onToggleQuickFileLabel={toggleQuickFileLabel}
            onRootNodeIdChange={setTreeRootNodeId}
            onSelectionChange={({ firstNode, primaryNode, selectedNodeIds }) => {
              setTreeSelection({ firstNode, primaryNode, selectedNodeIds });
            }}
            onOpenFileInBrowser={handleOpenFileInBrowser}
            browserModeOpen={browserModeOpen}
            trailingContent={fileLabels.accountScope && (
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
          />
        </SidePanelTree>

        <SidePanelFooter>
          <div className="footer-left">
            <button
              className="footer-btn"
              onClick={() => navigate("/libraries")}
              title="返回库列表"
            >
              <OutlineIcon name="home" variant="rounded" />
            </button>
            <button
              className="footer-btn"
              onClick={() => openPanelTab('uploads')}
              title="上传中心"
            >
              <OutlineIcon name="upload" variant="rounded" />
            </button>
            <button
              className="footer-btn"
              onClick={() => openPanelTab('recycle-bin')}
              title="回收站"
            >
              <OutlineIcon name="trash" variant="rounded" />
            </button>
            <button
              className="footer-btn"
              onClick={() => openPanelTab('settings')}
              title="设置"
            >
              <OutlineIcon name="settings" variant="rounded" />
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
                {displayName?.[0]?.toUpperCase() || '未'}
              </Avatar>
            </button>
          </div>
        </SidePanelFooter>
        {sidePanelVisualWidth > 0 ? <ResizeHandle onMouseDown={handleResizeMouseDown} /> : null}
      </SidePanel>

      <ContentArea>
        <ContentToolbar className="primary-content-toolbar">
          <div className="toolbar-left">
            <button
              type="button"
              className={`toolbar-action-btn ${workspaceDisplayMode === 'search-home' ? 'is-active' : ''}`}
              onClick={() => showSearchHome()}
              title="打开 Agent"
              aria-label="打开 Agent"
            >
              <OutlineIcon name="agent" selected={workspaceDisplayMode === 'search-home'} />
            </button>
            {browserModeOpen ? (
              <button
                type="button"
                className="toolbar-action-btn"
                onClick={openFileWorkspace}
                title="打开文件模式"
                aria-label="打开文件模式"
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
                title="打开文件模式"
                aria-label="打开文件模式"
              >
                <OutlineIcon name="folder" selected={isFileWorkspaceActive} />
              </button>
            )}
            <button
              type="button"
              className={`toolbar-action-btn ${workspaceDisplayMode === 'tools' ? 'is-active' : ''}`}
              onClick={openToolsWorkspace}
              title="打开工具区"
            >
              <OutlineIcon name="tools" selected={workspaceDisplayMode === 'tools'} />
            </button>
            {isWindows ? fileRefreshButton : null}
            {!browserModeOpen ? (
              <button
                type="button"
                className={`toolbar-action-btn ${workspaceDisplayMode === 'browser' ? 'is-active' : ''}`}
                onClick={openEmbeddedBrowser}
                title="打开内置浏览器"
              >
                <OutlineIcon name="browser" selected={workspaceDisplayMode === 'browser'} />
              </button>
            ) : null}
          </div>
          <div className="toolbar-spacer">
            {browserModeOpen ? (
              <div
                ref={browserTabsListRef}
                className={`browser-tabs-list ${browserTabsScrollMode ? 'scroll-mode' : ''}`}
                onWheelCapture={handleBrowserTabsWheel}
              >
                {browserTabs.map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    className={`browser-tab-btn ${tab.id === activeBrowserTabId ? 'active' : ''}${draggingBrowserTabId === tab.id ? ' dragging' : ''}${browserTabDropTarget?.tabId === tab.id && browserTabDropTarget.position === 'before' && draggingBrowserTabId !== tab.id ? ' drop-before' : ''}${browserTabDropTarget?.tabId === tab.id && browserTabDropTarget.position === 'after' && draggingBrowserTabId !== tab.id ? ' drop-after' : ''}`}
                    aria-busy={tab.isLoading || undefined}
                    ref={(element) => {
                      if (element) {
                        browserTabButtonRefMap.current.set(tab.id, element);
                      } else {
                        browserTabButtonRefMap.current.delete(tab.id);
                      }
                    }}
                    onMouseDown={(event) => {
                      if (event.button !== 0) {
                        return;
                      }
                      pendingBrowserTabDragRef.current = {
                        started: false,
                        tabId: tab.id,
                      };
                      setBrowserTabDropTarget(null);
                      detachBrowserTabDragListeners();

                      const handleMouseMove = (moveEvent: MouseEvent) => {
                        const pending = pendingBrowserTabDragRef.current;
                        if (!pending || pending.tabId !== tab.id) {
                          return;
                        }
                        if (!pending.started) {
                          if (Math.abs(moveEvent.clientX - event.clientX) < 6) {
                            return;
                          }
                          pending.started = true;
                          setDraggingBrowserTabId(tab.id);
                          browserTabClickBlockUntilRef.current = Date.now() + 180;
                        }
                        setBrowserTabDropTarget(resolveBrowserTabDropTarget(moveEvent.clientX, tab.id));
                      };

                      const handleMouseUp = (upEvent: MouseEvent) => {
                        const pending = pendingBrowserTabDragRef.current;
                        if (pending?.started) {
                          const finalDropTarget = resolveBrowserTabDropTarget(upEvent.clientX, tab.id);
                          if (finalDropTarget) {
                            reorderBrowserTabList(tab.id, finalDropTarget.tabId, finalDropTarget.position);
                          }
                        }
                        clearBrowserTabDragState();
                      };

                      browserTabMouseMoveListenerRef.current = handleMouseMove;
                      browserTabMouseUpListenerRef.current = handleMouseUp;
                      window.addEventListener('mousemove', handleMouseMove);
                      window.addEventListener('mouseup', handleMouseUp);
                    }}
                    onClick={() => {
                      if (Date.now() < browserTabClickBlockUntilRef.current) {
                        return;
                      }
                      activateBrowserTab(tab.id);
                    }}
                  >
                    <BrowserTabVisual cacheOwnerKey={faviconCacheOwnerKey} tab={tab} />
                    <span className="browser-tab-title">{tab.title || tab.url || '新标签页'}</span>
                    <span
                      role="button"
                      tabIndex={0}
                      className="browser-tab-close"
                      onClick={(event) => {
                        event.stopPropagation();
                        closeBrowserTab(tab.id);
                      }}
                      onMouseDown={(event) => {
                        event.stopPropagation();
                      }}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter' || event.key === ' ') {
                          event.preventDefault();
                          event.stopPropagation();
                          closeBrowserTab(tab.id);
                        }
                      }}
                    >
                      <IconClose />
                    </span>
                  </button>
                ))}
                <button
                  type="button"
                  className="browser-tabs-add"
                  onClick={createAndActivateBrowserTab}
                  title="新建浏览器标签"
                >
                  <IconPlus />
                </button>
              </div>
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
                  title="正在播放的媒体"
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
        {browserModeOpen && !activeBrowserTabIsSettings ? (
          <>
            <ContentToolbar className="browser-url-toolbar" role="toolbar" aria-label="浏览器工具栏">
              <div className="toolbar-left">
                <button
                  type="button"
                  className="toolbar-action-btn"
                  onClick={handleBrowserBack}
                  title="后退"
                  disabled={!activeBrowserTab?.canGoBack}
                >
                  <OutlineIcon name="back" />
                </button>
                <button
                  type="button"
                  className="toolbar-action-btn"
                  onClick={handleBrowserForward}
                  title="前进"
                  disabled={!activeBrowserTab?.canGoForward}
                >
                  <OutlineIcon name="forward" />
                </button>
                <button
                  type="button"
                  className="toolbar-action-btn"
                  onClick={handleToolbarRefresh}
                  title="刷新网页"
                >
                  <OutlineIcon name="refresh" />
                </button>
              </div>
              <div className="toolbar-spacer">
                <form className="toolbar-browser-form" onSubmit={handleBrowserSubmit}>
                  <input
                    className="toolbar-browser-input"
                    value={browserInput}
                    onChange={(event) => setBrowserInput(event.target.value)}
                    placeholder="输入网址后回车"
                    spellCheck={false}
                    autoCorrect="off"
                    autoCapitalize="off"
                  />
                </form>
              </div>
              <div className="toolbar-right">
                <button
                  type="button"
                  className="toolbar-action-btn"
                  onClick={toggleActiveBookmark}
                  title={bookmarkMatch.matched ? '取消收藏' : '加入书签栏'}
                  aria-pressed={bookmarkMatch.matched}
                  disabled={!String(activeBrowserTab?.url || '').trim()}
                >
                  <OutlineIcon name="star" selected={bookmarkMatch.matched} />
                </button>
                <span ref={setDownloadButtonHost} style={{ display: 'contents' }} />
                <button
                  type="button"
                  className={`toolbar-action-btn ${browserResourcePanelVisible ? 'is-active' : ''}`}
                  onClick={toggleBrowserResourcePanel}
                  title={browserResourcePanelVisible ? '折叠资源捕获面板' : '展开资源捕获面板'}
                  aria-label={browserResourcePanelVisible ? '折叠资源捕获面板' : '展开资源捕获面板'}
                >
                  <OutlineIcon name="activity" selected={browserResourcePanelVisible} />
                </button>
                <button
                  type="button"
                  className="toolbar-action-btn"
                  onClick={openBrowserSettings}
                  title="浏览器设置"
                  aria-label="浏览器设置"
                >
                  <OutlineIcon name="settings" />
                </button>
              </div>
            </ContentToolbar>
            {bookmarkBarVisible && !activeBrowserTab?.url ? (
              <BookmarkToolbar
                ref={bookmarkToolbarRef}
                onContextMenu={(event) => {
                  event.preventDefault();
                  setBookmarkContextMenu({ item: null, x: event.clientX, y: event.clientY });
                }}
              >
                <div ref={bookmarkBarListRef} className="bookmark-bar-list">
                  {visibleBookmarks.map((item) => renderBookmarkButton(item))}
                </div>
                {overflowBookmarks.length ? (
                  <Popover
                    trigger="click"
                    showArrow={false}
                    position="bottomRight"
                    spacing={6}
                    getPopupContainer={getAppPopupContainer}
                    content={
                      <ContextMenu
                        items={buildBookmarkFolderMenuItems(overflowBookmarks)}
                        className="directory-context-menu bookmark-folder-context-menu"
                      />
                    }
                  >
                    <button type="button" className="bookmark-more-btn" title="更多书签">
                      <IconMore />
                    </button>
                  </Popover>
                ) : null}
              </BookmarkToolbar>
            ) : null}
          </>
        ) : null}
        {pendingCredential && workspaceDisplayMode === 'browser' && !activeBrowserTabIsSettings ? (
          <EmbeddedBrowserPasswordSaveBar
            credentialRequestId={pendingCredential.credentialRequestId}
            domain={pendingCredential.domain}
            username={pendingCredential.username}
            onDismiss={() => setPendingCredential(null)}
          />
        ) : !pendingCredential && autoFilledCredential && workspaceDisplayMode === 'browser' && !activeBrowserTabIsSettings ? (
          <EmbeddedBrowserAutoFillBar
            tabId={autoFilledCredential.tabId}
            filledUsername={autoFilledCredential.filledUsername}
            alternatives={autoFilledCredential.alternatives}
            onDismiss={() => setAutoFilledCredential(null)}
            onUsernameFilled={(username) => setAutoFilledCredential((prev) =>
              prev ? { ...prev, filledUsername: username } : null
            )}
          />
        ) : null}
        <ContentBody>
          <div className={`workspace-pane ${isFileWorkspaceActive ? 'active' : 'inactive'}`} aria-hidden={!isFileWorkspaceActive}>
            <WorkspaceWindowBody {...primaryWindowProps} empty={<WelcomeView />} />
          </div>
          <div hidden style={{ display: 'none' }} ref={workspace.surfaces.setParking} />
          <AppMain hideTabsBar presentation={{ visible: visibleContents, render: renderSurface }} />
          {workspaceDisplayMode === 'browser' ? (
            <div className="workspace-pane active">
              <BrowserWorkspace>
                <BrowserWorkspaceMain>
                  {activeBrowserTabIsSettings ? (
                    <BrowserSettingsWorkspace
                      section={browserSettingsSection}
                      onSectionChange={setBrowserSettingsSection}
                    />
                  ) : (
                    <EmbeddedBrowserPanel
                      ref={browserRef}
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
                {browserResourcePanelVisible && !activeBrowserTabIsSettings ? (
                  <BrowserWorkspaceAside
                    ref={browserResourcePanelRef}
                    style={{ width: `${browserResourcePanelWidth}px` }}
                  >
                    <BrowserWorkspaceAsideResizeHandle
                      onMouseDown={handleBrowserResourcePanelResizeMouseDown}
                    />
                    <EmbeddedBrowserResourcePanel
                      activeTabId={activeBrowserTabId}
                      currentPageUrl={activeBrowserTab?.url ?? ''}
                      onOpenHlsDownloadWorkspace={openHlsDownloadWorkspace}
                      onOpenMpdDownloadWorkspace={openMpdDownloadWorkspace}
                      onOpenMediaProcessing={openMediaProcessingWorkspace}
                    />
                  </BrowserWorkspaceAside>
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
                mediaProcessingRequest={mediaProcessingRequest}
                onRefreshDirectory={refreshAgentDirectory}
                rootNodeId={treeRootNodeId}
                selectedTreeNode={selectedTreeNode}
              />
            </div>
          ) : null}
          {panelTabs.filter(tab => !isLabelTab(tab)).map(view =>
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
                  libraryId={libraryId}
                  accountScope={fileLabels.accountScope}
                  label={label}
                  revision={fileLabels.revision}
                  renderToolbar={controls => visible && toolbar && createPortal(controls, toolbar)}
                  onOpen={node => openFileLabelPreview(node.id, windowId)}
                  onNavigate={cancelLabelPreview}
                  onReveal={node => locateNodeInDirectoryTree({ libraryId, nodeId: node.id })}
                  onRemove={node => fileLabels.removeLabel(node.id, label.id)}
                />
              </RetainedWorkspacePane>)}</React.Fragment>;
            })}
          </FileLabelDisplayPreferences>}
        </ContentBody>
      </ContentArea>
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
          onReturn={goBack ?? (file?.returnTarget ? () => {
            const target = file.returnTarget!;
            const options = resolveFileViewerReturnOptions(target, tabs);
            routeOpen(resolveFileTabId(target.fileUrl, target.nodeId), id);
            setFileUrl(target.fileUrl, target.fileName, target.fileType, target.nodeId, options);
          } : undefined)}
          onToolbar={setAuxToolbar}
          onShowDirectory={() => { controlWorkspaceTabWindow('main', 'focus'); revealSidePanel(); }}
          onPrimaryMode={mode => {
            controlWorkspaceTabWindow('main', 'focus');
            if (mode === 'agent') showSearchHome();
            else if (mode === 'tools') openToolsWorkspace();
            else openEmbeddedBrowser();
          }}/>;
      })}
      {fileLabelPickerFallback}
      {destinationPicker}
      {fileLabelManagementFallback}
      {/* Electron applies app regions in document order, so this guard follows the toolbar. */}
      <TitlebarSidePanelToggleDragGuard aria-hidden="true" />
      {bookmarkContextMenu ? (
        <BookmarkContextMenuLayer
          style={{ left: bookmarkContextMenu.x, top: bookmarkContextMenu.y }}
          onClick={(event) => event.stopPropagation()}
        >
          <ContextMenu
            items={buildBookmarkContextMenuItems(bookmarkContextMenu.item)}
            className="directory-context-menu"
            onItemClick={closeBookmarkContextMenu}
          />
        </BookmarkContextMenuLayer>
      ) : null}
      <Modal
        title={
          bookmarkEditDraft?.item
            ? (bookmarkEditDraft.kind === 'folder' ? '编辑文件夹' : '编辑书签')
            : (bookmarkEditDraft?.kind === 'folder' ? '新建文件夹' : '新建书签')
        }
        visible={Boolean(bookmarkEditDraft)}
        onCancel={() => setBookmarkEditDraft(null)}
        onOk={() => {
          void saveBookmarkEditDraft();
        }}
        okText="保存"
        cancelText="取消"
      >
        {bookmarkEditDraft ? (
          <form
            style={{ display: 'flex', flexDirection: 'column', gap: 12 }}
            onSubmit={(event) => {
              event.preventDefault();
              void saveBookmarkEditDraft();
            }}
          >
            <Input
              value={bookmarkEditDraft.title}
              placeholder="名称"
              onChange={(value) => setBookmarkEditDraft((draft) => draft ? { ...draft, title: value } : draft)}
            />
            <Select
              value={bookmarkEditDraft.parentId == null ? ROOT_BOOKMARK_PARENT_VALUE : String(bookmarkEditDraft.parentId)}
              onChange={(value) => {
                const nextValue = String(value);
                setBookmarkEditDraft((draft) => draft ? {
                  ...draft,
                  parentId: nextValue === ROOT_BOOKMARK_PARENT_VALUE ? null : Number(nextValue),
                } : draft);
              }}
            >
              {bookmarkParentOptions.map((option) => (
                <Select.Option key={option.value} value={option.value}>
                  {option.label}
                </Select.Option>
              ))}
            </Select>
            {bookmarkEditDraft.kind === 'url' ? (
              <>
                <Input
                  value={bookmarkEditDraft.url}
                  placeholder="网址"
                  onChange={(value) => setBookmarkEditDraft((draft) => draft ? { ...draft, url: value } : draft)}
                />
                <Input
                  value={bookmarkEditDraft.iconUrl}
                  placeholder="图标地址"
                  onChange={(value) => setBookmarkEditDraft((draft) => draft ? { ...draft, iconUrl: value } : draft)}
                />
              </>
            ) : null}
          </form>
        ) : null}
      </Modal>
      <Modal
        title="书签管理"
        visible={bookmarkManagerOpen}
        onCancel={() => setBookmarkManagerOpen(false)}
        footer={null}
        width={860}
      >
        <BookmarkManagerContent>
          <div className="bookmark-manager-toolbar">
            <div className="bookmark-manager-toolbar-actions">
              <button
                type="button"
                className="bookmark-manager-action"
                onClick={() => openBookmarkCreate('url')}
              >
                新建书签
              </button>
              <button
                type="button"
                className="bookmark-manager-action"
                onClick={() => openBookmarkCreate('folder')}
              >
                新建文件夹
              </button>
            </div>
            <div className="bookmark-manager-toolbar-right">
              <button
                type="button"
                className="bookmark-manager-action"
                onClick={expandAllBookmarkFolders}
                disabled={!bookmarkFolderIds.length || collapsedBookmarkFolderIds.length === 0}
              >
                展开全部
              </button>
              <button
                type="button"
                className="bookmark-manager-action"
                onClick={collapseAllBookmarkFolders}
                disabled={!bookmarkFolderIds.length || collapsedBookmarkFolderIds.length === bookmarkFolderIds.length}
              >
                收起全部
              </button>
            </div>
          </div>
          {renderBookmarkManagerRows(bookmarks)}
        </BookmarkManagerContent>
      </Modal>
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

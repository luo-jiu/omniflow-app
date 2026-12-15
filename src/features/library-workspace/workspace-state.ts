export type SearchWorkspaceMode = 'files' | 'web';

export type BrowserInternalTabKind = 'settings' | 'history';
export type BrowserTabKind = 'page' | BrowserInternalTabKind;
export type BrowserTitleSource = 'system' | 'page' | 'bookmark' | 'url';

export type BrowserTab = {
  canGoBack?: boolean;
  canGoForward?: boolean;
  id: string;
  iconSourceUrl?: string;
  iconUrl?: string;
  isLoading?: boolean;
  /** Live native guest state only. Like loading, never persist across a restart. */
  isDiscarded?: boolean;
  kind?: BrowserTabKind;
  title: string;
  titleSource?: BrowserTitleSource;
  url: string;
};

export function isBrowserInternalTab(tab: BrowserTab | null | undefined) {
  return tab?.kind === 'settings' || tab?.kind === 'history';
}

export type WorkspaceDisplayMode = 'search-home' | 'file-viewer' | 'browser' | 'tools' | 'system';

export interface LibraryDetailWorkspaceState {
  activeBrowserTabId: string | null;
  browserInput: string;
  browserModeOpen: boolean;
  browserResourcePanelVisible?: boolean;
  browserTabs: BrowserTab[];
  searchDraft: string;
  searchMode: SearchWorkspaceMode;
  workspaceDisplayMode: WorkspaceDisplayMode;
}

const defaultLibraryDetailWorkspaceState: LibraryDetailWorkspaceState = {
  activeBrowserTabId: null,
  browserInput: '',
  browserModeOpen: false,
  browserTabs: [],
  searchDraft: '',
  searchMode: 'files',
  workspaceDisplayMode: 'file-viewer',
};

export function createDefaultLibraryDetailWorkspaceState(): LibraryDetailWorkspaceState {
  return {
    ...defaultLibraryDetailWorkspaceState,
    browserTabs: [],
  };
}

const libraryDetailWorkspaceStateCache = new Map<string, LibraryDetailWorkspaceState>();

function normalizeBrowserTab(raw: BrowserTab | null | undefined): BrowserTab | null {
  if (!raw) {
    return null;
  }
  const id = String(raw.id || '').trim();
  if (!id) {
    return null;
  }
  const kind = raw.kind === 'settings' || raw.kind === 'history' ? raw.kind : 'page';
  const url = kind === 'page' ? String(raw.url || '').trim() : '';
  const title = typeof raw.title === 'string' ? raw.title : '';
  const titleSource = !url ? 'system'
    : raw.titleSource === 'page' || raw.titleSource === 'bookmark' || raw.titleSource === 'url'
      ? raw.titleSource
      : title ? 'page' : 'url';
  return {
    canGoBack: Boolean(raw.canGoBack),
    canGoForward: Boolean(raw.canGoForward),
    id,
    iconSourceUrl: typeof raw.iconSourceUrl === 'string' ? raw.iconSourceUrl.trim() : undefined,
    iconUrl: typeof raw.iconUrl === 'string' ? raw.iconUrl.trim() : undefined,
    kind,
    title: titleSource === 'system' ? '' : title,
    titleSource,
    url,
  };
}

export function normalizeLibraryDetailWorkspaceState(
  raw: LibraryDetailWorkspaceState | null | undefined,
): LibraryDetailWorkspaceState {
  if (!raw) {
    return createDefaultLibraryDetailWorkspaceState();
  }

  const browserTabs = Array.isArray(raw.browserTabs)
    ? raw.browserTabs
        .map((tab) => normalizeBrowserTab(tab))
        .filter((tab): tab is BrowserTab => Boolean(tab))
    : [];

  const rawActiveBrowserTabId = String(raw.activeBrowserTabId || '').trim();
  const activeBrowserTab = browserTabs.find((tab) => tab.id === rawActiveBrowserTabId)
    ?? browserTabs[browserTabs.length - 1]
    ?? null;
  const activeBrowserTabId = activeBrowserTab?.id ?? null;

  const browserModeOpen = Boolean(raw.browserModeOpen && activeBrowserTabId && browserTabs.length > 0);
  const searchMode: SearchWorkspaceMode = raw.searchMode === 'web' ? 'web' : 'files';

  let workspaceDisplayMode: WorkspaceDisplayMode = raw.workspaceDisplayMode === 'search-home'
    || raw.workspaceDisplayMode === 'browser' || raw.workspaceDisplayMode === 'tools'
    ? raw.workspaceDisplayMode : 'file-viewer';
  if (workspaceDisplayMode === 'browser' && !browserModeOpen) {
    workspaceDisplayMode = 'file-viewer';
  }

  const browserInput = String(raw.browserInput || '').trim() || activeBrowserTab?.url || '';

  return {
    activeBrowserTabId,
    browserInput,
    browserModeOpen,
    browserResourcePanelVisible: Boolean(raw.browserResourcePanelVisible),
    browserTabs,
    searchDraft: String(raw.searchDraft || ''),
    searchMode,
    workspaceDisplayMode,
  };
}

export function loadLibraryDetailWorkspaceState(cacheKey?: string): LibraryDetailWorkspaceState {
  if (!cacheKey) {
    return createDefaultLibraryDetailWorkspaceState();
  }
  return normalizeLibraryDetailWorkspaceState(libraryDetailWorkspaceStateCache.get(cacheKey));
}

export function saveLibraryDetailWorkspaceState(
  cacheKey: string | undefined,
  state: LibraryDetailWorkspaceState,
) {
  if (!cacheKey) {
    return;
  }
  libraryDetailWorkspaceStateCache.set(cacheKey, normalizeLibraryDetailWorkspaceState(state));
}

export function clearLibraryDetailWorkspaceState(cacheKey?: string) {
  if (!cacheKey) {
    return;
  }
  libraryDetailWorkspaceStateCache.delete(cacheKey);
}

export function clearAllLibraryDetailWorkspaceStates() {
  libraryDetailWorkspaceStateCache.clear();
}

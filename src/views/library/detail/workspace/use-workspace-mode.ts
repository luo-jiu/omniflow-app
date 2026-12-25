import React from 'react';
import {
  loadLibraryDetailWorkspaceState,
  saveLibraryDetailWorkspaceState,
  type LibraryDetailWorkspaceState,
  type SearchWorkspaceMode,
  type WorkspaceDisplayMode,
} from '@/features/library-workspace/workspace-state';
import type { SystemWorkspaceReturnMode } from '@/features/system-workspace';
import { isDisposingLibraryWorkspace } from '@/features/workspace-resource-release';

export function useWorkspaceMode(libraryId: number) {
  const initialWorkspaceState = React.useMemo(
    () => loadLibraryDetailWorkspaceState(`library:${libraryId}`), [libraryId],
  );
  const [browserModeOpen, setBrowserModeOpen] = React.useState(initialWorkspaceState.browserModeOpen);
  const [workspaceDisplayMode, setWorkspaceDisplayMode] = React.useState(initialWorkspaceState.workspaceDisplayMode);
  const [searchMode, setSearchMode] = React.useState(initialWorkspaceState.searchMode);
  const [systemWorkspaceReturnMode, setSystemWorkspaceReturnMode] = React.useState<SystemWorkspaceReturnMode>('search-home');

  const transitions = React.useMemo(() => {
    const show = (mode: 'file-viewer' | 'tools' | 'system') => {
      setBrowserModeOpen(false);
      setWorkspaceDisplayMode(mode);
    };
    return {
      showSearchHome(nextMode?: SearchWorkspaceMode) {
        setBrowserModeOpen(false);
        if (nextMode) setSearchMode(nextMode);
        setWorkspaceDisplayMode('search-home');
      },
      openFileWorkspace: () => show('file-viewer'),
      openToolsWorkspace: () => show('tools'),
      showSystemWorkspace: () => show('system'),
    };
  }, []);

  return {
    initialWorkspaceState, browserModeOpen, workspaceDisplayMode, searchMode,
    systemWorkspaceReturnMode, setSystemWorkspaceReturnMode, transitions,
    modeSetters: { setBrowserModeOpen, setWorkspaceDisplayMode, setSearchMode },
  };
}

export function useSystemWorkspaceReturn(
  mode: SystemWorkspaceReturnMode, browserTabCount: number, openEmbeddedBrowser: () => void,
  transitions: ReturnType<typeof useWorkspaceMode>['transitions'],
) {
  return React.useCallback(() => {
    if (mode === 'browser' && browserTabCount > 0) openEmbeddedBrowser();
    else if (mode === 'tools') transitions.openToolsWorkspace();
    else if (mode === 'search-home') transitions.showSearchHome();
    else transitions.openFileWorkspace();
  }, [browserTabCount, mode, openEmbeddedBrowser, transitions]);
}

// Register after browser reconciliation. A release must not put the last snapshot back in the cache.
export function useWorkspacePersistence(
  libraryId: number, state: LibraryDetailWorkspaceState, setWorkspaceDisplayMode: (mode: WorkspaceDisplayMode) => void,
) {
  const workspaceCacheKey = `library:${libraryId}`;
  const latestWorkspaceStateRef = React.useRef(state);
  const {
    activeBrowserTabId, browserInput, browserModeOpen, browserResourcePanelVisible, browserTabs,
    searchDraft, searchMode, workspaceDisplayMode,
  } = state;

  React.useEffect(() => {
    if (!browserModeOpen && workspaceDisplayMode === 'browser') setWorkspaceDisplayMode('file-viewer');
  }, [browserModeOpen, workspaceDisplayMode, setWorkspaceDisplayMode]);

  React.useEffect(() => {
    const snapshot = {
      activeBrowserTabId, browserInput, browserModeOpen, browserResourcePanelVisible, browserTabs,
      searchDraft, searchMode, workspaceDisplayMode,
    };
    latestWorkspaceStateRef.current = snapshot;
    saveLibraryDetailWorkspaceState(workspaceCacheKey, snapshot);
  }, [
    activeBrowserTabId, browserInput, browserModeOpen, browserResourcePanelVisible, browserTabs,
    searchDraft, searchMode, workspaceCacheKey, workspaceDisplayMode,
  ]);

  React.useEffect(() => () => {
    if (!isDisposingLibraryWorkspace(libraryId)) {
      saveLibraryDetailWorkspaceState(workspaceCacheKey, latestWorkspaceStateRef.current);
    }
  }, [libraryId, workspaceCacheKey]);
}

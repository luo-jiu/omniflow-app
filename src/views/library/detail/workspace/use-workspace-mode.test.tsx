import React from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { afterEach, expect, it, vi } from 'vitest';
import * as cache from '@/features/library-workspace/workspace-state';
import { beginLibraryDisposing } from '@/features/workspace-resource-release/dispose-markers';
import { useSystemWorkspaceReturn, useWorkspaceMode, useWorkspacePersistence } from './use-workspace-mode';

vi.mock('@/features/workspace-resource-release', () => import('@/features/workspace-resource-release/dispose-markers'));

let tree: ReactTestRenderer;
let mode: ReturnType<typeof useWorkspaceMode>;
let restore: () => void;
const openBrowser = vi.fn();

function Library({ id }: { id: number }) {
  mode = useWorkspaceMode(id);
  const { initialWorkspaceState, workspaceDisplayMode, browserModeOpen, searchMode, modeSetters } = mode;
  restore = useSystemWorkspaceReturn(
    mode.systemWorkspaceReturnMode, initialWorkspaceState.browserTabs.length, openBrowser, mode.transitions,
  );
  useWorkspacePersistence(id, {
    ...initialWorkspaceState, workspaceDisplayMode, browserModeOpen, searchMode,
  }, modeSetters.setWorkspaceDisplayMode);
  return null;
}

function view(id: number) {
  return React.createElement(Library, { key: id, id });
}

afterEach(() => {
  act(() => tree.unmount());
  cache.clearAllLibraryDetailWorkspaceStates();
  vi.restoreAllMocks();
  openBrowser.mockClear();
});

it('retains the latest committed mode on remount without restoring a released library', () => {
  const save = vi.spyOn(cache, 'saveLibraryDetailWorkspaceState');
  act(() => { tree = create(view(7)); });
  const commands = mode.transitions;
  act(() => tree.update(view(7)));
  expect(save).toHaveBeenCalledTimes(1);
  act(() => {
    commands.showSearchHome('web');
    commands.openFileWorkspace();
    commands.openToolsWorkspace();
  });
  expect(save).toHaveBeenCalledTimes(2);
  expect(mode.transitions).toBe(commands);

  cache.clearLibraryDetailWorkspaceState('library:7');
  act(() => tree.update(view(8)));
  expect(mode.workspaceDisplayMode).toBe('file-viewer');
  act(() => mode.transitions.showSearchHome());
  const finish = beginLibraryDisposing(8);
  try {
    cache.clearLibraryDetailWorkspaceState('library:8');
    act(() => tree.update(view(7)));
    expect(cache.loadLibraryDetailWorkspaceState('library:8').workspaceDisplayMode).toBe('file-viewer');
    expect(mode.workspaceDisplayMode).toBe('tools');
    expect(mode.searchMode).toBe('web');
  } finally {
    finish();
  }
});

it('returns from a system tab to an existing browser, with a file fallback when no tab survives', () => {
  cache.saveLibraryDetailWorkspaceState('library:7', {
    ...cache.createDefaultLibraryDetailWorkspaceState(),
    activeBrowserTabId: 'page', browserTabs: [{ id: 'page', url: '', title: '' }],
    browserModeOpen: true, workspaceDisplayMode: 'browser',
  });
  act(() => { tree = create(view(7)); });
  for (const id of [7, 8]) {
    act(() => tree.update(view(id)));
    act(() => {
      mode.setSystemWorkspaceReturnMode('browser');
      mode.transitions.showSystemWorkspace();
    });
    expect(mode.browserModeOpen).toBe(false);
    act(() => restore());
  }
  expect(openBrowser).toHaveBeenCalledTimes(1);
  expect(mode.workspaceDisplayMode).toBe('file-viewer');
  act(() => mode.modeSetters.setWorkspaceDisplayMode('browser'));
  expect(mode.workspaceDisplayMode).toBe('file-viewer');
});

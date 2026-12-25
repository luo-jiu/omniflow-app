import type React from 'react';
import { act, create } from 'react-test-renderer';
import { expect, it, vi } from 'vitest';
import type { FileViewerTab } from '@/contexts/file-viewer.context';
import type { DirectorySidebarHandle } from '@/features/file-explorer';
import { trackLocalEdit } from '@/features/file-viewer/services/local-text-edits';
import { panelTabId } from '@/features/library-workspace/panel-tabs';
import {
  beginWorkspaceSplit, createWorkspaceTabLayout, focusWorkspacePane, moveWorkspaceTab, openWorkspaceContent,
  type WorkspaceTabLayout,
} from '@/features/workspace-tabs/layout';
import { useTabClose } from './use-tab-close';
import { usePanelLabelManagement } from './use-workspace-label-actions';
import { useWorkspaceTabMenu } from './use-workspace-tab-menu';

vi.mock('@/features/file-labels/hooks/useFileLabelManagementDialogs', () => ({ useFileLabelManagementDialogs: () => ({}) }));
vi.mock('@/features/file-labels/hooks/useFileLabelPicker', () => ({ useFileLabelPicker: vi.fn() }));

function file(id: string): FileViewerTab {
  return { id, libraryId: 42, nodeId: null, fileUrl: id, fileName: id, fileType: null, loading: false, contentRevision: null };
}

function split(left: string, right: string) {
  const initial = beginWorkspaceSplit(createWorkspaceTabLayout([left, right]), 'main', left);
  const current = { current: openWorkspaceContent(initial, 'main', right) };
  return { current, change: (update: (layout: WorkspaceTabLayout) => WorkspaceTabLayout) => {
    current.current = update(current.current);
  } };
}

it('refreshes only the focused split member and invalidates the menu on refocus, move and unmount', () => {
  const workspace = split('a', 'b');
  const files = { tabs: [file('a'), file('b')], reloadActiveTab: vi.fn() };
  const close = { current: vi.fn() };
  const sidebar = { current: { openTabContextMenu: vi.fn<DirectorySidebarHandle['openTabContextMenu']>() } };
  let menu!: ReturnType<typeof useWorkspaceTabMenu>;
  function Probe() {
    menu = useWorkspaceTabMenu(workspace, files, 'scope', [], sidebar, close, vi.fn(), vi.fn());
    return null;
  }
  let root!: ReturnType<typeof create>;
  act(() => { root = create(<Probe />); });
  function show(windowId = 'main') {
    menu.openWorkspaceTabContextMenu({ clientX: 1, clientY: 2 } as React.MouseEvent<HTMLDivElement>,
      { kind: 'file', id: 'a', tab: files.tabs[0] }, windowId);
    return sidebar.current.openTabContextMenu.mock.lastCall![0];
  }
  const right = show();
  right.onTabAction('refresh-tab');
  workspace.change(layout => focusWorkspacePane(layout, 'main', 'a', 'left'));
  right.onTabAction('refresh-tab');
  const left = show();
  left.onTabAction('refresh-tab');
  workspace.change(layout => moveWorkspaceTab(layout, 'a', 'aux', null));
  left.onTabAction('close-tab');
  const auxiliary = show('aux');
  expect(auxiliary.workspaceWindowId).toBe('aux');
  expect(auxiliary.isCurrent()).toBe(true);
  act(() => root.unmount());
  auxiliary.onTabAction('close-tab');
  expect(auxiliary.isCurrent()).toBe(false);
  expect(close.current).not.toHaveBeenCalled();
  expect(files.reloadActiveTab.mock.calls).toEqual([['b'], ['a']]);
});

it('keeps the sibling file on system close, and confirms local edits before releasing a pair', async () => {
  const panel = panelTabId('settings');
  const workspace = split('file', panel);
  const events: string[] = [];
  const files = { tabs: [file('file')], closeTab: (id: string) => events.push('close ' + id) };
  let close!: ReturnType<typeof useTabClose>;
  function Probe() {
    close = useTabClose({
      workspaceTabIds: ['file', panel], mainContentId: panel, mainGroup: workspace.current.current.windows.main.tabs[0],
      panelTabs: ['settings'], setPanelTabs: () => events.push('panels'),
    }, workspace, files, 'scope', 'system', 'browser', id => events.push('activate ' + id), () => events.push('restore'));
    return null;
  }
  let root!: ReturnType<typeof create>;
  act(() => { root = create(<Probe />); });
  close.closeContents([panel]);
  expect(events.splice(0)).toEqual(['panels', 'activate file']);
  const untrack = trackLocalEdit('file', {
    revision: () => 1, pending: () => true, decide: async () => 'cancel', discard: vi.fn(), save: vi.fn(),
  });
  try {
    await act(async () => close.closeContents(['file', panel]));
    expect(events).toEqual([]);
  } finally {
    untrack();
  }
  close.closeContents(['file', panel]);
  expect(events).toEqual(['close file', 'panels', 'restore']);
  act(() => root.unmount());
});

it('uses the current close action in one label scope and ignores late removals after switch or teardown', async () => {
  const initial = vi.fn();
  const latest = vi.fn();
  let resolve!: (ids: number[]) => void;
  const refreshFromServer = () => new Promise<number[]>(done => { resolve = done; });
  let refresh!: () => Promise<void>;
  function Probe({ scope, close }: { scope: string; close: (ids: readonly number[]) => void }) {
    const labels = { scopeKey: scope, refreshFromServer, renameLabel: vi.fn(), deleteLabel: vi.fn() };
    refresh = usePanelLabelManagement('Library', labels, close).refreshFileLabels;
    return null;
  }
  let root!: ReturnType<typeof create>;
  act(() => { root = create(<Probe scope="a" close={initial} />); });
  const current = refresh();
  act(() => root.update(<Probe scope="a" close={latest} />));
  resolve([11]);
  await current;
  const oldLibrary = refresh();
  act(() => root.update(<Probe scope="b" close={latest} />));
  resolve([12]);
  await oldLibrary;
  const closed = refresh();
  act(() => root.unmount());
  resolve([13]);
  await closed;
  expect(initial).not.toHaveBeenCalled();
  expect(latest.mock.calls).toEqual([[[11]]]);
});

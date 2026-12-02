import React, { createRef, useState } from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { subscribeLibraryNodesMutated } from '../../services/node-mutation-events';
import { TREE_LOCATE_NODE_EVENT } from '@/features/file-explorer/services/tree-locate';
import type { NativeDirectoryMenuRequest, NativeDirectoryMenuResult } from '@/shared/directory-menu';
import { DirectoryTreeToolbar } from './DirectoryTreeToolbar';
import DirectoryTree, { type DirectoryTreeHandle } from './index';

const { copyLibraryNode, fetchNodeDetailById, toastError, toastInfo } = vi.hoisted(() => ({
  copyLibraryNode: vi.fn(),
  fetchNodeDetailById: vi.fn(),
  toastError: vi.fn(),
  toastInfo: vi.fn(),
}));

vi.mock('@douyinfe/semi-ui', async () => {
  const { createRequire } = await import('node:module');
  const require = createRequire(import.meta.url);
  const cssLoader = require.extensions['.css'];
  // Use Semi's actual tree and lazy-load state in the renderer test.
  require.extensions['.css'] = () => {};
  try {
    const semi = require('@douyinfe/semi-ui') as typeof import('@douyinfe/semi-ui');
    return {
      ...semi,
      Toast: { ...semi.Toast, error: toastError, info: toastInfo, success: vi.fn() },
      Tree: (props: React.ComponentProps<typeof semi.Tree>) => <semi.Tree {...props} motion={false} />,
    };
  } finally {
    if (cssLoader) require.extensions['.css'] = cssLoader;
    else delete require.extensions['.css'];
  }
});
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: { id: 31 } }) }));
vi.mock('@/hooks/useFileViewer', () => ({ useFileViewer: () => ({ closeTabByNodeId: vi.fn(), tabs: [] }) }));
vi.mock('@/features/file-viewer/services/global-audio-player', () => ({ globalAudioPlayer: {} }));
vi.mock('../../services/file.api', async (importOriginal) => ({
  ...await importOriginal<typeof import('../../services/file.api')>(),
  copyLibraryNode,
  fetchNodeDetailById,
}));
vi.mock('@/utils/runtimeLogger', () => ({
  runtimeLogger: { debug: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));
vi.mock('@/features/file-explorer/components/migration-dialog', () => ({ default: () => null }));

const libraryId = 3;
const rootNodeId = 100;
const child = { id: 11, key: '9:11', parentId: 9, name: 'Page 1', type: 'file', ext: 'txt', isLeaf: true };
const folder = {
  id: 9, key: '100:9', parentId: rootNodeId, type: 'dir', name: 'Folder', isLeaf: false,
  builtInType: 'DEF', archiveMode: 0, children: [] as Array<typeof child>, loaded: false,
};
const mockRead = vi.fn<() => Promise<Array<typeof child>>>();
const openViewer = vi.fn();
const selectionChanged = vi.fn();
let resetChildren: () => void;
let view: ReactTestRenderer | undefined;

function TreeFixture({ comic = false, treeRef, renderToolbar, onCreateFileLabel, onRefreshNode, onPickFileDestination }: {
  comic?: boolean;
  treeRef?: React.Ref<DirectoryTreeHandle>;
  renderToolbar?: React.ComponentProps<typeof DirectoryTree>['renderToolbar'];
  onCreateFileLabel?: () => void;
  onRefreshNode?: React.ComponentProps<typeof DirectoryTree>['onRefreshNode'];
  onPickFileDestination?: React.ComponentProps<typeof DirectoryTree>['onPickFileDestination'];
}) {
  const initial = comic
    ? { ...folder, name: 'Comic', builtInType: 'COMIC', children: [child], loaded: true }
    : folder;
  const [node, setNode] = useState(initial);
  const [expandedKeys, setExpandedKeys] = useState<string[]>([]);
  resetChildren = () => setNode(initial);

  return (
    <DirectoryTree
      treeRef={treeRef}
      renderToolbar={renderToolbar}
      onCreateFileLabel={onCreateFileLabel}
      onRefreshNode={onRefreshNode}
      onPickFileDestination={onPickFileDestination}
      libraryTitle="联测资料库"
      treeData={[node]}
      expandedKeys={expandedKeys}
      onExpand={keys => setExpandedKeys(node.loaded ? keys : keys.filter(key => key !== node.key))}
      onDoubleClick={openViewer}
      onSelectionChange={selectionChanged}
      loadData={async () => {
        if (node.loaded) return;
        const children = await mockRead();
        setNode({ ...node, children, loaded: true });
        setExpandedKeys([node.key]);
      }}
      ensureTreeChildForLocate={async () => {}}
      expandTreePathForLocate={setExpandedKeys}
      sidePanelReady={false}
      libraryId={libraryId}
      rootNodeId={rootNodeId}
    />
  );
}

function arrows() {
  return view!.root.findAllByProps({ 'aria-label': '展开或折叠目录' });
}

async function clickArrow() {
  await act(async () => arrows()[0].props.onClick({
    stopPropagation() {},
    nativeEvent: { stopImmediatePropagation() {} },
  }));
}

function visibleChildCount() {
  return view!.root.findAllByProps({ 'data-key': child.key }).length;
}

function selectRow(key?: string) {
  act(() => view!.root.findByProps({ className: 'tree-container' }).props.onClick({
    target: { closest: (selector: string) => key && selector === '.semi-tree-option' ? { dataset: { key } } : null },
  }));
}

beforeEach(() => {
  vi.clearAllMocks();
  const requestAnimationFrame = vi.fn(() => 1);
  vi.stubGlobal('requestAnimationFrame', requestAnimationFrame);
  vi.stubGlobal('cancelAnimationFrame', vi.fn());
  vi.stubGlobal('document', { querySelectorAll: () => [] });
  vi.stubGlobal('window', Object.assign(new EventTarget(), {
    requestAnimationFrame, setTimeout, clearTimeout,
    electronAPI: { fileTransferGetDownloadUrlEnvironment: async () => null },
  }));
  mockRead.mockReset();
  mockRead.mockResolvedValue([child]);
});

afterEach(() => {
  act(() => view?.unmount());
  view = undefined;
  vi.unstubAllGlobals();
});

it('reloads a collapsed folder from its arrow after refresh discards its children', async () => {
  await act(async () => { view = create(<TreeFixture />); });
  selectRow(folder.key);
  expect(selectionChanged).toHaveBeenLastCalledWith(expect.objectContaining({ selectedNodeIds: [folder.id] }));
  await clickArrow();
  expect(visibleChildCount()).toBe(1);
  await clickArrow();
  expect(visibleChildCount()).toBe(0);
  act(() => resetChildren());

  await clickArrow();
  expect(visibleChildCount()).toBe(1);
  expect(mockRead).toHaveBeenCalledTimes(2);
  expect(openViewer).not.toHaveBeenCalled();
  expect(selectionChanged).toHaveBeenLastCalledWith(expect.objectContaining({ selectedNodeIds: [folder.id] }));
});

it('restores the arrow and permits a retry after the folder read fails', async () => {
  mockRead.mockRejectedValueOnce(new Error('transient read failure'));
  await act(async () => { view = create(<TreeFixture />); });

  await clickArrow();
  expect(visibleChildCount()).toBe(0);
  expect(arrows()).toHaveLength(1);
  expect(toastError.mock.calls).toEqual([['展开目录失败：transient read failure']]);

  await clickArrow();
  expect(visibleChildCount()).toBe(1);
  expect(mockRead).toHaveBeenCalledTimes(2);
});

it('uses the deepest expanded branch for indentation even when folded descendants retain their keys', async () => {
  const deepChild = { ...folder, id: 12, parentId: 10, key: '10:12', loaded: true, children: [{ ...child, parentId: 12, key: '12:11' }] };
  const deepRoot = { ...folder, id: 10, key: '100:10', loaded: true, children: [deepChild] };
  const shallowRoot = { ...folder, loaded: true, children: [{ ...child, key: '9:13', id: 13 }] };
  const treeData = [shallowRoot, deepRoot];
  const render = (expandedKeys: string[]) => <DirectoryTree
    treeData={treeData} expandedKeys={expandedKeys} libraryId={libraryId} rootNodeId={rootNodeId}
    onExpand={vi.fn()} onDoubleClick={openViewer} ensureTreeChildForLocate={vi.fn()} expandTreePathForLocate={vi.fn()}
    sidePanelReady={false}
  />;
  const visibleDepth = () => view!.root.findByProps({ className: 'custom-tree-wrapper' }).props.style['--tree-visible-depth'];

  await act(async () => { view = create(render([shallowRoot.key, deepRoot.key, deepChild.key])); });
  expect(visibleDepth()).toBe(2);
  act(() => view!.update(render([shallowRoot.key, deepChild.key])));
  expect(visibleDepth()).toBe(1);
  act(() => view!.update(render([deepChild.key])));
  expect(visibleDepth()).toBe(0);
});

it('hides the original tree and the arrow again after collapsing a built-in folder opened by locate', async () => {
  fetchNodeDetailById
    .mockResolvedValueOnce({ ...child, libraryId })
    .mockResolvedValueOnce({ ...folder, libraryId });
  await act(async () => { view = create(<TreeFixture comic />); });
  expect(arrows()).toHaveLength(0);

  await act(async () => {
    window.dispatchEvent(new CustomEvent(TREE_LOCATE_NODE_EVENT, { detail: { libraryId, nodeId: child.id } }));
  });
  expect(visibleChildCount()).toBe(1);
  expect(arrows()).toHaveLength(1);

  await clickArrow();
  expect(visibleChildCount()).toBe(0);
  expect(arrows()).toHaveLength(0);
  expect(mockRead).not.toHaveBeenCalled();
});

it('opens a hidden original directory only when explicitly selected and releases it on collapse all', async () => {
  const treeRef = createRef<DirectoryTreeHandle>();
  await act(async () => { view = create(<TreeFixture comic treeRef={treeRef} />); });
  expect(treeRef.current?.expandSelectedRawDirectory()).toBeUndefined();

  selectRow(folder.key);
  await act(async () => treeRef.current?.expandSelectedRawDirectory());
  expect(treeRef.current?.isRawDirectoryOpen(folder.key)).toBe(true);
  expect(visibleChildCount()).toBe(1);
  expect(arrows()).toHaveLength(1);
  expect(openViewer).not.toHaveBeenCalled();

  act(() => { treeRef.current?.prepareCollapse([folder.key]); });
  expect(treeRef.current?.isRawDirectoryOpen(folder.key)).toBe(false);
  expect(visibleChildCount()).toBe(0);
  expect(arrows()).toHaveLength(0);
});

it('distinguishes a selected directory from file-only or empty selection for expansion', async () => {
  const renderToolbar = vi.fn(() => null);
  await act(async () => { view = create(<TreeFixture renderToolbar={renderToolbar} />); });
  expect(renderToolbar).toHaveBeenLastCalledWith(undefined, true, expect.any(Function));

  selectRow(folder.key);
  expect(renderToolbar).toHaveBeenLastCalledWith([folder.key], true, expect.any(Function));
  await clickArrow();
  selectRow(child.key);
  expect(renderToolbar).toHaveBeenLastCalledWith([], true, expect.any(Function));

  const sectionToggle = (name: string) => view!.root.find(node => node.type === 'button' && node.props['aria-label'] === name);
  act(() => sectionToggle('折叠联测资料库').props.onClick());
  expect(renderToolbar).toHaveBeenLastCalledWith([], false, expect.any(Function));
  act(() => sectionToggle('展开联测资料库').props.onClick());
  expect(renderToolbar).toHaveBeenLastCalledWith([], true, expect.any(Function));
  expect(visibleChildCount()).toBe(1);

  await clickArrow();
  expect(renderToolbar).toHaveBeenLastCalledWith([], true, expect.any(Function));

  selectRow();
  expect(renderToolbar).toHaveBeenLastCalledWith(undefined, true, expect.any(Function));
});

it('opens the same root menu from the toolbar and blank space at the event coordinates', async () => {
  const open = vi.fn<(request: NativeDirectoryMenuRequest) => Promise<NativeDirectoryMenuResult>>()
    .mockResolvedValue({ type: 'cancel' });
  window.electronDirectoryMenu = { open, cancel: vi.fn().mockResolvedValue(true) };
  const onCreateFileLabel = vi.fn();
  const onRefreshNode = vi.fn();
  const noop = () => {};
  await act(async () => {
    view = create(<TreeFixture onRefreshNode={onRefreshNode} onCreateFileLabel={onCreateFileLabel}
      renderToolbar={(_selection, _expanded, openRootMenu) => <DirectoryTreeToolbar
        groupRef={null}
        onOpenCreateMenu={openRootMenu}
        onSearch={noop}
        onExpand={noop}
        onCollapse={noop}
        expanding={false}
        expandDisabled={false}
        collapseAll={true}
        collapseDisabled={false}
      />} />);
  });

  const plus = view!.root.find(node => node.type === 'button' && node.props['aria-label'] === '新建菜单');
  const tree = view!.root.findByProps({ className: 'tree-container' });
  const event = {
    clientX: 127, clientY: 18, target: { closest: () => null },
    preventDefault: vi.fn(), stopPropagation: vi.fn(),
  };
  await act(async () => plus.props.onClick(event));
  await act(async () => plus.props.onContextMenu(event));
  await act(async () => tree.props.onContextMenu(event));

  const menu = open.mock.calls[0][0];
  expect(open).toHaveBeenCalledTimes(3);
  expect(menu).toMatchObject({ x: 127, y: 18 });
  expect(menu.items.map(item => item.key)).toEqual([
    'new-file', 'new-folder', 'new-label', 'root-divider-create-upload', 'upload-file', 'upload-folder', 'root-divider-refresh', 'refresh',
  ]);
  expect(open.mock.calls[1][0]).toEqual({ ...menu, requestId: expect.any(String) });
  expect(open.mock.calls[2][0]).toEqual({ ...menu, requestId: expect.any(String) });
  expect(event.preventDefault).toHaveBeenCalledTimes(3);
  expect(event.stopPropagation).toHaveBeenCalledTimes(3);
  expect(onCreateFileLabel).not.toHaveBeenCalled();

  open.mockResolvedValueOnce({ type: 'action', key: 'new-label' });
  await act(async () => plus.props.onClick({
    ...event, clientX: 0, clientY: 0,
    currentTarget: { tagName: 'BUTTON', getBoundingClientRect: () => ({ left: 120, bottom: 32 }) },
  }));
  expect(open.mock.lastCall?.[0]).toMatchObject({ x: 120, y: 32 });
  expect(onCreateFileLabel).toHaveBeenCalledOnce();

  open.mockResolvedValueOnce({ type: 'action', key: 'refresh' });
  await act(async () => tree.props.onContextMenu(event));
  expect(onRefreshNode).toHaveBeenCalledWith(expect.objectContaining({ id: rootNodeId, key: 'root' }));
});

it.each([libraryId, 4])('copies a collapsed folder recursively into repository %i and refreshes its destination', async targetLibraryId => {
  const open = vi.fn().mockResolvedValue({ type: 'action', key: 'copy-to' });
  window.electronDirectoryMenu = { open, cancel: vi.fn().mockResolvedValue(true) };
  const pick = vi.fn().mockResolvedValue({ id: rootNodeId, libraryId: targetLibraryId, pathLabel: '/' });
  const mutation = vi.fn();
  const unsubscribe = subscribeLibraryNodesMutated(mutation);
  copyLibraryNode.mockResolvedValueOnce({ node: { id: 55 } });
  await act(async () => { view = create(<TreeFixture onPickFileDestination={pick} />); });
  const row = view!.root.findByProps({ 'data-node-key': folder.key });
  await act(async () => row.props.onContextMenu({
    clientX: 40, clientY: 80, preventDefault() {}, stopPropagation() {},
  }));
  expect(pick).toHaveBeenCalledWith({
    operation: 'copy', sourceFolderId: folder.id, currentParentId: rootNodeId, sourceName: folder.name,
  });
  expect(copyLibraryNode).toHaveBeenCalledWith({
    libraryId, nodeId: folder.id, parentId: rootNodeId, conflictPolicy: 'auto_rename', recursive: true,
    ...(targetLibraryId !== libraryId && { targetLibraryId }),
  }, expect.any(Function));
  act(() => copyLibraryNode.mock.lastCall?.[1]());
  const toast = toastInfo.mock.lastCall?.[0];
  expect(toast.content.props.children[1].props.href).toBe('#/transfer-center?tab=copy');
  unsubscribe();
  expect(mutation.mock.calls).toEqual([[expect.objectContaining({ libraryId: targetLibraryId, affectedParentIds: [rootNodeId] })]]);
  expect(mockRead).not.toHaveBeenCalled();
});

it('copies a nested file path with or without the repository namespace', async () => {
  const clipboard = { writeText: vi.fn().mockResolvedValue(undefined) };
  vi.stubGlobal('navigator', { clipboard });
  const open = vi.fn()
    .mockResolvedValueOnce({ type: 'action', key: 'copy-path' })
    .mockResolvedValueOnce({ type: 'action', key: 'copy-library-path' });
  window.electronDirectoryMenu = { open, cancel: vi.fn().mockResolvedValue(true) };
  await act(async () => { view = create(<TreeFixture />); });
  await clickArrow();
  const row = view!.root.findByProps({ 'data-node-key': child.key });
  const event = { clientX: 40, clientY: 80, preventDefault() {}, stopPropagation() {} };
  await act(async () => row.props.onContextMenu(event));
  await act(async () => row.props.onContextMenu(event));
  expect(clipboard.writeText.mock.calls).toEqual([
    ['/Folder/Page 1.txt'],
    ['联测资料库:///Folder/Page 1.txt'],
  ]);
});

it('discards a destination confirmed after the source tree unmounts', async () => {
  const open = vi.fn().mockResolvedValue({ type: 'action', key: 'copy-to' });
  window.electronDirectoryMenu = { open, cancel: vi.fn().mockResolvedValue(true) };
  let confirm!: (destination: { id: number; libraryId: number; pathLabel: string }) => void;
  const pick = vi.fn(() => new Promise<{ id: number; libraryId: number; pathLabel: string }>(resolve => { confirm = resolve; }));
  await act(async () => { view = create(<TreeFixture onPickFileDestination={pick} />); });
  await clickArrow();
  const row = view!.root.findByProps({ 'data-node-key': child.key });
  await act(async () => row.props.onContextMenu({
    clientX: 40, clientY: 80, preventDefault() {}, stopPropagation() {},
  }));
  expect(pick).toHaveBeenCalledWith({ operation: 'copy', currentParentId: folder.id, sourceName: 'Page 1.txt' });
  act(() => { view!.unmount(); view = undefined; });
  await act(async () => confirm({ id: rootNodeId, libraryId, pathLabel: '/' }));
  expect(copyLibraryNode).not.toHaveBeenCalled();
});

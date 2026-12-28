import React, { createRef } from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Toast, Tree } from '@douyinfe/semi-ui';
import { notifyLibraryFilesDeleted } from '@/features/file-viewer/services/file-deletion-events';
import { TREE_LOCATE_NODE_EVENT } from '../../services/tree-locate';
import DirectoryTree, { type DirectoryTreeHandle } from './index';

const { read, scope } = vi.hoisted(() => ({ read: vi.fn(), scope: { id: 31 } }));
vi.mock('@douyinfe/semi-ui', async () => {
  const { createRequire } = await import('node:module');
  const require = createRequire(import.meta.url);
  const cssLoader = require.extensions['.css'];
  require.extensions['.css'] = () => {};
  try {
    const semi = require('@douyinfe/semi-ui') as typeof import('@douyinfe/semi-ui');
    return {
      ...semi,
      Toast: { ...semi.Toast, error: vi.fn(), info: vi.fn(), success: vi.fn(), warning: vi.fn() },
      Tree: () => null,
    };
  } finally {
    if (cssLoader) require.extensions['.css'] = cssLoader;
    else delete require.extensions['.css'];
  }
});
vi.mock('@/config/api', () => ({ API_CONFIG: { BASE_URL: 'https://fixture.invalid' } }));
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: scope }) }));
vi.mock('@/hooks/useFileViewer', () => ({ useFileViewer: () => ({ closeTabByNodeId: vi.fn(), tabs: [] }) }));
vi.mock('@/features/file-viewer/services/global-audio-player', () => ({ globalAudioPlayer: {} }));
vi.mock('@/features/file-explorer/components/migration-dialog', () => ({ default: () => null }));
vi.mock('@/features/file-explorer/hooks/useDirectoryFileLabelBadges', () => ({ useDirectoryFileLabelBadges: () => new Map() }));
vi.mock('../../services/file.api', async original => ({
  ...await original<typeof import('../../services/file.api')>(), fetchNodeDetailById: read,
}));
vi.mock('@/utils/runtimeLogger', () => ({ runtimeLogger: { debug: vi.fn(), warn: vi.fn(), error: vi.fn() } }));

const leaf = (id: number, parentId: number) => ({
  id, parentId, key: [parentId, id].join(':'), type: 'file', isLeaf: true, libraryId: 7, name: 'fixture',
});
const first = leaf(11, 9);
const last = leaf(12, 9);
const folder = { ...leaf(9, 100), type: 'dir', isLeaf: false, loaded: true, children: [first, last] };
const tail = leaf(13, 100);
const nodes = [folder, tail];
const expandedKeys = [folder.key];
const treeRef = createRef<DirectoryTreeHandle>();
const selected = vi.fn();
const expand = vi.fn();
const ensure = vi.fn();
const reveal = vi.fn();
const load = vi.fn();
const scrollTo = vi.fn();
const frames = new Map<number, FrameRequestCallback>();
let view: ReactTestRenderer;
let animating: boolean;

function render(overrides: Partial<React.ComponentProps<typeof DirectoryTree>> = {}) {
  return <DirectoryTree treeRef={treeRef} libraryId={7} rootNodeId={100} treeData={nodes} expandedKeys={expandedKeys}
    ensureTreeChildForLocate={ensure} expandTreePathForLocate={expand} revealSidePanel={reveal}
    onExpand={expand} onDoubleClick={vi.fn()} onSelectionChange={selected} loadData={load} {...overrides} />;
}

function mount(overrides?: Parameters<typeof render>[0]) {
  const label = { closest: () => null, getBoundingClientRect: () => ({ top: 180, height: 20 }) };
  const viewport = {
    getAnimations: () => animating ? [{ playState: 'running' }] : [],
    contains: (node: unknown) => node === label, querySelector: () => label,
    addEventListener() {}, removeEventListener() {}, removeAttribute() {},
    getBoundingClientRect: () => ({ top: 20 }), clientWidth: 140, clientHeight: 100, scrollTop: 10, scrollTo,
  };
  act(() => { view = create(render(overrides), { createNodeMock: () => viewport }); });
}

function click(key: string, modifiers = {}) {
  view.root.findByProps({ className: 'tree-container' }).props.onClick({
    target: { closest: (selector: string) => selector === '.semi-tree-option' ? { dataset: { key } } : null },
    ...modifiers,
  });
}

function locate(nodeId: number, expandDirectory = false) {
  window.dispatchEvent(new CustomEvent(TREE_LOCATE_NODE_EVENT, { detail: { libraryId: 7, nodeId, expandDirectory } }));
}

function frame() {
  const entries = Array.from(frames);
  expect(entries).toHaveLength(1);
  frames.clear();
  act(() => entries[0][1](0));
}

beforeEach(() => {
  vi.clearAllMocks();
  load.mockReset();
  ensure.mockReset();
  vi.useFakeTimers();
  scope.id = 31;
  animating = false;
  let id = 0;
  vi.stubGlobal('window', Object.assign(new EventTarget(), {
    requestAnimationFrame: (callback: FrameRequestCallback) => { frames.set(++id, callback); return id; },
    cancelAnimationFrame: (key: number) => frames.delete(key), setTimeout, clearTimeout,
    electronAPI: { fileTransferGetDownloadUrlEnvironment: async () => null },
  }));
  vi.stubGlobal('document', { querySelectorAll: () => [] });
  read.mockImplementation(async id => [first, last, folder, tail].find(node => node.id === id));
});

afterEach(() => {
  act(() => view?.unmount());
  vi.unstubAllGlobals();
  vi.useRealTimers();
  expect(frames.size).toBe(0);
});

it('keeps sidebar sections visible and separates loading, retry and empty states', () => {
  const onRetryRoot = vi.fn();
  const props = { treeData: [], onRetryRoot, trailingSections: <div id="recent" /> };
  mount({ ...props, rootLoadState: 'loading' });
  const recent = view.root.findByProps({ id: 'recent' });
  expect(view.root.findByProps({ role: 'status' }).props['aria-busy']).toBe('true');
  expect(JSON.stringify(view.toJSON())).not.toContain('目录树为空');
  act(() => view.update(render({ ...props, rootLoadState: 'failed' })));
  act(() => view.root.findByProps({ role: 'alert' }).findByType('button').props.onClick());
  expect(onRetryRoot).toHaveBeenCalledOnce();
  act(() => view.update(render({ ...props, rootLoadState: 'ready' })));
  expect(view.root.findByProps({ id: 'recent' })).toBe(recent);
  expect(JSON.stringify(view.toJSON())).toContain('目录树为空');
});

it('uses current visible order and the original anchor for batched toggle and Shift clicks', () => {
  mount();
  act(() => {
    click(first.key);
    click(tail.key, { metaKey: true });
    click(last.key, { ctrlKey: true, shiftKey: true });
  });
  expect(selected).toHaveBeenLastCalledWith({ firstNode: first, primaryNode: last, selectedNodeIds: [11, 13, 12] });
  act(() => view.update(render({ expandedKeys: [] })));
  act(() => click(tail.key, { shiftKey: true }));
  expect(selected).toHaveBeenLastCalledWith({ firstNode: tail, primaryNode: tail, selectedNodeIds: [13] });
  act(() => click(folder.key, { shiftKey: true }));
  expect(selected).toHaveBeenLastCalledWith({ firstNode: folder, primaryNode: tail, selectedNodeIds: [9, 13] });
});

it('only clears the deleted anchor in the matching mutation scope', () => {
  mount();
  act(() => { click(first.key); click(last.key, { metaKey: true }); });
  const deletion = { libraryId: 7, backendScope: 'https://fixture.invalid', accountScope: 'user:31', nodeIds: [11] };
  act(() => notifyLibraryFilesDeleted({ ...deletion, accountScope: 'user:32' }));
  expect(selected).toHaveBeenLastCalledWith(expect.objectContaining({ selectedNodeIds: [11, 12] }));
  act(() => notifyLibraryFilesDeleted(deletion));
  expect(selected).toHaveBeenLastCalledWith({ firstNode: last, primaryNode: last, selectedNodeIds: [12] });
  act(() => click(tail.key, { shiftKey: true }));
  expect(selected).toHaveBeenLastCalledWith(expect.objectContaining({ selectedNodeIds: [13] }));
});

it('reuses the locate subscription, waits for a visible stationary row, and discards stale paths', async () => {
  const add = vi.spyOn(window, 'addEventListener');
  const remove = vi.spyOn(window, 'removeEventListener');
  let resume!: () => void;
  ensure.mockImplementationOnce(() => new Promise<void>(resolve => { resume = resolve; }));
  mount();
  await act(async () => locate(first.id));
  await act(async () => locate(tail.id));
  await act(async () => resume());
  expect(read.mock.calls).toEqual([[11], [9], [13]]);
  expect(ensure.mock.calls.map(args => args.slice(0, 2))).toEqual([[100, 9], [100, 13]]);
  expect(expand.mock.calls).toEqual([[[]]]);
  expect(reveal).toHaveBeenCalledTimes(2);
  animating = true;
  frame();
  expect(scrollTo).not.toHaveBeenCalled();
  animating = false;
  frame();
  expect(selected).toHaveBeenLastCalledWith({ firstNode: tail, primaryNode: tail, selectedNodeIds: [13] });
  expect(scrollTo).toHaveBeenCalledWith({ top: 130, behavior: 'smooth' });
  act(() => view.unmount());
  expect(add.mock.calls.filter(([type]) => type === TREE_LOCATE_NODE_EVENT)).toHaveLength(1);
  expect(remove.mock.calls.filter(([type]) => type === TREE_LOCATE_NODE_EVENT)).toHaveLength(1);
});

it.each(['manual', 'library', 'account', 'root', 'unmount'])('invalidates an awaited target expansion on %s', async reason => {
  let resume!: () => void;
  load.mockImplementationOnce(() => new Promise<void>(resolve => { resume = resolve; }));
  mount();
  await act(async () => locate(folder.id, true));
  act(() => {
    if (reason === 'manual') click(tail.key);
    if (reason === 'library') view.update(render({ libraryId: 8 }));
    if (reason === 'root') view.update(render({ rootNodeId: 101 }));
    if (reason === 'account') { scope.id = 32; view.update(render()); }
    if (reason === 'unmount') view.unmount();
  });
  await act(async () => resume());
  act(() => { vi.advanceTimersByTime(2100); });
  expect(load).toHaveBeenCalledTimes(1);
  expect(expand.mock.calls).toEqual([[[]]]);
  expect(scrollTo).not.toHaveBeenCalled();
  expect(Toast.warning).not.toHaveBeenCalled();
});

it('times out once without clearing selection if the row is still hidden', async () => {
  mount({ sidePanelReady: false });
  act(() => click(first.key));
  await act(async () => locate(tail.id));
  act(() => { vi.advanceTimersByTime(1999); });
  expect(Toast.warning).not.toHaveBeenCalled();
  act(() => { vi.advanceTimersByTime(1); });
  expect(Toast.warning).toHaveBeenCalledTimes(1);
  expect(selected).toHaveBeenLastCalledWith(expect.objectContaining({ selectedNodeIds: [11] }));
  expect(scrollTo).not.toHaveBeenCalled();
});

it('invalidates pending raw opens by branch while preserving newer same-key requests', async () => {
  const raw = { ...folder, builtInType: 'COMIC' };
  const pending: Array<() => void> = [];
  load.mockImplementation(() => new Promise<void>(resolve => pending.push(resolve)));
  mount({ treeData: [raw], expandedKeys: [] });
  act(() => click(raw.key));
  const open = () => treeRef.current!.expandSelectedRawDirectory();
  const one = open();
  const two = open();
  await act(async () => { pending[0](); await one; });
  expect(treeRef.current!.isRawDirectoryOpen(raw.key)).toBe(false);
  act(() => { treeRef.current!.prepareCollapse([raw.key]); });
  await act(async () => { pending[1](); await two; });
  expect(expand).not.toHaveBeenCalled();
  const three = open();
  await act(async () => { pending[2](); await three; });
  expect(treeRef.current!.isRawDirectoryOpen(raw.key)).toBe(true);
  act(() => view.root.findByType(Tree).props.onExpand([], { expanded: false, node: raw }));
  expect(treeRef.current!.isRawDirectoryOpen(raw.key)).toBe(false);
  act(() => view.root.findByType(Tree).props.onExpand([raw.key], { expanded: true, node: raw }));
  expect(expand.mock.calls).toEqual([[[raw.key]], [[]], [[]]]);
  expect(Toast.info).toHaveBeenCalledOnce();
  expect(Toast.success).toHaveBeenCalledOnce();
});

it('keeps selected directory order and repeated rows when the same key appears twice', () => {
  const renderToolbar = vi.fn(() => null);
  const raw = { ...folder, builtInType: 'COMIC' };
  mount({ treeData: [folder, raw], expandedKeys: [], renderToolbar });
  act(() => click(folder.key));
  expect(renderToolbar).toHaveBeenLastCalledWith([folder.key, folder.key], true, expect.any(Function));
  act(() => view.root.findByType(Tree).props.onExpand([folder.key], { expanded: true, node: folder }));
  expect(expand).toHaveBeenLastCalledWith([folder.key]);
  expect(Toast.info).not.toHaveBeenCalled();
});

it('checks the first projected match even when its ordinary parent is collapsed', () => {
  const raw = { ...folder, builtInType: 'COMIC' };
  const parent = { ...folder, key: '100:8', id: 8, children: [folder] };
  mount({ treeData: [parent, raw], expandedKeys: [] });
  act(() => view.root.findByType(Tree).props.onExpand([folder.key], { expanded: true, node: raw }));
  expect(expand).toHaveBeenLastCalledWith([folder.key]);
  expect(Toast.info).not.toHaveBeenCalled();
});

it('updates the selection callback without replay and only subscribes again when a valid root changes', () => {
  const add = vi.spyOn(window, 'addEventListener');
  const incoming = vi.fn();
  mount({ rootNodeId: null });
  act(() => view.update(render({ rootNodeId: 0, onSelectionChange: incoming })));
  expect(incoming).not.toHaveBeenCalled();
  expect(add.mock.calls.filter(([type]) => type === TREE_LOCATE_NODE_EVENT)).toHaveLength(1);
  act(() => click(folder.key));
  expect(incoming).toHaveBeenLastCalledWith({ firstNode: folder, primaryNode: folder, selectedNodeIds: [9] });
  act(() => view.update(render()));
  expect(add.mock.calls.filter(([type]) => type === TREE_LOCATE_NODE_EVENT)).toHaveLength(2);
});

it('leaves selection intact after a failed locate and permits retrying a failed raw open', async () => {
  const raw = { ...folder, builtInType: 'COMIC' };
  mount({ treeData: [raw], expandedKeys: [] });
  act(() => click(raw.key));
  read.mockRejectedValueOnce(new Error('missing'));
  await act(async () => locate(first.id));
  expect(Toast.warning).toHaveBeenCalledOnce();
  expect(selected).toHaveBeenLastCalledWith({ firstNode: raw, primaryNode: raw, selectedNodeIds: [9] });
  load.mockRejectedValueOnce(new Error('read')).mockResolvedValueOnce(undefined);
  await act(async () => treeRef.current!.expandSelectedRawDirectory());
  expect(treeRef.current!.isRawDirectoryOpen(raw.key)).toBe(false);
  expect(Toast.error).toHaveBeenCalledOnce();
  await act(async () => treeRef.current!.expandSelectedRawDirectory());
  expect(treeRef.current!.isRawDirectoryOpen(raw.key)).toBe(true);
  expect(load).toHaveBeenCalledTimes(2);
});

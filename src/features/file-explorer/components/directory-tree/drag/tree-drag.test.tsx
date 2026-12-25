import React, { createRef, useState } from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { isLibraryTreeDrag, takeLibraryTreeDrag } from '@/features/file-transfer/model/library-tree-drag';
import DirectoryTree, { type DirectoryTreeHandle } from '../index';

const io = vi.hoisted(() => ({
  move: vi.fn(), refresh: vi.fn(), expand: vi.fn(), upload: vi.fn(), open: vi.fn(), error: vi.fn(), warn: vi.fn(),
  success: vi.fn(), link: vi.fn(), warm: vi.fn(), register: vi.fn(), resolve: vi.fn(), reject: vi.fn(), remove: vi.fn(),
}));
vi.mock('@douyinfe/semi-ui', async () => {
  const { createRequire } = await import('node:module');
  const require = createRequire(import.meta.url);
  const css = require.extensions['.css'];
  require.extensions['.css'] = () => {};
  try {
    const semi = require('@douyinfe/semi-ui') as typeof import('@douyinfe/semi-ui');
    return {
      ...semi,
      Toast: { ...semi.Toast, error: io.error, warning: io.warn, success: io.success },
      Tree: (props: React.ComponentProps<typeof semi.Tree>) => <semi.Tree {...props} motion={false} />,
    };
  } finally {
    if (css) require.extensions['.css'] = css;
    else delete require.extensions['.css'];
  }
});
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: { id: 31 } }) }));
vi.mock('@/hooks/useFileViewer', () => ({ useFileViewer: () => ({ closeTabByNodeId: vi.fn(), tabs: [] }) }));
vi.mock('@/features/file-viewer/services/global-audio-player', () => ({ globalAudioPlayer: {} }));
vi.mock('@/features/file-explorer/components/migration-dialog', () => ({ default: () => null }));
vi.mock('@/utils/runtimeLogger', () => ({ runtimeLogger: { debug: vi.fn(), warn: vi.fn(), error: vi.fn() } }));
vi.mock('../hooks/useDirectoryUpload', () => ({ useDirectoryUpload: () => ({ handleExternalDropOnFolder: io.upload }) }));
vi.mock('@/features/file-explorer/services/file.api', async importOriginal => ({
  ...await importOriginal<typeof import('@/features/file-explorer/services/file.api')>(),
  getFileLink: io.link, moveNodesBatch: io.move,
}));
vi.mock('@/features/file-transfer/services/file-transfer.api', () => ({
  warmFileTransferDownloadUrlEnvironment: io.warm,
  createFileTransferDownloadUrlClaim: (fileName: string) => ({ fileName, claimId: 'stub', downloadUrl: 'https://stub.invalid' }),
  registerFileTransferInternalDropClaim: io.register,
  resolveFileTransferDownloadUrlClaim: io.resolve,
  rejectFileTransferDownloadUrlClaim: io.reject,
}));

function node(id: number, type = 'dir', parentId = 100) {
  return { id, key: parentId + ':' + id, parentId, name: 'item' + id, label: 'item' + id, libraryId: 3,
    type, isLeaf: type === 'file', loaded: true };
}
const child = { ...node(2, 'file', 1), ext: 'txt', mimeType: 'bad mime' };
const folder = { ...node(1), children: [child] };
const target = node(3);
const file = node(4, 'file');
const archive = { ...node(5), archiveMode: 1 };
const tree = [folder, target, file, archive];
const treeRef = createRef<DirectoryTreeHandle>();
let view: ReactTestRenderer;

function Fixture({ libraryId = 3 }) {
  const [keys, setKeys] = useState([folder.key]);
  return <DirectoryTree treeRef={treeRef} treeData={tree} expandedKeys={keys}
    onExpand={next => { io.expand(next); setKeys(next); }} onMoveSuccess={io.refresh} onDoubleClick={io.open}
    ensureTreeChildForLocate={async () => {}} expandTreePathForLocate={setKeys}
    libraryId={libraryId} rootNodeId={100} sidePanelReady={false} />;
}

function transfer(files = false) {
  const data = new Map<string, string>();
  return {
    types: files ? ['Files'] : [],
    setData(key: string, value: string) { data.set(key, value); this.types.push(key); },
    getData(key: string) { return data.get(key) ?? ''; },
  };
}

function props() {
  return view.root.findAll(row => typeof row.props.renderDraggingNode === 'function')[0].props;
}
function row(key: string) { return view.root.findByProps({ 'data-node-key': key }).props; }
function select(key: string) {
  act(() => view.root.findByProps({ className: 'tree-container' }).props.onClick({
    metaKey: true,
    target: { closest: (selector: string) => selector === '.semi-tree-option' ? { dataset: { key } } : null },
  }));
}
function begin(source: typeof target) {
  const event = { dataTransfer: transfer() };
  act(() => props().onDragStart({ node: source, event }));
  return event;
}

beforeEach(async () => {
  vi.useFakeTimers();
  vi.resetAllMocks();
  io.move.mockResolvedValue({ affectedParentIds: [100, 3] });
  io.link.mockResolvedValue('https://stub.invalid/source');
  io.warm.mockResolvedValue(undefined);
  io.reject.mockResolvedValue(true);
  const requestAnimationFrame = vi.fn(() => 1);
  vi.stubGlobal('requestAnimationFrame', requestAnimationFrame);
  vi.stubGlobal('cancelAnimationFrame', vi.fn());
  vi.stubGlobal('MouseEvent', Event);
  vi.stubGlobal('document', { querySelectorAll: () => [{ remove: io.remove }] });
  vi.stubGlobal('window', Object.assign(new EventTarget(), { requestAnimationFrame, setTimeout, clearTimeout }));
  await act(async () => { view = create(<Fixture />); });
});
afterEach(() => {
  act(() => view.unmount());
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it('moves only the outer selection in row order, skipping selected siblings at a gap', async () => {
  select(file.key);
  select(child.key);
  select(folder.key);
  const event = begin(child);
  expect(io.expand).toHaveBeenCalledWith([]);
  expect(io.link).not.toHaveBeenCalled();
  expect(takeLibraryTreeDrag(event.dataTransfer, 3)?.map(item => item.id)).toEqual([4, 2, 1]);
  await act(async () => {
    props().onDrop({ dragNode: child, node: { ...target, pos: '0-1' }, dropToGap: true, dropPosition: 2, event });
    props().onDragEnd({ event });
  });
  expect(io.move.mock.calls).toEqual([[{ items: [{ nodeId: 1, name: 'item1' }, { nodeId: 4, name: 'item4' }],
    libraryId: 3, newParentId: 100, beforeNodeId: 5 }]]);
  expect(io.refresh).toHaveBeenCalledTimes(1);
  expect(io.expand).toHaveBeenCalledTimes(1);
});

it('waits for a pending move, restores after rejection and respects explicit collapse', async () => {
  let fail!: () => void;
  io.move.mockReturnValueOnce(new Promise((_, reject) => { fail = () => reject(new Error('move')); }));
  const event = begin(folder);
  act(() => {
    props().onDrop({ dragNode: folder, node: target, event });
    props().onDragEnd({ event });
  });
  expect(io.expand.mock.calls).toEqual([[[]]]);
  await act(async () => fail());
  expect(io.expand.mock.calls).toEqual([[[]], [[folder.key]]]);
  expect(io.refresh).not.toHaveBeenCalled();
  begin(folder);
  act(() => { treeRef.current?.prepareCollapse([folder.key]); props().onDragEnd({}); });
  expect(io.expand.mock.calls.at(-1)).toEqual([[]]);
});

it('separates the current tree token and the single-file DownloadURL claim on a library switch', async () => {
  let fail!: () => void;
  io.link.mockReturnValueOnce(new Promise((_, reject) => { fail = () => reject(new Error('expired')); }));
  const { dataTransfer } = begin(child);
  expect(isLibraryTreeDrag(dataTransfer, 3)).toBe(true);
  expect(dataTransfer.getData('DownloadURL')).toBe('application/octet-stream:item2.txt:https://stub.invalid');
  expect(io.link.mock.calls).toEqual([[2, 3, 60]]);
  await act(async () => view.update(<Fixture libraryId={4} />));
  expect(isLibraryTreeDrag(dataTransfer, 3)).toBe(false);
  await act(async () => fail());
  expect(io.reject.mock.calls).toEqual([[{ claimId: 'stub', fileName: 'item2.txt', error: 'expired' }]]);
  expect(io.resolve).not.toHaveBeenCalled();
  expect(io.warm).toHaveBeenCalledTimes(1);
});

it('expands only after 500 ms, rejects archives, and restores on external drop', () => {
  const event = { dataTransfer: transfer(true), preventDefault: vi.fn(), stopPropagation: vi.fn() };
  act(() => row(archive.key).onDragEnter(event));
  act(() => row(archive.key).onDrop(event));
  expect(io.warn).toHaveBeenCalledTimes(1);
  expect(io.upload).not.toHaveBeenCalled();
  act(() => row(target.key).onDragEnter(event));
  expect(row(target.key).className).toContain('drag-over');
  act(() => { vi.advanceTimersByTime(499); });
  expect(io.open).not.toHaveBeenCalled();
  act(() => { vi.advanceTimersByTime(1); });
  expect(io.open).toHaveBeenCalledTimes(1);
  act(() => row(target.key).onDrop(event));
  expect(io.upload).toHaveBeenCalledTimes(1);
  expect(io.upload.mock.calls[0][0].id).toBe(target.id);
  expect(io.expand.mock.calls).toEqual([[[folder.key, target.key]], [[folder.key]]]);
});

it('cancels hover expansion on leaving the tree and restores a cancelled internal drag', () => {
  const event = { dataTransfer: transfer(true), preventDefault: vi.fn(), stopPropagation: vi.fn() };
  const wrapper = () => view.root.findAll(item => item.props.className === 'custom-tree-wrapper')[0].props;
  act(() => row(target.key).onDragEnter(event));
  act(() => wrapper().onDragLeaveCapture(event));
  act(() => { vi.advanceTimersByTime(500); });
  expect(io.open).not.toHaveBeenCalled();
  act(() => { window.dispatchEvent(new Event('dragend')); });
  expect(io.expand.mock.calls).toEqual([[[folder.key]]]);
  const internal = begin(folder);
  act(() => props().onDragEnd({ event: internal }));
  expect(io.expand.mock.calls.slice(1)).toEqual([[[]], [[folder.key]]]);
  expect(io.move).not.toHaveBeenCalled();
  expect(isLibraryTreeDrag(internal.dataTransfer, 3)).toBe(false);
  expect(io.remove).toHaveBeenCalledTimes(2);
});

it('keeps a committed move successful if its single parent refresh fails', async () => {
  io.refresh.mockRejectedValueOnce(new Error('refresh'));
  const event = begin(folder);
  await act(async () => {
    props().onDrop({ dragNode: folder, node: target, event });
    props().onDragEnd({ event });
  });
  expect(io.refresh.mock.calls).toEqual([[{ affectedParentIds: [100, 3] }]]);
  expect(io.warn).toHaveBeenCalledTimes(1);
  expect(io.success).toHaveBeenCalledTimes(1);
  expect(io.error).not.toHaveBeenCalled();
  expect(io.expand.mock.calls).toEqual([[[]]]);
});

import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { LibraryWindowChange } from '@/service/library-window-changes';
import { IpcRequestError } from '@/service/request/ipcRequest';
import { watchPeerViewerChanges } from './library-peer-viewers';

const mocks = vi.hoisted(() => ({
  changed: vi.fn(), content: vi.fn(), deleted: vi.fn(), discard: vi.fn(), detail: vi.fn(),
  listen: vi.fn(), close: vi.fn(), sourceTags: vi.fn(),
}));
vi.mock('@/service/library-window-changes', () => ({
  libraryWindowScope: (_account: string, _backend: string, id: number) => 'library-' + id,
  subscribeLibraryWindowChanges: mocks.listen,
}));
vi.mock('@/features/tag-management/services/tag.api', () => ({ readNodeTags: mocks.sourceTags }));
vi.mock('@/features/file-explorer/services/file.api', () => ({ fetchNodeDetailById: mocks.detail }));
vi.mock('@/features/file-explorer/services/node-mutation-events', () => ({ notifyLibraryNodesMutated: mocks.changed }));
vi.mock('./file-content-events', () => ({ notifyLibraryFileContentChanged: mocks.content }));
vi.mock('./file-deletion-events', () => ({ notifyLibraryFilesDeleted: mocks.deleted }));
vi.mock('../session/viewer-draft-store', () => ({ viewerDraftStore: { discardDrafts: mocks.discard } }));

const scope = { accountScope: 'user:7', backendScope: 'local', libraryId: 2 };
let send: (change: LibraryWindowChange) => void;
let stop: () => void;
beforeEach(() => {
  vi.clearAllMocks();
  mocks.listen.mockImplementation((_key, receive) => { send = receive; return mocks.close; });
  mocks.discard.mockResolvedValue(undefined);
  stop = watchPeerViewerChanges(scope, () => ({ nodeIds: new Set([10]), archiveIds: new Set([10]) }));
});
afterEach(() => stop());

it('only refreshes open resources, with metadata read in the receiving window', async () => {
  send({ kind: 'content', nodeId: 11 });
  expect(mocks.content).not.toHaveBeenCalled();
  send({ kind: 'content', nodeId: 10 });
  expect(mocks.content).toHaveBeenCalledWith({ ...scope, nodeId: 10 });
  mocks.detail.mockResolvedValue({ libraryId: 2, id: 10, parentId: 3, name: '更名', type: 'file', ext: 'txt' });
  send({ kind: 'metadata', nodeId: 10 });
  await vi.waitFor(() => expect(mocks.changed).toHaveBeenCalledWith(expect.objectContaining({ name: '更名', affectedParentIds: [3] })));
});

it('closes tabs and invalidates draft writers only after confirming removal', async () => {
  mocks.detail.mockRejectedValueOnce(new IpcRequestError('锁定', 423));
  send({ kind: 'deleted', nodeIds: [10, 11] });
  await new Promise(resolve => setTimeout(resolve, 0));
  expect(mocks.deleted).not.toHaveBeenCalled();
  expect(mocks.discard).not.toHaveBeenCalled();
  mocks.detail.mockRejectedValueOnce(new IpcRequestError('已删除', 404));
  // If the writer could not enumerate the whole subtree, check all currently open resources.
  send({ kind: 'deleted' });
  await vi.waitFor(() => expect(mocks.deleted).toHaveBeenCalledWith({ ...scope, nodeIds: [10] }));
  expect(mocks.discard).toHaveBeenCalledOnce();
});

it('drops stale detail responses after a newer rename or a workspace change', async () => {
  const complete: ((name: string) => void)[] = [];
  mocks.detail.mockImplementation(() => new Promise(resolve => complete.push(name => resolve({
    id: 10, libraryId: 2, type: 'file', parentId: 3, name,
  }))));
  send({ kind: 'metadata', nodeId: 10 }); send({ kind: 'metadata', nodeId: 10 });
  complete[1]('latest');
  await vi.waitFor(() => expect(mocks.changed).toHaveBeenCalledOnce());
  send({ kind: 'metadata', nodeId: 10 });
  complete[0]('old');
  stop(); complete[2]('closed');
  await new Promise(resolve => setTimeout(resolve, 0));
  expect(mocks.changed).toHaveBeenCalledOnce();
});

it('refreshes an open parent archive on metadata edits without requiring the child tab', async () => {
  mocks.detail.mockResolvedValueOnce({ id: 11, libraryId: 2, parentId: 10, type: 'dir', name: 'ASMR' });
  send({ kind: 'metadata', nodeId: 11 });
  await vi.waitFor(() => expect(mocks.changed).toHaveBeenCalledWith(expect.objectContaining({
    nodeId: 11, affectedParentIds: [10], name: 'ASMR', configChanged: false,
  })));
});

it('refreshes an open archive when its child changes type and is immediately renamed', async () => {
  let finishFirst!: (detail: unknown) => void;
  const detail = { id: 11, libraryId: 2, parentId: 10, type: 'dir', name: '新名称', builtInType: 'GALLERY', archiveMode: 1 };
  mocks.detail.mockImplementationOnce(() => new Promise(resolve => { finishFirst = resolve; }))
    .mockResolvedValueOnce(detail);
  send({ kind: 'configuration', nodeId: 11 });
  send({ kind: 'metadata', nodeId: 11 });
  await vi.waitFor(() => expect(mocks.changed).toHaveBeenCalledWith(expect.objectContaining({
    nodeId: 11, affectedParentIds: [10], name: '新名称', configChanged: true, builtInType: 'GALLERY', archiveMode: 1,
  })));
  finishFirst({ ...detail, name: '旧名称' });
  await new Promise(resolve => setTimeout(resolve, 0));
  expect(mocks.changed).toHaveBeenCalledOnce();
});

it('rechecks a transferred node only in its source, preserving local drafts', async () => {
  mocks.sourceTags.mockResolvedValueOnce({}).mockRejectedValueOnce(new IpcRequestError('锁定', 423))
    .mockRejectedValueOnce(new IpcRequestError('已迁出', 404, 'A000001'));
  for (let attempt = 0; attempt < 2; attempt++) {
    send({ kind: 'transferred', nodeIds: [10, 11] });
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(mocks.deleted).not.toHaveBeenCalled();
  }
  send({ kind: 'transferred', nodeIds: [10, 11] });
  await vi.waitFor(() => expect(mocks.deleted).toHaveBeenCalledWith({ ...scope, nodeIds: [10] }));
  expect(mocks.sourceTags.mock.calls).toEqual(Array.from({ length: 3 }, () => [10, 2, 'file_label']));
  expect(mocks.detail).not.toHaveBeenCalled();
  expect(mocks.discard).not.toHaveBeenCalled();
});

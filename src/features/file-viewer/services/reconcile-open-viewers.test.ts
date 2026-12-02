import { beforeEach, expect, it, vi } from 'vitest';
import { IpcRequestError } from '@/service/request/ipcRequest';
import { reconcileOpenViewerNodes } from './reconcile-open-viewers';

const mocks = vi.hoisted(() => ({ read: vi.fn(), removed: vi.fn() }));
vi.mock('@/features/tag-management/services/tag.api', () => ({ readNodeTags: mocks.read }));
vi.mock('./file-deletion-events', () => ({ notifyLibraryFilesDeleted: mocks.removed }));
const scope = { accountScope: 'user:7', backendScope: 'local', libraryId: 3 };
const tab = (id: number) => ({ libraryId: scope.libraryId, nodeId: id });
const missing = () => new IpcRequestError('源库没有该节点', 404, 'A000001');
beforeEach(() => vi.resetAllMocks());

it('only checks open nodes in the source library, four at a time; a scoped 404 closes the preview', async () => {
  const tabs = [...Array.from({ length: 9 }, (_, i) => tab(10 + i)), tab(12), { libraryId: 4, nodeId: 21 }];
  let active = 0;
  let maximum = 0;
  mocks.read.mockImplementation(async (id: number, library: number) => {
    expect(library).toBe(3);
    maximum = Math.max(maximum, ++active);
    await Promise.resolve();
    active--;
    if (id === 15) throw missing();
  });
  await expect(reconcileOpenViewerNodes(scope, () => tabs, () => true)).resolves.toBe(true);
  expect(mocks.read).toHaveBeenCalledTimes(9);
  expect(maximum).toBe(4);
  expect(mocks.removed.mock.calls).toEqual([[{ ...scope, nodeIds: [15] }]]);
});

it.each([423, 403, 503, 404])('retains uncertain previews on status %s and leaves the version eligible for retry', async status => {
  const tabs = [tab(10), tab(11)];
  mocks.read.mockRejectedValueOnce(missing()).mockRejectedValueOnce(new IpcRequestError('暂无法读取', status));
  await expect(reconcileOpenViewerNodes(scope, () => tabs, () => true)).rejects.toThrow('暂无法读取');
  expect(mocks.removed.mock.calls).toEqual([[{ ...scope, nodeIds: [10] }]]);
});

it('ignores old read results after the same node is reopened or the workspace changes', async () => {
  let tabs = [tab(10)];
  let current = true;
  let reject!: (cause: Error) => void;
  mocks.read.mockImplementation(() => new Promise((_, fail) => { reject = fail; }));
  const first = reconcileOpenViewerNodes(scope, () => tabs, () => current);
  tabs = [tab(10)];
  reject(missing());
  await expect(first).resolves.toBe(false);
  const second = reconcileOpenViewerNodes(scope, () => tabs, () => current);
  current = false;
  reject(missing());
  await expect(second).resolves.toBe(false);
  expect(mocks.removed).not.toHaveBeenCalled();
});

import { beforeEach, expect, it, vi } from 'vitest';
import { sortDirectoryChildren } from './file.api';

const { request, publish } = vi.hoisted(() => ({ request: vi.fn(), publish: vi.fn() }));
vi.mock('@/service/request/ipcRequest', () => ({ ipcRequest: request }));
vi.mock('@/service/library-window-changes', () => ({
  captureLibraryWindowScope: (id: number) => 'scope-' + id, publishLibraryWindowChange: publish,
}));

const target = { libraryId: 3, parentId: 9, by: 'name', direction: 'asc' } as const;
const receipt = { libraryId: 3, parentId: 9, sortedCount: 2, changedCount: 2 };

beforeEach(() => vi.resetAllMocks());

it('sends a range without reordering its IDs, and only publishes a confirmed change', async () => {
  request.mockResolvedValue({ data: receipt });
  await sortDirectoryChildren({ ...target, nodeIds: [12, 5] });
  expect(request).toHaveBeenCalledWith('/v1/nodes/9/children/sort', {
    method: 'PATCH', body: JSON.stringify({ libraryId: 3, by: 'name', direction: 'asc', nodeIds: [12, 5] }),
  });
  expect(publish).toHaveBeenCalledWith('scope-3', { kind: 'sorted', parentId: 9 });
});

it('omits the selection for a whole folder and avoids notifying other windows on no-op', async () => {
  request.mockResolvedValue({ data: { ...receipt, changedCount: 0 } });
  await sortDirectoryChildren(target);
  expect(JSON.parse(request.mock.calls[0][1].body)).not.toHaveProperty('nodeIds');
  expect(publish).not.toHaveBeenCalled();
});

it('never widens an invalid range to a folder or retries after a conflict', async () => {
  for (const nodeIds of [[], [1], [1, 1], [1, 0]]) {
    await expect(sortDirectoryChildren({ ...target, nodeIds })).rejects.toThrow();
  }
  expect(request).not.toHaveBeenCalled();
  request.mockRejectedValue(new Error('409'));
  await expect(sortDirectoryChildren({ ...target, nodeIds: [3, 4] })).rejects.toThrow('409');
  expect(request).toHaveBeenCalledTimes(1);
  expect(publish).not.toHaveBeenCalled();
});

it.each([{ sortedCount: 3 }, { changedCount: 3 }, { libraryId: 4 }, { parentId: 4 }])(
  'rejects a mismatched range receipt %j', async change => {
    request.mockResolvedValue({ data: { ...receipt, ...change } });
    await expect(sortDirectoryChildren({ ...target, nodeIds: [4, 3] })).rejects.toThrow();
    expect(publish).not.toHaveBeenCalled();
  },
);

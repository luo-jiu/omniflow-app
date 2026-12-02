import { beforeEach, expect, it, vi } from 'vitest';
import { moveNodesBatch } from './file.api';

const { request, publish, capture } = vi.hoisted(() => ({ request: vi.fn(), publish: vi.fn(), capture: vi.fn() }));
vi.mock('@/service/request/ipcRequest', () => ({ ipcRequest: request }));
vi.mock('@/service/library-window-changes', () => ({ captureLibraryWindowScope: capture, publishLibraryWindowChange: publish }));

const move = { libraryId: 3, targetLibraryId: 4, items: [{ nodeId: 50 }], newParentId: 85 };
const receipt = { movedCount: 1, movedNodeIds: [50], affectedParentIds: [35, 85], transferredNodeIds: [50, 51] };

beforeEach(() => {
  vi.resetAllMocks();
  capture.mockImplementation((id: number) => 'scope-' + id);
});

it('publishes a large subtree to its original window and invalidates its destination', async () => {
  const transferredNodeIds = Array.from({ length: 2502 }, (_, i) => i + 50);
  request.mockResolvedValue({ data: { ...receipt, transferredNodeIds } });
  await expect(moveNodesBatch(move)).resolves.toEqual({ ...receipt, transferredNodeIds });
  expect(JSON.parse(request.mock.calls[0][1].body)).toMatchObject(move);
  expect(publish).toHaveBeenCalledWith('scope-3', { kind: 'transferred', nodeIds: transferredNodeIds });
  expect(publish).toHaveBeenCalledWith('scope-4', { kind: 'tree' });
});

it.each([{ movedCount: 2 }, { movedNodeIds: [51] }, { transferredNodeIds: [51] }, { affectedParentIds: [35] }])(
  'keeps both windows intact until the complete transfer receipt arrives %j', async change => {
    request.mockResolvedValue({ data: { ...receipt, ...change } });
    await expect(moveNodesBatch(move)).rejects.toThrow('移动回执无法确认');
    expect(publish).not.toHaveBeenCalled();
  },
);

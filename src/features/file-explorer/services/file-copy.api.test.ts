import { beforeEach, expect, it, vi } from 'vitest';
import { copyLibraryNode } from './file.api';

const { request, publish, capture } = vi.hoisted(() => ({ request: vi.fn(), publish: vi.fn(), capture: vi.fn() }));
vi.mock('@/service/request/ipcRequest', () => ({ ipcRequest: request }));
vi.mock('@/service/library-window-changes', () => ({ captureLibraryWindowScope: capture, publishLibraryWindowChange: publish }));

const source = { libraryId: 3, nodeId: 35, parentId: 48 };
const node = { libraryId: 4, id: 64, parentId: 48, name: '副本', type: 'dir' };

beforeEach(() => {
  vi.resetAllMocks();
  capture.mockImplementation((id: number) => 'scope-' + id);
});

it.each([undefined, 4])('validates and publishes in the destination repository for target %s', async targetLibraryId => {
  const destination = targetLibraryId ?? source.libraryId;
  const copy = { node: { ...node, libraryId: destination }, copiedCount: 5 };
  request.mockResolvedValue({ data: copy });
  await expect(copyLibraryNode({ ...source, targetLibraryId })).resolves.toEqual(copy);
  const [url, init] = request.mock.calls[0];
  expect(url).toBe('/v1/nodes/35/copy');
  expect(JSON.parse(init.body)).toEqual({ libraryId: 3, parentId: 48, ...(targetLibraryId && { targetLibraryId }) });
  expect(publish).toHaveBeenCalledWith('scope-' + destination, { kind: 'tree' });
});

it.each([{ libraryId: 3 }, { parentId: 49 }])('ignores receipts outside the selected target %j', async wrong => {
  request.mockResolvedValue({ data: { node: { ...node, ...wrong }, copiedCount: 5 } });
  await expect(copyLibraryNode({ ...source, targetLibraryId: 4 })).rejects.toThrow('复制回执无法确认');
  expect(publish).not.toHaveBeenCalled();
});

import { beforeEach, expect, it, vi } from 'vitest';
import { getChildrenByNodeId, createNode } from './file.api';
import { UploadPathResolver } from './upload-path-resolver';

vi.mock('./file.api', () => ({
  getChildrenByNodeId: vi.fn(),
  createNode: vi.fn(),
}));

vi.mock('@/utils/runtimeLogger', () => ({ runtimeLogger: { warn: vi.fn() } }));

beforeEach(() => { vi.resetAllMocks(); });

function makeResolver(assertOwner: () => void = vi.fn()) {
  return new UploadPathResolver({ libraryId: 2, rootParentId: 9, assertOwner });
}

it('rechecks the upload owner after reading a directory before creating any children', async () => {
  let active = true;
  const resolver = makeResolver(() => { if (!active) throw new Error('session changed'); });
  vi.mocked(getChildrenByNodeId).mockImplementationOnce(async () => {
    active = false;
    return [];
  });
  await expect(resolver.resolveParentId('album/morning.jpg')).rejects.toThrow('session changed');
  expect(createNode).not.toHaveBeenCalled();
  expect(getChildrenByNodeId).toHaveBeenCalledOnce();
});

it('shares a cold parent read and remembers all siblings across upload chunks', async () => {
  const resolver = makeResolver();
  vi.mocked(getChildrenByNodeId).mockResolvedValue([]);
  vi.mocked(createNode).mockImplementation(async ({ name }) => ({ id: Number(name) + 20, name, type: 'dir' }));
  const paths = Array.from({ length: 120 }, (_, i) => `${i}/file`);
  const ids = paths.map((_, i) => i + 20);
  const chunk = () => Promise.all(paths.map(path => resolver.resolveParentId(path)));
  expect(await chunk()).toEqual(ids);
  expect(await chunk()).toEqual(ids);
  expect(getChildrenByNodeId).toHaveBeenCalledOnce();
  expect(createNode).toHaveBeenCalledTimes(120);
});

it('lets unread siblings resolve independently when the first cold read fails', async () => {
  const resolver = makeResolver();
  const failure = new Error('read failed');
  vi.mocked(getChildrenByNodeId).mockRejectedValueOnce(failure).mockResolvedValueOnce([]);
  vi.mocked(createNode).mockResolvedValue({ id: 32, name: 'b', type: 'dir' });
  const [first, sibling] = ['a', 'b'].map(name => resolver.resolveParentId(name + '/file'));
  await expect(first).rejects.toBe(failure);
  await expect(sibling).resolves.toBe(32);
  expect(getChildrenByNodeId).toHaveBeenCalledTimes(2);
  expect(createNode).toHaveBeenCalledOnce();
});

it('propagates each failed read once and releases the parent for a later attempt', async () => {
  const resolver = makeResolver();
  const errors = [new Error('a'), new Error('b'), new Error('c')];
  for (const error of errors) vi.mocked(getChildrenByNodeId).mockRejectedValueOnce(error);
  const pending = errors.map(error => resolver.resolveParentId(error.message + '/file'));
  await Promise.all(pending.map((result, i) => expect(result).rejects.toBe(errors[i])));
  vi.mocked(getChildrenByNodeId).mockResolvedValueOnce([{ id: 31, name: 'a', type: 'dir' }]);
  await expect(resolver.resolveParentId('a/retry')).resolves.toBe(31);
  expect(getChildrenByNodeId).toHaveBeenCalledTimes(4);
  expect(createNode).not.toHaveBeenCalled();
});

it('checks ownership again before an unread sibling starts its own read', async () => {
  let active = true;
  const resolver = makeResolver(() => { if (!active) throw new Error('session changed'); });
  const failure = new Error('read failed');
  vi.mocked(getChildrenByNodeId).mockRejectedValueOnce(failure);
  const [first, sibling] = ['a', 'b'].map(name => resolver.resolveParentId(name + '/file'));
  active = false;
  await expect(first).rejects.toBe(failure);
  await expect(sibling).rejects.toThrow('session changed');
  expect(getChildrenByNodeId).toHaveBeenCalledOnce();
  expect(createNode).not.toHaveBeenCalled();
});

it('checks ownership before joining a cold read even if the session later returns', async () => {
  let active = true;
  const resolver = makeResolver(() => { if (!active) throw new Error('session changed'); });
  vi.mocked(getChildrenByNodeId).mockResolvedValue([{ id: 31, name: 'a', type: 'dir' }]);
  const first = resolver.resolveParentId('a/file');
  active = false;
  const second = resolver.resolveParentId('b/file');
  active = true;
  await expect(second).rejects.toThrow('session changed');
  await expect(first).resolves.toBe(31);
  expect(createNode).not.toHaveBeenCalled();
});

it('rereads each conflicting directory independently of the shared cold read', async () => {
  const resolver = makeResolver();
  vi.mocked(getChildrenByNodeId).mockResolvedValueOnce([])
    .mockResolvedValueOnce([{ id: 31, name: 'a', type: 'dir' }])
    .mockResolvedValueOnce([{ id: 32, name: 'b', type: 'dir' }]);
  vi.mocked(createNode).mockRejectedValue(new Error('conflict'));
  const ids = await Promise.all(['a/file', 'b/file', 'a/other'].map(path => resolver.resolveParentId(path)));
  expect(ids).toEqual([31, 32, 31]);
  expect(getChildrenByNodeId).toHaveBeenCalledTimes(3);
  expect(createNode).toHaveBeenCalledTimes(2);
});

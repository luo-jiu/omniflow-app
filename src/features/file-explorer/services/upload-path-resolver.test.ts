import { expect, it, vi } from 'vitest';
import { getChildrenByNodeId, createNode } from './file.api';
import { UploadPathResolver } from './upload-path-resolver';

vi.mock('./file.api', () => ({
  getChildrenByNodeId: vi.fn(),
  createNode: vi.fn(),
}));

it('rechecks the upload owner after reading a directory before creating any children', async () => {
  let active = true;
  const resolver = new UploadPathResolver({
    libraryId: 2,
    rootParentId: 9,
    assertOwner: () => { if (!active) throw new Error('session changed'); },
  });
  vi.mocked(getChildrenByNodeId).mockImplementationOnce(async () => {
    active = false;
    return [];
  });
  await expect(resolver.resolveParentId('album/morning.jpg')).rejects.toThrow('session changed');
  expect(createNode).not.toHaveBeenCalled();
  expect(getChildrenByNodeId).toHaveBeenCalledOnce();
});

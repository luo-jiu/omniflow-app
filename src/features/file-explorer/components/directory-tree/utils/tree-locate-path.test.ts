import { describe, expect, it, vi } from 'vitest';
import { findLoadedTreeLocatePath, resolveTreeLocatePath } from './tree-locate-path';

const comicDir = { id: 20, parentId: 10, libraryId: 3, type: 'dir' } as const;
const comicPage = { id: 30, parentId: 20, libraryId: 3, type: 'file' } as const;

describe('tree locate path', () => {
  it('walks from the target to the active root and returns the path in tree order', async () => {
    const readNode = vi.fn().mockResolvedValueOnce(comicPage).mockResolvedValueOnce(comicDir);
    await expect(resolveTreeLocatePath({ nodeId: 30, rootId: 10, libraryId: 3, readNode, isCurrent: () => true }))
      .resolves.toEqual([20, 30]);
    expect(readNode.mock.calls).toEqual([[30], [20]]);
  });

  it('discards a stale result before issuing the next ancestor read', async () => {
    let current = true;
    const readNode = vi.fn(async () => {
      current = false;
      return comicPage;
    });
    await expect(resolveTreeLocatePath({ nodeId: 30, rootId: 10, libraryId: 3, readNode, isCurrent: () => current }))
      .resolves.toBeNull();
    expect(readNode).toHaveBeenCalledTimes(1);
  });

  it('rejects a parent from another library and a cycle that never reaches the root', async () => {
    const readNode = vi.fn().mockResolvedValueOnce(comicPage).mockResolvedValueOnce({ ...comicDir, libraryId: 4 });
    const request = { nodeId: 30, rootId: 10, libraryId: 3, readNode, isCurrent: () => true };
    await expect(resolveTreeLocatePath(request)).rejects.toThrow('目标不在当前资料库根目录下');

    readNode.mockResolvedValueOnce(comicPage).mockResolvedValueOnce({ ...comicDir, parentId: 30 });
    await expect(resolveTreeLocatePath(request)).rejects.toThrow('目标不在当前资料库根目录下');
    expect(readNode).toHaveBeenCalledTimes(4);
  });

  it('requires the leaf to belong to the correct loaded branch', () => {
    interface TreeNode { id: number; children?: TreeNode[] }
    const folder: TreeNode = { id: 20, children: [{ id: 30 }] };
    const other: TreeNode = { id: 40, children: [] };
    expect(findLoadedTreeLocatePath([folder, other], [20, 30])).toEqual([folder, folder.children?.[0]]);
    expect(findLoadedTreeLocatePath([folder, other], [40, 30])).toBeNull();
    expect(findLoadedTreeLocatePath([folder, other], [30])).toBeNull();
  });
});

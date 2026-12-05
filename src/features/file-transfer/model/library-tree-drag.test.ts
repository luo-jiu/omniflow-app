import { describe, expect, it } from 'vitest';
import type { Node as RepositoryNode } from '@/features/file-explorer/hooks/use-repository-tree/types';
import { isLibraryTreeDrag, readDraggedTreeNodes, startLibraryTreeDrag, takeLibraryTreeDrag } from './library-tree-drag';

function transfer() {
  const values = new Map<string, string>();
  return {
    get types() { return [...values.keys()]; },
    setData: (type: string, value: string) => { values.set(type, value); },
    getData: (type: string) => values.get(type) ?? '',
  };
}

const node = (id: number, type = 'file'): RepositoryNode => ({
  id, name: `file-${id}`, type, parentId: 1, libraryId: 7, key: String(id), isLeaf: type === 'file', label: String(id),
});

describe('directory tree drag into the workspace', () => {
  it('keeps selection order and only resolves selected items from the source tree', () => {
    const tree = [{ ...node(1, 'dir'), children: [node(2), node(3)] }];
    const dragged = readDraggedTreeNodes(tree, [3, 1, 9]);
    expect(dragged.map(item => item.id)).toEqual([3, 1]);
    expect(dragged[1]).not.toHaveProperty('children');
  });

  it('requires the live drag token and current library, and can consume a drop once', () => {
    const drag = transfer();
    const end = startLibraryTreeDrag(drag, 7, () => [node(2), { ...node(3), libraryId: 42 }]);
    const other = transfer();
    other.setData(drag.types[0], 'abc');
    expect(isLibraryTreeDrag(drag, 42)).toBe(false);
    expect(takeLibraryTreeDrag(drag, 42)).toBeNull();
    expect(takeLibraryTreeDrag(other, 7)).toBeNull();
    expect(takeLibraryTreeDrag(drag, 7)?.map(item => item.id)).toEqual([2]);
    expect(takeLibraryTreeDrag(drag, 7)).toBeNull();
    end();
  });

  it('revokes a cancelled drag without revoking its successor', () => {
    const first = transfer();
    const next = transfer();
    const stopFirst = startLibraryTreeDrag(first, 7, () => []);
    const stopNext = startLibraryTreeDrag(next, 7, () => []);
    stopFirst();
    expect(takeLibraryTreeDrag(first, 7)).toBeNull();
    expect(isLibraryTreeDrag(next, 7)).toBe(true);
    stopNext();
    expect(takeLibraryTreeDrag(next, 7)).toBeNull();
  });
});

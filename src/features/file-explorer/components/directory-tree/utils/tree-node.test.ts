import { describe, expect, it } from 'vitest';
import { buildNodeLogicalPath, captureTreeMenuSelection, resolveNodeType } from './tree-node';

const nestedTree = [
  {
    id: 11,
    parentId: 1,
    data: { rawName: '文档' },
    children: [
      {
        id: 12,
        parentId: 11,
        data: { rawName: '提示词' },
        children: [],
      },
    ],
  },
];

describe('buildNodeLogicalPath', () => {
  it('uses a slash for the repository root', () => {
    expect(buildNodeLogicalPath(nestedTree, { id: 1, data: { rawName: 'root' } }, 1)).toBe('/');
  });

  it('builds a slash-prefixed path from the loaded ancestor chain', () => {
    expect(buildNodeLogicalPath(nestedTree, nestedTree[0].children[0], 1)).toBe('/文档/提示词');
  });

  it('keeps the known target name when an ancestor is not loaded', () => {
    expect(buildNodeLogicalPath([], { id: 12, parentId: 11, label: '提示词' }, 1)).toBe('/提示词');
  });

  it('includes the stored extension when the tree hides it', () => {
    const file = { id: 13, parentId: 12, type: 'file', label: '草稿', data: { rawName: '草稿', rawExt: 'md' } };
    expect(buildNodeLogicalPath(nestedTree, file, 1)).toBe('/文档/提示词/草稿.md');
  });
});

it('treats a built-in folder rendered without an expand arrow as a directory', () => {
  expect(resolveNodeType({ type: 'dir', builtInType: 'COMIC', isLeaf: true })).toBe('dir');
});

describe('captureTreeMenuSelection', () => {
  const child = { id: 2, key: '1:2', parentId: 1, libraryId: 3, type: 'file', name: 'a', label: 'a', isLeaf: true };
  const folder = { ...child, id: 1, type: 'dir', isLeaf: false, children: [child] };
  const other = { ...child, id: 4, key: '0:4', parentId: 0 };
  const tree = [folder, other];

  it('preserves explicit order and visits shared subtrees only once for recursive operations', () => {
    const selection = [other.id, child.id, folder.id];
    const snapshot = captureTreeMenuSelection(tree, selection, child);
    selection.pop();
    expect(snapshot?.nodes).toEqual([other, child, folder]);
    expect(snapshot?.roots).toEqual([folder, other]);
  });

  it('takes only a continuous range of siblings in tree order even when selected backwards', () => {
    const items = [8, 5, 10, 4].map(id => ({ ...child, id, key: String(id) }));
    const mixed = { ...items[2], type: 'dir', isLeaf: false };
    const branch = [{ ...folder, children: [items[0], items[1], mixed, items[3]] }];
    const selection = captureTreeMenuSelection(branch, [10, 5], mixed);
    expect(selection?.sortRange).toEqual({ parentId: 1, nodeIds: [5, 10] });
    expect(selection?.nodes).toEqual([mixed, items[1]]);
    expect(captureTreeMenuSelection(branch, [8, 10], mixed)?.sortRange).toBeUndefined();
    expect(captureTreeMenuSelection(branch, [1, 8], items[0])?.sortRange).toBeUndefined();
  });

  it('targets an unselected row alone and keeps the root menu independent', () => {
    expect(captureTreeMenuSelection(tree, [folder.id, child.id], other)).toEqual({ nodes: [other], roots: [other] });
    expect(captureTreeMenuSelection(tree, [folder.id, other.id], null)).toEqual({ nodes: [], roots: [] });
  });

  it('rejects a stale selection rather than applying a command to just its loaded members', () => {
    expect(captureTreeMenuSelection(tree, [child.id, 99], child)).toBeNull();
  });
});

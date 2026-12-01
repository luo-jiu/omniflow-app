import { describe, expect, it } from 'vitest';
import { areLoadedFileNodes, buildNodeLogicalPath } from './tree-node';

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

describe('areLoadedFileNodes', () => {
  const tree = [
    { id: 1, type: 'dir', children: [{ id: 2, type: 'file' }] },
    { id: 3, type: 'file' },
  ];

  it('allows a selection spanning loaded files in different branches', () => {
    expect(areLoadedFileNodes(tree, [2, 3])).toBe(true);
  });

  it('rejects a selection containing a folder or a missing file', () => {
    expect(areLoadedFileNodes(tree, [2, 1])).toBe(false);
    expect(areLoadedFileNodes(tree, [2, 4])).toBe(false);
  });
});

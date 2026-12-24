import { describe, expect, it } from 'vitest';
import { mergeNodesPreservingLoadedState } from './tree-utils';
import type { Node } from './types';

const file: Node = { id: 3, parentId: 2, libraryId: 3, name: 'old', type: 'file', key: '2:3', label: 'old', isLeaf: true };
const inner: Node = { id: 2, parentId: 1, libraryId: 3, name: 'inner', type: 'dir', key: '1:2', label: 'inner', isLeaf: false, loaded: true, children: [file] };
const outer: Node = { ...inner, id: 1, parentId: 0, key: '0:1', name: 'outer', children: [inner] };

describe('refreshed tree child caches', () => {
  it.each([100, 1000, 4000])('keeps %i refreshed files in order without searching the old tree', count => {
    let reads = 0;
    const next = Array.from({ length: count }, (_, i) => ({ ...file, id: i + 1, key: `2:${i + 1}` }));
    const previous = next.map(node => ({
      ...node,
      get id() {
        reads++;
        return node.id;
      },
    }));
    const result = mergeNodesPreservingLoadedState(previous, next, new Set());
    expect(reads).toBe(0);
    expect(result).toHaveLength(count);
    expect(result.every((node, i) => node === next[i])).toBe(true);
  });
  it('restores a moved expanded directory and leaves new, unloaded and type-changed nodes intact', () => {
    const asFile = { ...file, id: 1, parentId: 0, key: '0:1' };
    const moved = { ...inner, parentId: 0, key: '0:2', loaded: false, children: undefined };
    const oldFile = { ...file, id: 6, parentId: 0, key: '0:6' };
    const asDirectory = { ...moved, id: oldFile.id, key: oldFile.key };
    const missing = { ...moved, id: 4, key: '0:4' };
    const unloaded = { ...moved, id: 5, key: '0:5' };
    const next = [asFile, moved, asDirectory, missing, unloaded];
    const result = mergeNodesPreservingLoadedState([outer, oldFile, { ...unloaded }], next, new Set([moved.key]));
    expect(result).toHaveLength(next.length);
    expect(result[0]).toBe(asFile);
    expect(result[1]).toMatchObject({ key: moved.key, parentId: 0, loaded: true });
    expect(result[1].children?.[0]).toBe(file);
    expect(result[2]).toBe(asDirectory);
    expect(result[3]).toBe(missing);
    expect(result[4]).toBe(unloaded);
  });
  it('invalidates a collapsed loaded branch so its next expansion fetches new files', () => {
    const result = mergeNodesPreservingLoadedState([inner], [{ ...inner, loaded: false, children: undefined }], new Set());
    expect(result[0].loaded).toBe(false);
    expect(result[0].children).toBeUndefined();
    expect(inner.children).toEqual([file]);
  });
  it('keeps expanded branches but invalidates their collapsed descendants', () => {
    const result = mergeNodesPreservingLoadedState([outer], [{ ...outer, children: undefined }], new Set(['0:1']));
    expect(result[0].loaded).toBe(true);
    expect(result[0].children?.[0]).toMatchObject({ loaded: false, children: undefined });
  });
  it('preserves normal snapshot restoration when no refresh visibility policy is supplied', () => {
    expect(mergeNodesPreservingLoadedState([outer], [{ ...outer, children: undefined }])[0].children).toBe(outer.children);
  });
});

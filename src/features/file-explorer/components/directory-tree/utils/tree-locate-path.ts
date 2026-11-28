import type { NodeDetailDTO } from '../../../services/file.api';

const MAX_TREE_LOCATE_DEPTH = 64;

export async function resolveTreeLocatePath({
  nodeId,
  rootId,
  libraryId,
  isCurrent,
  readNode,
}: {
  nodeId: number;
  rootId: number;
  libraryId: number;
  isCurrent: () => boolean;
  readNode: (id: number) => Promise<Pick<NodeDetailDTO, 'id' | 'parentId' | 'libraryId' | 'type'>>;
}): Promise<number[] | null> {
  const path = new Set<number>();
  let currentId = nodeId;
  while (currentId !== rootId) {
    if (!isCurrent()) return null;
    if (!Number.isSafeInteger(currentId) || currentId <= 0 || path.has(currentId) || path.size >= MAX_TREE_LOCATE_DEPTH) {
      throw new Error('目标不在当前资料库根目录下');
    }
    const node = await readNode(currentId);
    if (!isCurrent()) return null;
    if (node.id !== currentId || node.libraryId !== libraryId || (path.size > 0 && node.type !== 'dir')) {
      throw new Error('目标不在当前资料库根目录下');
    }
    path.add(currentId);
    currentId = node.parentId;
  }
  return [...path].reverse();
}

export function findLoadedTreeLocatePath<T extends { id: number; children?: T[] }>(
  rootNodes: T[],
  ids: number[],
): T[] | null {
  const path: T[] = [];
  let children = rootNodes;
  for (const id of ids) {
    const node = children.find(child => child.id === id);
    if (!node) return null;
    path.push(node);
    children = node.children ?? [];
  }
  return path;
}

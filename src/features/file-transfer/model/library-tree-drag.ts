import type { Node as RepositoryNode } from '@/features/file-explorer/hooks/use-repository-tree/types';

type TreeTransfer = Pick<DataTransfer, 'getData' | 'setData' | 'types'>;
const TREE_SELECTION_TYPE = 'application/x-omniflow-tree-selection';

export type DraggedLibraryNode = Pick<RepositoryNode, 'id' | 'libraryId' | 'type' | 'name' | 'ext' | 'mimeType' | 'fileSize'> & {
  parentBuiltInType?: string;
};
type TreeDrag = { token: string; libraryId: number; readNodes: () => DraggedLibraryNode[] };
let activeDrag: TreeDrag | null = null;

// The transferable carries no node data. Only a live drag from this renderer can supply library inputs.
export function startLibraryTreeDrag(transfer: TreeTransfer, libraryId: number, readNodes: TreeDrag['readNodes']) {
  const drag = { token: crypto.randomUUID(), libraryId, readNodes };
  transfer.setData(TREE_SELECTION_TYPE, drag.token);
  activeDrag = drag;
  return () => { if (activeDrag === drag) activeDrag = null; };
}

export function isLibraryTreeDrag(transfer: TreeTransfer, libraryId: number) {
  return activeDrag?.libraryId === libraryId && transfer.types.includes(TREE_SELECTION_TYPE);
}

export function takeLibraryTreeDrag(transfer: TreeTransfer, libraryId: number) {
  if (!isLibraryTreeDrag(transfer, libraryId) || !activeDrag || transfer.getData(TREE_SELECTION_TYPE) !== activeDrag.token) return null;
  const drag = activeDrag;
  activeDrag = null;
  return drag.readNodes().filter(node => node.libraryId === libraryId);
}

export function readDraggedTreeNodes(tree: readonly RepositoryNode[], ids: readonly number[]): DraggedLibraryNode[] {
  const remaining = new Set(ids);
  const nodes = new Map<number, DraggedLibraryNode>();
  function visit(branch: readonly RepositoryNode[]) {
    for (const node of branch) {
      if (!remaining.size) break;
      if (remaining.delete(node.id)) {
        const { id, libraryId, type, name, ext, mimeType, fileSize } = node;
        nodes.set(id, { id, libraryId, type, name, ext, mimeType, fileSize, parentBuiltInType: node.data?.parentBuiltInType });
      }
      if (node.children) visit(node.children);
    }
  }
  visit(tree);
  return ids.flatMap(id => nodes.get(id) ?? []);
}

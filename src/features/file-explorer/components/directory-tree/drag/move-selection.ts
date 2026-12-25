import type { Node as RepositoryNode } from '@/features/file-explorer/hooks/use-repository-tree/types';
import { findNodeById } from '../utils/tree-node';

// The visible projection omits collapsed descendants. Use the loaded tree for ancestry and the
// rendered rows for position, keeping the last visible occurrence of each selected id.
export function moveSelection(
  tree: RepositoryNode[],
  visible: readonly RepositoryNode[],
  ids: readonly number[],
  siblingParentId?: number,
) {
  const selected = new Set(ids.filter(id => Number.isFinite(id) && id > 0));
  const parents = new Map<number, number>();
  let siblingParent: RepositoryNode | undefined;
  function visit(nodes: RepositoryNode[]) {
    for (const node of nodes) {
      const id = Number(node?.id);
      if (Number.isFinite(id) && id > 0) {
        const parent = Number(node.parentId);
        parents.set(id, Number.isFinite(parent) && parent > 0 ? parent : 0);
        if (node.id === siblingParentId && !siblingParent) siblingParent = node;
      }
      if (Array.isArray(node?.children) && node.children.length) visit(node.children);
    }
  }
  visit(tree);

  function intersectsPath(id: number, targets: ReadonlySet<number> | ReadonlyMap<number, RepositoryNode>) {
    const visited = new Set<number>();
    while (Number.isFinite(id) && id > 0 && !visited.has(id)) {
      if (targets.has(id)) return true;
      visited.add(id);
      id = parents.get(id) ?? 0;
    }
    return false;
  }

  const ordered = new Map<number, RepositoryNode>();
  for (const node of visible) {
    const id = Number(node?.id);
    if (!selected.has(id)) continue;
    ordered.delete(id);
    ordered.set(id, node);
  }
  for (const id of ordered.keys()) {
    if (intersectsPath(parents.get(id) ?? 0, selected)) ordered.delete(id);
  }

  function gapBefore(rendered: RepositoryNode[], rootId: number | null, targetId: number, before: boolean): number | null {
    if (before && !ordered.has(targetId)) return targetId;
    if (siblingParentId === undefined) return null;
    // A delayed Semi callback can still refer to the previous render's sibling order.
    const siblings: RepositoryNode[] = rootId !== null && siblingParentId === rootId
      ? rendered
      : (rendered === tree ? siblingParent : findNodeById(rendered, siblingParentId))?.children ?? [];
    const index = siblings.findIndex(node => node.id === targetId);
    if (index < 0) return null;
    let cursor = index + 1;
    while (siblings[cursor]?.id && ordered.has(siblings[cursor].id)) cursor++;
    return siblings[cursor]?.id ?? null;
  }

  return {
    nodes: Array.from(ordered.values()),
    containsDestination: (id: number) => intersectsPath(id, ordered),
    gapBefore,
  };
}

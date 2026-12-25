import type { Node as RepositoryNode } from '../../../hooks/use-repository-tree/types';
import { buildFileFullName } from '@/utils/fileTreeSettings';

export function findNodeById(nodes: any[], targetId: number): any | null {
  for (const node of nodes) {
    if (node.id === targetId) return node;
    if (node.children && node.children.length > 0) {
      const found = findNodeById(node.children, targetId);
      if (found) return found;
    }
  }
  return null;
}

export function findNodeByKey(nodes: any[], targetKey: string): any | null {
  for (const node of nodes) {
    if (node.key === targetKey) return node;
    if (node.children && node.children.length > 0) {
      const found = findNodeByKey(node.children, targetKey);
      if (found) return found;
    }
  }
  return null;
}

// 配置回执到达时，当前树可能与菜单快照不同。只找指定分支，按原顺序返回，缺失时回退到快照。
export function resolveConfiguredBranches(tree: RepositoryNode[], targets: RepositoryNode[]): RepositoryNode[] {
  if (targets.length === 1) return [findNodeByKey(tree, targets[0].key) ?? targets[0]];
  const remaining = new Set(targets.map(target => target.key));
  const found = new Map<string, RepositoryNode>();
  function visit(branch: RepositoryNode[]) {
    for (const node of branch) {
      const key = node.key;
      if (remaining.delete(key)) found.set(key, node);
      if (!remaining.size) return;
      if (node.children?.length) visit(node.children);
      if (!remaining.size) return;
    }
  }
  visit(tree);
  return targets.map(target => found.get(target.key) ?? target);
}

interface TreeBranch {
  key: string;
  children?: TreeBranch[];
}

export function collectTreeBranchKeys(nodes: TreeBranch[], roots: ReadonlySet<string>): Set<string> {
  const keys = new Set<string>();
  const visit = (branches: TreeBranch[], insideBranch: boolean) => {
    for (const node of branches) {
      const include = insideBranch || roots.has(node.key);
      if (include) keys.add(node.key);
      if (node.children) visit(node.children, include);
    }
  };
  visit(nodes, false);
  return keys;
}

export function buildNodeLogicalPath(
  nodes: any[],
  targetNode: any,
  rootNodeId: number | null,
): string {
  const normalizedRootId = Number(rootNodeId);
  const hasRootId = Number.isFinite(normalizedRootId) && normalizedRootId > 0;
  const segments: string[] = [];
  const visited = new Set<number>();
  let currentNode = targetNode;

  while (currentNode) {
    const currentId = Number(currentNode.id);
    if (hasRootId && currentId === normalizedRootId) {
      break;
    }
    if (Number.isFinite(currentId)) {
      if (visited.has(currentId)) {
        break;
      }
      visited.add(currentId);
    }

    const baseName = String(currentNode.data?.rawName ?? currentNode.name ?? currentNode.label ?? '');
    const name = resolveNodeType(currentNode) === 'file' ? buildFileFullName(baseName, resolveNodeExt(currentNode)) : baseName;
    if (name) {
      segments.unshift(name);
    }

    const parentId = Number(currentNode.parentId);
    if (
      !Number.isFinite(parentId)
      || parentId <= 0
      || (hasRootId && parentId === normalizedRootId)
    ) {
      break;
    }
    currentNode = findNodeById(nodes, parentId);
  }

  return segments.length > 0 ? `/${segments.join('/')}` : '/';
}

export const resolveNodeType = (node: any): 'dir' | 'file' => {
  const type = String(node?.type ?? '');
  if (type === 'dir' || type === '0') return 'dir';
  return type === 'file' || type === '1' || node?.isLeaf === true ? 'file' : 'dir';
};

export interface TreeMenuSelection {
  nodes: RepositoryNode[];
  roots: RepositoryNode[];
  sortRange?: { parentId: number; nodeIds: number[] };
}

// Keep explicit nodes for metadata edits, and just the outermost roots for recursive operations.
export function captureTreeMenuSelection(
  tree: readonly RepositoryNode[], selectedIds: readonly number[], target: RepositoryNode | null,
): TreeMenuSelection | null {
  if (!target) return { nodes: [], roots: [] };
  if (selectedIds.length < 2 || !selectedIds.includes(target.id)) {
    return { nodes: [target], roots: [target] };
  }
  const ids = new Set(selectedIds);
  const found = new Map<number, RepositoryNode>();
  const roots: RepositoryNode[] = [];
  let sortRange: TreeMenuSelection['sortRange'];
  const visit = (branch: readonly RepositoryNode[], insideSelection: boolean) => {
    for (const [index, node] of branch.entries()) {
      const selected = ids.has(node.id);
      if (selected) {
        // Only the first selected sibling can start a range containing every selected ID.
        if (!found.size && ids.size >= 2) {
          const range = branch.slice(index, index + ids.size);
          if (range.length === ids.size && range.every((item, offset) =>
            item.parentId === node.parentId && ids.has(item.id) && (offset === 0 || !item.data?.sortBreakBefore))) {
            sortRange = { parentId: node.parentId, nodeIds: range.map(item => item.id) };
          }
        }
        found.set(node.id, node);
        if (!insideSelection) roots.push(node);
      }
      if (node.children) visit(node.children, insideSelection || selected);
    }
  };
  visit(tree, false);
  if (found.size !== ids.size) return null;
  return { nodes: Array.from(ids, id => found.get(id)!), roots, sortRange };
}

export const resolveNodeBaseName = (node: any): string =>
  String(node?.data?.rawName || node?.name || node?.label || '').trim();

export const resolveNodeExt = (node: any): string =>
  String(node?.data?.rawExt ?? node?.ext ?? '').replace(/^\./, '').trim();

export const buildNodeFileName = (node: any): string =>
  resolveNodeType(node) === 'file'
    ? buildFileFullName(resolveNodeBaseName(node), resolveNodeExt(node))
    : resolveNodeBaseName(node);

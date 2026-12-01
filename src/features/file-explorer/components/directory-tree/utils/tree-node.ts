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
  return type === 'file' || type === '1' || node?.isLeaf === true ? 'file' : 'dir';
};

export function areLoadedFileNodes(nodes: any[], nodeIds: readonly number[]): boolean {
  const remaining = new Set(nodeIds);
  const visit = (branch: any[]): boolean => {
    for (const node of branch) {
      if (remaining.size === 0) break;
      if (remaining.delete(node.id) && resolveNodeType(node) !== 'file') return false;
      if (node.children?.length && !visit(node.children)) return false;
    }
    return true;
  };
  return visit(nodes) && remaining.size === 0;
}

export const resolveNodeBaseName = (node: any): string =>
  String(node?.data?.rawName || node?.name || node?.label || '').trim();

export const resolveNodeExt = (node: any): string =>
  String(node?.data?.rawExt ?? node?.ext ?? '').replace(/^\./, '').trim();

export const buildNodeFileName = (node: any): string =>
  resolveNodeType(node) === 'file'
    ? buildFileFullName(resolveNodeBaseName(node), resolveNodeExt(node))
    : resolveNodeBaseName(node);

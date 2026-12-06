import { fetchNodeDetailById, getChildrenByNodeId, getLibraryRootNodeId } from '../../services/file.api';
import { buildFileFullName } from '@/utils/fileTreeSettings';

export type LibraryNodePickerDisplayMode = 'folders' | 'files' | 'all';

export type LibraryNodePickerNode = {
  mimeType?: string;
  fileSize?: number;
  parentBuiltInType?: string;
  ext?: string;
  id: number;
  libraryId: number;
  name: string;
  parentId: number;
  type: 'dir' | 'file';
};

export type LibraryNodePickerSelection = {
  breadcrumb: Array<{ id: number; name: string }>;
  node: LibraryNodePickerNode;
  pathLabel: string;
};

export type PickerNode = LibraryNodePickerNode & {
  archiveMode?: number;
  builtInType?: string;
};

export type PickerBranch =
  | { state: 'loading' }
  | { state: 'ready'; nodes: PickerNode[] }
  | { state: 'error'; message: string };

export interface PickerDirectoryAddress {
  libraryId: number;
  segments: readonly string[];
}

export class PickerDirectoryNotFoundError extends Error {
  constructor(readonly segment: string) {
    super(`找不到目录「${segment}」`);
  }
}

export async function readPickerRoot(libraryId: number): Promise<PickerNode> {
  const id = await getLibraryRootNodeId(libraryId);
  if (!Number.isSafeInteger(id) || id <= 0) throw new Error('未找到资料库根目录');
  return { id, libraryId, name: 'root', parentId: 0, type: 'dir' };
}

export async function resolvePickerDirectory(
  root: PickerNode,
  segments: readonly string[],
  readBranch: (directoryId: number) => Promise<PickerBranch>,
  isCurrent: () => boolean,
) {
  const reads = new Map<number, PickerBranch>();
  const expanded = new Set<number>([root.id]);
  let target = root;
  for (const segment of segments) {
    if (!isCurrent()) return null;
    const branch = await readBranch(target.id);
    if (!isCurrent()) return null;
    if (branch.state !== 'ready') {
      throw new Error(branch.state === 'error' ? branch.message : '目录加载失败');
    }
    reads.set(target.id, branch);
    expanded.add(target.id);
    const child = branch.nodes.find(node => node.type === 'dir' && node.name === segment);
    if (!child) throw new PickerDirectoryNotFoundError(segment);
    target = child;
  }
  return { target, reads, expanded };
}

function normalizeNode(input: unknown, libraryId: number, fallbackParentId = 0): PickerNode | null {
  if (!input || typeof input !== 'object') return null;
  const raw = input as Record<string, unknown>;
  const id = Number(raw.id);
  const parentId = Number(raw.parentId ?? raw.parent_id ?? fallbackParentId);
  const nodeLibraryId = Number(raw.libraryId ?? raw.library_id ?? libraryId);
  if (!Number.isSafeInteger(id) || id <= 0 || nodeLibraryId !== libraryId) return null;
  if (raw.type !== 'dir' && raw.type !== 'file') return null;
  return {
    id,
    libraryId,
    name: String(raw.name || `${raw.type === 'dir' ? '目录' : '文件'} ${id}`),
    parentId: Number.isSafeInteger(parentId) ? parentId : 0,
    type: raw.type,
    ext: typeof raw.ext === 'string' ? raw.ext : undefined,
    builtInType: typeof raw.builtInType === 'string' ? raw.builtInType : undefined,
    archiveMode: typeof raw.archiveMode === 'number' ? raw.archiveMode : undefined,
    mimeType: typeof raw.mimeType === 'string' ? raw.mimeType : undefined,
    fileSize: typeof raw.fileSize === 'number' ? raw.fileSize : undefined,
  };
}

export function canSelectNode(node: PickerNode, mode: LibraryNodePickerDisplayMode): boolean {
  return mode === 'all' || node.type === (mode === 'folders' ? 'dir' : 'file');
}

export function pickerNodeName(node: PickerNode): string {
  return node.type === 'file' ? buildFileFullName(node.name, node.ext) : node.name;
}

export function pickerErrorMessage(error: unknown): string {
  return error instanceof Error && error.message ? error.message : '目录加载失败';
}

export async function readPickerBranch(
  folderId: number,
  libraryId: number,
  mode: LibraryNodePickerDisplayMode,
): Promise<PickerBranch> {
  try {
    const children = await getChildrenByNodeId(folderId, libraryId);
    const nodes = new Map<number, PickerNode>();
    for (const child of children) {
      const node = normalizeNode(child, libraryId, folderId);
      if (node && node.id !== folderId && node.parentId === folderId && (mode !== 'folders' || node.type === 'dir')) {
        nodes.set(node.id, node);
      }
    }
    return { state: 'ready', nodes: [...nodes.values()] };
  } catch (error) {
    return { state: 'error', message: pickerErrorMessage(error) };
  }
}

export async function resolvePickerStartPath(
  root: PickerNode,
  initialNodeId: number | null,
  mode: LibraryNodePickerDisplayMode,
  isCurrent: () => boolean,
): Promise<PickerNode[]> {
  const ancestry: PickerNode[] = [];
  const visited = new Set<number>();
  let cursorId = initialNodeId ?? root.id;
  try {
    while (isCurrent() && cursorId !== root.id && cursorId > 0 && ancestry.length < 64 && !visited.has(cursorId)) {
      visited.add(cursorId);
      const node = normalizeNode(await fetchNodeDetailById(cursorId), root.libraryId);
      if (!node || node.id !== cursorId || (node.type === 'file' && (ancestry.length > 0 || mode === 'folders'))) break;
      ancestry.push(node);
      cursorId = node.parentId;
    }
  } catch {
    return [root];
  }
  return cursorId === root.id ? [root, ...ancestry.reverse()] : [root];
}

export function buildPickerSelection(
  node: PickerNode,
  nodesById: ReadonlyMap<number, PickerNode>,
): LibraryNodePickerSelection {
  const breadcrumb = [{ id: node.id, name: node.name }];
  let parent = nodesById.get(node.parentId);
  while (parent) {
    breadcrumb.unshift({ id: parent.id, name: parent.name });
    parent = nodesById.get(parent.parentId);
  }
  const pathSegments = breadcrumb.slice(1).map(({ id, name }) => id === node.id ? pickerNodeName(node) : name);
  const { ext, id, libraryId, name, parentId, type } = node;
  const parentBuiltInType = nodesById.get(parentId)?.builtInType;
  return {
    breadcrumb,
    node: { ext, id, libraryId, name, parentId, type, ...(node.mimeType ? { mimeType: node.mimeType } : {}),
      ...(type === 'file' && node.fileSize !== undefined ? { fileSize: node.fileSize } : {}),
      ...(type === 'file' && parentBuiltInType ? { parentBuiltInType } : {}) },
    pathLabel: `/${pathSegments.join('/')}`,
  };
}

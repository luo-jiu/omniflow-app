import { resolveNodeFileIdentity } from '@/features/file-identity';
import { ipcRequest } from '@/service/request/ipcRequest';

export interface FileLabelResult {
  id: number;
  libraryId: number;
  parentId: number;
  parentBuiltInType?: string;
  parentArchiveMode?: 0 | 1;
  name: string;
  type: 'dir' | 'file';
  path?: string;
  ext?: string;
  mimeType?: string;
  fileSize?: number;
  coverNodeIds?: number[];
  previewCoverNodeIds?: number[];
  previewVideoNodeId?: number;
  previewVideoUpdatedAt?: string;
  builtInType?: string;
  archiveMode?: number;
  updatedAt?: string;
}

const PAGE_SIZE = 60;

function readCoverIds(value: unknown, limit: number): number[] | undefined {
  if (!Array.isArray(value)) return undefined;
  return [...new Set(value.filter(id => Number.isSafeInteger(id) && id > 0))].slice(0, limit);
}

interface FileLabelResultPage {
  entries: FileLabelResult[];
  nextCursor?: string;
}

function readResult(input: unknown, libraryId: number): FileLabelResult {
  const item = input as Partial<FileLabelResult> | null;
  if (!item || item.libraryId !== libraryId
    || !Number.isSafeInteger(item.id) || Number(item.id) <= 0
    || !Number.isSafeInteger(item.parentId) || Number(item.parentId) <= 0
    || typeof item.name !== 'string' || !item.name
    || (item.type !== 'dir' && item.type !== 'file')) {
    throw new Error('标签结果包含无效的资料库节点');
  }
  const isVideoFolder = item.type === 'dir' && item.builtInType === 'VIDEO';
  const ext = typeof item.ext === 'string' ? item.ext : undefined;
  const mimeType = typeof item.mimeType === 'string' ? item.mimeType : undefined;
  const parentBuiltInType = typeof item.parentBuiltInType === 'string' ? item.parentBuiltInType : undefined;
  const parentArchiveMode = item.parentArchiveMode === 0 || item.parentArchiveMode === 1 ? item.parentArchiveMode : undefined;
  const hasImageCovers = item.type === 'dir'
    || resolveNodeFileIdentity({ name: item.name, ext, mimeType, parentBuiltInType, parentArchiveMode }).previewKind === 'video';
  const previewVideoNodeId = isVideoFolder && Number.isSafeInteger(item.previewVideoNodeId) && Number(item.previewVideoNodeId) > 0
    ? Number(item.previewVideoNodeId) : undefined;
  return {
    id: Number(item.id),
    libraryId,
    parentId: Number(item.parentId),
    parentBuiltInType,
    parentArchiveMode,
    name: item.name,
    type: item.type,
    path: typeof item.path === 'string' ? item.path : undefined,
    ext,
    mimeType,
    fileSize: Number.isSafeInteger(item.fileSize) && Number(item.fileSize) >= 0 ? item.fileSize : undefined,
    coverNodeIds: hasImageCovers ? readCoverIds(item.coverNodeIds, item.type === 'dir' ? 3 : 1) : undefined,
    // Archive, first collection and first unit can each have an assigned and a direct image, plus the video's own cover.
    previewCoverNodeIds: isVideoFolder ? readCoverIds(item.previewCoverNodeIds, 7) : undefined,
    previewVideoNodeId,
    previewVideoUpdatedAt: previewVideoNodeId && typeof item.previewVideoUpdatedAt === 'string' ? item.previewVideoUpdatedAt : undefined,
    builtInType: typeof item.builtInType === 'string' ? item.builtInType : undefined,
    archiveMode: typeof item.archiveMode === 'number' ? item.archiveMode : undefined,
    updatedAt: typeof item.updatedAt === 'string' ? item.updatedAt : undefined,
  };
}

type LabelNodeQuery =
  | { mode: 'children'; parentId: number; nodeType?: 'file' }
  | { mode: 'search'; keyword: string }
  | { mode: 'search'; usage: 'file_label'; tagIds: [number] }
  | { mode: 'node'; nodeId: number };

async function queryPage(libraryId: number, query: LabelNodeQuery, cursor?: string, keyword?: string): Promise<FileLabelResultPage> {
  const byName = 'keyword' in query;
  if (byName && !query.keyword.trim()) throw new Error('搜索名称为空');
  const targetId = byName ? libraryId : query.mode === 'search' ? query.tagIds[0]
    : query.mode === 'children' ? query.parentId : query.nodeId;
  const limit = query.mode === 'node' ? 1 : PAGE_SIZE;
  if (!Number.isSafeInteger(libraryId) || libraryId <= 0
    || !Number.isSafeInteger(targetId) || targetId <= 0) {
    throw new Error('资料库或标签无效');
  }
  const data = (await ipcRequest('/v1/nodes/metadata/query', {
    method: 'POST',
    body: JSON.stringify({
      libraryId, ...query, includeCovers: query.mode !== 'children' || query.nodeType !== 'file',
      keyword: byName ? query.keyword.trim() : keyword?.trim() || undefined, cursor, limit,
    }),
  }))?.data;
  if (!data || !Array.isArray(data.entries) || data.entries.length > limit
    || typeof data.hasMore !== 'boolean' || (query.mode === 'node' && data.hasMore)
    || (data.hasMore && (!data.entries.length || typeof data.nextCursor !== 'string'
      || !data.nextCursor || data.nextCursor.length > 256 || data.nextCursor === cursor))) {
    throw new Error('标签结果的分页数据无效');
  }
  const entries: FileLabelResult[] = data.entries.map((entry: unknown) => readResult(entry, libraryId));
  if (query.mode === 'children' && entries.some(entry => entry.parentId !== query.parentId || entry.id === query.parentId)) {
    throw new Error('目录响应包含其他目录的节点');
  }
  return {
    entries,
    nextCursor: data.hasMore ? data.nextCursor : undefined,
  };
}

export function queryLibraryNames(libraryId: number, keyword: string, cursor?: string) {
  return queryPage(libraryId, { mode: 'search', keyword }, cursor);
}

export function queryFileLabelResults(libraryId: number, labelId: number, cursor?: string, keyword?: string) {
  return queryPage(libraryId, { mode: 'search', usage: 'file_label', tagIds: [labelId] }, cursor, keyword);
}

export function queryFileLabelChildren(libraryId: number, parentId: number, cursor?: string, keyword?: string) {
  return queryPage(libraryId, { mode: 'children', parentId }, cursor, keyword);
}

export function queryLibraryChildFiles(libraryId: number, parentId: number, keyword: string, cursor?: string) {
  return queryPage(libraryId, { mode: 'children', parentId, nodeType: 'file' }, cursor, keyword);
}

export async function queryLibraryNodeMetadata(libraryId: number, nodeId: number): Promise<FileLabelResult | null> {
  const { entries } = await queryPage(libraryId, { mode: 'node', nodeId });
  const item = entries[0];
  if (item && item.id !== nodeId) throw new Error('节点响应与请求的文件或目录不匹配');
  return item ?? null;
}

export async function queryFolderArtworkCoverIds(libraryId: number, nodeId: number): Promise<number[]> {
  const folder = await queryLibraryNodeMetadata(libraryId, nodeId);
  if (!folder) return [];
  if (folder.type !== 'dir') throw new Error('封面响应与目录不匹配');
  return folder.coverNodeIds ?? [];
}

import { ipcRequest } from '@/service/request/ipcRequest';

export interface FileLabelResult {
  id: number;
  libraryId: number;
  parentId: number;
  name: string;
  type: 'dir' | 'file';
  path?: string;
  ext?: string;
  mimeType?: string;
  fileSize?: number;
  coverNodeIds?: number[];
  builtInType?: string;
  archiveMode?: number;
  updatedAt?: string;
}

const PAGE_SIZE = 60;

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
  return {
    id: Number(item.id),
    libraryId,
    parentId: Number(item.parentId),
    name: item.name,
    type: item.type,
    path: typeof item.path === 'string' ? item.path : undefined,
    ext: typeof item.ext === 'string' ? item.ext : undefined,
    mimeType: typeof item.mimeType === 'string' ? item.mimeType : undefined,
    fileSize: Number.isSafeInteger(item.fileSize) && Number(item.fileSize) >= 0 ? item.fileSize : undefined,
    coverNodeIds: item.type === 'dir' && Array.isArray(item.coverNodeIds)
      ? [...new Set(item.coverNodeIds.filter(id => Number.isSafeInteger(id) && id > 0))].slice(0, 3)
      : undefined,
    builtInType: typeof item.builtInType === 'string' ? item.builtInType : undefined,
    archiveMode: typeof item.archiveMode === 'number' ? item.archiveMode : undefined,
    updatedAt: typeof item.updatedAt === 'string' ? item.updatedAt : undefined,
  };
}

type LabelNodeQuery = { mode: 'children'; parentId: number } | { mode: 'search'; tagIds: [number] };

async function queryPage(libraryId: number, query: LabelNodeQuery, cursor?: string, keyword?: string): Promise<FileLabelResultPage> {
  const targetId = query.mode === 'children' ? query.parentId : query.tagIds[0];
  if (!Number.isSafeInteger(libraryId) || libraryId <= 0
    || !Number.isSafeInteger(targetId) || targetId <= 0) {
    throw new Error('资料库或标签无效');
  }
  const data = (await ipcRequest('/v1/nodes/metadata/query', {
    method: 'POST',
    body: JSON.stringify({ libraryId, ...query, includeCovers: true, keyword: keyword?.trim() || undefined, cursor, limit: PAGE_SIZE }),
  }))?.data;
  if (!data || !Array.isArray(data.entries) || data.entries.length > PAGE_SIZE
    || typeof data.hasMore !== 'boolean'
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

export function queryFileLabelResults(libraryId: number, labelId: number, cursor?: string, keyword?: string) {
  return queryPage(libraryId, { mode: 'search', tagIds: [labelId] }, cursor, keyword);
}

export function queryFileLabelChildren(libraryId: number, parentId: number, cursor?: string, keyword?: string) {
  return queryPage(libraryId, { mode: 'children', parentId }, cursor, keyword);
}

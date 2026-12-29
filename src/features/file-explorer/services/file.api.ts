import { trackCopy, verifiedCopyReceipt, type CopyReceipt, type CopyRequest } from '@/modules/transfer-center/services/copy-task.api';
import { captureLibraryWindowScope, publishLibraryWindowChange } from '@/service/library-window-changes';
import { ipcRequest as request } from '@/service/request/ipcRequest';
import type { ArchiveBuiltInType } from '@/shared/file-viewer-types';
import { runDirectUpload, UploadReceiptError } from '@/modules/upload-center/services/upload-direct';
import { assertTextSaveReceipt } from './text-save-receipt';

export type Library = {
  createdAt: string;
  updatedAt: string;
  id: number;
  userId: number;
  name: string;
  delFlag: number;
  starred: boolean;
  accessLocked?: boolean;
};

const LIST_KEYS = ['list', 'records', 'items', 'libraries', 'content', 'result', 'data'] as const;
type NodeKind = 'dir' | 'file';

function resolveNodeType(source: Record<string, unknown> | null | undefined, fallback: NodeKind = 'file'): NodeKind {
  if (!source) return fallback;

  const candidates = [source.type, source.nodeType, source.node_type];
  for (const value of candidates) {
    if (value === undefined || value === null) continue;
    const normalized = String(value).trim().toLowerCase();
    if (normalized === 'dir' || normalized === 'directory' || normalized === 'folder' || normalized === '0') {
      return 'dir';
    }
    if (normalized === 'file' || normalized === '1') {
      return 'file';
    }
  }

  return fallback;
}

function normalizeNodePayload<T extends Record<string, unknown>>(source: T, fallback: NodeKind = 'file'): T & { type: NodeKind } {
  return {
    ...source,
    type: resolveNodeType(source, fallback),
  };
}

function extractDataPayload<T = unknown>(response: any): T {
  if (response && typeof response === 'object' && 'data' in response) {
    return response.data as T;
  }
  return response as T;
}

function extractLibraryArray(payload: unknown): Library[] {
  if (!payload) {
    return [];
  }
  if (Array.isArray(payload)) {
    return payload as Library[];
  }

  if (typeof payload !== 'object' || payload === null) {
    return [];
  }

  const normalizedPayload = payload as Record<string, unknown>;
  for (const key of LIST_KEYS) {
    const candidate = normalizedPayload[key];
    if (Array.isArray(candidate)) {
      return candidate as Library[];
    }
  }

  return [];
}

function normalizeLibrary(raw: Record<string, unknown>): Library {
  const starredValue = raw.starred;
  return {
    createdAt: String(raw.createdAt || ''),
    updatedAt: String(raw.updatedAt || ''),
    id: Number(raw.id || 0),
    userId: Number(raw.userId || 0),
    name: String(raw.name || ''),
    delFlag: Number(raw.delFlag || 0),
    starred: starredValue === true || starredValue === 1 || starredValue === '1',
    ...(typeof raw.accessLocked === 'boolean' && { accessLocked: raw.accessLocked }),
  };
}

function toOptionalString(value: unknown): string | undefined {
  if (value === undefined || value === null) return undefined;
  return String(value);
}

function toOptionalNumber(value: unknown): number | undefined {
  if (value === undefined || value === null) return undefined;
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : undefined;
}

function toNumberOrDefault(value: unknown, defaultValue = 0): number {
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : defaultValue;
}

function normalizeRecycleStorageLocationPayload(source: Record<string, unknown>): RecycleStorageLocation {
  return {
    storageProvider: toOptionalString(source.storageProvider ?? source.storage_provider),
    storageProviderType: toOptionalString(source.storageProviderType ?? source.storage_provider_type),
    storageProviderLabel: toOptionalString(source.storageProviderLabel ?? source.storage_provider_label),
    storageEndpoint: toOptionalString(source.storageEndpoint ?? source.storage_endpoint),
    storageBucket: toOptionalString(source.storageBucket ?? source.storage_bucket),
    fileCount: toOptionalNumber(source.fileCount ?? source.file_count),
  };
}

function normalizeNodeDetailPayload(source: Record<string, unknown>): NodeDetailDTO {
  const normalized = normalizeNodePayload(source);
  const rawSize = normalized.fileSize ?? normalized.file_size;
  const size = typeof rawSize === 'number' || (typeof rawSize === 'string' && rawSize.trim()) ? Number(rawSize) : NaN;
  return {
    createdAt: toOptionalString(normalized.createdAt ?? normalized.created_at),
    id: toNumberOrDefault(normalized.id),
    name: String(normalized.name ?? ''),
    type: normalized.type,
    parentId: toNumberOrDefault(normalized.parentId ?? normalized.parent_id),
    libraryId: toNumberOrDefault(normalized.libraryId ?? normalized.library_id),
    ext: toOptionalString(normalized.ext),
    mimeType: toOptionalString(normalized.mimeType ?? normalized.mime_type),
    fileSize: Number.isSafeInteger(size) && size >= 0 ? size : undefined,
    storageKey: toOptionalString(normalized.storageKey ?? normalized.storage_key),
    storageProvider: toOptionalString(normalized.storageProvider ?? normalized.storage_provider),
    storageProviderType: toOptionalString(normalized.storageProviderType ?? normalized.storage_provider_type),
    storageProviderLabel: toOptionalString(normalized.storageProviderLabel ?? normalized.storage_provider_label),
    storageEndpoint: toOptionalString(normalized.storageEndpoint ?? normalized.storage_endpoint),
    storageBucket: toOptionalString(normalized.storageBucket ?? normalized.storage_bucket),
    ...((normalized.storageBucketInferred ?? normalized.storage_bucket_inferred) === true && { storageBucketInferred: true }),
    builtInType: toOptionalString(normalized.builtInType ?? normalized.built_in_type),
    archiveMode: toOptionalNumber(normalized.archiveMode ?? normalized.archive_mode),
    updatedAt: toOptionalString(normalized.updatedAt ?? normalized.updated_at),
    viewMeta: normalized.viewMeta === null ? null : toOptionalString(normalized.viewMeta ?? normalized.view_meta),
  };
}

function normalizeRecycleBinItemPayload(source: Record<string, unknown>): RecycleBinItem {
  const normalized = normalizeNodePayload(source);
  const rawStorageLocations = normalized.storageLocations ?? normalized.storage_locations;
  return {
    id: toNumberOrDefault(normalized.id),
    name: String(normalized.name ?? ''),
    ext: toOptionalString(normalized.ext),
    mimeType: toOptionalString(normalized.mimeType ?? normalized.mime_type),
    fileSize: toOptionalNumber(normalized.fileSize ?? normalized.file_size),
    storageKey: toOptionalString(normalized.storageKey ?? normalized.storage_key),
    storageProvider: toOptionalString(normalized.storageProvider ?? normalized.storage_provider),
    storageProviderType: toOptionalString(normalized.storageProviderType ?? normalized.storage_provider_type),
    storageProviderLabel: toOptionalString(normalized.storageProviderLabel ?? normalized.storage_provider_label),
    storageEndpoint: toOptionalString(normalized.storageEndpoint ?? normalized.storage_endpoint),
    storageBucket: toOptionalString(normalized.storageBucket ?? normalized.storage_bucket),
    storageLocations: Array.isArray(rawStorageLocations)
      ? rawStorageLocations
        .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
        .map(item => normalizeRecycleStorageLocationPayload(item))
      : undefined,
    type: normalized.type,
    parentId: toNumberOrDefault(normalized.parentId ?? normalized.parent_id),
    libraryId: toNumberOrDefault(normalized.libraryId ?? normalized.library_id),
    deletedAt: String(normalized.deletedAt ?? normalized.deleted_at ?? ''),
    deletedDescendantCount: toOptionalNumber(normalized.deletedDescendantCount ?? normalized.deleted_descendant_count),
  };
}

// 获取仓库列表
export async function fetchRepositories(lastId?: number, size = 10): Promise<Library[]> {
  const query = new URLSearchParams({
    ...(lastId !== undefined ? { lastId: String(lastId) } : {}),
    size: String(size),
  });
  const body = await request(`/v1/libraries/scroll?${query}`, {
    method: 'GET',
  });
  const listSource = body?.data ?? body;
  return extractLibraryArray(listSource).map(item => normalizeLibrary(item as Record<string, unknown>));
}

export async function fetchLibrary(libraryId: number): Promise<Library> {
  const body = await request<{ data?: unknown }>(`/v1/libraries/${libraryId}`, { method: 'GET' });
  if (!body?.data || typeof body.data !== 'object') throw new Error('资料库详情响应数据异常');
  const library = normalizeLibrary(body.data as Record<string, unknown>);
  if (library.id !== libraryId || !library.name) throw new Error('资料库详情响应数据异常');
  return library;
}

// 创建仓库
export async function createLibrary(payload: { userId: number; name: string }) {
  const body = await request('/v1/libraries', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  return body.data;
}

// 重命名库
export async function renameLibrary(id: number, name: string) {
  return updateLibrary(id, { name });
}

export async function updateLibrary(id: number, payload: { name?: string; starred?: number }) {
  const body = await request(`/v1/libraries/${id}`, {
    method: 'PUT',
    body: JSON.stringify(payload),
  })
  return body.data
}

export async function toggleLibraryStar(id: number, starred: boolean) {
  return updateLibrary(id, { starred: starred ? 1 : 0 });
}

// 删除仓库
export async function deleteLibrary(id: number) {
  return await request(`/v1/libraries/${id}`, {
    method: 'DELETE',
  });
}

export interface LibraryTreeRevision {
  treeRevision: string;
  labelRevision: string;
}

export async function getLibraryTreeRevision(libraryId: number): Promise<LibraryTreeRevision> {
  const { data } = await request(`/v1/libraries/${libraryId}/tree-revision`);
  if (!data || typeof data.treeRevision !== 'string' || !data.treeRevision
    || typeof data.labelRevision !== 'string' || !data.labelRevision) {
    throw new Error('资料库版本数据无效');
  }
  return { treeRevision: data.treeRevision, labelRevision: data.labelRevision };
}

// 获取直接子节点
export async function getChildrenByNodeId(nodeId: number, libraryId: number) {
  const body = await request(`/v1/nodes/${nodeId}/children?libraryId=${libraryId}`, {
    method: 'GET',
  });
  const data = body?.data;
  if (!Array.isArray(data)) return [];
  return data.map((item) => {
    if (item && typeof item === 'object') {
      return normalizeNodePayload(item as Record<string, unknown>);
    }
    return item;
  });
}

// 获取当前节点及其完整子树（包含当前节点）
export async function getAllDescendantsByNodeId(nodeId: number, libraryId: number) {
  const body = await request(`/v1/nodes/${nodeId}/descendants?libraryId=${libraryId}`, {
    method: 'GET',
  });
  const data = body?.data;
  if (!Array.isArray(data)) return [];
  return data.map((item) => {
    if (item && typeof item === 'object') {
      return normalizeNodePayload(item as Record<string, unknown>);
    }
    return item;
  });
}

// 获取库根节点（后端会在必要时自动修复根结构与闭包关系）
export async function getLibraryRootNodeId(libraryId: number): Promise<number> {
  const body = await request(`/v1/nodes/library/${libraryId}/root`, {
    method: 'GET',
  });
  return Number(body?.data || 0);
}

export interface NodeDetailDTO {
  createdAt?: string;
  id: number;
  name: string;
  type: 'dir' | 'file';
  parentId: number;
  libraryId: number;
  ext?: string;
  mimeType?: string;
  fileSize?: number;
  storageKey?: string;
  storageProvider?: string;
  storageProviderType?: string;
  storageProviderLabel?: string;
  storageEndpoint?: string;
  storageBucket?: string;
  storageBucketInferred?: boolean;
  builtInType?: string;
  archiveMode?: number;
  updatedAt?: string;
  viewMeta?: string | null;
}

export type NodeNameConflictPolicy = 'error' | 'auto_rename' | 'replace';

export async function fetchNodeDetailById(nodeId: number): Promise<NodeDetailDTO> {
  const body = await request(`/v1/nodes/${nodeId}`, {
    method: 'GET',
  });
  const data = body?.data;
  if (!data || typeof data !== 'object') {
    throw new Error('节点详情响应数据异常');
  }
  return normalizeNodeDetailPayload(data as Record<string, unknown>);
}

export async function updateNodeFileContent(payload: {
  expectedStorageKey?: string;
  verifyTextSave?: boolean;
  nodeId: number;
  libraryId: number;
  content: string;
  contentType?: string;
  storageProvider?: string;
}): Promise<NodeDetailDTO> {
  if (payload.verifyTextSave && typeof payload.expectedStorageKey !== 'string') {
    throw new Error('文件保存缺少版本条件');
  }
  const windowScope = captureLibraryWindowScope(payload.libraryId);
  const body = await request(`/v1/nodes/${payload.nodeId}/content${payload.expectedStorageKey === undefined ? '' : '/conditional'}`, {
    method: 'PUT',
    ...(payload.verifyTextSave && { requireCommittedResponse: true }),
    body: JSON.stringify({
      libraryId: payload.libraryId,
      expectedStorageKey: payload.expectedStorageKey,
      content: payload.content,
      contentType: payload.contentType,
      storageProvider: payload.storageProvider,
    }),
  });
  if (payload.verifyTextSave) assertTextSaveReceipt(body, payload);
  const data = body?.data;
  if (!data || typeof data !== 'object') {
    throw new Error('文件内容保存响应数据异常');
  }
  publishLibraryWindowChange(windowScope, { kind: 'content', nodeId: payload.nodeId });
  return normalizeNodeDetailPayload(data as Record<string, unknown>);
}

// 直传 MinIO 上传一个本地路径并创建节点；conflictPolicy 在 complete 阶段传给后端，由 NodeUseCase.Create 兜底。
export async function uploadLocalPathAndCreateNode(
  filePath: string,
  parentId: number,
  libraryId: number,
  options?: {
    assertCurrent?: () => void;
    clientOperationId?: string;
    expectedFileName?: string;
    strictParent?: boolean;
    beforeCommit?: () => Promise<void>;
    contentType?: string;
    conflictPolicy?: NodeNameConflictPolicy;
    onProgress?: (uploadedBytes: number) => void;
    setAbort?: (aborter: () => Promise<void>) => void;
    storageProvider?: string;
  },
) {
  const normalizedFilePath = String(filePath || '').trim();
  if (!normalizedFilePath) {
    throw new Error('上传路径不能为空');
  }

  if (options?.strictParent && (!Number.isSafeInteger(libraryId) || libraryId <= 0 || !Number.isSafeInteger(parentId) || parentId <= 0)) {
    throw new Error('上传目标目录无效');
  }
  options?.assertCurrent?.();
  const info = await window.electronAPI.getTempImportFileInfo(normalizedFilePath);
  options?.assertCurrent?.();
  if (options?.expectedFileName !== undefined && info.name !== options.expectedFileName) {
    throw new Error('暂存文件名与目标不一致');
  }

  const json = await runDirectUpload({
    assertCurrent: options?.assertCurrent,
    clientOperationId: options?.clientOperationId,
    verifyDestination: options?.strictParent,
    strictParent: options?.strictParent,
    beforeCommit: options?.beforeCommit,
    filePath: info.filePath,
    fileName: info.name,
    fileSize: Number(info.size || 0),
    contentType: options?.contentType,
    libraryId,
    parentId,
    storageProvider: options?.storageProvider,
    conflictPolicy: options?.conflictPolicy,
    onProgress: options?.onProgress,
    setAbort: options?.setAbort,
  });

  const d = options?.strictParent ? json : extractDataPayload<Record<string, unknown>>(json);
  if (!d || typeof d !== 'object') {
    throw new UploadReceiptError();
  }
  const node = normalizeNodePayload(d as Record<string, unknown>, 'file');
  if (!Number.isSafeInteger(node.id) || Number(node.id) <= 0) throw new UploadReceiptError();
  return node;
}

// 创建节点（新建文件或文件夹）
export async function createNode(payload: {
  name: string;
  parentId: number;
  strictParent?: boolean;
  libraryId: number;
  type: 'dir' | 'file';
  ext?: string;
  conflictPolicy?: NodeNameConflictPolicy;
}) {
  // 后端期望 type 为数字：0=文件夹，1=文件
  const windowScope = captureLibraryWindowScope(payload.libraryId);
  const body = await request('/v1/nodes', {
    method: 'POST',
    body: JSON.stringify({
      name: payload.name,
      ext: payload.ext?.trim().replace(/^\./, ''),
      parentId: payload.parentId,
      strictParent: payload.strictParent,
      libraryId: payload.libraryId,
      type: payload.type === 'dir' ? 0 : 1,
      conflictPolicy: payload.conflictPolicy,
    }),
  });
  const d = body.data;
  publishLibraryWindowChange(windowScope, { kind: 'tree' });
  return normalizeNodePayload(d as Record<string, unknown>, payload.type);
}

// 重命名节点
export async function renameNode(payload: {
  id: number;
  libraryId?: number | null;
  name: string;
  ext?: string;
}) {
  const windowScope = captureLibraryWindowScope(payload.libraryId);
  const body = await request(`/v1/nodes/${payload.id}/rename`, {
    method: 'PATCH',
    body: JSON.stringify({
      id: payload.id,
      name: payload.name,
      ext: payload.ext ?? '',
    }),
  });
  publishLibraryWindowChange(windowScope, { kind: 'metadata', nodeId: payload.id });
  return body.data;
}

// 更新节点内置配置（内置类型/归档模式）
export async function updateNodeConfig(payload: {
  id: number;
  libraryId?: number;
  expectedUpdatedAt?: string;
  builtInType?: string;
  archiveMode?: number;
  viewMeta?: string | null;
}) {
  const windowScope = captureLibraryWindowScope(payload.libraryId);
  const body = await request(`/v1/nodes/${payload.id}`, {
    method: 'PUT',
    body: JSON.stringify({
      id: payload.id,
      libraryId: payload.libraryId,
      expectedUpdatedAt: payload.expectedUpdatedAt,
      builtInType: payload.builtInType,
      archiveMode: payload.archiveMode,
      viewMeta: payload.viewMeta,
    }),
  });
  if (payload.builtInType !== undefined || payload.archiveMode !== undefined) {
    publishLibraryWindowChange(windowScope, { kind: 'configuration', nodeId: payload.id });
  }
  return body.data;
}

export interface MoveNodesBatchItemPayload {
  nodeId: number;
  name?: string;
}

export async function copyLibraryNode({ nodeId, ...body }: CopyRequest, onSlow?: () => void) {
  const targetLibraryId = body.targetLibraryId ?? body.libraryId;
  const windowScope = captureLibraryWindowScope(targetLibraryId);
  const result = onSlow
    ? await trackCopy({ nodeId, ...body }, onSlow)
    : verifiedCopyReceipt((await request<{ data: CopyReceipt }>(`/v1/nodes/${nodeId}/copy`, {
      method: 'POST', body: JSON.stringify(body),
    }))?.data, { nodeId, ...body });
  publishLibraryWindowChange(windowScope, { kind: 'tree' });
  return result;
}

export interface MoveNodesBatchResult {
  movedCount: number;
  affectedParentIds: number[];
  movedNodeIds: number[];
  transferredNodeIds?: number[];
}

// 移动节点（单拖/多拖统一走批量接口）
export async function moveNodesBatch(payload: {
  items: MoveNodesBatchItemPayload[];
  newParentId: number;
  beforeNodeId?: number | null;
  libraryId: number;
  targetLibraryId?: number;
}): Promise<MoveNodesBatchResult> {
  const normalizedItems = (payload.items || [])
    .map((item) => ({
      nodeId: Number(item.nodeId),
      name: String(item.name ?? ''),
    }))
    .filter(item => Number.isFinite(item.nodeId) && item.nodeId > 0);

  const windowScope = captureLibraryWindowScope(payload.libraryId);
  const crossLibrary = payload.targetLibraryId !== undefined && payload.targetLibraryId !== payload.libraryId;
  const targetScope = crossLibrary ? captureLibraryWindowScope(payload.targetLibraryId) : null;
  const body = await request('/v1/nodes/move/batch', {
    method: 'PATCH',
    body: JSON.stringify({
      newParentId: payload.newParentId,
      beforeNodeId: payload.beforeNodeId ?? null,
      libraryId: payload.libraryId,
      ...(crossLibrary && { targetLibraryId: payload.targetLibraryId }),
      items: normalizedItems,
    }),
  });

  const data = (body?.data ?? {}) as Record<string, unknown>;
  const affectedRaw = Array.isArray(data.affectedParentIds) ? data.affectedParentIds : [];
  const movedRaw = Array.isArray(data.movedNodeIds) ? data.movedNodeIds : [];

  const movedNodeIds = movedRaw.map(item => toNumberOrDefault(item)).filter(id => id > 0);
  const transferred = data.transferredNodeIds;
  if (crossLibrary) {
    const transferredSet = new Set(Array.isArray(transferred) ? transferred : []);
    const selectedIds = new Set(normalizedItems.map(item => item.nodeId));
    if (!Array.isArray(transferred) || !transferred.length || transferredSet.size !== transferred.length
      || !transferred.every(id => Number.isSafeInteger(id) && id > 0)
      || !movedNodeIds.length || !movedNodeIds.every(id => transferredSet.has(id) && selectedIds.has(id))
      || !normalizedItems.every(item => transferredSet.has(item.nodeId))
      || movedNodeIds.length !== data.movedCount
      || !affectedRaw.includes(payload.newParentId)) {
      throw new Error('移动回执无法确认，请检查源目录和目标目录');
    }
    publishLibraryWindowChange(windowScope, { kind: 'transferred', nodeIds: transferred });
    publishLibraryWindowChange(targetScope, { kind: 'tree' });
  } else {
    publishLibraryWindowChange(windowScope, { kind: 'tree' });
  }
  const renamedIds = new Set(normalizedItems.filter(item => item.name).map(item => item.nodeId));
  for (const nodeId of movedNodeIds) {
    if (!crossLibrary && renamedIds.has(nodeId)) publishLibraryWindowChange(windowScope, { kind: 'metadata', nodeId });
  }
  return {
    movedCount: toNumberOrDefault(data.movedCount),
    affectedParentIds: affectedRaw
      .map(item => toNumberOrDefault(item))
      .filter(item => item > 0),
    movedNodeIds,
    ...(crossLibrary && { transferredNodeIds: transferred as number[] }),
  };
}

export interface DirectorySortRule {
  by: 'name' | 'createdAt' | 'updatedAt';
  direction: 'asc' | 'desc';
}

export async function sortDirectoryChildren({ libraryId, parentId, by, direction, nodeIds }: DirectorySortRule & {
  libraryId: number;
  parentId: number;
  /** Omit for the entire folder. A range must follow sibling order, not click order. */
  nodeIds?: readonly number[];
}) {
  const validId = (id: number) => Number.isSafeInteger(id) && id > 0;
  if (!validId(libraryId) || !validId(parentId) || (nodeIds !== undefined && (
    !Array.isArray(nodeIds) || nodeIds.length < 2 || new Set(nodeIds).size !== nodeIds.length || !nodeIds.every(validId)
  ))) throw new Error('Invalid directory sort target');
  const windowScope = captureLibraryWindowScope(libraryId);
  const { data } = await request(`/v1/nodes/${parentId}/children/sort`, {
    method: 'PATCH',
    body: JSON.stringify({ libraryId, by, direction, nodeIds }),
  });
  if (data?.parentId !== parentId || data.libraryId !== libraryId ||
    !Number.isSafeInteger(data.sortedCount) || data.sortedCount < 0 || (nodeIds && data.sortedCount !== nodeIds.length) ||
    !Number.isSafeInteger(data.changedCount) || data.changedCount < 0 || data.changedCount > data.sortedCount) {
    throw new Error('Invalid directory sort receipt');
  }
  if (data.changedCount > 0) publishLibraryWindowChange(windowScope, { kind: 'sorted', parentId });
  return { sortedCount: Number(data.sortedCount), changedCount: Number(data.changedCount) };
}

export interface BatchSetArchiveChildrenBuiltInTypeResult {
  nodeId: number;
  libraryId: number;
  builtInType: string;
  totalChildren: number;
  dirChildren: number;
  updatedCount: number;
}

export async function batchSetArchiveChildrenBuiltInType(
  nodeId: number,
  libraryId?: number,
): Promise<BatchSetArchiveChildrenBuiltInTypeResult> {
  const windowScope = captureLibraryWindowScope(libraryId);
  const body = await request(`/v1/nodes/${nodeId}/archive/built-in-type/batch-set`, {
    method: 'PATCH',
  });

  const payload = (body?.data ?? {}) as Record<string, unknown>;
  if (Number(payload.updatedCount) > 0) publishLibraryWindowChange(windowScope, { kind: 'children-configured', parentId: nodeId });
  return {
    nodeId: toNumberOrDefault(payload.nodeId),
    libraryId: toNumberOrDefault(payload.libraryId),
    builtInType: String(payload.builtInType ?? ''),
    totalChildren: toNumberOrDefault(payload.totalChildren),
    dirChildren: toNumberOrDefault(payload.dirChildren),
    updatedCount: toNumberOrDefault(payload.updatedCount),
  };
}

export interface ArchiveCardDTO {
  id: number;
  name: string;
  sortOrder?: number;
  cardKind?: string;
  viewMeta?: string;
  coverNodeId?: number;
  coverNode?: { id: number; type: 'file'; name: string; ext?: string; mimeType?: string; fileSize?: number; updatedAt?: string };
  mediaNodeId?: number;
  mediaFileName?: string;
  subtitleCount?: number;
  trackCount?: number;
  pageCount?: number;
  chapterCount?: number;
  chapterIndex?: number;
  episodeCount?: number;
  previewItems?: { mediaNodeId: number; coverNodeId?: number }[];
  previewCoverNodeIds?: number[];
  imageCount?: number;
  videoCount?: number;
  albumCount?: number;
  durationSeconds?: number;
  resumePositionSeconds?: number;
  playbackProgressUpdatedAt?: string;
}

export interface ArchiveCardsPageResult {
  items: ArchiveCardDTO[];
  total: number;
  offset: number;
  limit: number;
  hasMore: boolean;
}

// An explicitly empty album differs from an unknown count. Invalid data
// must not turn into a zero through Number('') or Number(false).
function archiveCount(value: unknown) {
  if (typeof value !== 'number' && !(typeof value === 'string' && /^\d+$/.test(value))) return;
  const count = Number(value);
  return Number.isSafeInteger(count) && count >= 0 ? count : undefined;
}

function archiveCover(value: unknown, coverId: unknown): ArchiveCardDTO['coverNode'] {
  if (!value || typeof value !== 'object') return;
  const item = value as Record<string, unknown>;
  const id = archiveCount(item.id);
  if (!id || id !== archiveCount(coverId) || item.type !== 'file' || typeof item.name !== 'string') return;
  return {
    id, type: 'file', name: item.name, ext: toOptionalString(item.ext),
    mimeType: toOptionalString(item.mimeType ?? item.mime_type),
    fileSize: archiveCount(item.fileSize ?? item.file_size),
    updatedAt: toOptionalString(item.updatedAt ?? item.updated_at),
  };
}

function archivePreviews(value: unknown): ArchiveCardDTO['previewItems'] {
  if (!Array.isArray(value)) return;
  return value.slice(0, 9).flatMap(item => {
    const mediaNodeId = archiveCount(item?.mediaNodeId ?? item?.media_node_id);
    if (!mediaNodeId) return [];
    return [{ mediaNodeId, coverNodeId: archiveCount(item.coverNodeId ?? item.cover_node_id) || undefined }];
  });
}

function comicPreviews(value: unknown) {
  if (!Array.isArray(value)) return;
  return value.slice(0, 3).map(archiveCount).filter((id): id is number => !!id);
}

export async function fetchArchiveCardsPage(payload: {
  nodeId: number;
  libraryId: number;
  builtInType: ArchiveBuiltInType;
  offset?: number;
  limit?: number;
}): Promise<ArchiveCardsPageResult> {
  const query = new URLSearchParams({
    libraryId: String(payload.libraryId),
    builtInType: payload.builtInType,
    offset: String(Math.max(Math.floor(payload.offset ?? 0), 0)),
    limit: String(Math.max(Math.floor(payload.limit ?? 24), 1)),
  });
  const body = await request(`/v1/nodes/${payload.nodeId}/archive/cards?${query}`, {
    method: 'GET',
  });

  const data = (body?.data ?? {}) as Record<string, unknown>;
  const rawItems = Array.isArray(data.items) ? data.items : [];
  const items: ArchiveCardDTO[] = rawItems
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
    .map(item => ({
      id: toNumberOrDefault(item.id),
      name: String(item.name ?? ''),
      sortOrder: toOptionalNumber(item.sortOrder ?? item.sort_order),
      cardKind: toOptionalString(item.cardKind ?? item.card_kind),
      viewMeta: toOptionalString(item.viewMeta ?? item.view_meta),
      coverNodeId: toOptionalNumber(item.coverNodeId ?? item.cover_node_id),
      coverNode: archiveCover(item.coverNode ?? item.cover_node, item.coverNodeId ?? item.cover_node_id),
      mediaNodeId: toOptionalNumber(item.mediaNodeId ?? item.media_node_id),
      mediaFileName: toOptionalString(item.mediaFileName ?? item.media_file_name),
      subtitleCount: toOptionalNumber(item.subtitleCount ?? item.subtitle_count),
      trackCount: archiveCount(item.trackCount ?? item.track_count),
      pageCount: archiveCount(item.pageCount ?? item.page_count),
      chapterCount: archiveCount(item.chapterCount ?? item.chapter_count),
      chapterIndex: archiveCount(item.chapterIndex ?? item.chapter_index) || undefined,
      episodeCount: archiveCount(item.episodeCount ?? item.episode_count),
      previewItems: archivePreviews(item.previewItems ?? item.preview_items),
      previewCoverNodeIds: comicPreviews(item.previewCoverNodeIds ?? item.preview_cover_node_ids),
      imageCount: archiveCount(item.imageCount ?? item.image_count),
      videoCount: archiveCount(item.videoCount ?? item.video_count),
      albumCount: archiveCount(item.albumCount ?? item.album_count),
      durationSeconds: toOptionalNumber(item.durationSeconds ?? item.duration_seconds),
      resumePositionSeconds: toOptionalNumber(item.resumePositionSeconds ?? item.resume_position_seconds),
      playbackProgressUpdatedAt: toOptionalString(item.playbackProgressUpdatedAt ?? item.playback_progress_updated_at),
    }))
    .filter(item => item.id > 0);

  return {
    items,
    total: toNumberOrDefault(data.total),
    offset: toNumberOrDefault(data.offset),
    limit: toNumberOrDefault(data.limit, payload.limit ?? 24),
    hasMore: Boolean(data.hasMore ?? data.has_more),
  };
}

export async function batchGetFileLinks(payload: {
  libraryId: number;
  nodeIds: number[];
  expiry?: number;
}): Promise<Map<number, string>> {
  const normalizedNodeIds = payload.nodeIds
    .map(item => Math.floor(Number(item)))
    .filter(item => Number.isFinite(item) && item > 0);
  if (normalizedNodeIds.length === 0) {
    return new Map<number, string>();
  }

  const body = await request('/v1/directory/links/batch', {
    method: 'POST',
    sensitiveResponse: true,
    body: JSON.stringify({
      libraryId: payload.libraryId,
      nodeIds: normalizedNodeIds,
      expiry: payload.expiry ?? 120,
    }),
  });

  const data = body?.data;
  const rows = Array.isArray(data) ? data : [];
  const map = new Map<number, string>();
  rows.forEach((item) => {
    if (!item || typeof item !== 'object') return;
    const normalized = item as Record<string, unknown>;
    const nodeId = toNumberOrDefault(normalized.nodeId ?? normalized.node_id);
    const url = String(normalized.url ?? '');
    if (nodeId > 0 && url) {
      map.set(nodeId, url);
    }
  });
  return map;
}

// 删除节点及其后代
export async function deleteNodeAndChildren(ancestorId: number, libraryId: number) {
  const body = await request(`/v1/nodes/${ancestorId}/library/${libraryId}`, {
    method: 'DELETE',
  });
  return body.data;
}

export interface RecycleBinItem {
  id: number;
  name: string;
  ext?: string;
  mimeType?: string;
  fileSize?: number;
  storageKey?: string;
  storageProvider?: string;
  storageProviderType?: string;
  storageProviderLabel?: string;
  storageEndpoint?: string;
  storageBucket?: string;
  storageLocations?: RecycleStorageLocation[];
  type: 'dir' | 'file';
  parentId: number;
  libraryId: number;
  deletedAt: string;
  deletedDescendantCount?: number;
}

export interface RecycleStorageLocation {
  storageProvider?: string;
  storageProviderType?: string;
  storageProviderLabel?: string;
  storageEndpoint?: string;
  storageBucket?: string;
  fileCount?: number;
}

export async function fetchRecycleBinItems(libraryId: number): Promise<RecycleBinItem[]> {
  const body = await request(`/v1/nodes/recycle/library/${libraryId}`, {
    method: 'GET',
  });
  const data = body?.data;
  if (!Array.isArray(data)) return [];
  return data
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
    .map((item) => normalizeRecycleBinItemPayload(item));
}

export async function restoreNodeAndChildren(ancestorId: number, libraryId: number): Promise<boolean> {
  const windowScope = captureLibraryWindowScope(libraryId);
  const body = await request(`/v1/nodes/${ancestorId}/library/${libraryId}/restore`, {
    method: 'PATCH',
  });
  if (body?.data) publishLibraryWindowChange(windowScope, { kind: 'tree' });
  return Boolean(body?.data);
}

export async function hardDeleteNodeAndChildren(ancestorId: number, libraryId: number): Promise<boolean> {
  const body = await request(`/v1/nodes/${ancestorId}/library/${libraryId}/hard`, {
    method: 'DELETE',
  });
  return Boolean(body?.data);
}

export async function clearRecycleBin(libraryId: number): Promise<number> {
  const body = await request(`/v1/nodes/recycle/library/${libraryId}/clear`, {
    method: 'DELETE',
  });
  const count = Number(body?.data?.clearedCount ?? body?.data ?? 0);
  return Number.isFinite(count) ? count : 0;
}

// 获取文件的临时访问链接
export async function getFileLink(nodeId: number, libraryId: number, expiry: number = 60): Promise<string> {
  const query = new URLSearchParams({
    node_id: String(nodeId),
    library_id: String(libraryId),
    expiry: String(expiry),
  });
  
  const body = await request(`/v1/directory/link?${query}`, {
    method: 'GET',
    sensitiveResponse: true,
  });
  return body.data || body;
}

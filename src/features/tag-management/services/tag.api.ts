import { captureLibraryWindowScope, publishLibraryWindowChange } from '@/service/library-window-changes';
import { ipcRequest as request } from '@/service/request/ipcRequest';
import type { FileLabelPresetKey } from '@/shared/file-label-presets';

export type { FileLabelPresetKey } from '@/shared/file-label-presets';

export interface TagItem {
  id: number;
  libraryId?: number | null;
  deleted?: boolean;
  legacy?: boolean;
  name: string;
  usage: 'file_label';
  presetKey?: FileLabelPresetKey | null;
  color: string;
  textColor?: string | null;
  sortOrder: number;
  enabled: number;
  description?: string | null;
  createdAt?: string | null;
  updatedAt?: string | null;
}

export interface LibraryTagQuery {
  libraryId: number;
  keyword?: string;
  usage: 'file_label';
  presetsOnly?: boolean;
  limit?: number;
  cursor?: string;
  ids?: number[];
  nodeId?: number;
  enabled?: boolean | number;
}

export interface LibraryTagPage {
  entries: TagItem[];
  hasMore: boolean;
  nextCursor?: string;
}

export interface LibraryTagPayload {
  name: string;
  usage: 'file_label';
  presetKey?: FileLabelPresetKey;
  color: string;
  textColor?: string | null;
  description?: string | null;
  sortOrder?: number;
  enabled?: number;
}

export interface NodeTagState {
  nodeId: number;
  libraryId: number;
  parentId: number;
  tagIds: number[];
  affectedParentIds: number[];
  dryRun: boolean;
}

export interface FileLabelBadge {
  id: number;
  name: string;
  color: string;
  presetKey?: FileLabelPresetKey | null;
  enabled?: number;
}

export interface NodeFileLabelBadgesEntry {
  nodeId: number;
  tags: FileLabelBadge[];
}

function assertPositiveId(value: number, label: string): void {
  if (!Number.isSafeInteger(value) || value <= 0) throw new Error(`${label}无效`);
}

function requireFileLabels(input: { usage?: string }, required = true) {
  if ((required || input.usage !== undefined) && input.usage !== 'file_label') throw new Error('不支持的标签用途');
  if (['type', 'scope', 'dimension', 'resourceKind', 'targetKinds', 'targetKey', 'ownerUserId'].some(key => key in input)) {
    throw new Error('不支持的标签筛选或属性');
  }
}

const queryFields = new Set<string>([
  'libraryId', 'keyword', 'usage', 'presetsOnly', 'limit', 'cursor', 'ids', 'nodeId', 'enabled',
] satisfies Array<keyof LibraryTagQuery>);

/** Each call reads one server page. Consumers must never exhaust the catalog automatically. */
export async function queryLibraryTags(input: LibraryTagQuery): Promise<LibraryTagPage> {
  assertPositiveId(input.libraryId, '资料库');
  requireFileLabels(input);
  if (Object.keys(input).some(key => !queryFields.has(key))) throw new Error('不支持的标签筛选');
  const limit = input.limit ?? 50;
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 100) throw new Error('标签分页大小应为 1～100');
  const query = new URLSearchParams({ libraryId: String(input.libraryId), limit: String(limit) });
  if (input.keyword?.trim()) query.set('keyword', input.keyword.trim());
  query.set('usage', input.usage);
  if (input.presetsOnly) query.set('presetsOnly', '1');
  if (input.cursor) query.set('cursor', input.cursor);
  if (input.enabled !== undefined) query.set('enabled', input.enabled ? '1' : '0');
  if (input.nodeId !== undefined) {
    assertPositiveId(input.nodeId, '节点');
    query.set('nodeId', String(input.nodeId));
  }
  if (input.ids !== undefined) {
    if (input.ids.length === 0) return { entries: [], hasMore: false };
    if (input.ids.length > 100) throw new Error('每次最多读取 100 个指定标签');
    input.ids.forEach(id => assertPositiveId(id, '标签 ID'));
    query.set('ids', [...new Set(input.ids)].join(','));
  }
  const body = await request(`/v1/tags?${query}`, { method: 'GET' });
  const page = body?.data as LibraryTagPage | undefined;
  if (!page || !Array.isArray(page.entries) || typeof page.hasMore !== 'boolean'
    || page.entries.length > limit || (page.hasMore && (!page.nextCursor || page.nextCursor === input.cursor))) {
    throw new Error('后端未返回有效标签分页');
  }
  if (page.entries.some(tag => !tag || tag.libraryId !== input.libraryId)) {
    throw new Error('标签不属于当前资料库');
  }
  if (page.entries.some(tag => tag.usage !== 'file_label' || tag.legacy)) {
    throw new Error('后端返回了其他用途的标签');
  }
  if (new Set(page.entries.map(tag => tag.id)).size !== page.entries.length
    || page.entries.some(tag => !Number.isSafeInteger(tag.id) || tag.id <= 0 || (input.ids && !input.ids.includes(tag.id)))) {
    throw new Error('后端返回了无效文件标签 ID');
  }
  return page;
}

function libraryPayload(libraryId: number, payload: Partial<LibraryTagPayload>) {
  assertPositiveId(libraryId, '资料库');
  requireFileLabels(payload, false);
  return {
    libraryId,
    name: payload.name?.trim(),
    usage: 'file_label',
    presetKey: payload.presetKey,
    color: payload.color,
    textColor: payload.textColor === null ? '' : payload.textColor,
    description: payload.description === null ? '' : payload.description,
    sortOrder: payload.sortOrder,
    enabled: payload.enabled,
  };
}

function validateFileLabel(tag: TagItem | undefined, libraryId: number, id?: number): TagItem {
  if (!tag || tag.libraryId !== libraryId || tag.usage !== 'file_label' || tag.legacy
    || !Number.isSafeInteger(tag.id) || tag.id <= 0 || (id !== undefined && tag.id !== id)) {
    throw new Error('后端未返回有效文件标签');
  }
  return tag;
}

export async function createLibraryTag(libraryId: number, payload: LibraryTagPayload): Promise<TagItem> {
  const windowScope = captureLibraryWindowScope(libraryId);
  requireFileLabels(payload);
  const body = await request('/v1/tags', { method: 'POST', body: JSON.stringify(libraryPayload(libraryId, payload)) });
  const created = validateFileLabel(body?.data, libraryId);
  publishLibraryWindowChange(windowScope, { kind: 'labels' });
  return created;
}

export async function updateLibraryTag(libraryId: number, id: number, payload: Partial<LibraryTagPayload>): Promise<TagItem> {
  const windowScope = captureLibraryWindowScope(libraryId);
  assertPositiveId(id, '标签 ID');
  const body = await request(`/v1/tags/${id}`, { method: 'PUT', body: JSON.stringify(libraryPayload(libraryId, payload)) });
  const updated = validateFileLabel(body?.data, libraryId, id);
  publishLibraryWindowChange(windowScope, { kind: 'labels' });
  return updated;
}

export async function deleteLibraryTag(libraryId: number, id: number): Promise<void> {
  const windowScope = captureLibraryWindowScope(libraryId);
  assertPositiveId(libraryId, '资料库');
  assertPositiveId(id, '标签 ID');
  await request(`/v1/tags/${id}?libraryId=${libraryId}&usage=file_label`, { method: 'DELETE' });
  publishLibraryWindowChange(windowScope, { kind: 'labels' });
}

function validateNodeTagState(state: NodeTagState | undefined, nodeId: number, libraryId: number): NodeTagState {
  if (!state || state.nodeId !== nodeId || state.libraryId !== libraryId || !Array.isArray(state.tagIds)
    || !state.tagIds.every(id => Number.isSafeInteger(id) && id > 0)
    || !Number.isSafeInteger(state.parentId) || state.parentId < 0
    || !Array.isArray(state.affectedParentIds) || !state.affectedParentIds.every(id => Number.isSafeInteger(id) && id > 0)
    || typeof state.dryRun !== 'boolean') {
    throw new Error('后端未返回有效节点标签回执');
  }
  return state;
}

export async function readNodeTags(nodeId: number, libraryId: number, usage: 'file_label'): Promise<NodeTagState> {
  assertPositiveId(libraryId, '资料库');
  assertPositiveId(nodeId, '节点');
  const query = new URLSearchParams({ libraryId: String(libraryId) });
  requireFileLabels({ usage });
  query.set('usage', usage);
  const body = await request(`/v1/nodes/${nodeId}/tags?${query}`, { method: 'GET' });
  const state = validateNodeTagState(body?.data, nodeId, libraryId);
  if (state.dryRun) throw new Error('后端未返回真实节点标签状态');
  return state;
}

/** 只读取调用方指定节点的文件标签，每批由后端限制为 100 个节点。 */
export async function readNodeFileLabelBadges(libraryId: number, nodeIds: readonly number[]): Promise<NodeFileLabelBadgesEntry[]> {
  assertPositiveId(libraryId, '资料库');
  const ids = new Set(nodeIds);
  if (ids.size === 0) return [];
  if (ids.size > 100) throw new Error('每次最多读取 100 个节点的文件标签');
  ids.forEach(id => assertPositiveId(id, '节点'));
  const query = new URLSearchParams({ libraryId: String(libraryId), nodeIds: [...ids].join(','), usage: 'file_label' });
  const body = await request('/v1/nodes/file-labels?' + query, { method: 'GET' });
  const entries = body?.data?.entries as NodeFileLabelBadgesEntry[] | undefined;
  const seen = new Set<number>();
  if (!Array.isArray(entries) || entries.some(entry => {
    if (!entry || !ids.has(entry.nodeId) || seen.has(entry.nodeId) || !Array.isArray(entry.tags)) return true;
    seen.add(entry.nodeId);
    return entry.tags.some(tag => !tag || !Number.isSafeInteger(tag.id) || tag.id <= 0
      || typeof tag.name !== 'string' || typeof tag.color !== 'string');
  })) {
    throw new Error('后端未返回有效的文件标签');
  }
  return entries;
}

export async function updateNodeTags(nodeId: number, input: {
  libraryId: number; addTagIds: number[]; removeTagIds: number[]; dryRun?: boolean; usage?: 'file_label';
}): Promise<NodeTagState> {
  const windowScope = captureLibraryWindowScope(input.libraryId);
  assertPositiveId(input.libraryId, '资料库');
  assertPositiveId(nodeId, '节点');
  const { dryRun, libraryId, addTagIds, removeTagIds } = input;
  requireFileLabels(input, false);
  const delta = { libraryId, addTagIds, removeTagIds, usage: 'file_label' };
  const body = await request(`/v1/nodes/${nodeId}/tags${dryRun ? '?dryRun=true' : ''}`, {
    method: 'PATCH', body: JSON.stringify(delta),
  });
  const payload = dryRun && body?.data?.dryRun === true ? body.data.result : body?.data;
  const state = validateNodeTagState(payload, nodeId, input.libraryId);
  if (state.dryRun !== Boolean(input.dryRun)) throw new Error('后端节点标签回执的预演状态不符');
  if (!state.dryRun) publishLibraryWindowChange(windowScope, { kind: 'labels' });
  return state;
}

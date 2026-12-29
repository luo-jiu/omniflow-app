import { readEditableNodeViewMeta } from '@/features/file-explorer/services/node-view-meta';
import { fetchNodeDetailById, renameNode, updateNodeConfig } from '@/features/file-explorer/services/file.api';
import { captureLibraryWindowScope, publishLibraryWindowChange } from '@/service/library-window-changes';
import { IpcRequestError } from '@/service/request/ipcRequest';
import type { AsmrViewMetaPayload } from './asmr-viewer-session';

export interface AsmrMetadataDraft {
  name: string;
  sn: string;
  coverNodeId: number | null;
}

export interface AsmrMetadataSaveResult {
  status: 'saved' | 'failed' | 'partial' | 'unknown';
  baseline: AsmrMetadataDraft;
  savedFields: Array<'name' | 'serialNumber' | 'cover'>;
  affectedParentIds: number[];
  conflict?: { field: 'serialNumber'; latest: string } | { field: 'cover'; latest: number | null };
  error?: unknown;
}

// Use the same display values when opening the editor and comparing a fresh
// read. The separate lossless parser below owns the actual write payload.
export function readAsmrFields(raw?: string | null): Pick<AsmrMetadataDraft, 'sn' | 'coverNodeId'> {
  let meta: AsmrViewMetaPayload = {};
  try {
    const value = raw && JSON.parse(raw);
    if (value && typeof value === 'object' && !Array.isArray(value)) meta = value;
  } catch {
    // An unreadable projection can still be viewed. The writer rejects it.
  }
  const id = Number(meta.coverNodeId);
  return { sn: String(meta.sn || '').trim(), coverNodeId: Number.isFinite(id) && id > 0 ? id : null };
}

interface Dependencies {
  readNode?: typeof fetchNodeDetailById;
  rename?: typeof renameNode;
  updateConfig?: typeof updateNodeConfig;
  assertCurrent?: () => void;
}

/** Saves only changes made in this editor; successful stages are never replayed on retry. */
export async function saveAsmrMetadata(
  libraryId: number, nodeId: number, baseline: AsmrMetadataDraft, desired: AsmrMetadataDraft,
  deps: Dependencies = {},
): Promise<AsmrMetadataSaveResult> {
  const windowScope = captureLibraryWindowScope(libraryId);
  let current = { ...baseline };
  const savedFields: AsmrMetadataSaveResult['savedFields'] = [];
  const affectedParentIds = new Set<number>([nodeId]);
  let dispatched = false;
  try {
    // 编号和封面分步提交。每一步都读取最新版本，以便部分成功后只重试剩余字段。
    for (const field of ['sn', 'coverNodeId'] as const) {
      if (desired[field] === baseline[field]) continue;
      deps.assertCurrent?.();
      const fresh = await (deps.readNode || fetchNodeDetailById)(nodeId);
      deps.assertCurrent?.();
      if (fresh.id !== nodeId || fresh.libraryId !== libraryId || fresh.type !== 'dir' || !fresh.updatedAt) {
        throw new Error('无法确认集合当前版本，请重新打开编辑');
      }
      const meta = readEditableNodeViewMeta(fresh.viewMeta);
      const latest = readAsmrFields(fresh.viewMeta);
      if (latest[field] === desired[field]) {
        // A peer already committed this value. It is no longer an outstanding edit.
        current = { ...current, [field]: desired[field] };
        continue;
      }
      if (latest[field] !== baseline[field]) {
        return {
          status: savedFields.length ? 'partial' : 'failed',
          baseline: current, savedFields, affectedParentIds: [...affectedParentIds],
          conflict: field === 'sn' ? { field: 'serialNumber', latest: latest.sn }
            : { field: 'cover', latest: latest.coverNodeId },
        };
      }
      if (desired[field]) meta[field] = desired[field];
      else delete meta[field];
      dispatched = true;
      await (deps.updateConfig || updateNodeConfig)({ id: nodeId, libraryId, expectedUpdatedAt: fresh.updatedAt,
        viewMeta: JSON.stringify(meta) });
      dispatched = false;
      current = { ...current, [field]: desired[field] };
      savedFields.push(field === 'sn' ? 'serialNumber' : 'cover');
      if (fresh.parentId > 0) affectedParentIds.add(fresh.parentId);
    }
    if (desired.name !== baseline.name) {
      deps.assertCurrent?.();
      const fresh = await (deps.readNode || fetchNodeDetailById)(nodeId);
      deps.assertCurrent?.();
      if (fresh.id !== nodeId || fresh.libraryId !== libraryId || fresh.type !== 'dir' || fresh.name !== baseline.name) {
        throw new Error('集合名称已变化，请重新打开编辑');
      }
      dispatched = true;
      await (deps.rename || renameNode)({ id: nodeId, libraryId, name: desired.name });
      dispatched = false;
      current = { ...current, name: desired.name };
      savedFields.push('name');
      if (fresh.parentId > 0) affectedParentIds.add(fresh.parentId);
    }
    return { status: 'saved', baseline: current, savedFields, affectedParentIds: [...affectedParentIds] };
  } catch (error) {
    const rejected = error instanceof IpcRequestError && error.status >= 400 && error.status < 500
      && ![408, 429].includes(error.status);
    const unknown = dispatched && !rejected;
    const status = unknown ? 'unknown' : savedFields.length ? 'partial' : 'failed';
    return { status, baseline: current, savedFields, affectedParentIds: [...affectedParentIds], error };
  } finally {
    // 改名由 renameNode 通知。仅在编辑器里广播编号和封面，避免播放进度写入触发跨窗刷新。
    if (savedFields.length && !savedFields.includes('name')) {
      publishLibraryWindowChange(windowScope, { kind: 'metadata', nodeId });
    }
  }
}

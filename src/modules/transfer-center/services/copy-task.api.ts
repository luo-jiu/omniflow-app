import { API_CONFIG } from '@/config/api';
import { ipcRequest, IpcRequestError } from '@/service/request/ipcRequest';
import { auth } from '@/utils/auth';
import type { NodeDetailDTO } from '@/features/file-explorer/services/file.api';
import { libraryTransferPath } from '../navigation';
import { getTranslator } from '@/shared/i18n';
import { getCurrentAppLanguage } from '@/features/user/preferences/app-language';

export interface CopyRequest {
  nodeId: number;
  libraryId: number;
  targetLibraryId?: number;
  parentId: number;
  name?: string;
  recursive?: boolean;
  conflictPolicy?: 'error' | 'auto_rename';
}

export interface CopyReceipt {
  node: NodeDetailDTO;
  copiedCount: number;
}

export interface CopyTask {
  operationId: string;
  sourceLibraryId: number;
  targetLibraryId: number;
  sourceNodeId: number;
  parentId: number;
  displayName: string;
  state: 'running' | 'completed' | 'failed' | 'interrupted';
  totalFiles: number;
  completedFiles: number;
  totalBytes: number;
  transferredBytes: number;
  errorMessage?: string;
  result?: CopyReceipt;
}

export async function listVisibleCopyTasks() {
  const { data } = await ipcRequest<{ data: CopyTask[] }>('/v1/copy-tasks?visibleOnly=true', { sensitiveResponse: true });
  return data;
}

export function copyTaskLink(operationId: string, libraryId: number, targetLibraryId: number) {
  return '#' + libraryTransferPath(libraryId, { section: 'copy', operationId, targetLibraryId });
}

export class CopyCheckNeededError extends Error {
  constructor(readonly href: string, message: string) { super(message); }
}

export async function readCopyTask(operationId: string, source: number, target: number) {
  const url = `/v1/copy-tasks/${encodeURIComponent(operationId)}`;
  const query = source > 0 && target > 0 ? '?' + new URLSearchParams({ libraryId: String(source), targetLibraryId: String(target) }) : '';
  const { data } = await ipcRequest<{ data: CopyTask }>(url + query, { sensitiveResponse: true });
  if (data?.operationId !== operationId) throw new Error('复制回执与请求不匹配');
  return data;
}

const pause = (ms: number) => new Promise(resolve => window.setTimeout(resolve, ms));

// 仅持久化意图摘要和操作 ID。跨窗口短锁避免同时生成两个 ID。
async function copyIntent(request: CopyRequest, backend: string, user: unknown) {
  if (!user) throw new Error('请重新登录以复制文件');
  const bytes = new TextEncoder().encode(JSON.stringify([backend, user, request.libraryId, request.nodeId,
    request.targetLibraryId ?? request.libraryId, request.parentId, request.recursive ?? false,
    request.name ?? '', request.conflictPolicy ?? 'error']));
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  const key = 'omniflow.copy.intent.v1.' + Array.from(digest, n => n.toString(16).padStart(2, '0')).join('');
  const operationId = await navigator.locks.request(key, () => {
    const pending = localStorage.getItem(key);
    if (pending) return pending;
    const id = crypto.randomUUID();
    localStorage.setItem(key, id);
    return id;
  });
  const settle = () => navigator.locks.request(key, () => {
    if (localStorage.getItem(key) === operationId) localStorage.removeItem(key);
  });
  return { operationId, settle };
}

export function verifiedCopyReceipt(result: CopyReceipt | undefined, request: CopyRequest) {
  const node = result?.node;
  if (!node || !Number.isSafeInteger(node.id) || node.id <= 0 || node.id === request.nodeId
    || node.libraryId !== (request.targetLibraryId ?? request.libraryId) || node.parentId !== request.parentId
    || (node.type !== 'dir' && node.type !== 'file') || typeof node.name !== 'string' || !node.name
    || !Number.isSafeInteger(result.copiedCount) || result.copiedCount < 1 || result.copiedCount > 1000) {
    throw new Error('复制回执无法确认，请检查目标目录');
  }
  return result;
}

// 查询中断时只核对原操作；重发登记也使用同一操作 ID。
export async function trackCopy({ nodeId, ...body }: CopyRequest, onSlow: () => void) {
  const backend = API_CONFIG.BASE_URL;
  const user = auth.getUserInfo()?.id;
  const { operationId, settle } = await copyIntent({ nodeId, ...body }, backend, user);
  function assertScope() {
    if (backend !== API_CONFIG.BASE_URL || user !== auth.getUserInfo()?.id) {
      throw new Error(getTranslator(getCurrentAppLanguage())('transfer.copyOriginalAccount'));
    }
  }
  assertScope();
  const started = Date.now();
  const submit = () => ipcRequest<{ data: CopyTask }>(`/v1/nodes/${nodeId}/copy`, {
    method: 'POST', body: JSON.stringify({ ...body, operationId }), sensitiveResponse: true,
  });
  const target = body.targetLibraryId ?? body.libraryId;
  const href = copyTaskLink(operationId, body.libraryId, target);
  const lookup = () => readCopyTask(operationId, body.libraryId, target);
  function unconfirmed(reason?: string) {
    return new CopyCheckNeededError(href, reason || getTranslator(getCurrentAppLanguage())('transfer.copyUnconfirmed', { operationId }));
  }
  let response: { data: CopyTask };
  try {
    response = await submit();
  } catch (error) {
    if (error instanceof IpcRequestError && error.status >= 400 && error.status < 500) throw error;
    assertScope();
    try { response = await submit(); } catch { throw unconfirmed(); }
  }
  let announced = false;
  for (;;) {
    assertScope();
    const task = response?.data;
    if (task?.operationId !== operationId || task.sourceLibraryId !== body.libraryId || task.sourceNodeId !== nodeId
      || task.targetLibraryId !== (body.targetLibraryId ?? body.libraryId) || task.parentId !== body.parentId) {
      throw unconfirmed();
    }
    if (task.state === 'completed') {
      let result: CopyReceipt;
      try { result = verifiedCopyReceipt(task.result, { nodeId, ...body }); }
      catch { throw unconfirmed(); }
      await settle();
      return result;
    }
    if (task.state !== 'running') {
      if (task.state === 'failed') {
        await settle();
        throw new Error(task.errorMessage || '复制失败');
      }
      throw unconfirmed(task.errorMessage);
    }
    if (Date.now() - started > 155_000) throw unconfirmed();
    if (!announced && Date.now() - started >= 1000) { announced = true; onSlow(); }
    await pause(announced ? 900 : 200);
    assertScope();
    try { response = { data: await lookup() }; } catch (error) {
      if (error instanceof IpcRequestError && error.status >= 400 && error.status < 500) throw error;
      throw unconfirmed();
    }
  }
}

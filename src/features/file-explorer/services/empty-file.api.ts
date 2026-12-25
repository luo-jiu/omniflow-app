import { API_CONFIG } from '@/config/api';
import { clearAuthSessionAndDisposeWorkspaces } from '@/service/auth-session-release';
import { captureLibraryWindowScope, publishLibraryWindowChange } from '@/service/library-window-changes';
import { ApiResponseError, readApiErrorDetails } from '@/service/request/api-error';
import { LIBRARY_ACCESS_RECHECK_EVENT } from '@/shared/library-access-lock';
import { auth } from '@/utils/auth';
import type { NodeDetailDTO } from './file.api';

export interface EmptyFileRequest {
  clientOperationId: string;
  libraryId: number;
  parentId: number;
  name: string;
  ext: string;
  storageProvider: string;
}

export function newEmptyFileOperationId() {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return `ef1-${Date.now()}-${Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('')}`;
}

export class EmptyFileResultUnknownError extends Error {
  constructor(readonly requestId?: string) { super('新建文件结果未确认'); }
}

export class EmptyFileChangedError extends Error {
  constructor(readonly requestId?: string) { super('文件已创建，当前节点需重新核对'); }
}

function unconfirmed(error: unknown) {
  if (error instanceof EmptyFileResultUnknownError || error instanceof EmptyFileChangedError) return error;
  return new EmptyFileResultUnknownError(error instanceof ApiResponseError ? error.apiDetails?.requestId : undefined);
}

const endpoint = '/v1/nodes/empty-file';
type IsCurrent = () => boolean;

// 与上传完成请求一样限制等待时间。只接受专用端点的明确成功，旧服务不能降级到普通创建。
async function request(path: string, isCurrent: IsCurrent, payload?: EmptyFileRequest) {
  if (!isCurrent()) throw new EmptyFileResultUnknownError();
  const token = auth.getToken();
  const username = auth.getUsername();
  const { status, body, headers } = await window.electronAPI.fetch(API_CONFIG.BASE_URL + path, {
    method: payload ? 'POST' : 'GET',
    redirect: 'error',
    headers: {
      'Content-Type': 'application/json',
      ...(!payload && { 'Cache-Control': 'no-cache, no-store' }),
      ...(token && { Authorization: `Bearer ${token}` }),
      ...(username && { username }),
    },
    timeoutMs: 60_000,
    body: payload && JSON.stringify(payload),
  });
  if (!isCurrent()) throw new EmptyFileResultUnknownError();
  const details = readApiErrorDetails(body);
  if (status === 401 || details.code === 'A00200') {
    await clearAuthSessionAndDisposeWorkspaces({
      reason: 'empty file auth expired', redirectToLogin: true, expectedSession: { token, username },
    });
    throw new ApiResponseError('登录状态已失效', 401, details.code, details);
  }
  if (status === 423 && details.code === 'LIBRARY_LOCKED') {
    window.dispatchEvent(new Event(LIBRARY_ACCESS_RECHECK_EVENT));
  }
  if (status !== 200 || body?.code !== '0' || (body.success !== undefined && body.success !== true)
    || headers?.['x-omniflow-dry-run'] || body.data?.dryRun) {
    throw new ApiResponseError('新建文件请求失败', status, details.code, details);
  }
  return { data: body.data as Record<string, unknown> | undefined, requestId: details.requestId };
}

function matchesFile(node: unknown, input: EmptyFileRequest): node is NodeDetailDTO {
  const file = node as Partial<NodeDetailDTO> | undefined;
  return file?.type === 'file' && typeof file.id === 'number' && Number.isSafeInteger(file.id)
    && file.id > 0 && file.id !== input.parentId
    && file.libraryId === input.libraryId && file.parentId === input.parentId && file.name === input.name
    && (file.ext === undefined ? '' : file.ext) === input.ext && file.mimeType === 'text/plain; charset=utf-8'
    && (file.fileSize === undefined || file.fileSize === 0) && file.storageProvider === input.storageProvider
    && typeof file.storageKey === 'string' && !!file.storageKey.trim()
    && typeof file.storageBucket === 'string' && !!file.storageBucket.trim()
    && (file.storageBucketInferred === undefined || file.storageBucketInferred === false);
}

async function resolveReceipt(input: EmptyFileRequest, isCurrent: IsCurrent, lookup: boolean) {
  const scope = captureLibraryWindowScope(input.libraryId);
  const { data, requestId } = await request(lookup ? endpoint + '/status' : endpoint, isCurrent, input);
  if (!data || data.clientOperationId !== input.clientOperationId || data.libraryId !== input.libraryId
    || data.parentId !== input.parentId || data.name !== input.name || data.ext !== input.ext
    || data.storageProvider !== input.storageProvider || typeof data.replayed !== 'boolean') {
    throw new EmptyFileResultUnknownError(requestId);
  }
  if (lookup && data.state === 'uncommitted' && !data.replayed && data.node === undefined) return null;
  const node = data.node;
  if (data.state !== 'committed' || (lookup && !data.replayed) || !matchesFile(node, input)) {
    throw new EmptyFileResultUnknownError(requestId);
  }

  // 回执记录的是创建时快照。重放时不能将已移动、删除或被他窗改写的节点追加到旧目录。
  let current = node;
  if (data.replayed) {
    const detail = await request(`/v1/nodes/${node.id}`, isCurrent).catch(() => null);
    const live = detail?.data;
    if (!matchesFile(live, input) || live.id !== node.id || live.fileSize !== 0
      || live.storageKey !== node.storageKey || live.storageBucket !== node.storageBucket) {
      throw new EmptyFileChangedError(detail?.requestId ?? requestId);
    }
    current = live;
  }
  if (!isCurrent()) throw new EmptyFileResultUnknownError(requestId);
  publishLibraryWindowChange(scope, { kind: 'tree' });
  publishLibraryWindowChange(scope, { kind: 'content', nodeId: current.id });
  return { ...current, fileSize: 0 };
}

export async function lookupEmptyFile(input: EmptyFileRequest, isCurrent: IsCurrent): Promise<NodeDetailDTO | null> {
  try {
    return await resolveReceipt({ ...input }, isCurrent, true);
  } catch (error) {
    throw unconfirmed(error);
  }
}

export async function createEmptyFile(input: EmptyFileRequest, isCurrent: IsCurrent): Promise<NodeDetailDTO> {
  const submitted = { ...input };
  try {
    const node = await resolveReceipt(submitted, isCurrent, false);
    if (!node) throw new EmptyFileResultUnknownError();
    return node;
  } catch (error) {
    if (!isCurrent() || error instanceof EmptyFileChangedError) throw error;
    // 过期不能排除历史提交。矛盾的 HTTP 与成功码也需要核对，鉴权拒绝除外。
    if (error instanceof ApiResponseError && error.status >= 400 && error.status < 500
      && ![408, 410, 429].includes(error.status)
      && (error.apiCode !== '0' || error.status === 401 || error.status === 423)) throw error;
    // 查询可能先于在途提交到达。未查到时保留原操作号，只有用户主动重试才允许再次提交。
    const found = await lookupEmptyFile(submitted, isCurrent);
    if (found) return found;
    throw unconfirmed(error);
  }
}

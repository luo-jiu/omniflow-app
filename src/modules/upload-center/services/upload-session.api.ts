import { API_CONFIG } from '@/config/api';
import { auth } from '@/utils/auth';
import { runtimeLogger } from '@/utils/runtimeLogger';
import { clearAuthSessionAndDisposeWorkspaces } from '@/service/auth-session-release';
import { LIBRARY_ACCESS_RECHECK_EVENT } from '@/shared/library-access-lock';
import { ApiResponseError, readApiErrorDetails, type ApiErrorDetails } from '@/service/request/api-error';

// 后端 7 端点 + 直传 MinIO 的客户端封装；统一走 electronAPI.fetch（主进程，避免 CORS）。
// 失败语义：404 → session 不存在/无权（统一防 uploadId 枚举）；410 Gone → lease 过期需重新 init。

export type UploadSessionMode = 'single' | 'multipart';

export interface InitUploadSessionRequest {
  libraryId: number;
  parentId: number;
  strictParent?: boolean;
  fileName: string;
  fileSize: number;
  streaming?: boolean;
  contentType?: string;
  storageProvider?: string;
}

export interface InitUploadSessionResult {
  strictParent?: boolean;
  uploadId: string;
  storageKey: string;
  mode: UploadSessionMode;
  partSize: number;
  totalParts: number;
  streaming?: boolean;
  expiresAt: string;
}

export interface SignedUploadPart {
  partNumber: number;
  url: string;
  expiresAt: string;
}

export interface SignUploadPartsResult {
  parts: SignedUploadPart[];
  expiresAt: string;
}

export interface UploadSessionPart {
  partNumber: number;
  etag: string;
  size: number;
}

export interface CompleteUploadSessionRequest {
  uploadId: string;
  clientOperationId: string;
  /** Only a streaming session determines its exact length at EOF. */
  fileSize?: number;
  parts: Array<{ partNumber: number; etag: string }>;
  conflictPolicy?: 'error' | 'auto_rename' | 'replace';
}

export type UploadCompletionState = 'unknown' | 'uncommitted' | 'committed';

export interface UploadCompletionStatusResult {
  state: UploadCompletionState;
  node?: unknown;
}

interface IpcHttpResponse<T = unknown> {
  status?: number;
  headers?: Record<string, string | string[]>;
  body?: T;
}

interface ApiEnvelope<T> {
  code?: string | number;
  data?: T;
  message?: string | null;
  success?: boolean;
}

export class UploadSessionExpiredError extends Error {
  constructor(message = 'upload session lease expired') {
    super(message);
    this.name = 'UploadSessionExpiredError';
  }
}

export class UploadSessionNotFoundError extends Error {
  constructor(message = 'upload session not found') {
    super(message);
    this.name = 'UploadSessionNotFoundError';
  }
}

export class UploadSessionRequestError extends ApiResponseError {
  override name = 'UploadSessionRequestError';

  constructor(status: number, message: string, details?: ApiErrorDetails) {
    super(message, status, details?.code, details);
  }
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

function buildHeaders(token: string | null, username: string | null): Record<string, string> {
  return {
    'Content-Type': 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...(username ? { username } : {}),
  };
}

function unwrapData<T>(envelope: unknown): T {
  if (!isObject(envelope)) {
    throw new Error('upload session 响应数据异常');
  }
  const wrapped = envelope as ApiEnvelope<T>;
  if (wrapped.success === false) {
    throw new Error(String(wrapped.message ?? 'upload session request failed'));
  }
  if (wrapped.data === undefined) {
    return envelope as T;
  }
  return wrapped.data as T;
}

async function requestJson<T>(path: string, init: { method: string; body?: unknown }, verifyResponse = false): Promise<T> {
  const backend = API_CONFIG.BASE_URL;
  const token = auth.getToken();
  const username = auth.getUsername();
  const url = `${backend}${path}`;
  const res = await window.electronAPI.fetch(url, {
    method: init.method,
    ...(verifyResponse && { redirect: 'error' }),
    headers: {
      ...buildHeaders(token, username),
      ...(verifyResponse && init.method === 'GET' && { 'Cache-Control': 'no-cache, no-store' }),
    },
    // Bound control calls independently of file size. A complete timeout enters reconciliation.
    timeoutMs: 60_000,
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  }) as IpcHttpResponse;

  const status = Number(res?.status ?? 0);
  const details = status >= 400 ? readApiErrorDetails(res?.body) : undefined;
  // A delayed response from the previous account must not invalidate the current workspace.
  const sameOwner = () => backend === API_CONFIG.BASE_URL && token === auth.getToken() && username === auth.getUsername();

  if (status === 401) {
    if (sameOwner()) {
      await clearAuthSessionAndDisposeWorkspaces({
        reason: 'upload session auth expired',
        redirectToLogin: true,
        expectedSession: { token, username },
      });
    }
    throw new UploadSessionRequestError(401, `登录状态已失效，请重新登录 (${path})`, details);
  }
  if (verifyResponse && (Object.keys(res?.headers ?? {}).some(name => name.toLowerCase() === 'x-omniflow-dry-run')
    || (isObject(res?.body) && res.body.code === '0' && status !== 200))) {
    throw new Error('上传会话状态与响应不一致');
  }
  if (status === 404) {
    throw new UploadSessionNotFoundError(`upload session not found (${path})`);
  }
  if (status === 410) {
    throw new UploadSessionExpiredError(`upload session lease expired (${path})`);
  }
  if (status === 204) {
    return undefined as unknown as T;
  }
  if (!Number.isInteger(status) || status < 200 || status >= 300) {
    const body = res?.body as unknown;
    const msg = isObject(body) ? String((body as ApiEnvelope<T>).message ?? '') : '';
    if (status === 423 && details?.code === 'LIBRARY_LOCKED' && sameOwner()) {
      window.dispatchEvent?.(new Event(LIBRARY_ACCESS_RECHECK_EVENT));
    }
    throw new UploadSessionRequestError(status, `upload session HTTP ${status}: ${msg || path}`, details);
  }

  if (verifyResponse) {
    const body = res?.body;
    if (res?.status !== 200 || !isObject(body) || body.code !== '0' || (body.success !== undefined && body.success !== true)
      || !isObject(body.data) || Array.isArray(body.data) || body.data.dryRun) {
      throw new Error('上传会话响应数据异常');
    }
    return body.data as T;
  }
  return unwrapData<T>(res?.body);
}

export async function initUploadSession(req: InitUploadSessionRequest, verifyResponse = false): Promise<InitUploadSessionResult> {
  return requestJson<InitUploadSessionResult>('/v1/upload/init', {
    method: 'POST',
    body: req,
  }, verifyResponse);
}

export async function signUploadParts(req: { uploadId: string; partNumbers: number[] }): Promise<SignUploadPartsResult> {
  return requestJson<SignUploadPartsResult>('/v1/upload/parts/sign', {
    method: 'POST',
    body: req,
  });
}

export async function listUploadParts(uploadId: string): Promise<UploadSessionPart[]> {
  const res = await requestJson<{ parts: UploadSessionPart[] }>(
    `/v1/upload/parts?uploadId=${encodeURIComponent(uploadId)}`,
    { method: 'GET' },
  );
  return Array.isArray(res?.parts) ? res.parts : [];
}

export async function renewUploadSession(uploadId: string): Promise<{ expiresAt: string }> {
  return requestJson<{ expiresAt: string }>(
    `/v1/upload/${encodeURIComponent(uploadId)}/renew`,
    { method: 'POST' },
  );
}

export async function completeUploadSession(req: CompleteUploadSessionRequest, verifyResponse = false): Promise<unknown> {
  return requestJson<unknown>('/v1/upload/complete', {
    method: 'POST',
    body: req,
  }, verifyResponse);
}

export async function reconcileUploadCompletion(
  clientOperationId: string, verifyResponse = false,
): Promise<UploadCompletionStatusResult> {
  return requestJson<UploadCompletionStatusResult>(
    `/v1/upload/complete/status?clientOperationId=${encodeURIComponent(clientOperationId)}`,
    { method: 'GET' },
    verifyResponse,
  );
}

export async function abortUploadSession(uploadId: string): Promise<void> {
  try {
    await requestJson<void>(`/v1/upload/${encodeURIComponent(uploadId)}`, {
      method: 'DELETE',
    });
  } catch (err) {
    // abort 是 best-effort：404 视为已经被 janitor 清理或 actor 不一致，不再上抛。
    if (err instanceof UploadSessionNotFoundError) return;
    runtimeLogger.warn('abort upload session failed', err);
    throw err;
  }
}

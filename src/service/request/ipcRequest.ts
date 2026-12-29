import { API_CONFIG } from '@/config/api';
import { auth } from '@/utils/auth';
import { runtimeLogger } from '@/utils/runtimeLogger';
import { clearAuthSessionAndDisposeWorkspaces, type ClearAuthSessionOptions } from '@/service/auth-session-release';
import { LIBRARY_ACCESS_RECHECK_EVENT } from '@/shared/library-access-lock';
import { ApiResponseError, readApiErrorDetails } from './api-error';

interface IpcHttpResponse<T = unknown> {
  status?: number;
  headers?: Record<string, string | string[]>;
  body?: T;
}

export class IpcRequestError extends ApiResponseError {
  override name = 'IpcRequestError';
}

type ApiBody = {
  code?: string | number;
  message?: string | null;
  success?: boolean;
  [key: string]: unknown;
};

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

const getApiCode = (body: unknown): string => {
  if (!isObject(body) || !('code' in body)) return '';
  return String((body as ApiBody).code ?? '');
};

const isBusinessSuccess = (body: unknown): boolean => {
  if (!isObject(body)) return false;
  const apiBody = body as ApiBody;
  return apiBody.success === true || String(apiBody.code ?? '') === '0';
};

const getErrorMessage = (body: unknown, fallback: string): string => {
  if (!isObject(body)) return fallback;
  const msg = (body as ApiBody).message;
  if (msg === null || msg === undefined || String(msg).trim() === '') return fallback;
  return String(msg);
};

function readBinaryApiError(response: Awaited<ReturnType<Window['electronAPI']['fetchBinary']>>) {
  if (response.status < 400 || response.truncated || response.receivedBytes > 64 * 1024) return;
  const header = response.headers?.['content-type'];
  const contentType = Array.isArray(header) ? header[0] : header;
  if (!contentType?.toLowerCase().startsWith('application/json')) return;
  try {
    const bytes = Uint8Array.from(atob(response.base64), character => character.charCodeAt(0));
    const body: unknown = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
    return readApiErrorDetails(body);
  } catch {
    return undefined;
  }
}

/** 通过现有二进制桥读取小型、需要登录的 API 响应。 */
export async function ipcRequestBinary(path: string, maxBytes: number) {
  const token = auth.getToken();
  const username = auth.getUsername();
  const response = await window.electronAPI.fetchBinary(`${API_CONFIG.BASE_URL}${path}`, {
    method: 'GET',
    maxBytes,
    timeoutMs: 25_000,
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(username ? { username } : {}),
    },
  });
  if (response.status === 401 && token === auth.getToken() && username === auth.getUsername()) {
    await clearAuthSessionAndDisposeWorkspaces({
      reason: `ipc binary auth expired ${path}`,
      redirectToLogin: true,
      expectedSession: { token, username },
    });
  }
  if (response.status === 423) window.dispatchEvent?.(new Event(LIBRARY_ACCESS_RECHECK_EVENT));
  const apiDetails = readBinaryApiError(response);
  return { ...response, apiDetails };
}

/**
 * IPC 请求封装 (通过主进程转发)
 */
export async function ipcRequest<T = any>(path: string, options?: any): Promise<T> {
  // Some routes embed a visited address in the request and can echo it in every response field.
  const privateLabel = path === '/v1/auth/login' ? path : options?.privateDiagnosticLabel;
  const diagnosticPath = privateLabel ?? path;
  try {
    const token = auth.getToken();
    const username = auth.getUsername();
    const url = `${API_CONFIG.BASE_URL}${path}`;
    const headers = {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(username ? { username } : {}),
      ...(options?.headers || {}),
    };

    const res = await window.electronAPI.fetch(
      url,
      {
        method: options?.method || 'GET',
        ...(options?.requireCommittedResponse && { redirect: 'error' }),
        headers,
        body: options?.body,
      }
    ) as IpcHttpResponse;

    const status = Number(res?.status ?? 0);
    const body = res?.body as unknown;
    const code = getApiCode(body);
    const businessSuccess = isBusinessSuccess(body);

    if (status === 423 && code === 'LIBRARY_LOCKED') window.dispatchEvent?.(new Event(LIBRARY_ACCESS_RECHECK_EVENT));

    if (status === 401 || code === 'A00200') {
      await clearAuthSessionAndDisposeWorkspaces({
        reason: `ipc auth expired ${diagnosticPath}`,
        redirectToLogin: true,
        expectedSession: { token, username },
      });
      throw new ApiResponseError(`登录状态已失效，请重新登录 (${diagnosticPath})`, status, code, readApiErrorDetails(body));
    }

    const invalidCommit = options?.requireCommittedResponse && (res?.status !== 200 || !businessSuccess
      || (code && code !== '0') || (isObject(body) && body.success === false)
      || Object.keys(res.headers ?? {}).some(name => name.toLowerCase() === 'x-omniflow-dry-run'));
    if (invalidCommit || (status >= 400 && !businessSuccess)) {
      const message = getErrorMessage(body, `HTTP error! status: ${status}`);
      throw new IpcRequestError(`${message} (${diagnosticPath})`, status, code, readApiErrorDetails(body));
    }

    if (isObject(body) && (body as ApiBody).success === false && !businessSuccess) {
      const message = getErrorMessage(body, 'Request failed');
      throw new ApiResponseError(`${message} (${diagnosticPath})`, status, code, readApiErrorDetails(body));
    }

    runtimeLogger.debug(
      "📦 IPC Renderer 收到数据:",
      options?.sensitiveResponse || privateLabel ? '[sensitive response omitted]' : body,
    );
    return body as T;
  } catch (err) {
    runtimeLogger.error('❌ IPC Renderer 请求失败:', privateLabel
      ? { operation: diagnosticPath, status: err instanceof ApiResponseError ? err.status : undefined }
      : err);
    throw err;
  }
}

async function validateIpcUploadResponse<T>(res: IpcHttpResponse, label: string, expectedSession: ClearAuthSessionOptions['expectedSession']): Promise<T> {
  const status = Number(res?.status ?? 0);
  const body = res?.body as unknown;
  const code = getApiCode(body);
  const businessSuccess = isBusinessSuccess(body);

  if (status === 423 && code === 'LIBRARY_LOCKED') window.dispatchEvent?.(new Event(LIBRARY_ACCESS_RECHECK_EVENT));

  if (status === 401 || code === 'A00200') {
    await clearAuthSessionAndDisposeWorkspaces({
      reason: `ipc upload auth expired ${label}`,
      redirectToLogin: true,
      expectedSession,
    });
    throw new ApiResponseError(`登录状态已失效，请重新登录 (${label})`, status, code, readApiErrorDetails(body));
  }

  if (status >= 400 && !businessSuccess) {
    const fallback = status === 413
      ? '上传失败：文件体积超过服务端限制（HTTP 413）'
      : `HTTP error! status: ${status}`;
    const message = getErrorMessage(body, fallback);
    throw new ApiResponseError(`${message} (${label})`, status, code, readApiErrorDetails(body));
  }

  if (isObject(body) && (body as ApiBody).success === false && !businessSuccess) {
    const message = getErrorMessage(body, 'Upload failed');
    throw new ApiResponseError(`${message} (${label})`, status, code, readApiErrorDetails(body));
  }

  runtimeLogger.debug("📦 IPC Upload 收到数据:", body);
  return body as T;
}

/**
 * 走主进程 multipart/form-data POST 的代理上传，仅服务于头像这类小文件场景。
 * 文件节点上传请走 src/modules/upload-center/services/upload-session.api.ts 的直传链路。
 */
export async function ipcUpload<T = any>(
  path: string,
  filePath: string,
  formDataParams?: Record<string, string>,
): Promise<T> {
  const token = auth.getToken();
  const username = auth.getUsername();
  const headers = {
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...(username ? { username } : {}),
  };

  try {
    const res = await window.electronAPI.uploadFormData(
      `${API_CONFIG.BASE_URL}${path}`,
      filePath,
      formDataParams,
      headers,
    ) as IpcHttpResponse;
    return await validateIpcUploadResponse<T>(res, path, { token, username });
  } catch (err) {
    runtimeLogger.error('❌ IPC Upload 请求失败:', err);
    throw err;
  }
}

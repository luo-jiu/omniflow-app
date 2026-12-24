import { API_CONFIG } from '@/config/api';
import { auth } from '@/utils/auth';
import { runtimeLogger } from '@/utils/runtimeLogger';
import { clearAuthSessionAndDisposeWorkspaces } from '@/service/auth-session-release';
import { ApiResponseError, readApiErrorDetails } from './api-error';

/**
 * 渲染进程直接请求封装
 * @param path API 路径
 * @param options fetch 选项
 */
export async function apiRequest(path: string, options?: RequestInit) {
  const isLogin = path === '/v1/auth/login';
  try {
    const token = auth.getToken();
    const headers = new Headers(options?.headers);

    if (!headers.has('Content-Type') && !(options?.body instanceof FormData)) {
      headers.set('Content-Type', 'application/json');
    }
    
    if (token && !headers.has('Authorization')) {
      headers.set('Authorization', `Bearer ${token}`);
    }

    const username = auth.getUsername();
    if (username && !headers.has('username')) {
      headers.set('username', username);
    }

    const url = `${API_CONFIG.BASE_URL}${path}`;
    
    const response = await fetch(url, {
      ...options,
      headers,
    });

    if (!response.ok) {
      // 处理 401 等错误
      if (response.status === 401) {
        runtimeLogger.warn('Unauthorized access');
        await clearAuthSessionAndDisposeWorkspaces({
          reason: `api 401 ${path}`,
          redirectToLogin: true,
          expectedSession: { token, username },
        });
      }
      const details = readApiErrorDetails(await response.json().catch(() => undefined));
      throw new ApiResponseError(`HTTP error! status: ${response.status}`, response.status, details.code, details);
    }

    const data = await response.json();
    runtimeLogger.debug("📦 Direct Renderer 收到数据:", isLogin ? '[sensitive response omitted]' : data);
    return data;
  } catch (err) {
    runtimeLogger.error('❌ Direct Renderer 请求失败:', isLogin
      ? { operation: path, status: err instanceof ApiResponseError ? err.status : undefined }
      : err);
    throw err;
  }
}

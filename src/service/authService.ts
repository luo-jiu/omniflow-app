import { apiRequest } from './request/apiRequest';
import { ipcRequest } from './request/ipcRequest';
import { auth } from '@/utils/auth';
import { runtimeLogger } from '@/utils/runtimeLogger';

function requestAuthApi(path: string, options?: RequestInit) {
  // 桌面端登录优先走主进程转发，避免 renderer 直连后端时触发跨域失败。
  if (typeof window !== 'undefined' && typeof window.electronAPI?.fetch === 'function') {
    return ipcRequest(path, options);
  }

  return apiRequest(path, options);
}

export const loginService = {
  /**
   * 执行手动登录
   */
  async login(username: string, password: string) {
    try {
      const res = await requestAuthApi('/v1/auth/login', {
        method: 'POST',
        body: JSON.stringify({ username, password })
      });

      const token = res.token || res.data?.token;
      if (token) {
        auth.setToken(token);
        const finalUsername = res.username || res.data?.username || username;
        auth.setUsername(finalUsername);
        
        const userInfo = res.userInfo || res.data?.userInfo || { username: finalUsername };
        auth.setUserInfo(userInfo);

        return { success: true, userInfo };
      }
      return { success: false, message: res.message || '登录失败' };
    } catch (error: any) {
      runtimeLogger.error('❌ 登录请求失败');
      return { success: false, message: error.message || '服务器错误' };
    }
  },

  /**
   * 注册用户
   */
  async register(payload: {
    username: string;
    password: string;
    email?: string;
    phone?: string;
  }) {
    try {
      const res = await requestAuthApi('/v1/user', {
        method: 'POST',
        body: JSON.stringify({
          username: payload.username,
          password: payload.password,
          email: payload.email || '',
          phone: payload.phone || '',
        }),
      });

      if (res?.success === false) {
        return { success: false, message: res?.message || '注册失败' };
      }
      return { success: true };
    } catch (error: any) {
      runtimeLogger.error('❌ 注册请求失败:', error);
      return { success: false, message: error.message || '服务器错误' };
    }
  }
};

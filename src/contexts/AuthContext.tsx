import React, { useState, useEffect, ReactNode } from 'react';
import { flushWindowTextDrafts } from '@/features/file-viewer/services/text-edit-lease';
import { confirmLocalEdits } from '@/features/file-viewer/services/local-text-edits';
import { auth } from '@/utils/auth';
import { loginService } from '@/service/authService';
import { AuthContext, type User } from './auth.context';
import { fetchCurrentUserProfile } from '@/features/user/services/user.api';
import { runtimeLogger } from '@/utils/runtimeLogger';
import {
  clearAuthSessionAndDisposeWorkspaces,
  disposeAuthSessionRuntimes,
  listenAuthSessionCleared,
  registerAuthSessionWorkspaceDisposer,
  releaseDesktopAccountBinding,
  startAuthSessionRuntimes,
} from '@/service/auth-session-release';
import { disposeSessionWorkspaces } from '@/features/workspace-resource-release';

function mergeUserWithProfile(profile: {
  id?: number;
  username?: string;
  nickname?: string;
  avatar?: string | null;
  ext?: string | null;
  email?: string;
  phone?: string;
}, fallback?: User | null): User {
  const nextUser: User = {
    ...(fallback || {}),
    id: profile.id ?? fallback?.id,
    username: profile.username || fallback?.username || '',
    nickname: profile.nickname || fallback?.nickname,
    avatar: profile.avatar || fallback?.avatar,
    ext: profile.ext === undefined ? fallback?.ext : profile.ext ?? undefined,
    email: profile.email ?? fallback?.email,
    phone: profile.phone ?? fallback?.phone,
  };
  if (!nextUser.username) {
    nextUser.username = auth.getUsername() || '';
  }
  return nextUser;
}

export const AuthProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const commitAuthenticatedUser = React.useCallback((nextUser: User) => {
    auth.setUserInfo(nextUser);
    startAuthSessionRuntimes();
    setUser(nextUser);
  }, []);

  useEffect(() => {
    return registerAuthSessionWorkspaceDisposer(async () => {
      await disposeSessionWorkspaces();
    });
  }, []);

  useEffect(() => {
    return listenAuthSessionCleared(() => {
      setUser(null);
    });
  }, []);

  useEffect(() => {
    if (!loading && !user) {
      disposeAuthSessionRuntimes();
    }
  }, [loading, user]);

  useEffect(() => {
    let disposed = false;
    const storageToken = auth.getToken();
    // A peer may sign out and immediately sign in as a different account.
    // Reload the trusted app document to discard every account-bound runtime.
    const accountChanged = (event: StorageEvent) => {
      if (!disposed && (event.key === null || (event.key === 'AUTH_TOKEN' && event.newValue !== event.oldValue))) {
        disposed = true;
        releaseDesktopAccountBinding();
        const flushed = flushWindowTextDrafts();
        setUser(null);
        void flushed.finally(() => window.location.reload());
      }
      if (!disposed && event.key === 'USER_INFO' && auth.getToken()) {
        const latest = auth.getUserInfo();
        setUser(current => current?.id && current.id === latest?.id ? latest : current);
      }
    };
    window.addEventListener('storage', accountChanged);

    const bootstrapAuthState = async () => {
      const userInfo = auth.getUserInfo();
      const token = auth.getToken();

      if (!token) {
        if (!disposed) {
          setLoading(false);
        }
        return;
      }

      if (userInfo && !disposed) {
        commitAuthenticatedUser(userInfo);
        setLoading(false);
      }

      try {
        const profile = await fetchCurrentUserProfile();
        if (disposed || storageToken !== auth.getToken()) {
          return;
        }
        const latest = auth.getUserInfo();
        const mergedUser = mergeUserWithProfile(profile, latest ?? userInfo);
        // A settings write may have committed while the bootstrap fetch was in flight.
        if (latest?.id === profile.id && latest?.ext !== userInfo?.ext) mergedUser.ext = latest.ext;
        commitAuthenticatedUser(mergedUser);
      } catch (error) {
        runtimeLogger.warn('refresh current user profile failed, fallback to local cache', error);
        if (!disposed && storageToken === auth.getToken() && !userInfo) {
          const fallbackUsername = auth.getUsername();
          if (fallbackUsername) {
            const fallbackUser = { username: fallbackUsername } as User;
            commitAuthenticatedUser(fallbackUser);
          }
        }
      } finally {
        if (!disposed) {
          setLoading(false);
        }
      }
    };

    void bootstrapAuthState();
    return () => {
      disposed = true;
      window.removeEventListener('storage', accountChanged);
    };
  }, [commitAuthenticatedUser]);

  const login = async (username: string, password: string) => {
    const previousToken = auth.getToken();
    const result = await loginService.login(username, password);
    if (result.success) {
      const token = auth.getToken();
      const signedInAs = auth.getUsername();
      if (previousToken && previousToken !== token) releaseDesktopAccountBinding();
      let nextUser = (result.userInfo || { username }) as User;
      try {
        const profile = await fetchCurrentUserProfile();
        nextUser = mergeUserWithProfile(profile, nextUser);
      } catch (error) {
        runtimeLogger.warn('fetch profile after login failed, fallback to login response', error);
      }
      // A peer login or a 401 during the profile request may already have replaced this token.
      if (!token || token !== auth.getToken() || signedInAs !== auth.getUsername()) return { success: false };
      commitAuthenticatedUser(nextUser);
      return { success: true };
    }
    return { success: false, message: result.message };
  };

  const setUserInfo = (userInfo: User | null) => {
    if (userInfo) {
      commitAuthenticatedUser(userInfo);
      return;
    }
    disposeAuthSessionRuntimes();
    auth.removeUserInfo();
    setUser(null);
  };

  const register = async (payload: {
    username: string;
    password: string;
    email?: string;
    phone?: string;
  }) => {
    const result = await loginService.register(payload);
    if (result.success) {
      return { success: true };
    }
    return { success: false, message: result.message };
  };

  useEffect(() => window.electronWindow?.onFlushDrafts?.(async () => (
    await flushWindowTextDrafts() && await confirmLocalEdits()
  )), []);

  const logout = async () => {
    if (!await confirmLocalEdits()) return false;
    await clearAuthSessionAndDisposeWorkspaces({ reason: 'manual logout' });
    return true;
  };

  return (
    <AuthContext.Provider value={{ user, isLoggedIn: !!user, login, register, setUserInfo, logout, loading }}>
      {children}
    </AuthContext.Provider>
  );
};

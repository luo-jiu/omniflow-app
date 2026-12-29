import { flushWindowTextDrafts } from '@/features/file-viewer/services/text-edit-lease';
import { auth } from '@/utils/auth';
import { runtimeLogger } from '@/utils/runtimeLogger';

export interface ClearAuthSessionOptions {
  redirectToLogin?: boolean;
  reason?: string;
  expectedSession?: { token: string | null; username: string | null };
}

type AuthSessionWorkspaceDisposer = (options: Required<Pick<ClearAuthSessionOptions, 'reason'>>) => Promise<void> | void;
type AuthSessionRuntime = {
  dispose?: () => void;
  start?: () => void;
};

const authSessionRuntimes = new Set<AuthSessionRuntime>();
let workspaceDisposer: AuthSessionWorkspaceDisposer | null = null;
let pendingWorkspaceDispose: Promise<void> | null = null;

export function registerAuthSessionWorkspaceDisposer(disposer: AuthSessionWorkspaceDisposer) {
  workspaceDisposer = disposer;
  return () => {
    if (workspaceDisposer === disposer) {
      workspaceDisposer = null;
    }
  };
}

export function registerAuthSessionRuntime(runtime: AuthSessionRuntime) {
  authSessionRuntimes.add(runtime);
  return () => {
    authSessionRuntimes.delete(runtime);
  };
}

export function startAuthSessionRuntimes() {
  authSessionRuntimes.forEach((runtime) => {
    try {
      runtime.start?.();
    } catch (error) {
      runtimeLogger.warn('start auth session runtime failed', { error });
    }
  });
}

export function disposeAuthSessionRuntimes() {
  authSessionRuntimes.forEach((runtime) => {
    try {
      runtime.dispose?.();
    } catch (error) {
      runtimeLogger.warn('dispose auth session runtime failed', { error });
    }
  });
}

function redirectToLoginIfNeeded() {
  if (typeof window === 'undefined') {
    return;
  }
  if (!window.location.hash.includes('/login')) {
    window.location.hash = '/login';
  }
}

async function disposeWorkspaces(reason: string) {
  if (!workspaceDisposer) {
    return;
  }
  if (!pendingWorkspaceDispose) {
    pendingWorkspaceDispose = Promise.resolve(workspaceDisposer({ reason }))
      .catch((error: unknown) => {
        runtimeLogger.warn('dispose session workspaces after auth reset failed', {
          error,
          reason,
        });
      })
      .finally(() => {
        pendingWorkspaceDispose = null;
      });
  }
  await pendingWorkspaceDispose;
}

// Revoke the trusted desktop binding before asynchronous draft/workspace teardown.
export function releaseDesktopAccountBinding() {
  if (typeof window !== 'undefined') {
    void window.electronChromeCollector?.bind(null).catch(() => undefined);
    void window.electronAccountPreferences?.bind(null).catch(() => undefined);
    void window.electronLibraryAccess?.bindCliOwner(null).catch(() => undefined);
  }
}

function clearAuthState() {
  disposeAuthSessionRuntimes();
  auth.clear();
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('omniflow:auth-session-cleared'));
  }
}

export function listenAuthSessionCleared(listener: () => void) {
  if (typeof window === 'undefined') {
    return () => undefined;
  }
  window.addEventListener('omniflow:auth-session-cleared', listener);
  return () => {
    window.removeEventListener('omniflow:auth-session-cleared', listener);
  };
}

export async function clearAuthSessionAndDisposeWorkspaces(options: ClearAuthSessionOptions = {}) {
  const expected = options.expectedSession ?? { token: auth.getToken(), username: auth.getUsername() };
  const sessionIsCurrent = () => expected.token === auth.getToken() && expected.username === auth.getUsername();
  if (!sessionIsCurrent()) return;
  const reason = options.reason || 'auth session cleared';
  releaseDesktopAccountBinding();
  disposeAuthSessionRuntimes();
  await flushWindowTextDrafts();
  if (!sessionIsCurrent()) return;
  await disposeWorkspaces(reason);
  if (!sessionIsCurrent()) return;
  clearAuthState();
  if (options.redirectToLogin) {
    redirectToLoginIfNeeded();
  }
}

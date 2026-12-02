import { fetchLibrary } from '@/features/file-explorer/services/file.api';
import { suspendLibraryWorkspaceAccess } from '@/features/workspace-resource-release';
import type { LibraryAccessAction, LibraryAccessRequest, LibraryAccessState } from '@/shared/library-access-lock';
import { auth } from '@/utils/auth';
import { registerAuthSessionRuntime } from './auth-session-release';

function credentials(libraryId: number, context?: LibraryAccessRequest['context']) {
  const username = auth.getUsername();
  const token = auth.getToken();
  if (!username || !token) throw new Error('请重新登录');
  return { libraryId, username, token, ...(context && { context }) };
}

async function readAccessResult<T>(result: Promise<T>): Promise<T> {
  try {
    return await result;
  } catch (error) {
    if (!(error instanceof Error)) throw error;
    const message = error.message.replace(/^Error invoking remote method 'library-access:[^']+': (?:Error: )?/, '');
    if (message === error.message) throw error;
    throw new Error(message);
  }
}

export const libraryAccessApi = {
  canVerify: () => Boolean(window.electronLibraryAccess && window.electronWindow?.platform === 'darwin'),
  async status(libraryId: number, context?: LibraryAccessRequest['context']): Promise<LibraryAccessState> {
    const bridge = window.electronLibraryAccess;
    if (bridge) return readAccessResult(bridge.status(credentials(libraryId, context)));
    const library = await fetchLibrary(libraryId);
    return { supported: false, accessLocked: library.accessLocked === true, unlocked: library.accessLocked !== true };
  },
  verify(libraryId: number, action: LibraryAccessAction, context?: LibraryAccessRequest['context']) {
    if (!window.electronLibraryAccess) throw new Error('此设备不支持仓库系统验证');
    return readAccessResult(window.electronLibraryAccess.verify(credentials(libraryId, context), action));
  },
  lock(libraryId: number) {
    return window.electronLibraryAccess?.lock(credentials(libraryId));
  },
  onRelock(listener: (libraryIds: readonly number[]) => void) {
    return typeof window === 'undefined' ? undefined : window.electronLibraryAccess?.onRelock(listener);
  },
};

libraryAccessApi.onRelock(libraryIds => {
  for (const libraryId of libraryIds) void suspendLibraryWorkspaceAccess(libraryId);
});
registerAuthSessionRuntime({ dispose: () => {
  if (typeof window !== 'undefined') void window.electronLibraryAccess?.clear().catch(() => undefined);
} });

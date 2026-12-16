import { API_CONFIG } from '@/config/api';
import { runtimeLogger } from '@/utils/runtimeLogger';
import { auth } from '@/utils/auth';
import { createUserViewerAccountScope } from '@/features/file-viewer/session/viewer-session-identity';

export type LibraryWindowChange =
  | { kind: 'tree' | 'labels' }
  | { kind: 'sorted' | 'children-configured'; parentId: number }
  | { kind: 'content' | 'metadata' | 'configuration'; nodeId: number }
  | { kind: 'transferred'; nodeIds: number[] }
  | { kind: 'deleted'; nodeIds?: number[] };

export function libraryWindowScope(accountScope: string | null, backend: string, libraryId: number | null | undefined) {
  return accountScope && libraryId && Number.isSafeInteger(libraryId) && libraryId > 0
    ? JSON.stringify([accountScope, backend, libraryId]) : null;
}

/** Capture before starting the write. Signing out or changing servers during the request must not retarget its receipt. */
export function captureLibraryWindowScope(libraryId: number | undefined | null) {
  if (typeof window === 'undefined' || !window.BroadcastChannel) return null;
  return libraryWindowScope(createUserViewerAccountScope(Number(auth.getUserInfo()?.id)), API_CONFIG.BASE_URL, libraryId);
}

const source = globalThis.crypto?.randomUUID?.() ?? Math.random().toString(36);
const channelName = (scope: string) => 'omniflow.library.change.v1.' + scope;
const validId = (id: unknown) => typeof id === 'number' && Number.isSafeInteger(id) && id > 0;

function isChange(value: unknown): value is LibraryWindowChange {
  if (!value || typeof value !== 'object' || !('kind' in value)) return false;
  switch (value.kind) {
    case 'tree': case 'labels': return true;
    case 'sorted': case 'children-configured': return 'parentId' in value && validId(value.parentId);
    case 'metadata': case 'content': case 'configuration': return 'nodeId' in value && validId(value.nodeId);
    case 'transferred': return 'nodeIds' in value && Array.isArray(value.nodeIds) && value.nodeIds.every(validId);
    case 'deleted': return !('nodeIds' in value) || value.nodeIds === undefined
      || Array.isArray(value.nodeIds) && value.nodeIds.every(validId);
    default: return false;
  }
}

/** Only identities travel between windows. Each receiver reads data with its own current repository authorization. */
export function publishLibraryWindowChange(scope: string | null, change: LibraryWindowChange) {
  if (!scope || typeof window === 'undefined' || !window.BroadcastChannel) return;
  try {
    const channel = new window.BroadcastChannel(channelName(scope));
    try { channel.postMessage({ source, change }); } finally { channel.close(); }
  } catch (error) { runtimeLogger.warn('通知其他仓库窗口刷新失败', error); }
}

export function subscribeLibraryWindowChanges(scope: string | null, receive: (change: LibraryWindowChange) => void) {
  if (!scope || typeof window === 'undefined' || !window.BroadcastChannel) return () => {};
  const channel = new window.BroadcastChannel(channelName(scope));
  channel.onmessage = ({ data }) => {
    if (data?.source !== source && isChange(data?.change)) receive(data.change);
  };
  return () => channel.close();
}

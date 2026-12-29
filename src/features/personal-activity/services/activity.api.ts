import { API_CONFIG } from '@/config/api';
import { ipcRequest } from '@/service/request/ipcRequest';
import { auth } from '@/utils/auth';
import type { ActivitySummary } from '../types';

export interface ActivityParents {
  parentWorkId?: number;
  parentWorkIds?: number[];
}

export interface ActivityControl extends ActivityParents {
  enabled: boolean;
  generation: number;
  clearedChapters?: number[];
}

export function validId(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
}

export function activityScope(libraryId?: number | null) {
  if (!validId(libraryId) || typeof localStorage === 'undefined') return '';
  const id = Number(auth.getUserInfo()?.id);
  return validId(id) && auth.getToken() ? JSON.stringify([API_CONFIG.BASE_URL, id, libraryId]) : '';
}

export async function activityRequest<T>(libraryId: number, operation: 'query' | 'event' | 'control' | 'mark' | 'marks',
  payload: object, scope = activityScope(libraryId)): Promise<T> {
  if (!scope || scope !== activityScope(libraryId)) throw new Error('Invalid activity scope');
  const token = auth.getToken();
  const result = await ipcRequest<{ data: T }>(`/v1/activity/${operation}`, {
    method: 'POST',
    privateDiagnosticLabel: 'personal activity',
    requireCommittedResponse: true,
    body: JSON.stringify({ ...payload, libraryId }),
  });
  if (scope !== activityScope(libraryId) || token !== auth.getToken()
    || !result?.data || typeof result.data !== 'object' || Array.isArray(result.data) || 'dryRun' in result.data) {
    throw new Error('Invalid activity response');
  }
  return result.data;
}

const settingsObservers = new Map<string, (state: ActivityControl) => void>();

// One shared subscription per active scope. A settings read and a visible page
// both carry the server's current recording generation.
export function observeActivitySettings(scope: string, receive: (state: ActivityControl) => void) {
  settingsObservers.set(scope, receive);
  return () => {
    if (settingsObservers.get(scope) === receive) settingsObservers.delete(scope);
  };
}

export async function queryActivity(libraryId: number, workIds: number[], parentWorkId?: number, scope = activityScope(libraryId)) {
  const result = await activityRequest<ActivityControl & { summaries: ActivitySummary[] }>(
    libraryId, 'query', { workIds, parentWorkId }, scope);
  const ids = new Set(workIds);
  if (typeof result?.enabled !== 'boolean' || !Number.isSafeInteger(result.generation)
    || !Array.isArray(result.summaries) || result.summaries.some(row => !ids.delete(row.workId)
      || typeof row.version !== 'string' || !row.version || !Number.isSafeInteger(row.clearVersion))) {
    throw new Error('Invalid activity summaries');
  }
  settingsObservers.get(scope)?.(result);
  return result;
}

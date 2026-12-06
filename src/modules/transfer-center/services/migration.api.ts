import { API_CONFIG } from '@/config/api';
import { auth } from '@/utils/auth';
import { clearAuthSessionAndDisposeWorkspaces } from '@/service/auth-session-release';
import { ApiResponseError, readApiErrorDetails } from '@/service/request/api-error';
import { LIBRARY_ACCESS_RECHECK_EVENT } from '@/shared/library-access-lock';

// 存储迁移 HTTP 客户端。
// 调用走 electronAPI.fetch（主进程，避免 CORS / Cookie 问题）。

export interface MigrationTask {
  id: string;
  actorId: string;
  libraryId: number;
  rootNodeId: number;
  targetProvider: string;
  status: 'pending' | 'running' | 'completed' | 'failed' | 'canceled' | string;
  totalObjects: number;
  completedObjects: number;
  failedObjects: number;
  skippedObjects: number;
  totalBytes: number;
  transferredBytes: number;
  currentObjectKey: string;
  errorMessage: string;
  createdAt: string;
  updatedAt: string;
  startedAt: string | null;
  finishedAt: string | null;
}

export interface MigrationTaskItem {
  id: number;
  taskId: string;
  storageObjectId: number;
  sourceProvider: string;
  sourceBucket: string;
  sourceKey: string;
  targetStorageObjectId: number;
  targetKey: string;
  fileSize: number;
  status: string;
  errorMessage: string;
  startedAt: string | null;
  finishedAt: string | null;
  createdAt: string;
}

export interface EnqueueMigrationRequest {
  libraryId: number;
  rootNodeId: number;
  targetProvider: string;
}

export interface EnqueueMigrationResult {
  task?: MigrationTask;
  plannedObjects: number;
  plannedBytes: number;
  targetProvider: string;
  targetBucket: string;
  storageObjectIds: number[];
}

interface EnqueueMigrationBatchRequest {
  libraryId: number;
  rootNodeIds: number[];
  targetProvider: string;
}

interface EnqueueMigrationBatchResult {
  plannedObjects: number;
  plannedBytes: number;
  tasks: MigrationTask[];
}

export interface StorageDistributionEntry {
  provider: string;
  fileCount: number;
  totalBytes: number;
}

export interface StorageDistributionResult {
  byProvider: Array<{
    provider: string;
    file_count?: number;
    total_bytes?: number;
    fileCount?: number;
    totalBytes?: number;
  }>;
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

interface DryRunEnvelope<T> {
  dryRun?: boolean;
  result?: T;
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

function unwrapData<T>(envelope: unknown): T {
  if (!isObject(envelope)) {
    throw new Error('migration response invalid');
  }
  const wrapped = envelope as ApiEnvelope<T>;
  if (wrapped.data === undefined) {
    return envelope as T;
  }
  const data = wrapped.data;
  if (isObject(data) && 'dryRun' in (data as object) && 'result' in (data as object)) {
    const dr = data as DryRunEnvelope<T>;
    return (dr.result ?? data) as T;
  }
  return data as T;
}

async function requestJson<T>(path: string, init: { method: string; body?: unknown }): Promise<T> {
  const url = `${API_CONFIG.BASE_URL}${path}`;
  const token = auth.getToken();
  const username = auth.getUsername();
  const res = (await window.electronAPI.fetch(url, {
    method: init.method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(username ? { username } : {}),
    },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  })) as IpcHttpResponse;

  const status = Number(res?.status ?? 0);
  const details = readApiErrorDetails(res?.body);
  if (status === 401 || details.code === 'A00200') {
    await clearAuthSessionAndDisposeWorkspaces({
      reason: `migration auth expired ${path}`,
      redirectToLogin: true,
      expectedSession: { token, username },
    });
  }
  if (status === 423 && details.code === 'LIBRARY_LOCKED') window.dispatchEvent?.(new Event(LIBRARY_ACCESS_RECHECK_EVENT));
  if (status >= 400 || (details.code !== undefined && details.code !== '0') || (isObject(res?.body) && res.body.success === false)) {
    throw new ApiResponseError(details.message || `migration request failed (${path})`, status, details.code, details);
  }
  if (status === 204) {
    return undefined as unknown as T;
  }
  return unwrapData<T>(res?.body);
}

export async function enqueueMigration(
  req: EnqueueMigrationRequest,
  options?: { dryRun?: boolean },
): Promise<EnqueueMigrationResult> {
  const qs = options?.dryRun ? '?dryRun=true' : '';
  return requestJson<EnqueueMigrationResult>(`/v1/migration/tasks${qs}`, {
    method: 'POST',
    body: req,
  });
}

export async function enqueueMigrationBatch(req: EnqueueMigrationBatchRequest): Promise<EnqueueMigrationBatchResult> {
  const result = await requestJson<EnqueueMigrationBatchResult>('/v1/migration/tasks/batch', {
    method: 'POST', body: req,
  });
  const requestedRoots = new Set(req.rootNodeIds);
  if (!Number.isSafeInteger(result?.plannedObjects) || result.plannedObjects < 0
    || !Number.isSafeInteger(result.plannedBytes) || result.plannedBytes < 0 || !Array.isArray(result.tasks)
    || (result.plannedObjects > 0) !== (result.tasks.length > 0)
    || result.tasks.some(task => !task?.id || task.libraryId !== req.libraryId
      || task.targetProvider !== req.targetProvider || !requestedRoots.has(task.rootNodeId))) {
    throw new Error('invalid migration batch receipt');
  }
  return result;
}

export async function listMigrationTasks(params: {
  libraryId?: number;
  status?: string[];
  limit?: number;
}): Promise<MigrationTask[]> {
  const search = new URLSearchParams();
  if (params.libraryId !== undefined) {
    if (!Number.isSafeInteger(params.libraryId) || params.libraryId <= 0) throw new Error('invalid migration library ID');
    search.set('libraryId', String(params.libraryId));
  }
  if (params.status && params.status.length > 0) search.set('status', params.status.join(','));
  if (params.limit && params.limit > 0) search.set('limit', String(params.limit));
  const qs = search.toString();
  const res = await requestJson<{ tasks: MigrationTask[] }>(
    `/v1/migration/tasks${qs ? `?${qs}` : ''}`,
    { method: 'GET' },
  );
  if (!Array.isArray(res?.tasks) || res.tasks.some(task => !task?.id || (params.libraryId !== undefined && task.libraryId !== params.libraryId))) {
    throw new Error('migration task list invalid');
  }
  return res.tasks;
}

export async function getMigrationTask(taskId: string): Promise<MigrationTask> {
  const res = await requestJson<{ task: MigrationTask }>(
    `/v1/migration/tasks/${encodeURIComponent(taskId)}`,
    { method: 'GET' },
  );
  return res.task;
}

export async function listMigrationTaskItems(taskId: string): Promise<MigrationTaskItem[]> {
  const res = await requestJson<{ items: MigrationTaskItem[] }>(
    `/v1/migration/tasks/${encodeURIComponent(taskId)}/items`,
    { method: 'GET' },
  );
  return Array.isArray(res?.items) ? res.items : [];
}

export async function cancelMigrationTask(
  taskId: string,
  options?: { dryRun?: boolean },
): Promise<void> {
  const qs = options?.dryRun ? '?dryRun=true' : '';
  await requestJson<void>(`/v1/migration/tasks/${encodeURIComponent(taskId)}/cancel${qs}`, {
    method: 'POST',
  });
}

export async function getStorageDistribution(
  libraryId: number,
  nodeId: number,
): Promise<StorageDistributionEntry[]> {
  const res = await requestJson<StorageDistributionResult>(
    `/v1/libraries/${libraryId}/storage-distribution?nodeId=${nodeId}`,
    { method: 'GET' },
  );
  if (!Array.isArray(res?.byProvider)) throw new Error('存储分布数据异常');
  return res.byProvider.map(row => {
    const fileCount = row?.fileCount ?? row?.file_count;
    const totalBytes = row?.totalBytes ?? row?.total_bytes;
    if (typeof row?.provider !== 'string' || typeof fileCount !== 'number' || !Number.isSafeInteger(fileCount) || fileCount < 0
      || typeof totalBytes !== 'number' || !Number.isSafeInteger(totalBytes) || totalBytes < 0) {
      throw new Error('存储分布数据异常');
    }
    return { provider: row.provider, fileCount, totalBytes };
  });
}

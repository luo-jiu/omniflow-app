import { API_CONFIG } from '@/config/api';
import { registerAuthSessionRuntime } from '@/service/auth-session-release';
import { subscribeLibraryFileContentChanged } from './file-content-events';
import { subscribeLibraryFilesDeleted } from './file-deletion-events';

const MAX_OBSERVATIONS = 512;
interface VideoResumeObservation {
  readonly positionSeconds: number | null;
  readonly updatedAt: number;
}

interface VideoObservation {
  durationSeconds?: number;
  resume?: VideoResumeObservation;
}

interface VideoObservationScope {
  accountScope: string | null;
  libraryId: number | null;
  nodeId: number | null | undefined;
}

const observations = new Map<string, VideoObservation>();
const pendingResumeWrites = new Map<string, Set<symbol>>();
const listeners = new Set<() => void>();
let revision = 0;

function makeKey(accountScope: string, backendScope: string, libraryId: number, nodeId: number): string {
  return JSON.stringify([backendScope, accountScope, libraryId, nodeId]);
}

function currentKey(accountScope: string | null, libraryId: number | null, nodeId: number | null | undefined, backendScope = API_CONFIG.BASE_URL) {
  if (!accountScope || libraryId == null || !Number.isSafeInteger(libraryId) || libraryId <= 0
    || nodeId == null || !Number.isSafeInteger(nodeId) || nodeId <= 0) return undefined;
  return makeKey(accountScope, backendScope, libraryId, nodeId);
}

function publishChange() {
  revision += 1;
  listeners.forEach(listener => listener());
}

function writeObservation(key: string, value: VideoObservation) {
  observations.delete(key);
  observations.set(key, value);
  if (observations.size > MAX_OBSERVATIONS) {
    const oldest = observations.keys().next();
    if (!oldest.done) observations.delete(oldest.value);
  }
}

function invalidateObservation(key: string): boolean {
  pendingResumeWrites.delete(key);
  return observations.delete(key);
}

export function getLibraryVideoDurationsRevision(): number {
  return revision;
}

export function subscribeLibraryVideoDurations(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function readLibraryVideoDuration(
  accountScope: string | null,
  libraryId: number | null,
  nodeId: number | null | undefined,
): number | undefined {
  const key = currentKey(accountScope, libraryId, nodeId);
  return key === undefined ? undefined : observations.get(key)?.durationSeconds;
}

export function recordLibraryVideoDuration({ accountScope, libraryId, nodeId, durationSeconds }: VideoObservationScope & { durationSeconds: number }): void {
  if (!Number.isFinite(durationSeconds) || durationSeconds <= 0) return;
  const key = currentKey(accountScope, libraryId, nodeId);
  if (key === undefined) return;

  const previous = observations.get(key);
  writeObservation(key, { ...previous, durationSeconds });
  if (previous?.durationSeconds !== durationSeconds) publishChange();
}

export function readLibraryVideoResumeObservation(
  accountScope: string | null,
  libraryId: number | null,
  nodeId: number | null | undefined,
): VideoResumeObservation | undefined {
  const key = currentKey(accountScope, libraryId, nodeId);
  return key === undefined ? undefined : observations.get(key)?.resume;
}

// 在请求发出前绑定媒体作用域，文件变更或退出后到达的响应不能写回缓存。
export function beginLibraryVideoResumeObservation({ accountScope, libraryId, nodeId }: VideoObservationScope) {
  const backendScope = API_CONFIG.BASE_URL;
  const key = currentKey(accountScope, libraryId, nodeId, backendScope);
  if (key === undefined) return undefined;

  const writes = pendingResumeWrites.get(key) ?? new Set<symbol>();
  const token = Symbol();
  writes.add(token);
  pendingResumeWrites.set(key, writes);

  return (resume?: VideoResumeObservation): void => {
    if (pendingResumeWrites.get(key) !== writes || !writes.delete(token)) return;
    if (!writes.size) pendingResumeWrites.delete(key);
    if (!resume || API_CONFIG.BASE_URL !== backendScope) return;
    if (!Number.isFinite(resume.updatedAt) || resume.updatedAt <= 0) return;
    if (resume.positionSeconds !== null && (!Number.isFinite(resume.positionSeconds) || resume.positionSeconds < 0)) return;

    const previous = observations.get(key);
    if (previous?.resume && previous.resume.updatedAt >= resume.updatedAt) return;
    writeObservation(key, { ...previous, resume });
    publishChange();
  };
}

const unsubscribeChange = subscribeLibraryFileContentChanged(change => {
  if (invalidateObservation(makeKey(change.accountScope, change.backendScope, change.libraryId, change.nodeId))) {
    publishChange();
  }
});

const unsubscribeDeletion = subscribeLibraryFilesDeleted(event => {
  let removed = false;
  for (const nodeId of event.nodeIds) {
    removed = invalidateObservation(makeKey(event.accountScope, event.backendScope, event.libraryId, nodeId)) || removed;
  }
  if (removed) publishChange();
});

const unregister = registerAuthSessionRuntime({
  dispose: () => {
    pendingResumeWrites.clear();
    if (!observations.size) return;
    observations.clear();
    publishChange();
  },
});

if (import.meta.hot) import.meta.hot.dispose(() => {
  unsubscribeChange();
  unsubscribeDeletion();
  unregister();
});

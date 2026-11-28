import { API_CONFIG } from '@/config/api';
import { registerAuthSessionRuntime } from '@/service/auth-session-release';
import { subscribeLibraryFileContentChanged } from './file-content-events';
import { subscribeLibraryFilesDeleted } from './file-deletion-events';

const MAX_OBSERVATIONS = 512;
const durations = new Map<string, number>();
const listeners = new Set<() => void>();
let revision = 0;

function makeKey(accountScope: string, backendScope: string, libraryId: number, nodeId: number): string {
  return JSON.stringify([backendScope, accountScope, libraryId, nodeId]);
}

function currentKey(accountScope: string | null, libraryId: number | null, nodeId: number | null | undefined) {
  if (!accountScope || libraryId == null || !Number.isSafeInteger(libraryId) || libraryId <= 0
    || nodeId == null || !Number.isSafeInteger(nodeId) || nodeId <= 0) return undefined;
  return makeKey(accountScope, API_CONFIG.BASE_URL, libraryId, nodeId);
}

function publishChange() {
  revision += 1;
  listeners.forEach(listener => listener());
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
  return key === undefined ? undefined : durations.get(key);
}

export function recordLibraryVideoDuration({ accountScope, libraryId, nodeId, durationSeconds }: {
  accountScope: string | null;
  libraryId: number | null;
  nodeId: number | null | undefined;
  durationSeconds: number;
}): void {
  if (!Number.isFinite(durationSeconds) || durationSeconds <= 0) return;
  const key = currentKey(accountScope, libraryId, nodeId);
  if (key === undefined) return;

  const previous = durations.get(key);
  durations.delete(key);
  durations.set(key, durationSeconds);
  if (durations.size > MAX_OBSERVATIONS) {
    const oldest = durations.keys().next();
    if (!oldest.done) durations.delete(oldest.value);
  }
  if (previous !== durationSeconds) publishChange();
}

const unsubscribeChange = subscribeLibraryFileContentChanged(change => {
  if (durations.delete(makeKey(change.accountScope, change.backendScope, change.libraryId, change.nodeId))) {
    publishChange();
  }
});

const unsubscribeDeletion = subscribeLibraryFilesDeleted(event => {
  let removed = false;
  for (const nodeId of event.nodeIds) {
    removed = durations.delete(makeKey(event.accountScope, event.backendScope, event.libraryId, nodeId)) || removed;
  }
  if (removed) publishChange();
});

const unregister = registerAuthSessionRuntime({
  dispose: () => {
    if (!durations.size) return;
    durations.clear();
    publishChange();
  },
});

if (import.meta.hot) import.meta.hot.dispose(() => {
  unsubscribeChange();
  unsubscribeDeletion();
  unregister();
});

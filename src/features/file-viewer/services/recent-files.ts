import type { FileLabelResult } from '@/features/file-labels/services/file-label-results.api';

export interface RecentFileVisit {
  id: number;
  openedAt: number;
}
export type RecentFileEntry = FileLabelResult & RecentFileVisit;

const STORAGE_PREFIX = 'omniflow.recent-files.v1.';
const MAX_RECENT_FILES = 50;
const listeners = new Set<(scope: string, metadataChanged: boolean) => void>();

/** Persist identities only. Names, paths and artwork are read with the current library authorization. */
export function readRecentFileVisits(scope: string): RecentFileVisit[] {
  const raw = localStorage.getItem(STORAGE_PREFIX + scope);
  if (!raw) return [];
  try {
    const rows: unknown = JSON.parse(raw);
    if (!Array.isArray(rows)) return [];
    return rows.filter((row): row is RecentFileVisit => row && Number.isSafeInteger(row.id) && row.id > 0
      && Number.isSafeInteger(row.openedAt) && row.openedAt > 0 && Number.isFinite(new Date(row.openedAt).getTime()))
      .slice(0, MAX_RECENT_FILES);
  } catch {
    return [];
  }
}

async function changeVisits(scope: string, update: (visits: RecentFileVisit[]) => RecentFileVisit[]) {
  const key = STORAGE_PREFIX + scope;
  await navigator.locks.request(key, () => {
    const previous = readRecentFileVisits(scope);
    const next = update(previous);
    if (previous === next) return;
    if (next.length) localStorage.setItem(key, JSON.stringify(next));
    else localStorage.removeItem(key);
    listeners.forEach(notify => notify(scope, false));
  });
}

export function recordRecentFileOpen(scope: string, id: number) {
  if (typeof window === 'undefined') return Promise.resolve();
  return changeVisits(scope, visits => {
    const openedAt = Math.max(Date.now(), (visits[0]?.openedAt ?? 0) + 1);
    return [{ id, openedAt }, ...visits.filter(row => row.id !== id)].slice(0, MAX_RECENT_FILES);
  });
}

export function removeRecentFileVisits(scope: string, removed: readonly RecentFileVisit[]) {
  const versions = new Map(removed.map(row => [row.id, row.openedAt]));
  return changeVisits(scope, visits => {
    const next = visits.filter(row => versions.get(row.id) !== row.openedAt);
    return next.length === visits.length ? visits : next;
  });
}

export function restoreRecentFileVisit(scope: string, { id, openedAt }: RecentFileVisit) {
  return changeVisits(scope, visits => visits.some(row => row.id === id) ? visits :
    [...visits, { id, openedAt }].sort((a, b) => b.openedAt - a.openedAt).slice(0, MAX_RECENT_FILES));
}

export function invalidateRecentFileMetadata(scope: string) {
  listeners.forEach(notify => notify(scope, true));
}

export function subscribeRecentFileVisits(scope: string, notify: (metadataChanged: boolean) => void) {
  const onLocal = (changed: string, metadataChanged: boolean) => { if (changed === scope) notify(metadataChanged); };
  const onStorage = (event: StorageEvent) => {
    if (event.storageArea === localStorage && (event.key === STORAGE_PREFIX + scope || event.key === null)) notify(false);
  };
  listeners.add(onLocal);
  window.addEventListener('storage', onStorage);
  return () => {
    listeners.delete(onLocal);
    window.removeEventListener('storage', onStorage);
  };
}

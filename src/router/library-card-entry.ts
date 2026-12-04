import { API_CONFIG } from '@/config/api';
import { listenAuthSessionCleared } from '@/service/auth-session-release';
import { libraryAccessApi } from '@/service/library-access.api';
import { LIBRARY_ACCESS_RECHECK_EVENT, type LibraryAccessState } from '@/shared/library-access-lock';
import { auth } from '@/utils/auth';

// HashRouter pushes synchronously and commits the new route in a React transition.
// Keep the result only for that push. Browser history itself contains no access grant.
const routeCommitDeadlineMs = 1000;
let pending: {
  routeKey: string;
  libraryId: number;
  userId: number;
  access: LibraryAccessState;
  valid: () => boolean;
  dispose: () => void;
} | undefined;

export function takeLibraryCardAccess(libraryId: number, userId: number | undefined, routeKey: string, isPush: boolean) {
  const entry = pending;
  if (!entry) return;
  const matches = isPush && routeKey === entry.routeKey && window.history.state?.key === routeKey
    && libraryId === entry.libraryId && userId === entry.userId && entry.valid();
  entry.dispose();
  if (matches) return entry.access;
}

export function beginLibraryCardEntry(libraryId: number, userId?: number) {
  pending?.dispose();
  const token = auth.getToken();
  const username = auth.getUsername();
  const server = API_CONFIG.BASE_URL;
  const sameSession = () => server === API_CONFIG.BASE_URL && token === auth.getToken() && username === auth.getUsername();
  let active = true;
  let sessionEnded = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  function dispose() {
    if (!active) return;
    active = false;
    clearTimeout(timer);
    if (pending?.dispose === dispose) pending = undefined;
    off?.();
    offSession();
    window.removeEventListener('blur', dispose);
    window.removeEventListener('popstate', dispose);
    window.removeEventListener(LIBRARY_ACCESS_RECHECK_EVENT, dispose);
  }
  const off = libraryAccessApi.onRelock(ids => { if (ids.includes(libraryId)) dispose(); });
  const offSession = listenAuthSessionCleared(() => { sessionEnded = true; dispose(); });
  window.addEventListener('blur', dispose);
  window.addEventListener('popstate', dispose);
  window.addEventListener(LIBRARY_ACCESS_RECHECK_EVENT, dispose);

  return {
    navigate(access: LibraryAccessState | undefined, open: () => void) {
      if (sessionEnded || !sameSession()) return;
      const previousKey = window.history.state?.key;
      open();
      const routeKey = window.history.state?.key;
      if (!active || !userId || !token || !username || !access?.unlocked || access.accessLocked !== false) return;
      if (typeof routeKey !== 'string' || routeKey === previousKey) return;
      const expires = performance.now() + routeCommitDeadlineMs;
      pending = { routeKey, libraryId, userId, access, dispose, valid: () => sameSession() && performance.now() < expires };
      timer = setTimeout(dispose, routeCommitDeadlineMs);
    },
    finish() {
      if (pending?.dispose !== dispose) dispose();
    },
  };
}

import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { beginLibraryCardEntry, takeLibraryCardAccess } from './library-card-entry';
import { LIBRARY_ACCESS_RECHECK_EVENT } from '@/shared/library-access-lock';
import { API_CONFIG } from '@/config/api';

const session = vi.hoisted(() => ({ token: 'token-a', username: 'fixture', onRelock: vi.fn() }));
vi.mock('@/utils/auth', () => ({ auth: { getToken: () => session.token, getUsername: () => session.username } }));
vi.mock('@/service/library-access.api', () => ({ libraryAccessApi: { onRelock: session.onRelock } }));
const allowed = { supported: true, accessLocked: false, unlocked: true };
const server = API_CONFIG.BASE_URL;
const history = { state: { key: 'list' } };
const push = () => { history.state.key = 'detail'; };
const take = () => takeLibraryCardAccess(602, 7, 'detail', true);
function openPublic() {
  const entry = beginLibraryCardEntry(602, 7);
  entry.navigate(allowed, push);
  entry.finish();
}
beforeEach(() => {
  history.state.key = 'list';
  vi.stubGlobal('window', Object.assign(new EventTarget(), { history }));
});
afterEach(() => {
  window.dispatchEvent(new Event('blur'));
  session.token = 'token-a';
  session.username = 'fixture';
  API_CONFIG.BASE_URL = server;
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

it('delivers a checked public library once when React commits the exact push', async () => {
  const off = vi.fn();
  session.onRelock.mockReturnValueOnce(off);
  openPublic();
  await Promise.resolve();
  expect(take()).toBe(allowed);
  expect(take()).toBeUndefined();
  expect(off).toHaveBeenCalledOnce();
});

it.each(['user', 'library', 'route', 'newer push', 'back', 'timeout', 'foreground loss', '423', 'relock', 'account switch'])('rejects a previously issued result after %s', reason => {
  vi.useFakeTimers();
  openPublic();
  if (reason === 'newer push') history.state.key = 'other';
  if (reason === 'timeout') vi.advanceTimersByTime(1001);
  if (reason === 'foreground loss') window.dispatchEvent(new Event('blur'));
  if (reason === '423') window.dispatchEvent(new Event(LIBRARY_ACCESS_RECHECK_EVENT));
  if (reason === 'relock') session.onRelock.mock.calls[0][0]([602]);
  if (reason === 'account switch') session.token = 'other-token';
  expect(takeLibraryCardAccess(reason === 'library' ? 603 : 602, reason === 'user' ? 8 : 7,
    reason === 'route' ? 'another' : 'detail', reason !== 'back')).toBeUndefined();
  expect(take()).toBeUndefined();
});

it.each(['protected grant', 'locked', 'blur', '423', 'relock', 'popstate'])('requires a fresh gate check for %s during the list check', reason => {
  const entry = beginLibraryCardEntry(602, 7);
  const state = { ...allowed };
  if (reason === 'protected grant') state.accessLocked = true;
  if (reason === 'locked') state.unlocked = false;
  if (reason === 'blur' || reason === 'popstate') window.dispatchEvent(new Event(reason));
  if (reason === '423') window.dispatchEvent(new Event(LIBRARY_ACCESS_RECHECK_EVENT));
  if (reason === 'relock') session.onRelock.mock.calls[0][0]([602]);
  const open = vi.fn(push);
  entry.navigate(state, open);
  entry.finish();
  expect(open).toHaveBeenCalledOnce();
  expect(take()).toBeUndefined();
});

it.each(['server', 'username', 'token', 'session'])('discards the pending navigation after switching %s', key => {
  const entry = beginLibraryCardEntry(602, 7);
  if (key === 'server') API_CONFIG.BASE_URL = server + '/other';
  if (key === 'username') session.username = 'other';
  if (key === 'token') session.token = 'token-b';
  if (key === 'session') window.dispatchEvent(new Event('omniflow:auth-session-cleared'));
  const open = vi.fn();
  entry.navigate(allowed, open);
  entry.finish();
  expect(open).not.toHaveBeenCalled();
});

import { useContext } from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { auth } from '@/utils/auth';
import { AuthProvider } from './AuthContext';
import { AuthContext, type AuthContextType } from './auth.context';

const fixture = vi.hoisted(() => ({
  profile: vi.fn(), flush: vi.fn(), bind: vi.fn(async () => null), reload: vi.fn(), login: vi.fn(),
}));
vi.mock('@/features/file-viewer/services/text-edit-lease', () => ({ flushWindowTextDrafts: fixture.flush }));
vi.mock('@/features/workspace-resource-release', () => ({ disposeSessionWorkspaces: vi.fn() }));
vi.mock('@/features/user/services/user.api', () => ({ fetchCurrentUserProfile: fixture.profile }));
vi.mock('@/service/authService', () => ({ loginService: { login: fixture.login } }));

let view: ReactTestRenderer;
let state: AuthContextType;
function ReadAuth() {
  state = useContext(AuthContext)!;
  return null;
}
function signIn(id: number) {
  const user = { id, username: 'fixture-' + id };
  auth.setToken('synthetic-' + id);
  auth.setUserInfo(user);
  return user;
}
beforeEach(() => {
  const values = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
    removeItem: (key: string) => values.delete(key),
  });
  vi.stubGlobal('window', Object.assign(new EventTarget(), {
    electronAccountPreferences: { bind: fixture.bind }, location: { reload: fixture.reload },
  }));
});
afterEach(() => {
  act(() => view?.unmount());
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

it('revokes the old desktop binding immediately on peer sign-in while preserving draft flush before reload', async () => {
  fixture.profile.mockResolvedValue(signIn(71));
  await act(async () => { view = create(<AuthProvider><ReadAuth /></AuthProvider>); });
  expect(state.user?.id).toBe(71);
  let flushed!: () => void;
  fixture.flush.mockImplementationOnce(() => new Promise<void>(resolve => { flushed = resolve; }));
  signIn(72);
  act(() => {
    window.dispatchEvent(Object.assign(new Event('storage'), {
      key: 'AUTH_TOKEN', oldValue: '"synthetic-71"', newValue: '"synthetic-72"',
    }));
  });
  expect(fixture.bind.mock.calls).toEqual([[null]]);
  expect(state.user).toBeNull();
  expect(fixture.reload).not.toHaveBeenCalled();
  await act(async () => { flushed(); });
  expect(fixture.reload).toHaveBeenCalledOnce();
});

it('never commits a late sign-in profile over a replacement token', async () => {
  await act(async () => { view = create(<AuthProvider><ReadAuth /></AuthProvider>); });
  fixture.login.mockImplementationOnce(async () => ({ success: true, userInfo: signIn(71) }));
  let resolveProfile!: (profile: { id: number; username: string }) => void;
  fixture.profile.mockImplementationOnce(() => new Promise(resolve => { resolveProfile = resolve; }));
  const pending = state.login('fixture-71', 'fixture');
  await Promise.resolve();
  signIn(72);
  resolveProfile({ id: 71, username: 'fixture-71' });
  expect(await pending).toMatchObject({ success: false });
  expect(auth.getUserInfo().id).toBe(72);
  expect(state.user).toBeNull();
  expect(fixture.bind).not.toHaveBeenCalled();
});

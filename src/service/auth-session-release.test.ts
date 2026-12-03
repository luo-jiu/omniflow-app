import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { clearAuthSessionAndDisposeWorkspaces, registerAuthSessionWorkspaceDisposer } from './auth-session-release';

const fixture = vi.hoisted(() => ({
  state: { token: 'old-session', username: 'old-user' },
  clear: vi.fn(),
  flush: vi.fn(),
  bind: vi.fn(async () => null),
}));

vi.mock('@/utils/auth', () => ({
  auth: {
    getToken: () => fixture.state.token,
    getUsername: () => fixture.state.username,
    clear: fixture.clear,
  },
}));
vi.mock('@/features/file-viewer/services/text-edit-lease', () => ({ flushWindowTextDrafts: fixture.flush }));

beforeEach(() => {
  fixture.state = { token: 'old-session', username: 'old-user' };
  vi.stubGlobal('window', { electronAccountPreferences: { bind: fixture.bind } });
});
afterEach(() => { vi.unstubAllGlobals(); vi.clearAllMocks(); });

it.each(['logout', '401'])('revokes the desktop account before %s draft flushing and preserves a replacement session', async reason => {
  let completeFlush!: () => void;
  fixture.flush.mockReturnValue(new Promise<void>(resolve => { completeFlush = resolve; }));
  const dispose = vi.fn();
  const unregister = registerAuthSessionWorkspaceDisposer(dispose);
  try {
    const release = clearAuthSessionAndDisposeWorkspaces(reason === '401' ? { expectedSession: { ...fixture.state } } : {});
    expect(fixture.bind.mock.calls).toEqual([[null]]);
    expect(fixture.bind.mock.invocationCallOrder[0]).toBeLessThan(fixture.flush.mock.invocationCallOrder[0]);
    fixture.state = { token: 'new-session', username: 'new-user' };
    completeFlush();
    await release;
    expect(dispose).not.toHaveBeenCalled();
    expect(fixture.clear).not.toHaveBeenCalled();
  } finally {
    unregister();
  }
});

it('ignores an expired response belonging to a superseded session before revoking the desktop binding', async () => {
  await clearAuthSessionAndDisposeWorkspaces({ expectedSession: { token: 'expired', username: 'old-user' } });
  expect(fixture.bind).not.toHaveBeenCalled();
  expect(fixture.flush).not.toHaveBeenCalled();
});

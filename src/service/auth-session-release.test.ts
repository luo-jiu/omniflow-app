import { expect, it, vi } from 'vitest';
import { clearAuthSessionAndDisposeWorkspaces, registerAuthSessionWorkspaceDisposer } from './auth-session-release';

const fixture = vi.hoisted(() => ({
  state: { token: 'old-session', username: 'old-user' },
  clear: vi.fn(),
  flush: vi.fn(),
}));

vi.mock('@/utils/auth', () => ({
  auth: {
    getToken: () => fixture.state.token,
    getUsername: () => fixture.state.username,
    clear: fixture.clear,
  },
}));
vi.mock('@/features/file-viewer/services/text-edit-lease', () => ({ flushWindowTextDrafts: fixture.flush }));

it('leaves a replacement account intact when an earlier settings request expires', async () => {
  let completeFlush!: () => void;
  fixture.flush.mockReturnValue(new Promise<void>(resolve => { completeFlush = resolve; }));
  const dispose = vi.fn();
  const unregister = registerAuthSessionWorkspaceDisposer(dispose);
  try {
    const release = clearAuthSessionAndDisposeWorkspaces({ expectedSession: { ...fixture.state } });
    fixture.state = { token: 'new-session', username: 'new-user' };
    completeFlush();
    await release;
    expect(dispose).not.toHaveBeenCalled();
    expect(fixture.clear).not.toHaveBeenCalled();
  } finally {
    unregister();
  }
});

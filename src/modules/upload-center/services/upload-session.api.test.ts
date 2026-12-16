import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { completeUploadSession } from './upload-session.api';

const fixture = vi.hoisted(() => ({
  backend: { BASE_URL: 'https://upload.test' },
  token: 'fixture',
  fetch: vi.fn(),
  dispatch: vi.fn(),
  clearSession: vi.fn(),
}));
vi.mock('@/config/api', () => ({ API_CONFIG: fixture.backend }));
vi.mock('@/utils/auth', () => ({ auth: { getToken: () => fixture.token, getUsername: () => 'fixture' } }));
vi.mock('@/service/auth-session-release', () => ({ clearAuthSessionAndDisposeWorkspaces: fixture.clearSession }));

beforeEach(() => {
  vi.clearAllMocks();
  fixture.backend.BASE_URL = 'https://upload.test';
  fixture.token = 'fixture';
  vi.stubGlobal('window', { electronAPI: { fetch: fixture.fetch }, dispatchEvent: fixture.dispatch });
});
afterEach(() => vi.unstubAllGlobals());

function complete() {
  return completeUploadSession({ uploadId: 'fixture', clientOperationId: 'op', parts: [] });
}

it.each([0, 302])('rejects non-success status %i even with a plausible node receipt', async status => {
  fixture.fetch.mockResolvedValueOnce({ status, body: { data: { id: 42 } } });
  await expect(complete()).rejects.toMatchObject({ status });
});

it('bounds the request and releases the expired account only if it still owns the workspace', async () => {
  fixture.fetch.mockResolvedValueOnce({ status: 401 });
  await expect(complete()).rejects.toMatchObject({ status: 401 });
  expect(fixture.fetch).toHaveBeenCalledWith('https://upload.test/v1/upload/complete', expect.objectContaining({ timeoutMs: 60_000 }));
  expect(fixture.clearSession).toHaveBeenCalledWith(expect.objectContaining({
    expectedSession: { token: 'fixture', username: 'fixture' },
  }));
});

it.each([401, 423])('ignores stale workspace side effects after an account or server change (%i)', async status => {
  for (const switchOwner of [
    () => { fixture.token = 'next'; },
    () => { fixture.backend.BASE_URL = 'https://other.test'; },
  ]) {
    fixture.fetch.mockResolvedValueOnce({ status, body: { code: 'LIBRARY_LOCKED' } });
    const pending = complete();
    switchOwner();
    await expect(pending).rejects.toMatchObject({ status });
    expect(fixture.clearSession).not.toHaveBeenCalled();
    expect(fixture.dispatch).not.toHaveBeenCalled();
  }
});

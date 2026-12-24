import { afterEach, expect, it, vi } from 'vitest';
import { loginService } from './authService';
import { apiRequest } from './request/apiRequest';
import { ipcRequest } from './request/ipcRequest';
import { ApiResponseError } from './request/api-error';

const { log, clear, setToken } = vi.hoisted(() => ({ log: vi.fn(), clear: vi.fn(), setToken: vi.fn() }));
vi.mock('@/config/api', () => ({ API_CONFIG: { BASE_URL: '' } }));
vi.mock('@/utils/auth', () => ({
  auth: { getToken: () => null, getUsername: () => null, setToken, setUsername: vi.fn(), setUserInfo: vi.fn() },
}));
vi.mock('@/utils/runtimeLogger', () => ({ runtimeLogger: { debug: log, error: log, info: log, warn: log } }));
vi.mock('@/service/auth-session-release', () => ({ clearAuthSessionAndDisposeWorkspaces: clear }));
afterEach(() => { vi.unstubAllGlobals(); vi.clearAllMocks(); });

const marker = 'synthetic-login-marker';
const path = '/v1/auth/login';

function setup(ipc: boolean, body: unknown, status = 200) {
  const request = vi.fn(async () => ipc ? { body, status } : Response.json(body, { status }));
  vi.stubGlobal('window', ipc ? { electronAPI: { fetch: request } } : {});
  vi.stubGlobal('fetch', ipc ? vi.fn() : request);
  return request;
}

function expectPrivateLog() {
  const messages = JSON.stringify(log.mock.calls, (_, value) =>
    value instanceof Error ? { ...value, message: value.message } : value);
  expect(messages.includes(marker)).toBe(false);
}

for (const ipc of [true, false]) {
  const label = ipc ? 'IPC' : 'direct';
  const send = ipc ? ipcRequest : apiRequest;

  it(`${label} keeps the login result out of diagnostics and signs in once`, async () => {
    const request = setup(ipc, { data: { token: marker } });
    expect((await loginService.login('fixture', 'fixture')).success).toBe(true);
    expect(request).toHaveBeenCalledOnce();
    expect(setToken).toHaveBeenCalledWith(marker);
    expectPrivateLog();
  });

  it(`${label} keeps the 401 status and error details for the caller only`, async () => {
    setup(ipc, { code: 'A00200', message: marker, params: { detail: marker } }, 401);
    const error = await send(path, { method: 'POST' }).catch(reason => reason);
    expect(error).toBeInstanceOf(ApiResponseError);
    expect(error).toMatchObject({ status: 401, apiCode: 'A00200', apiDetails: { message: marker } });
    expect(clear).toHaveBeenCalledOnce();
    expectPrivateLog();
  });

  it(`${label} preserves the caller's transport error without logging its text or retrying`, async () => {
    const request = setup(ipc, {}).mockRejectedValueOnce(new Error(marker));
    expect(await loginService.login('fixture', 'fixture')).toEqual({ success: false, message: marker });
    expect(request).toHaveBeenCalledOnce();
    expect(setToken).not.toHaveBeenCalled();
    expectPrivateLog();
  });

  it(`${label} preserves ordinary request diagnostics`, async () => {
    const body = { result: 'ordinary' };
    setup(ipc, body);
    expect(await send('/v1/fixture')).toEqual(body);
    expect(log).toHaveBeenCalledWith(expect.any(String), body);
  });
}

it('keeps login diagnostics private even with a blank caller label', async () => {
  setup(true, { token: marker });
  await ipcRequest(path, { privateDiagnosticLabel: '' });
  expectPrivateLog();
});

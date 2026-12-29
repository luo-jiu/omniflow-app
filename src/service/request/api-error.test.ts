import { afterEach, expect, it, vi } from 'vitest';
import { fetchBrowserBookmarkTree, matchBrowserBookmark } from '@/features/embedded-browser/services/browser-bookmark.api';
import { runtimeLogger } from '@/utils/runtimeLogger';
import { getTranslator } from '@/shared/i18n';
import { LIBRARY_ACCESS_RECHECK_EVENT } from '@/shared/library-access-lock';
import { completeUploadSession } from '@/modules/upload-center/services/upload-session.api';
import { ApiResponseError } from './api-error';
import { apiRequest } from './apiRequest';
import { ipcRequest, ipcRequestBinary, ipcUpload, IpcRequestError } from './ipcRequest';
import { localizeApiError } from './localize-api-error';

const { clearSession } = vi.hoisted(() => ({ clearSession: vi.fn() }));
vi.mock('@/service/auth-session-release', () => ({ clearAuthSessionAndDisposeWorkspaces: clearSession }));
vi.mock('@/utils/auth', () => ({ auth: { getToken: () => 'fixture', getUsername: () => 'fixture' } }));
vi.mock('@/utils/runtimeLogger', () => ({ runtimeLogger: { debug: vi.fn(), warn: vi.fn(), error: vi.fn() } }));
afterEach(() => { vi.unstubAllGlobals(); clearSession.mockReset(); });

const legacyMessage = '同一目录下已存在同名节点';
const conflictBody = { code: 'A000001', message: legacyMessage, data: null, request_id: 'fixture-409' };
const renamePath = '/v1/nodes/2/rename';

function setup(status: number, body: unknown) {
  const bytes = Buffer.from(JSON.stringify(body));
  const headers = { 'content-type': 'application/json; charset=utf-8' };
  const fetchBinary = vi.fn(async () => ({ status, headers, receivedBytes: bytes.length, base64: bytes.toString('base64'), truncated: false }));
  const fetch = vi.fn(async () => ({ status, body, headers }));
  const win = Object.assign(new EventTarget(), { electronAPI: { fetch, fetchBinary, uploadFormData: fetch } });
  vi.stubGlobal('window', win);
  vi.stubGlobal('fetch', vi.fn(async () => new Response(bytes, { status, headers })));
  return { win, fetch };
}

it.each([
  [{ ...conflictBody, reason: 'NODE_NAME_CONFLICT' }, 'An item with this name already exists in this folder.'],
  [conflictBody, 'An item with this name already exists in this folder.'],
  [{ ...conflictBody, message: `${legacyMessage}。` }, "Couldn't rename the item."],
  [{ ...conflictBody, message: '节点版本已过期' }, "Couldn't rename the item."],
  [{ ...conflictBody, reason: 'FUTURE_CONFLICT' }, "Couldn't rename the item."],
])('classifies the HTTP 409 envelope independently of display language: %j', async (body, expected) => {
  setup(409, body);
  const error = await ipcRequest(renamePath).catch(error => error);
  expect(error).toBeInstanceOf(IpcRequestError);
  expect(error).toMatchObject({ status: 409, apiCode: 'A000001', apiDetails: { message: body.message, requestId: 'fixture-409' } });
  expect(error.message).toBe(`${body.message} (${renamePath})`);
  const t = getTranslator('en-US');
  expect(localizeApiError(error, t, t('request.rename.failed'))).toBe(`${expected} Request ID: fixture-409`);
});

it('maps a locked library to both languages and retains the access recheck event', async () => {
  const { win } = setup(423, { code: 'LIBRARY_LOCKED', message: '此仓库已锁定', data: null });
  const recheck = vi.fn();
  win.addEventListener(LIBRARY_ACCESS_RECHECK_EVENT, recheck);
  const error = await ipcRequest(renamePath).catch(error => error);
  expect(error).toMatchObject({ status: 423, apiCode: 'LIBRARY_LOCKED' });
  expect(localizeApiError(error, getTranslator('en-US'), 'fallback')).toBe('This library is locked.');
  expect(localizeApiError(error, getTranslator('zh-CN'), 'fallback')).toBe('仓库已锁定');
  expect(recheck).toHaveBeenCalledOnce();
  expect(clearSession).not.toHaveBeenCalled();
});

it('preserves the same reason and diagnostic through direct HTTP, proxy upload, upload completion and binary API reads', async () => {
  setup(409, { ...conflictBody, reason: 'NODE_NAME_CONFLICT', params: { name: '中文文件.txt' } });
  const details = { ...conflictBody, requestId: conflictBody.request_id, reason: 'NODE_NAME_CONFLICT', params: { name: '中文文件.txt' } };
  for (const run of [
    () => apiRequest(renamePath),
    () => ipcUpload('/v1/upload', '/fixture/avatar.png'),
    () => completeUploadSession({ uploadId: 'fixture-upload', clientOperationId: 'fixture-operation', parts: [] }),
  ]) {
    const error = await run().catch(error => error);
    expect(error).toBeInstanceOf(ApiResponseError);
    expect(error.apiDetails).toMatchObject({ code: details.code, message: details.message, reason: details.reason, requestId: details.requestId, params: details.params });
  }
  const binary = await ipcRequestBinary('/v1/thumbnail', 1024);
  expect(binary.apiDetails).toMatchObject({ reason: details.reason, requestId: details.requestId, params: details.params });
  expect(Buffer.from(binary.base64, 'base64').toString()).toContain('中文文件.txt');
});

it('keeps authentication cleanup and diagnostics for unauthorized IPC responses', async () => {
  setup(401, { code: 'A00200', message: 'token expired', data: null, request_id: 'fixture-401' });
  await expect(ipcRequest(renamePath)).rejects.toMatchObject({ status: 401, apiDetails: { message: 'token expired', requestId: 'fixture-401' } });
  expect(clearSession).toHaveBeenCalledWith({
    reason: `ipc auth expired ${renamePath}`,
    redirectToLogin: true,
    expectedSession: { token: 'fixture', username: 'fixture' },
  });
});

it('redacts bookmark response bodies, failures and auth release reasons without altering the match request', async () => {
  const visit = 'https://fixture.test/visit?query=PRIVATE-HISTORY-MARKER';
  vi.mocked(runtimeLogger.debug).mockClear();
  vi.mocked(runtimeLogger.error).mockClear();
  const network = setup(200, { data: { matched: true, bookmark: { url: visit } } });
  await expect(matchBrowserBookmark(visit)).resolves.toMatchObject({ matched: true, bookmark: { url: visit } });
  expect(network.fetch.mock.calls[0]).toContainEqual(expect.stringContaining(encodeURIComponent(visit)));
  setup(200, { data: [{ url: visit }] });
  await expect(fetchBrowserBookmarkTree()).resolves.toEqual([{ url: visit }]);

  for (const status of [400, 401]) {
    setup(status, { message: visit, params: { visited: visit } });
    await expect(matchBrowserBookmark(visit)).rejects.toMatchObject({ status });
    expect(runtimeLogger.error).toHaveBeenLastCalledWith(expect.any(String), { operation: 'browser-bookmarks', status });
  }
  expect(clearSession).toHaveBeenLastCalledWith({
    reason: 'ipc auth expired browser-bookmarks', redirectToLogin: true,
    expectedSession: { token: 'fixture', username: 'fixture' },
  });
  vi.stubGlobal('window', { electronAPI: { fetch: vi.fn().mockRejectedValue(new Error(visit)) } });
  await expect(matchBrowserBookmark(visit)).rejects.toThrow();
  expect(runtimeLogger.error).toHaveBeenLastCalledWith(expect.any(String), { operation: 'browser-bookmarks', status: undefined });
  expect(JSON.stringify(vi.mocked(runtimeLogger.debug).mock.calls)).not.toContain('PRIVATE-HISTORY-MARKER');
});

it('does not follow redirects or accept preview and failed responses on private activity routes', async () => {
  const path = '/v1/activity/marks';
  const opts = { requireCommittedResponse: true, privateDiagnosticLabel: 'personal activity' };
  const ok = { code: '0', data: { groups: [], hasMore: false } };
  const { fetch } = setup(200, ok);
  await expect(ipcRequest(path, opts)).resolves.toEqual(ok);
  expect(fetch).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ redirect: 'error' }));
  fetch.mockResolvedValueOnce({ status: 200, body: ok,
    headers: { 'content-type': 'application/json', ...{ 'X-OmniFlow-Dry-Run': 'true' } } });
  await expect(ipcRequest(path, opts)).rejects.toMatchObject({ status: 200 });
  setup(302, ok);
  await expect(ipcRequest(path, opts)).rejects.toMatchObject({ status: 302 });
  setup(200, { ...ok, code: 'ERROR' });
  await expect(ipcRequest(path, opts)).rejects.toMatchObject({ status: 200 });
});

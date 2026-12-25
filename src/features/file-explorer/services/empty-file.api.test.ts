import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { LIBRARY_ACCESS_RECHECK_EVENT } from '@/shared/library-access-lock';
import { resolveApiFailureKind } from '@/service/request/api-error';
import {
  createEmptyFile, EmptyFileChangedError, EmptyFileResultUnknownError,
  lookupEmptyFile, newEmptyFileOperationId,
} from './empty-file.api';

const mocks = vi.hoisted(() => ({
  fetch: vi.fn(), clear: vi.fn(), dispatch: vi.fn(), publish: vi.fn(), capture: vi.fn(),
}));
vi.mock('@/config/api', () => ({ API_CONFIG: { BASE_URL: 'https://fixture.test/api' } }));
vi.mock('@/utils/auth', () => ({ auth: { getToken: () => 'fixture', getUsername: () => 'tester' } }));
vi.mock('@/service/auth-session-release', () => ({ clearAuthSessionAndDisposeWorkspaces: mocks.clear }));
vi.mock('@/service/library-window-changes', () => ({
  captureLibraryWindowScope: mocks.capture, publishLibraryWindowChange: mocks.publish,
}));

const input = {
  libraryId: 42, parentId: 7, name: 'draft ', ext: 'TS', storageProvider: 'store',
  clientOperationId: 'ef1-1800000000000-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
};
const file = {
  id: 9, libraryId: 42, parentId: 7, name: 'draft ', ext: 'TS', type: 'file',
  storageKey: 'object-key', storageBucket: 'bucket', storageProvider: 'store', mimeType: 'text/plain; charset=utf-8',
};
const created = { ...input, state: 'committed', replayed: false, node: file };
const recorded = { ...created, replayed: true };
const live = { ...file, fileSize: 0, updatedAt: '2026-12-25T11:20:00Z' };
const missing = { ...input, state: 'uncommitted', replayed: false };
const ok = (data: unknown) => ({ status: 200, body: { code: '0', request_id: 'ref', data } });
const path = 'https://fixture.test/api/v1/nodes/empty-file';
const routes = () => mocks.fetch.mock.calls.map(([url, opts]) => [opts.method, url]);
const post = ['POST', path];
const lookup = ['POST', path + '/status'];
const detail = ['GET', 'https://fixture.test/api/v1/nodes/9'];
const current = () => true;

beforeEach(() => {
  vi.resetAllMocks();
  mocks.capture.mockReturnValue('original');
  vi.stubGlobal('window', { electronAPI: { fetch: mocks.fetch }, dispatchEvent: mocks.dispatch });
});
afterEach(() => vi.unstubAllGlobals());

it('creates an operation ID with a timestamp and fresh randomness', () => {
  const now = Date.now();
  const first = newEmptyFileOperationId();
  expect(first).toMatch(/^ef1-\d{13}-[0-9a-f]{32}$/);
  expect(Number(first.split('-')[1])).toBeGreaterThanOrEqual(now);
  expect(newEmptyFileOperationId()).not.toBe(first);
});

it('publishes tree and content only after a bound receipt without a second write', async () => {
  mocks.fetch.mockResolvedValueOnce(ok(created));
  await expect(createEmptyFile(input, current)).resolves.toEqual({ ...file, fileSize: 0 });
  expect(routes()).toEqual([post]);
  expect(mocks.fetch.mock.calls[0][1]).toEqual({
    method: 'POST', redirect: 'error', timeoutMs: 60_000, body: JSON.stringify(input),
    headers: { Authorization: 'Bearer fixture', username: 'tester', 'Content-Type': 'application/json' },
  });
  expect(mocks.capture).toHaveBeenCalledWith(input.libraryId);
  expect(mocks.publish.mock.calls).toEqual([
    ['original', { kind: 'tree' }], ['original', { kind: 'content', nodeId: file.id }],
  ]);
});

it('accepts an omitted node extension only for a confirmed empty extension', async () => {
  const noExt = { ...input, ext: '' };
  mocks.fetch.mockResolvedValueOnce(ok({ ...created, ext: '', node: { ...file, ext: undefined } }));
  await expect(createEmptyFile(noExt, current)).resolves.toMatchObject({ id: 9 });
});

it.each([undefined, null, {}, { ...ok(created), status: 500 }, { ...ok(created), status: 408 },
  { ...ok(created), status: 307 }, { ...ok(created), status: 308 },
  { ...ok(created), status: 409 }, { status: 410, body: { code: 'A000001' } },
  { ...ok(created), status: 429 }, { ...ok(created), status: 302 }, { status: 200, body: { data: created } },
  { ...ok(created), headers: { 'x-omniflow-dry-run': ['true'] } }, ok({ dryRun: true, result: created }),
  ok(null), ok({}), ok({ ...created, node: {} }), ok({ ...created, replayed: undefined }),
])('reconciles an ambiguous response once using the same operation and current detail %#', async response => {
  mocks.fetch.mockResolvedValueOnce(response).mockResolvedValueOnce(ok(recorded)).mockResolvedValueOnce(ok(live));
  await expect(createEmptyFile(input, current)).resolves.toEqual(live);
  expect(routes()).toEqual([post, lookup, detail]);
  expect(JSON.parse(mocks.fetch.mock.calls[1][1].body)).toEqual(input);
  expect(mocks.fetch.mock.calls.map(([, options]) => options.redirect)).toEqual(['error', 'error', 'error']);
  expect(mocks.fetch.mock.calls[2][1].headers['Cache-Control']).toContain('no-cache');
  expect(mocks.publish).toHaveBeenCalledTimes(2);
});

it('keeps a timed-out operation uncertain even if the lookup saw no record yet', async () => {
  const copy = { ...input };
  mocks.fetch.mockRejectedValueOnce(Error('ERR_TIMED_OUT')).mockResolvedValueOnce(ok(missing));
  const pending = createEmptyFile(copy, current);
  copy.name = 'later';
  await expect(pending).rejects.toBeInstanceOf(EmptyFileResultUnknownError);
  expect(routes()).toEqual([post, lookup]);
  expect(mocks.fetch.mock.calls[1][1].body).toEqual(JSON.stringify(input));
  expect(mocks.publish).not.toHaveBeenCalled();
  mocks.fetch.mockResolvedValueOnce(ok(missing));
  await expect(lookupEmptyFile(input, current)).resolves.toBeNull();
  expect(routes()).toEqual([post, lookup, lookup]);
});

it('does not downgrade on a legacy server and preserves a structured name conflict', async () => {
  mocks.fetch.mockResolvedValueOnce({ status: 404, body: 'old server' });
  await expect(createEmptyFile(input, current)).rejects.toMatchObject({ status: 404 });
  mocks.fetch.mockResolvedValueOnce({ status: 409, body: { code: 'A000001', reason: 'NODE_NAME_CONFLICT', request_id: 'ref' } });
  const conflict = await createEmptyFile(input, current).catch(error => error);
  expect(resolveApiFailureKind(conflict)).toBe('node-name-conflict');
  expect(conflict.apiDetails.requestId).toBe('ref');
  expect(routes()).toEqual([post, post]);
  expect(mocks.publish).not.toHaveBeenCalled();
});

it('never treats an absent, expired or mismatched status as permission to resubmit', async () => {
  const mismatches = [
    { clientOperationId: 'other' }, { libraryId: 2 }, { parentId: 8 }, { name: 'other' },
    { ext: undefined }, { ext: 'ts' }, { storageProvider: 'elsewhere' }, { state: 'validated' }, { replayed: 'false' },
  ];
  const badNodes = [
    { id: 0 }, { id: '9' }, { id: 7 }, { id: 2 ** 53 }, { type: 'dir' }, { name: 'other' }, { ext: '' },
    { parentId: 9 }, { libraryId: 43 }, { storageKey: '  ' }, { storageProvider: 'other' },
    { storageBucket: '' }, { mimeType: 'video/mp2t' }, { fileSize: 5 }, { fileSize: null },
  ];
  const responses = [
    { status: 404 }, { status: 410 }, { status: 500 }, ok(created), ok({ ...missing, node: file }),
    ok({ ...missing, replayed: true }), ...mismatches.map(patch => ok({ ...missing, ...patch })),
    ...badNodes.map(patch => ok({ ...recorded, node: { ...file, ...patch } })),
  ];
  for (const response of responses) {
    mocks.fetch.mockResolvedValueOnce(response);
    await expect(lookupEmptyFile(input, current)).rejects.toBeInstanceOf(EmptyFileResultUnknownError);
  }
  expect(routes()).toEqual(responses.map(() => lookup));
  expect(mocks.publish).not.toHaveBeenCalled();
});

it('never retries, deletes or announces a historical snapshot after a change or failed detail read', async () => {
  for (const detailResult of [
    { status: 404 }, ok({}), ok(file), ok({ ...live, id: 10 }), ok({ ...live, parentId: 8 }),
    ok({ ...live, name: 'renamed' }), ok({ ...live, storageKey: 'other' }), ok({ ...live, fileSize: 17 }),
    ok({ ...live, storageBucket: 'other' }), ok({ ...live, storageBucketInferred: true }),
  ]) {
    mocks.fetch.mockClear().mockResolvedValueOnce(ok(recorded)).mockResolvedValueOnce(detailResult);
    await expect(createEmptyFile(input, current)).rejects.toBeInstanceOf(EmptyFileChangedError);
    expect(routes()).toEqual([post, detail]);
  }
  mocks.fetch.mockClear().mockResolvedValueOnce(ok(recorded)).mockRejectedValueOnce(Error('offline'));
  await expect(lookupEmptyFile(input, current)).rejects.toBeInstanceOf(EmptyFileChangedError);
  expect(routes()).toEqual([lookup, detail]);
  expect(mocks.publish).not.toHaveBeenCalled();
});

it('does not use a replacement session after a late success, rejection or auth response', async () => {
  let active = false;
  const owner = () => active;
  await expect(createEmptyFile(input, owner)).rejects.toThrow();
  expect(routes()).toEqual([]);
  for (const response of [ok(created), ok(recorded), { status: 401 }, { status: 423, body: { code: 'LIBRARY_LOCKED' } }, null]) {
    active = true;
    mocks.fetch.mockClear().mockResolvedValueOnce(response);
    const pending = createEmptyFile(input, owner);
    active = false;
    await expect(pending).rejects.toThrow();
    expect(routes()).toEqual([post]);
  }
  expect(mocks.clear).not.toHaveBeenCalled();
  expect(mocks.dispatch).not.toHaveBeenCalled();
  expect(mocks.publish).not.toHaveBeenCalled();
});

it('uses the existing session and lock checks for current 401 and 423 responses', async () => {
  mocks.fetch.mockResolvedValueOnce({ status: 401 });
  await expect(createEmptyFile(input, current)).rejects.toMatchObject({ status: 401 });
  expect(mocks.clear).toHaveBeenCalledWith(expect.objectContaining({ expectedSession: { token: 'fixture', username: 'tester' } }));
  mocks.fetch.mockResolvedValueOnce({ status: 423, body: { code: 'LIBRARY_LOCKED' } });
  await expect(createEmptyFile(input, current)).rejects.toMatchObject({ status: 423 });
  expect(mocks.dispatch.mock.calls[0][0].type).toBe(LIBRARY_ACCESS_RECHECK_EVENT);
  expect(routes()).toEqual([post, post]);
});

it('does not retry a failed lookup after a lost write response', async () => {
  mocks.fetch.mockRejectedValueOnce(Error('offline')).mockRejectedValueOnce(Error('still offline'));
  await expect(createEmptyFile(input, current)).rejects.toBeInstanceOf(EmptyFileResultUnknownError);
  expect(routes()).toEqual([post, lookup]);
  expect(mocks.publish).not.toHaveBeenCalled();
});

it('stops between reconciliation and the fresh read, and ignores a late detail response', async () => {
  let active = true;
  const owner = () => active;
  mocks.fetch.mockRejectedValueOnce(Error('timeout')).mockImplementationOnce(() => {
    active = false;
    return ok(recorded);
  });
  await expect(createEmptyFile(input, owner)).rejects.toThrow();
  expect(routes()).toEqual([post, lookup]);
  active = true;
  mocks.fetch.mockClear().mockResolvedValueOnce(ok(recorded)).mockImplementationOnce(() => {
    active = false;
    return ok(live);
  });
  await expect(lookupEmptyFile(input, owner)).rejects.toThrow();
  expect(routes()).toEqual([lookup, detail]);
  expect(mocks.publish).not.toHaveBeenCalled();
});

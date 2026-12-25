import { afterEach, expect, it, vi } from 'vitest';
import { uploadLocalPathAndCreateNode } from '@/features/file-explorer/services/file.api';
import { auth } from '@/utils/auth';
import { captureUploadOwner } from './upload-owner';
import { createCompletionOperationId, recheckDirectUpload, UploadCommitUnknownError } from './upload-direct';

const publish = vi.hoisted(() => vi.fn());
vi.mock('@/utils/runtimeLogger', () => ({ runtimeLogger: { warn: vi.fn() } }));
vi.mock('@/service/library-window-changes', () => ({
  captureLibraryWindowScope: (id: number) => 'scope-' + id, publishLibraryWindowChange: publish,
}));

const session = { uploadId: 'session', storageKey: 'key', mode: 'single', partSize: 4, totalParts: 1 };
const node = { id: 10, type: 'file', name: 'copy (1)', ext: 'txt', libraryId: 3, parentId: 8, storageKey: 'key', fileSize: 4 };
const ok = (data: unknown) => ({ status: 200, body: { code: '0', data } });

function fixture() {
  vi.stubGlobal('localStorage', { getItem: () => null });
  const token = vi.spyOn(auth, 'getToken').mockReturnValue('fixture');
  const owner = captureUploadOwner();
  const init = vi.fn().mockResolvedValue(ok(session));
  const sign = vi.fn().mockResolvedValue(ok({ parts: [{ partNumber: 1, url: 'https://storage.invalid' }] }));
  const send = vi.fn().mockResolvedValue({ etag: 'ok', sourceSize: 4, sourceVersion: 'version' });
  const complete = vi.fn().mockResolvedValue(ok(node));
  const status = vi.fn().mockResolvedValue(ok({ state: 'unknown' }));
  const abort = vi.fn().mockResolvedValue({ status: 204 });
  const info = vi.fn().mockResolvedValue({ filePath: 'stage', name: 'copy.txt', size: 4 });
  const fetch = vi.fn(async (url: string, options: { method: string; body?: string; redirect?: string }) => {
    const body = options.body && JSON.parse(options.body);
    if (url.endsWith('/init')) return init(body);
    if (url.endsWith('/parts/sign')) return sign(body);
    if (url.endsWith('/complete')) return complete(body);
    if (url.includes('/complete/status?')) return status(new URL(url).searchParams.get('clientOperationId'));
    if (options.method === 'DELETE') return abort();
    throw new Error('unexpected upload endpoint');
  });
  vi.stubGlobal('window', { electronAPI: {
    fetch, getTempImportFileInfo: info, uploadPresignedPut: send, uploadAbort: abort,
  } });
  const clientOperationId = createCompletionOperationId();
  const run = (options?: Parameters<typeof uploadLocalPathAndCreateNode>[3]) => uploadLocalPathAndCreateNode('stage', 8, 3, {
    strictParent: true, assertCurrent: owner.assert, clientOperationId, conflictPolicy: 'auto_rename', ...options,
  });
  return { info, init, sign, send, complete, status, abort, run, fetch, token, owner, clientOperationId };
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  publish.mockClear();
});

it('binds the directory before upload, accepts auto-rename and needs no follow-up on success', async () => {
  const f = fixture();
  await expect(f.run()).resolves.toEqual(node);
  expect(f.init).toHaveBeenCalledWith({ libraryId: 3, parentId: 8, strictParent: true, fileName: 'copy.txt', fileSize: 4 });
  expect(f.complete).toHaveBeenCalledWith({
    uploadId: session.uploadId, clientOperationId: f.clientOperationId, conflictPolicy: 'auto_rename', parts: [],
  });
  expect(f.fetch.mock.calls.map(([, opts]) => opts.redirect)).toEqual(['error', undefined, 'error']);
  expect(f.send).toHaveBeenCalledOnce();
  expect(f.status).not.toHaveBeenCalled();
  expect(publish.mock.calls).toEqual([['scope-3', { kind: 'tree' }]]);
});

it('retains the original loose receipt and parent defaults for other staged uploads', async () => {
  const f = fixture();
  f.complete.mockResolvedValueOnce({ status: 200, body: { data: { id: 11 } } });
  await expect(uploadLocalPathAndCreateNode('stage', 8, 3)).resolves.toEqual({ id: 11, type: 'file' });
  expect(f.init.mock.calls[0][0]).not.toHaveProperty('strictParent');
  expect(f.fetch.mock.calls.every(([, opts]) => opts.redirect === undefined)).toBe(true);
});

it('stops before init on a session change during file info, or a rewritten staging name', async () => {
  const f = fixture();
  await expect(uploadLocalPathAndCreateNode('stage', 0, 3, { strictParent: true })).rejects.toThrow();
  const pending = f.run();
  f.token.mockReturnValue('replacement');
  await expect(pending).rejects.toThrow();
  f.token.mockReturnValue('fixture');
  await expect(f.run({ expectedFileName: 'different.txt' })).rejects.toThrow();
  expect(f.info).toHaveBeenCalledTimes(2);
  expect(f.fetch).not.toHaveBeenCalled();
  expect(f.send).not.toHaveBeenCalled();
});

it('refuses a stale form after signing without sending any bytes', async () => {
  const f = fixture();
  let active = true;
  f.sign.mockImplementationOnce(() => {
    active = false;
    return ok({ parts: [{ partNumber: 1, url: 'https://storage.invalid' }] });
  });
  await expect(f.run({ assertCurrent: () => { if (!active) throw new Error('closed'); } })).rejects.toThrow('closed');
  expect(f.send).not.toHaveBeenCalled();
  expect(f.complete).not.toHaveBeenCalled();
  expect(f.abort).toHaveBeenCalledTimes(2);
});

it('only rechecks the original operation after an unknown result and a failed status query', async () => {
  const f = fixture();
  f.complete.mockRejectedValueOnce(new Error('response lost'));
  f.status.mockResolvedValueOnce(ok({ state: 'unknown' }))
    .mockRejectedValueOnce(new Error('timeout'))
    .mockResolvedValueOnce(ok({ state: 'committed', node }));
  const error = await f.run().catch((err: unknown) => err);
  expect(error).toBeInstanceOf(UploadCommitUnknownError);
  if (!(error instanceof UploadCommitUnknownError)) throw new Error('expected uncertain commit');
  await expect(recheckDirectUpload(error, f.owner.assert)).rejects.toBe(error);
  expect(publish).not.toHaveBeenCalled();
  await expect(recheckDirectUpload(error, f.owner.assert)).resolves.toEqual(node);
  expect([f.info, f.init, f.send, f.complete, f.status, f.abort, publish].map(mock => mock.mock.calls.length))
    .toEqual([1, 1, 1, 1, 3, 0, 1]);
  expect(f.status.mock.calls).toEqual(Array(3).fill([f.clientOperationId]));
  expect(f.fetch.mock.calls.slice(-3).every(([, opts]) => opts.method === 'GET' && opts.redirect === 'error')).toBe(true);
});

it.each([
  { id: 8 }, { id: '10' }, { type: 'dir' }, { libraryId: 2 }, { parentId: 2 },
  { storageKey: 'other' }, { name: '' }, { fileSize: 5 },
])('rejects a mismatched initial receipt and a mismatched committed status %j', async patch => {
  const f = fixture();
  const wrong = { ...node, ...patch };
  f.complete.mockResolvedValueOnce(ok(wrong));
  f.status.mockResolvedValueOnce(ok({ state: 'committed', node: wrong }));
  await expect(f.run()).rejects.toMatchObject({ name: 'UploadCommitUnknownError', clientOperationId: f.clientOperationId });
  expect(f.status).toHaveBeenCalledWith(f.clientOperationId);
  expect(f.abort).not.toHaveBeenCalled();
  expect(publish).not.toHaveBeenCalled();
});

it.each([
  ok({ state: 'uncommitted', node }),
  { ...ok({ state: 'committed', node }), headers: { 'X-Omniflow-Dry-Run': 'true' } },
  { status: 403 },
])('does not treat a pending, preview or denied lookup as a terminal result %#', async status => {
  const f = fixture();
  f.complete.mockResolvedValueOnce({ status: 200, body: { code: 'failure', data: node } });
  f.status.mockResolvedValueOnce(status);
  await expect(f.run()).rejects.toBeInstanceOf(UploadCommitUnknownError);
  expect(f.abort).not.toHaveBeenCalled();
  expect(publish).not.toHaveBeenCalled();
});

it('does not announce, reconcile or abort after the login changes during complete', async () => {
  const f = fixture();
  f.complete.mockImplementationOnce(() => {
    f.token.mockReturnValue('replacement');
    return ok(node);
  });
  await expect(f.run()).rejects.toBeInstanceOf(UploadCommitUnknownError);
  expect(f.status).not.toHaveBeenCalled();
  expect(f.abort).not.toHaveBeenCalled();
  expect(publish).not.toHaveBeenCalled();
});

it.each([{ strictParent: false }, { storageKey: '' }])('stops before signing if init rejects the destination %j', async patch => {
  const f = fixture();
  f.init.mockResolvedValueOnce(ok({ ...session, ...patch }));
  await expect(f.run()).rejects.toThrow();
  expect(f.sign).not.toHaveBeenCalled();
  expect(f.send).not.toHaveBeenCalled();
  expect(f.complete).not.toHaveBeenCalled();
});

it('accepts a matching status after a malformed complete but does not unwrap unrelated nested data', async () => {
  const f = fixture();
  f.complete.mockResolvedValueOnce(ok({}));
  f.status.mockResolvedValueOnce(ok({ state: 'committed', node: { ...node, data: { id: 999 } } }));
  await expect(f.run()).resolves.toMatchObject({ id: node.id, parentId: node.parentId });
  expect(f.status).toHaveBeenCalledWith(f.clientOperationId);
  expect(publish).toHaveBeenCalledOnce();
  expect(f.abort).not.toHaveBeenCalled();
});

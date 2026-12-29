import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { CollectorFailure } from '@/shared/chrome-collector';
import { uploadManager } from '@/utils/uploadManager';
import { reconcileCollectedImage, uploadCollectedImage } from './upload';

const fixture = vi.hoisted(() => ({
  backend: { BASE_URL: 'https://fixture.invalid' }, userId: 12, session: 'fixture',
  notify: vi.fn(), publish: vi.fn(), fetch: vi.fn(), put: vi.fn(), abort: vi.fn(), unsubscribe: vi.fn(),
}));
vi.mock('@/config/api', () => ({ API_CONFIG: fixture.backend }));
vi.mock('@/utils/auth', () => ({ auth: {
  getToken: () => fixture.session, getUsername: () => 'fixture', getUserInfo: () => ({ id: fixture.userId }),
} }));
vi.mock('@/utils/runtimeLogger', () => ({ runtimeLogger: { warn: vi.fn() } }));
vi.mock('@/service/auth-session-release', () => ({ clearAuthSessionAndDisposeWorkspaces: vi.fn() }));
vi.mock('@/features/file-explorer/services/node-mutation-events', () => ({ notifyLibraryNodesMutated: fixture.notify }));

const image = { filePath: '/fixture/staged.png', fileName: 'image.png', mimeType: 'image/png', size: 4, cleanupPath: '/fixture' };
const target = { libraryId: 42, parentId: 63 };
const operationId = 'chrome-fixture';
const proof = { uploadId: 'upload-a', storageKey: 'fixture/key', fileSize: image.size };
const node = { ...target, id: 81, type: 'file', name: 'image (2).png', storageKey: proof.storageKey, fileSize: image.size };
const saved = { state: 'saved', nodeId: node.id, fileName: node.name };
const pending = { state: 'unknown', proof };
const ok = <T>(data: T) => ({ status: 200, body: { code: '0', data } });
const init = () => ok({ ...proof, mode: 'single', partSize: image.size, totalParts: 1 });
const sign = () => ok({ parts: [{ partNumber: 1, url: 'https://storage.invalid/test' }] });
const putResult = { sourceVersion: 'v1', sourceSize: image.size, etag: 'etag' };
const checkTarget = vi.fn(async () => {});
const onProgress = vi.fn();
const args = () => ({ image, target, operationId, signal: new AbortController().signal, checkTarget, onProgress });
const statusPath = '/v1/upload/complete/status?clientOperationId=' + operationId;
const paths = () => fixture.fetch.mock.calls.map(([url]) => new URL(url).pathname + new URL(url).search);

beforeEach(() => {
  vi.resetAllMocks();
  fixture.userId = 12;
  fixture.session = 'fixture';
  fixture.backend.BASE_URL = 'https://fixture.invalid';
  fixture.put.mockResolvedValue(putResult);
  fixture.abort.mockResolvedValue(undefined);
  vi.stubGlobal('localStorage', {});
  vi.stubGlobal('window', {
    BroadcastChannel: class { postMessage = fixture.publish; close() {} },
    electronAPI: {
      fetch: fixture.fetch, uploadPresignedPut: fixture.put, uploadAbort: fixture.abort,
      onUploadProgress: () => fixture.unsubscribe,
    },
  });
});
afterEach(() => {
  uploadManager.setMaxConcurrent(10);
  uploadManager.clearTaskRecords();
  vi.unstubAllGlobals();
});

it('binds the original destination and operation, then refreshes the parent using the server-renamed receipt', async () => {
  fixture.fetch.mockResolvedValueOnce(init()).mockResolvedValueOnce(sign()).mockResolvedValueOnce(ok(node));
  const input = { ...args(), target: { ...target }, image: { ...image } };
  const run = uploadCollectedImage(input);
  input.target.parentId++;
  input.image.filePath = '/fixture/other';
  await expect(run).resolves.toEqual(saved);
  expect(checkTarget).toHaveBeenCalledTimes(2);
  expect(paths()).toEqual(['/v1/upload/init', '/v1/upload/parts/sign', '/v1/upload/complete']);
  const [start, , complete] = fixture.fetch.mock.calls.map(([, options]) => options);
  expect(JSON.parse(start.body)).toEqual({ ...target, strictParent: true, fileName: image.fileName, fileSize: 4, contentType: 'image/png' });
  expect(fixture.put).toHaveBeenCalledWith(expect.objectContaining({ filePath: image.filePath }));
  expect(JSON.parse(complete.body)).toEqual({ uploadId: proof.uploadId, clientOperationId: operationId, conflictPolicy: 'auto_rename', parts: [] });
  expect(start.redirect).toBe('error');
  expect(complete.redirect).toBe('error');
  expect(onProgress.mock.calls).toEqual([[0], [99], [100]]);
  expect(fixture.notify.mock.calls).toEqual([[{
    accountScope: 'user:12', backendScope: fixture.backend.BASE_URL, libraryId: target.libraryId, affectedParentIds: [target.parentId],
  }]]);
  expect(fixture.publish).toHaveBeenCalledOnce();
  expect(fixture.unsubscribe).toHaveBeenCalledOnce();
});

it('renders the server file extension when the receipt separates the name and extension', async () => {
  fixture.fetch.mockResolvedValueOnce(init()).mockResolvedValueOnce(sign())
    .mockResolvedValueOnce(ok({ ...node, name: 'image (2)', ext: 'png' }));
  await expect(uploadCollectedImage(args())).resolves.toEqual(saved);
});

it('retains the original proof and queries only that operation after an ambiguous commit', async () => {
  fixture.fetch.mockResolvedValueOnce(init()).mockResolvedValueOnce(sign())
    .mockResolvedValueOnce({ status: 503 }).mockResolvedValueOnce(ok({ state: 'uncommitted' }));
  await expect(uploadCollectedImage(args())).resolves.toEqual(pending);
  expect(uploadManager.retryTask(uploadManager.getTasks()[0].id)).toBeNull();
  expect(fixture.notify).not.toHaveBeenCalled();
  expect(fixture.abort).not.toHaveBeenCalled();
  expect(onProgress).not.toHaveBeenCalledWith(100);
  fixture.fetch.mockResolvedValueOnce(ok({ state: 'committed', node }));
  await expect(reconcileCollectedImage(target, operationId, proof)).resolves.toEqual(saved);
  expect(paths()).toEqual(['/v1/upload/init', '/v1/upload/parts/sign', '/v1/upload/complete', statusPath, statusPath]);
  expect(fixture.fetch.mock.lastCall?.[1]).toMatchObject({
    method: 'GET', redirect: 'error', headers: { 'Cache-Control': 'no-cache, no-store' },
  });
  expect(fixture.put).toHaveBeenCalledOnce();
  expect(fixture.notify).toHaveBeenCalledOnce();
  expect(fixture.publish).toHaveBeenCalledOnce();
});

it.each([
  { libraryId: 43 }, { parentId: 1 }, { storageKey: 'other' }, { fileSize: 5 }, { type: 'dir' }, { id: 63 }, { name: ' ' },
])('cannot acknowledge a mismatched receipt %o even when the file name agrees', async mismatch => {
  const wrong = { ...node, ...mismatch };
  fixture.fetch.mockResolvedValueOnce(init()).mockResolvedValueOnce(sign())
    .mockResolvedValueOnce(ok(wrong)).mockResolvedValueOnce(ok({ state: 'committed', node: wrong }));
  await expect(uploadCollectedImage(args())).resolves.toEqual(pending);
  expect(paths().at(-1)).toBe(statusPath);
  expect(fixture.notify).not.toHaveBeenCalled();
  expect(fixture.publish).not.toHaveBeenCalled();
  expect(fixture.abort).not.toHaveBeenCalled();
});

it('does not change the default upload contract for older queue clients', async () => {
  fixture.fetch.mockResolvedValueOnce(ok({ mode: 'single', uploadId: 'legacy', partSize: 4, totalParts: 1 }))
    .mockResolvedValueOnce(sign()).mockResolvedValueOnce(ok({ id: 90 }));
  const file = { name: image.fileName, path: image.filePath, size: image.size } as File & { path: string };
  const batch = uploadManager.createBatch([{ file, ...target }]);
  await expect(batch.terminal).resolves.toBe('completed');
  expect(fixture.fetch.mock.calls[0][1]).not.toHaveProperty('redirect');
  const [start, , complete] = fixture.fetch.mock.calls.map(([, options]) => JSON.parse(options.body));
  expect(start).not.toHaveProperty('strictParent');
  expect(complete.clientOperationId).toBeTruthy();
  expect(complete.clientOperationId).not.toBe(operationId);
});

it.each(['', ' '.repeat(2), 'x'.repeat(129), 'é'.repeat(65)])('rejects a missing or overlength operation before enqueue', async id => {
  await expect(uploadCollectedImage({ ...args(), operationId: id })).resolves.toEqual({ state: 'failed', error: 'uploadFailed' });
  expect(uploadManager.getTasks()).toHaveLength(0);
  expect(fixture.fetch).not.toHaveBeenCalled();
});

it('rechecks access after transferring the staged image and does not complete into an invalid target', async () => {
  fixture.fetch.mockResolvedValueOnce(init()).mockResolvedValueOnce(sign()).mockResolvedValueOnce({ status: 204 });
  checkTarget.mockResolvedValueOnce(undefined).mockRejectedValueOnce(new CollectorFailure('targetInvalid'));
  await expect(uploadCollectedImage(args())).resolves.toEqual({ state: 'failed', error: 'targetInvalid' });
  expect(paths()).toEqual(['/v1/upload/init', '/v1/upload/parts/sign', '/v1/upload/upload-a']);
  expect(fixture.fetch.mock.lastCall?.[1].method).toBe('DELETE');
  expect(fixture.put).toHaveBeenCalledOnce();
  expect(fixture.notify).not.toHaveBeenCalled();
});

it('prevents upload to a server explicitly ignoring the parent contract', async () => {
  fixture.fetch.mockResolvedValueOnce(ok({ ...init().body.data, strictParent: false })).mockResolvedValueOnce({ status: 204 });
  await expect(uploadCollectedImage(args())).resolves.toEqual({ state: 'failed', error: 'uploadFailed' });
  expect(fixture.put).not.toHaveBeenCalled();
});

it('reconciles a lost response by the original operation even when cancelled in flight', async () => {
  const controller = new AbortController();
  fixture.fetch.mockResolvedValueOnce(init()).mockResolvedValueOnce(sign())
    .mockImplementationOnce(async () => { controller.abort(); throw new Error('connection lost'); })
    .mockResolvedValueOnce(ok({ state: 'committed', node }));
  await expect(uploadCollectedImage({ ...args(), signal: controller.signal })).resolves.toEqual(saved);
  expect(paths()).toEqual(['/v1/upload/init', '/v1/upload/parts/sign', '/v1/upload/complete', statusPath]);
  expect(fixture.put).toHaveBeenCalledOnce();
  expect(fixture.abort).not.toHaveBeenCalled();
});

it('cancels before completion without allowing late data to generate a receipt', async () => {
  const controller = new AbortController();
  fixture.fetch.mockResolvedValueOnce(init()).mockResolvedValueOnce(sign()).mockResolvedValueOnce({ status: 204 });
  fixture.put.mockImplementationOnce(async () => { controller.abort(); return putResult; });
  await expect(uploadCollectedImage({ ...args(), signal: controller.signal })).resolves.toEqual({ state: 'cancelled' });
  expect(fixture.abort).toHaveBeenCalledWith(proof.uploadId);
  expect(paths()).not.toContain('/v1/upload/complete');
  expect(fixture.notify).not.toHaveBeenCalled();
  expect(onProgress).not.toHaveBeenCalledWith(100);
});

it('drops a cancelled queued task and prevents a second queued image from running under a new account', async () => {
  uploadManager.setMaxConcurrent(1);
  let resume!: (response: unknown) => void;
  const gate = new Promise(resolve => { resume = resolve; });
  fixture.fetch.mockReturnValueOnce(gate);
  const first = uploadCollectedImage(args());
  const controller = new AbortController();
  const cancelled = uploadCollectedImage({ ...args(), operationId: 'chrome-second', signal: controller.signal });
  const stale = uploadCollectedImage({ ...args(), operationId: 'chrome-third' });
  await vi.waitFor(() => expect(uploadManager.getSummary()).toMatchObject({ uploading: 1, queued: 2 }));
  controller.abort();
  await expect(cancelled).resolves.toEqual({ state: 'cancelled' });
  fixture.session = 'next-fixture';
  resume(init());
  const changed = { state: 'failed', error: 'sessionChanged' };
  await expect(first).resolves.toEqual(changed);
  await expect(stale).resolves.toEqual(changed);
  expect(paths()).toEqual(['/v1/upload/init']);
  expect(fixture.put).not.toHaveBeenCalled();
});

it('retains proof but hides the node when the owner changes during commit or a later recheck', async () => {
  fixture.fetch.mockResolvedValueOnce(init()).mockResolvedValueOnce(sign())
    .mockImplementationOnce(async () => { fixture.session = 'next-fixture'; return ok(node); })
    .mockImplementationOnce(async () => { fixture.userId++; return ok({ state: 'committed', node }); });
  await expect(uploadCollectedImage(args())).resolves.toEqual(pending);
  fixture.session = 'fixture';
  await expect(reconcileCollectedImage(target, operationId, proof)).resolves.toEqual(pending);
  expect(paths()).toEqual(['/v1/upload/init', '/v1/upload/parts/sign', '/v1/upload/complete', statusPath]);
  expect(fixture.notify).not.toHaveBeenCalled();
  expect(fixture.publish).not.toHaveBeenCalled();
});

it.each([
  { status: 403 }, { status: 410 }, ok({ state: 'unknown' }), ok({ state: 'uncommitted', node }),
  ok({ state: 'committed', node: { ...node, storageKey: 'other' } }),
  { ...ok({ state: 'committed', node }), headers: { 'X-OmniFlow-Dry-Run': 'true' } },
])('never treats missing or contradictory status as proof of failure or permission to resend', async response => {
  fixture.fetch.mockResolvedValueOnce(response);
  await expect(reconcileCollectedImage(target, operationId, proof)).resolves.toEqual(pending);
  expect(paths()).toEqual([statusPath]);
  expect(uploadManager.getTasks()).toHaveLength(0);
  expect(fixture.put).not.toHaveBeenCalled();
  expect(fixture.abort).not.toHaveBeenCalled();
  expect(fixture.notify).not.toHaveBeenCalled();
});

it('denies a stale or unauthorized target before entering the queue', async () => {
  checkTarget.mockRejectedValueOnce(new CollectorFailure('accessDenied'));
  await expect(uploadCollectedImage(args())).resolves.toEqual({ state: 'failed', error: 'accessDenied' });
  expect(uploadManager.getTasks()).toHaveLength(0);
  expect(fixture.fetch).not.toHaveBeenCalled();
});

it('does not issue a status request for incomplete proof or an invalid destination', async () => {
  const unknown = { state: 'unknown' };
  await expect(reconcileCollectedImage(target, operationId, { ...proof, uploadId: ' ' })).resolves.toEqual(unknown);
  await expect(reconcileCollectedImage(target, operationId, { ...proof, storageKey: ' ' })).resolves.toEqual(unknown);
  await expect(reconcileCollectedImage(target, operationId, { ...proof, fileSize: 0 })).resolves.toEqual(unknown);
  await expect(reconcileCollectedImage({ ...target, parentId: 0 }, operationId, proof)).resolves.toEqual(unknown);
  expect(fixture.fetch).not.toHaveBeenCalled();
});

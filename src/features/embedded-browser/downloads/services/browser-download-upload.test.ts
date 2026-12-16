import { describe, expect, it, vi } from 'vitest';
import { uploadManager } from '@/utils/uploadManager';
import { UploadCommitUnknownError, UploadReceiptError } from '@/modules/upload-center/services/upload-direct';
import type { UploadBatchHandle, UploadResult } from '@/modules/upload-center/engine/upload-manager';
import { startBrowserDownloadUpload } from './browser-download-upload';

vi.mock('@/utils/uploadManager', () => ({ uploadManager: { createBatch: vi.fn() } }));
const download = {
  downloadId: 'abc', fileName: 'test.mp4', receivedBytes: 1234, totalBytes: 0, state: 'completed' as const,
  tempPath: '/tmp/abc', url: 'https://test.invalid',
};
const target = { libraryId: 12, id: 27, name: '视频', pathLabel: '视频', storageProvider: 'selected-store' };

function deliver(result: Partial<UploadResult>, downloadId = download.downloadId) {
  vi.mocked(uploadManager.createBatch).mockReturnValue({
    cancelAll: vi.fn(),
    done: Promise.resolve([{ fileName: 'test.mp4', ...result }]),
  } as unknown as UploadBatchHandle);
  return startBrowserDownloadUpload({ ...download, downloadId }, target, vi.fn()).result;
}

describe('browser download upload', () => {
  it('uses actual bytes from a lengthless response, keeps the selected destination and returns the receipt', async () => {
    await expect(deliver({ taskStatus: 'success', value: { id: 34 } })).resolves.toEqual({ status: 'imported', nodeId: 34 });
    expect(uploadManager.createBatch).toHaveBeenCalledWith([expect.objectContaining({
      file: expect.objectContaining({ path: '/tmp/abc', size: 1234 }),
      parentId: 27, libraryId: 12, storageProvider: 'selected-store', conflictPolicy: 'auto_rename', retryInUploadCenter: false,
    })], expect.anything());
    expect(vi.mocked(uploadManager.createBatch).mock.lastCall?.[0][0].strictParent).toBeUndefined();
  });
  it.each(['hls-save-staged', 'capture-save-staged'])('keeps the selected directory mandatory after staging %s', async downloadId => {
    const missing = new Error('上传目录不存在');
    await expect(deliver({ taskStatus: 'failed', reason: missing }, downloadId))
      .resolves.toEqual({ status: 'import-failed', error: missing.message });
    const task = vi.mocked(uploadManager.createBatch).mock.lastCall?.[0][0];
    expect(task).toMatchObject({
      file: { path: download.tempPath, size: download.receivedBytes },
      libraryId: target.libraryId, parentId: target.id, storageProvider: target.storageProvider, strictParent: true,
    });
  });
  it.each([
    { taskStatus: 'failed', reason: new UploadCommitUnknownError('up', 'operation', '') },
    { taskStatus: 'failed', reason: new UploadReceiptError() },
    { taskStatus: 'success', value: {} },
  ] satisfies Partial<UploadResult>[])('preserves staging if a receipt needs verification', async result => {
    await expect(deliver(result)).resolves.toMatchObject({ status: 'unknown' });
  });
  it('allows retry after a definitive failure', async () => {
    await expect(deliver({ taskStatus: 'failed', reason: new Error('上传目录不存在') }))
      .resolves.toEqual({ status: 'import-failed', error: '上传目录不存在' });
  });
});

describe('browser-staged file retry ownership', () => {
  it('allows an ordinary failed upload to be retried in the upload center and keeps a browser import with its download', async () => {
    const { UploadManager } = await import('@/modules/upload-center/engine/upload-manager');
    const manager = new UploadManager(async () => { throw new Error('offline'); });
    const input = { file: { name: 'a', size: 11 } as File, libraryId: 7, parentId: 8 };
    const owned = manager.createBatch([{ ...input, retryInUploadCenter: false }]);
    const regular = manager.createBatch([input]);
    await Promise.all([owned.done, regular.done]);
    expect(manager.retryTask(owned.taskIds[0])).toBeNull();
    const retried = manager.retryTask(regular.taskIds[0]);
    expect(retried).not.toBeNull();
    await retried?.done;
  });

  it('aborts a cancelled upload even if cancellation happens before the executor has installed its abort handler', async () => {
    const { UploadManager } = await import('@/modules/upload-center/engine/upload-manager');
    const aborter = vi.fn();
    let initialize!: () => void;
    const initialized = new Promise<void>(resolve => { initialize = resolve; });
    const manager = new UploadManager(async ({ setAbort }) => { await initialized; setAbort(aborter); });
    const batch = manager.createBatch([{ file: { name: 'a', size: 11 } as File, libraryId: 7, parentId: 8 }]);
    manager.cancelTask(batch.taskIds[0]);
    initialize();
    await vi.waitFor(() => expect(aborter).toHaveBeenCalledOnce());
  });
});

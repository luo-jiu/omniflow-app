import { afterEach, describe, expect, it, vi } from 'vitest';
import { uploadManager } from '@/utils/uploadManager';
import { runDirectUpload, UploadCommitUnknownError, UploadStreamUnsupportedError, type UploadStreamPartSender } from './upload-direct';
import { UploadSessionRequestError } from './upload-session.api';

const session = { uploadId: 'fixture', mode: 'multipart', streaming: true, totalParts: 0, partSize: 4 };
const input = { libraryId: 3, parentId: 4, storageProvider: 'bucket', fileName: 'movie.mp4', fileSize: 0 };
const ticket = (n: number) => ({ partNumber: n, url: 'https://storage.invalid/' + n });
const last = { etag: 'final', byteLength: 2, last: true };
const ok = (data: unknown) => ({ status: 200, body: { data } });

// Exercise the production queue and HTTP envelopes. Nothing writes to disk or a storage service.
function fixture() {
  const init = vi.fn().mockResolvedValue(ok(session));
  const sign = vi.fn().mockImplementation(({ partNumbers }: { partNumbers: number[] }) => ok({ parts: partNumbers.map(ticket) }));
  const complete = vi.fn().mockResolvedValue(ok({ id: 25 }));
  const status = vi.fn().mockResolvedValue(ok({ state: 'unknown' }));
  const abort = vi.fn().mockResolvedValue({ status: 204 });
  const fetch = async (url: string, options: { body?: string; method: string }) => {
    const payload = options.body && JSON.parse(options.body);
    if (url.endsWith('/init')) return init(payload);
    if (url.endsWith('/parts/sign')) return sign(payload);
    if (url.endsWith('/complete')) return complete(payload);
    if (url.includes('/complete/status?')) return status(url);
    if (url.endsWith('/fixture') && options.method === 'DELETE') return abort();
    throw new Error('Unexpected upload request');
  };
  vi.stubGlobal('localStorage', { getItem: () => null });
  vi.stubGlobal('window', { electronAPI: { fetch } });
  const sendStreamPart = vi.fn<UploadStreamPartSender>().mockResolvedValue(last);
  const start = () => uploadManager.createBatch([{
    file: { name: input.fileName, size: 0, type: 'video/mp4' } as File,
    libraryId: input.libraryId, parentId: input.parentId, storageProvider: input.storageProvider,
    sendStreamPart, conflictPolicy: 'auto_rename',
  }]);
  return { init, sign, complete, status, abort, sendStreamPart, start };
}

afterEach(() => {
  uploadManager.clearTaskRecords();
  vi.unstubAllGlobals();
});

describe('unknown-length direct uploads', () => {
  it('signs sequentially, reports bytes until EOF and commits the measured size once', async () => {
    const { init, sign, complete, sendStreamPart, start, abort } = fixture();
    sendStreamPart.mockImplementationOnce(async ({ partNumber, presignedUrl, partSize }) => {
      expect({ partNumber, presignedUrl, partSize }).toEqual({ partNumber: 1, presignedUrl: ticket(1).url, partSize: 4 });
      expect(sign).toHaveBeenCalledOnce();
      return { etag: 'one', byteLength: 4, last: false };
    }).mockImplementationOnce(async () => {
      expect(uploadManager.getTasks()[0].progress).toMatchObject({ uploadedBytes: 4, totalBytes: 0, etaSeconds: null });
      return last;
    });
    const batch = start();
    expect(await batch.terminal).toBe('completed');
    expect(init).toHaveBeenCalledWith({ ...input, contentType: 'video/mp4', streaming: true, strictParent: true });
    expect(sign.mock.calls).toEqual([[{ uploadId: 'fixture', partNumbers: [1] }], [{ uploadId: 'fixture', partNumbers: [2] }]]);
    expect(complete).toHaveBeenCalledOnce();
    expect(complete).toHaveBeenCalledWith({
      uploadId: 'fixture', fileSize: 6, clientOperationId: expect.any(String), conflictPolicy: 'auto_rename',
      parts: [{ partNumber: 1, etag: 'one' }, { partNumber: 2, etag: 'final' }],
    });
    expect(uploadManager.getTask(batch.taskIds[0])).toMatchObject({
      meta: { fileSize: 6 }, progress: { uploadedBytes: 6, totalBytes: 6, percentage: 100 },
    });
    expect(abort).not.toHaveBeenCalled();
  });

  it('accepts a full-sized final part without requesting another one', async () => {
    const { sign, complete, sendStreamPart, start } = fixture();
    sendStreamPart.mockResolvedValue({ ...last, byteLength: 4 });
    await start().done;
    expect(sign).toHaveBeenCalledOnce();
    expect(complete).toHaveBeenCalledWith(expect.objectContaining({ fileSize: 4 }));
  });

  it.each([
    { ...last, byteLength: 0 }, { ...last, byteLength: 5 }, { ...last, byteLength: 1.5 },
    { ...last, last: false }, { ...last, etag: '  ' },
  ])('rejects invalid producer receipts without replaying a consumed source (%o)', async receipt => {
    const { sendStreamPart, abort, start, complete } = fixture();
    sendStreamPart.mockResolvedValue(receipt);
    const batch = start();
    expect(await batch.terminal).toBe('failed');
    expect(uploadManager.retryTask(batch.taskIds[0])).toBeNull();
    expect(abort).toHaveBeenCalledOnce();
    expect(complete).not.toHaveBeenCalled();
  });

  it('distinguishes the old server file-size validation from other bad requests', async () => {
    const { init, sendStreamPart, abort, start, complete } = fixture();
    const legacy = "invalid json body: Key: 'initUploadRequest.FileSize' Error:Field validation for 'FileSize' failed on the 'required' tag";
    init.mockResolvedValueOnce({ status: 400, body: { message: legacy } })
      .mockResolvedValueOnce({ status: 400, body: { message: 'invalid storage provider' } });
    expect((await start().done)[0].reason).toBeInstanceOf(UploadStreamUnsupportedError);
    expect((await start().done)[0].reason).toBeInstanceOf(UploadSessionRequestError);
    expect(sendStreamPart).not.toHaveBeenCalled();
    expect(abort).not.toHaveBeenCalled();
    expect(complete).not.toHaveBeenCalled();
  });

  it('releases a legacy upload session before signaling a safe fallback', async () => {
    const { init, sign, abort, start } = fixture();
    init.mockResolvedValueOnce(ok({ uploadId: 'fixture', mode: 'single', partSize: 4, totalParts: 1 }));
    expect((await start().done)[0].reason).toBeInstanceOf(UploadStreamUnsupportedError);
    expect(abort).toHaveBeenCalledOnce();
    expect(sign).not.toHaveBeenCalled();
  });

  it('does not consume a stream with a malformed plan or a ticket for the wrong part', async () => {
    const { init, sign, sendStreamPart, abort, start } = fixture();
    init.mockResolvedValueOnce(ok({ ...session, totalParts: 1 }));
    sign.mockResolvedValueOnce(ok({ parts: [ticket(2)] }));
    expect(await start().terminal).toBe('failed');
    expect(await start().terminal).toBe('failed');
    expect(abort).toHaveBeenCalledTimes(2);
    expect(sendStreamPart).not.toHaveBeenCalled();
  });

  it('waits for a canceled in-flight PUT to stop before deleting its session', async () => {
    const { sendStreamPart, abort, start, complete } = fixture();
    let release!: () => void;
    sendStreamPart.mockImplementation(({ signal }) => new Promise(resolve => {
      signal.addEventListener('abort', () => { release = () => resolve(last); });
    }));
    const batch = start();
    await vi.waitFor(() => expect(sendStreamPart).toHaveBeenCalledOnce());
    batch.cancelAll();
    expect(await batch.terminal).toBe('cancelled');
    expect(abort).not.toHaveBeenCalled();
    release();
    await vi.waitFor(() => expect(abort).toHaveBeenCalledOnce());
    expect(complete).not.toHaveBeenCalled();
  });

  it('reconciles an ambiguous commit without aborting or replaying it', async () => {
    const { complete, status, abort, start } = fixture();
    complete.mockRejectedValue(new Error('reply lost'));
    const batch = start();
    expect((await batch.done)[0].reason).toBeInstanceOf(UploadCommitUnknownError);
    expect(uploadManager.getTask(batch.taskIds[0])?.error).toMatchObject({ code: 'commit_unknown', retriable: false });
    expect(uploadManager.retryTask(batch.taskIds[0])).toBeNull();
    expect(status).toHaveBeenCalledOnce();
    expect(complete).toHaveBeenCalledOnce();
    expect(abort).not.toHaveBeenCalled();
  });

  it.each([{ storageProvider: ' ' }, { fileSize: 3 }, { parentId: 0 }, { filePath: '/not-used' }])(
    'validates the streaming source and destination before initializing (%o)', async invalid => {
      const { sendStreamPart, init } = fixture();
      await expect(runDirectUpload({ ...input, ...invalid, sendStreamPart })).rejects.toThrow();
      expect(init).not.toHaveBeenCalled();
    },
  );

  it('stops at the 10,000-part limit without committing a truncated file', async () => {
    const { sign, complete, abort } = fixture();
    const sendStreamPart: UploadStreamPartSender = async () => ({ ...last, byteLength: 4, last: false });
    await expect(runDirectUpload({ ...input, sendStreamPart })).rejects.toThrow();
    expect(sign).toHaveBeenCalledTimes(10_000);
    expect(complete).not.toHaveBeenCalled();
    expect(abort).toHaveBeenCalledOnce();
  });

  it('does not sign, commit, or abort on a replacement account after the first part', async () => {
    const { sendStreamPart, sign, complete, abort, start } = fixture();
    sendStreamPart.mockImplementationOnce(async () => {
      vi.stubGlobal('localStorage', { getItem: (key: string) => key === 'AUTH_USERNAME' ? 'other' : null });
      return { ...last, byteLength: 4, last: false };
    });
    expect(await start().terminal).toBe('failed');
    expect(sign).toHaveBeenCalledOnce();
    expect(complete).not.toHaveBeenCalled();
    expect(abort).not.toHaveBeenCalled();
  });

  it('accepts a delayed init only for cleanup after cancellation', async () => {
    const { sendStreamPart, init, start, abort, sign } = fixture();
    let ready!: () => void;
    init.mockImplementationOnce(() => new Promise(resolve => { ready = () => resolve(ok(session)); }));
    const batch = start();
    batch.cancelAll();
    expect(await batch.terminal).toBe('cancelled');
    ready();
    await vi.waitFor(() => expect(abort).toHaveBeenCalledOnce());
    expect(sign).not.toHaveBeenCalled();
    expect(sendStreamPart).not.toHaveBeenCalled();
  });
});

import { beforeEach, describe, expect, it, vi } from 'vitest';

const apiMocks = vi.hoisted(() => ({
  abortUploadSession: vi.fn(),
  completeUploadSession: vi.fn(),
  initUploadSession: vi.fn(),
  reconcileUploadCompletion: vi.fn(),
  renewUploadSession: vi.fn(),
  signUploadParts: vi.fn(),
}));

vi.mock('./upload-session.api', () => {
  class UploadSessionExpiredError extends Error {}
  class UploadSessionNotFoundError extends Error {}
  class UploadSessionRequestError extends Error {
    readonly status: number;

    constructor(status: number, message: string) {
      super(message);
      this.status = status;
    }
  }

  return {
    ...apiMocks,
    UploadSessionExpiredError,
    UploadSessionNotFoundError,
    UploadSessionRequestError,
  };
});

import { UploadSessionExpiredError, UploadSessionNotFoundError } from './upload-session.api';
import { runDirectUpload, UploadCommitUnknownError } from './upload-direct';

const electronAPI = {
  onUploadProgress: vi.fn<(notify: (event: { uploadId: string; partNumber: number; uploadedBytes: number }) => void) => () => void>(() => vi.fn()),
  uploadAbort: vi.fn(),
  uploadPresignedPut: vi.fn(),
};

function configureSinglePartUpload() {
  apiMocks.initUploadSession.mockResolvedValue({
    uploadId: 'upload-1',
    storageKey: 'libraries/2/file.txt',
    mode: 'single',
    partSize: 4,
    totalParts: 1,
    expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
  });
  apiMocks.signUploadParts.mockResolvedValue({
    parts: [{
      partNumber: 1,
      url: 'http://storage.test/file.txt',
      expiresAt: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
    }],
    expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
  });
  electronAPI.uploadPresignedPut.mockResolvedValue({ etag: 'etag-1', sourceVersion: 'file-v1', sourceSize: 4 });
}

describe('runDirectUpload completion reconciliation', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal('window', { electronAPI });
    configureSinglePartUpload();
  });
  it('binds the chosen directory at initialization and lets the server rename same-name outputs on commit', async () => {
    apiMocks.completeUploadSession.mockResolvedValue({ id: 42 });
    await runDirectUpload({
      filePath: '/stage/job-two/stream.mp4', fileName: 'stream.mp4', fileSize: 4,
      libraryId: 3, parentId: 9, strictParent: true, conflictPolicy: 'auto_rename',
    });
    expect(apiMocks.initUploadSession).toHaveBeenCalledWith(expect.objectContaining({
      libraryId: 3, parentId: 9, strictParent: true,
    }));
    expect(apiMocks.completeUploadSession).toHaveBeenCalledWith(expect.objectContaining({ conflictPolicy: 'auto_rename' }));
  });
  it('acknowledges the commit boundary after upload and before creating the node', async () => {
    apiMocks.completeUploadSession.mockResolvedValue({ id: 42 });
    const beforeCommit = vi.fn(async () => {
      expect(electronAPI.uploadPresignedPut).toHaveBeenCalledOnce();
      expect(apiMocks.completeUploadSession).not.toHaveBeenCalled();
    });
    await runDirectUpload({ filePath: '/tmp/file.txt', fileName: 'file.txt', fileSize: 4, libraryId: 3, parentId: 9, beforeCommit });
    expect(beforeCommit).toHaveBeenCalledOnce();
    expect(apiMocks.completeUploadSession).toHaveBeenCalledOnce();
  });
  it('does not commit if the acknowledged run was cancelled', async () => {
    await expect(runDirectUpload({ filePath: '/tmp/file.txt', fileName: 'file.txt', fileSize: 4, libraryId: 3, parentId: 9,
      beforeCommit: async () => { throw new Error('run cancelled'); },
    })).rejects.toThrow('run cancelled');
    expect(apiMocks.completeUploadSession).not.toHaveBeenCalled();
  });

  it('returns the committed node when the complete response was lost', async () => {
    const committedNode = { id: 42, name: 'file.txt', type: 'file', libraryId: 2 };
    apiMocks.completeUploadSession.mockRejectedValue(new Error('connection reset'));
    apiMocks.reconcileUploadCompletion.mockResolvedValue({
      state: 'committed',
      node: committedNode,
    });

    await expect(runDirectUpload({
      filePath: '/tmp/file.txt',
      fileName: 'file.txt',
      fileSize: 4,
      libraryId: 2,
      parentId: 0,
    })).resolves.toEqual(committedNode);

    expect(apiMocks.abortUploadSession).not.toHaveBeenCalled();
  });

  it('preserves the session when the completion outcome is still unknown', async () => {
    apiMocks.completeUploadSession.mockRejectedValue(new Error('connection reset'));
    apiMocks.reconcileUploadCompletion.mockResolvedValue({ state: 'uncommitted' });

    await expect(runDirectUpload({
      filePath: '/tmp/file.txt',
      fileName: 'file.txt',
      fileSize: 4,
      libraryId: 2,
      parentId: 0,
    })).rejects.toBeInstanceOf(UploadCommitUnknownError);

    expect(apiMocks.abortUploadSession).not.toHaveBeenCalled();
    expect(electronAPI.uploadAbort).not.toHaveBeenCalled();
  });

  it('keeps lease expiry as a definitive failure and aborts normally', async () => {
    apiMocks.completeUploadSession.mockRejectedValue(new UploadSessionExpiredError('expired'));

    await expect(runDirectUpload({
      filePath: '/tmp/file.txt',
      fileName: 'file.txt',
      fileSize: 4,
      libraryId: 2,
      parentId: 0,
    })).rejects.toBeInstanceOf(UploadSessionExpiredError);

    expect(apiMocks.reconcileUploadCompletion).not.toHaveBeenCalled();
    expect(apiMocks.abortUploadSession).toHaveBeenCalledWith('upload-1');
  });

  it('keeps a missing session as a definitive failure and aborts normally', async () => {
    apiMocks.completeUploadSession.mockRejectedValue(new UploadSessionNotFoundError('not found'));

    await expect(runDirectUpload({
      filePath: '/tmp/file.txt',
      fileName: 'file.txt',
      fileSize: 4,
      libraryId: 2,
      parentId: 0,
    })).rejects.toBeInstanceOf(UploadSessionNotFoundError);

    expect(apiMocks.reconcileUploadCompletion).not.toHaveBeenCalled();
    expect(apiMocks.abortUploadSession).toHaveBeenCalledWith('upload-1');
  });

  it('uploads a local file through the Electron host before completing the session', async () => {
    apiMocks.completeUploadSession.mockResolvedValue({ id: 42, name: 'file.txt' });

    await expect(runDirectUpload({
      filePath: '/tmp/file.txt',
      fileName: 'file.txt',
      fileSize: 4,
      libraryId: 2,
      parentId: 9,
    })).resolves.toEqual({ id: 42, name: 'file.txt' });

    expect(electronAPI.uploadPresignedPut).toHaveBeenCalledWith({
      byteLength: 4,
      byteOffset: 0,
      contentType: undefined,
      filePath: '/tmp/file.txt',
      partNumber: 1,
      presignedUrl: 'http://storage.test/file.txt',
      uploadId: 'upload-1',
    });
    expect(apiMocks.completeUploadSession).toHaveBeenCalledWith(expect.objectContaining({
      uploadId: 'upload-1',
    }));
  });
});

describe('file and stream session lifecycle', () => {
  const target = { fileName: 'sample.mp4', fileSize: 18, libraryId: 3, parentId: 9 };
  const file = { ...target, filePath: '/stage/sample.mp4' };
  const plan = { uploadId: 'session', mode: 'multipart', partSize: 4, totalParts: 5 };
  const signed = (partNumber: number) => ({ partNumber, url: 'https://storage.test/' + partNumber });
  const put = (partNumber: number) => ({ partNumber, etag: 'etag-' + partNumber });
  const receipt = { id: 54, name: 'sample.mp4' };
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal('window', { electronAPI });
    apiMocks.initUploadSession.mockResolvedValue(plan);
    apiMocks.signUploadParts.mockImplementation(async ({ partNumbers }: { partNumbers: number[] }) => ({
      parts: partNumbers.map(signed).reverse(),
    }));
    apiMocks.completeUploadSession.mockResolvedValue(receipt);
    apiMocks.reconcileUploadCompletion.mockResolvedValue({ state: 'unknown' });
    electronAPI.uploadPresignedPut.mockImplementation(async ({ partNumber }) => ({
      ...put(partNumber), sourceSize: file.fileSize, sourceVersion: 'file-v1',
    }));
  });

  it('passes contiguous ranges to a stream sender, preserving ordered receipts and exact tail size', async () => {
    const onProgress = vi.fn();
    const sendPartBatch = vi.fn(async ({ parts }: { parts: { partNumber: number }[] }) =>
      parts.map(part => put(part.partNumber)).reverse());
    await expect(runDirectUpload({ ...target, sendPartBatch, onProgress })).resolves.toEqual(receipt);
    expect(electronAPI.uploadPresignedPut).not.toHaveBeenCalled();
    expect(electronAPI.onUploadProgress).not.toHaveBeenCalled();
    expect(sendPartBatch).toHaveBeenCalledTimes(2);
    expect(sendPartBatch.mock.calls.map(([batch]) => batch.parts)).toEqual([
      [1, 2, 3, 4].map(partNumber => ({
        partNumber, byteOffset: 4 * (partNumber - 1), byteLength: 4, presignedUrl: signed(partNumber).url,
      })),
      [{ partNumber: 5, byteOffset: 16, byteLength: 2, presignedUrl: signed(5).url }],
    ]);
    expect(onProgress.mock.calls.flat()).toEqual([4, 8, 12, 16, 18]);
    expect(apiMocks.completeUploadSession).toHaveBeenCalledWith(expect.objectContaining({
      parts: [1, 2, 3, 4, 5].map(put),
    }));
  });

  it('clamps progress per active part and ignores stale, foreign and replayed byte counts', async () => {
    const onProgress = vi.fn();
    electronAPI.uploadPresignedPut.mockImplementationOnce(async () => {
      const notify = electronAPI.onUploadProgress.mock.calls[0][0];
      notify({ uploadId: 'other', partNumber: 1, uploadedBytes: 1 });
      notify({ uploadId: 'session', partNumber: 5, uploadedBytes: 2 });
      for (const uploadedBytes of [3, 1, 3, 200]) notify({ uploadId: 'session', partNumber: 1, uploadedBytes });
      return { ...put(1), sourceSize: file.fileSize, sourceVersion: 'file-v1' };
    });
    await runDirectUpload({ ...file, onProgress });
    expect(onProgress.mock.calls.flat()).toEqual([3, 4, 8, 12, 16, 18]);
    expect(electronAPI.onUploadProgress.mock.results[0].value).toHaveBeenCalledOnce();
  });

  it('aborts outstanding file PUTs before backend cleanup if one fails', async () => {
    electronAPI.uploadPresignedPut.mockRejectedValueOnce(new Error('network dropped'));
    await expect(runDirectUpload(file)).rejects.toThrow('network dropped');
    expect(electronAPI.uploadAbort).toHaveBeenCalledWith('session');
    expect(electronAPI.uploadAbort.mock.invocationCallOrder[0]).toBeLessThan(apiMocks.abortUploadSession.mock.invocationCallOrder[0]);
    expect(apiMocks.completeUploadSession).not.toHaveBeenCalled();
    expect(apiMocks.signUploadParts).toHaveBeenCalledOnce();
  });

  it('stops without committing a file assembled from different versions', async () => {
    electronAPI.uploadPresignedPut.mockResolvedValueOnce({ ...put(1), sourceSize: file.fileSize, sourceVersion: 'older' });
    await expect(runDirectUpload(file)).rejects.toThrow();
    expect(apiMocks.abortUploadSession).toHaveBeenCalledOnce();
    expect(apiMocks.completeUploadSession).not.toHaveBeenCalled();
  });

  it.each([{ totalParts: 4 }, { partSize: 0 }, { totalParts: 99_999 }, { mode: 'single' }])(
    'rejects inconsistent plans before signing %j', async override => {
      apiMocks.initUploadSession.mockResolvedValueOnce({ ...plan, ...override });
      await expect(runDirectUpload(file)).rejects.toThrow();
      expect(apiMocks.signUploadParts).not.toHaveBeenCalled();
      expect(apiMocks.abortUploadSession).toHaveBeenCalledOnce();
    },
  );

  it('rejects duplicate receipts without retrying the stream or invoking file IPC', async () => {
    const sendPartBatch = vi.fn().mockResolvedValue([1, 1, 3, 4].map(put));
    await expect(runDirectUpload({ ...target, sendPartBatch })).rejects.toThrow();
    expect(sendPartBatch).toHaveBeenCalledOnce();
    expect(apiMocks.abortUploadSession).toHaveBeenCalledOnce();
    expect(apiMocks.completeUploadSession).not.toHaveBeenCalled();
    expect(electronAPI.uploadAbort).not.toHaveBeenCalled();
  });

  it('cancels only the stream while it is active and releases its session once', async () => {
    let abort!: () => Promise<void>;
    let drained!: () => void;
    const draining = new Promise<void>(resolve => { drained = resolve; });
    let started!: (signal: AbortSignal) => void;
    const sent = new Promise<AbortSignal>(resolve => { started = resolve; });
    const sendPartBatch = vi.fn(async ({ signal }: { signal: AbortSignal }) => {
      started(signal);
      await draining;
      return [1, 2, 3, 4].map(put);
    });
    const result = runDirectUpload({ ...target, sendPartBatch, setAbort: handle => { abort = handle; } });
    const signal = await sent;
    const cancelling = Promise.all([abort(), abort()]);
    await Promise.resolve();
    expect(signal.aborted).toBe(true);
    expect(apiMocks.abortUploadSession).not.toHaveBeenCalled();
    drained();
    await expect(result).rejects.toThrow('upload canceled');
    await cancelling;
    expect(apiMocks.abortUploadSession).toHaveBeenCalledOnce();
    expect(apiMocks.completeUploadSession).not.toHaveBeenCalled();
    expect(electronAPI.uploadAbort).not.toHaveBeenCalled();
  });

  it('can abort while signing without waiting for the server to return signed URLs', async () => {
    let abort!: () => Promise<void>;
    const sendPartBatch = vi.fn();
    apiMocks.signUploadParts.mockImplementationOnce(async () => {
      await abort();
      expect(apiMocks.abortUploadSession).toHaveBeenCalledOnce();
      return { parts: [1, 2, 3, 4].map(signed) };
    });
    await expect(runDirectUpload({ ...target, sendPartBatch, setAbort: handle => { abort = handle; } }))
      .rejects.toThrow('upload canceled');
    expect(sendPartBatch).not.toHaveBeenCalled();
    expect(apiMocks.abortUploadSession).toHaveBeenCalledOnce();
  });

  it('never deletes a session during or after an uncertain commit, even on late cancellation', async () => {
    let abort!: () => Promise<void>;
    apiMocks.completeUploadSession.mockImplementationOnce(async () => {
      await abort();
      throw new Error('lost response');
    });
    await expect(runDirectUpload({ ...file, setAbort: handle => { abort = handle; } }))
      .rejects.toMatchObject({ name: 'UploadCommitUnknownError', retryable: false });
    await abort();
    expect(apiMocks.abortUploadSession).not.toHaveBeenCalled();
    expect(electronAPI.uploadAbort).not.toHaveBeenCalled();
  });

  it('reconciles a malformed success receipt using the same operation ID', async () => {
    apiMocks.completeUploadSession.mockResolvedValueOnce({ id: 0 });
    apiMocks.reconcileUploadCompletion.mockResolvedValueOnce({ state: 'committed', node: receipt });
    await expect(runDirectUpload(file)).resolves.toEqual(receipt);
    expect(apiMocks.reconcileUploadCompletion).toHaveBeenCalledWith(apiMocks.completeUploadSession.mock.calls[0][0].clientOperationId);
    expect(apiMocks.abortUploadSession).not.toHaveBeenCalled();
  });
});

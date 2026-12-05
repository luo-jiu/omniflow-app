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
  onUploadProgress: vi.fn(() => vi.fn()),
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
  electronAPI.uploadPresignedPut.mockResolvedValue({ etag: 'etag-1' });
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

import { afterEach, describe, expect, it, vi } from 'vitest';
import { HlsStagingRequired } from '../../../../electron/service/embedded-browser/processing/hls-stream-fallback';
import { CaptureStreamUploads } from '../../../../electron/service/embedded-browser/processing/capture-stream-upload';
import type { CaptureStreamTicket } from '../../../../electron/service/embedded-browser/contracts/capture-upload';
import { CaptureUploads } from '../../../../electron/service/embedded-browser/processing/capture-upload';
import { TransferBufferPool } from '../../../../electron/service/embedded-browser/processing/transfer-buffer-pool';
import { CapturedOutputWorkflowCoordinator } from './captured-output-workflow-coordinator';
import type { EmbeddedBrowserDownloadEvent } from '../downloads/types';
import type { CaptureUploadBatch } from '../../../../electron/service/embedded-browser/contracts/capture-upload';
import { API_CONFIG } from '@/config/api';
import { uploadManager } from '@/utils/uploadManager';
import { UploadManager } from '@/modules/upload-center/engine/upload-manager';
import { UploadCommitUnknownError } from '@/modules/upload-center/services/upload-direct';

const api = vi.hoisted(() => ({
  initUploadSession: vi.fn(),
  signUploadParts: vi.fn(),
  abortUploadSession: vi.fn(),
  completeUploadSession: vi.fn(),
  reconcileUploadCompletion: vi.fn(),
}));
vi.mock('@/modules/upload-center/services/upload-session.api', async original => ({
  ...await original<typeof import('@/modules/upload-center/services/upload-session.api')>(), ...api,
}));
vi.mock('@/service/library-window-changes', () => ({
  captureLibraryWindowScope: vi.fn(), publishLibraryWindowChange: vi.fn(),
}));

const target = { libraryId: 7, id: 9, name: 'Videos', pathLabel: '/Videos', storageProvider: 'selected' };
const base = { downloadId: 'capture-save-live', tabId: 'tab', fileName: 'test.mp4', url: 'https://source.invalid/video' };
const originalBackend = API_CONFIG.BASE_URL;

function fixture() {
  let emit!: (payload: EmbeddedBrowserDownloadEvent) => void;
  const source = new AbortController();
  const cancel = vi.fn(async () => { source.abort(); return true; });
  const clean = vi.fn();
  const imported = vi.fn();
  const chunks: Buffer[] = [];
  const uploads = new CaptureUploads(new TransferBufferPool(() => 8, () => false), async (_, body) => {
    if (!Buffer.isBuffer(body)) throw new Error('unexpected oversized part');
    chunks.push(Buffer.from(body));
    return 'tag-' + chunks.length;
  });
  const renew = vi.fn(async (id: string) => uploads.renewQueueWait(id));
  vi.stubGlobal('window', { addEventListener: vi.fn(), electronEmbeddedBrowser: {
    keepCaptureUploadQueued: renew,
    sendCaptureUploadParts: (batch: CaptureUploadBatch) => uploads.send(batch),
    cancelDownload: cancel,
  } });
  const owner = new CapturedOutputWorkflowCoordinator({
    getOwner: () => 'test', subscribeDownloads: listener => { emit = listener; return vi.fn(); },
    listActiveDownloads: async () => [], listPendingDownloads: async () => [], cancelDownload: cancel,
    cleanupDownload: clean, acknowledgeDownload: clean,
  });
  owner.subscribeImports(imported);
  owner.beginCapture(base, target);
  const text = 'abcdefghijklmnopqr';
  api.initUploadSession.mockResolvedValue({ uploadId: 'up', mode: 'multipart', partSize: 4, totalParts: 5 });
  api.signUploadParts.mockImplementation(({ partNumbers }: { partNumbers: number[] }) => ({
    parts: partNumbers.map(partNumber => ({ partNumber, url: 'https://storage.invalid/' + partNumber })),
  }));
  const progress = { ...base, state: 'progress' as const, totalBytes: text.length, receivedBytes: 0 };
  const run = () => uploads.run({
    id: base.downloadId, size: text.length, signal: source.signal, body: new Response(text).body!,
    ready: () => {
      emit({ ...progress, streamReady: true });
      emit({ ...progress, streamReady: true });
    },
    progress: receivedBytes => emit({ ...progress, receivedBytes }),
  });
  return { cancel, renew, run, owner, clean, imported, chunks, text, emit, row: () => owner.getSnapshot()[0] };
}

afterEach(() => {
  vi.useRealTimers();
  API_CONFIG.BASE_URL = originalBackend;
  uploadManager.clearTaskRecords();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

function hlsFixture(body: ReadableStream<Uint8Array>) {
  const download = { ...base, downloadId: 'hls-save-sample', mimeType: 'video/mp4', state: 'progress' as const,
    totalBytes: 0, receivedBytes: 0 };
  let emit!: (event: EmbeddedBrowserDownloadEvent) => void;
  const controller = new AbortController();
  const chunks: Buffer[] = [];
  const uploads = new CaptureStreamUploads(new TransferBufferPool(() => 8, () => false), async (_, bytes) => {
    if (!Buffer.isBuffer(bytes)) throw new Error();
    chunks.push(Buffer.from(bytes));
    return 'etag';
  });
  const cancel = vi.fn(async () => { controller.abort(); return true; });
  const stage = vi.fn(async (id: string) => uploads.stage(id));
  vi.stubGlobal('window', { addEventListener: vi.fn(), electronEmbeddedBrowser: {
    cancelDownload: cancel, stageCaptureStream: stage,
    sendCaptureStreamPart: (ticket: CaptureStreamTicket) => uploads.send(ticket),
  } });
  const owner = new CapturedOutputWorkflowCoordinator({
    getOwner: () => 'test', subscribeDownloads: listener => { emit = listener; return vi.fn(); },
    listActiveDownloads: async () => [], listPendingDownloads: async () => [], cancelDownload: cancel,
  });
  const imported = vi.fn();
  owner.subscribeImports(imported);
  owner.beginCapture(download, target);
  api.initUploadSession.mockResolvedValue({ uploadId: 'up', mode: 'multipart', streaming: true, partSize: 4, totalParts: 0 });
  api.signUploadParts.mockImplementation(({ partNumbers }: { partNumbers: number[] }) => ({
    parts: partNumbers.map(partNumber => ({ partNumber, url: 'https://storage.invalid/' + partNumber })),
  }));
  const run = () => uploads.run({ id: download.downloadId, body, signal: controller.signal,
    ready: () => emit({ ...download, streamReady: true }),
    progress: receivedBytes => emit({ ...download, receivedBytes }),
  });
  return { stage, run, emit, chunks, cancel, imported, owner, download, row: () => owner.getSnapshot()[0] };
}

describe('HLS import through the ordinary queue', () => {
  it('commits the exact output length and publishes only the final library receipt', async () => {
    const { run, chunks, imported, row, stage } = hlsFixture(new Response('abcdefghi').body!);
    api.completeUploadSession.mockResolvedValue({ id: 56 });
    expect(await run()).toBe('streamed');
    await vi.waitFor(() => expect(row().status).toBe('imported'));
    expect(api.initUploadSession).toHaveBeenCalledWith(expect.objectContaining({ fileSize: 0, streaming: true, strictParent: true }));
    expect(api.completeUploadSession).toHaveBeenCalledWith(expect.objectContaining({ fileSize: 9 }));
    expect(row().download.totalBytes).toBe(9);
    expect(imported).toHaveBeenCalledOnce();
    expect(stage).not.toHaveBeenCalled();
    expect(Buffer.concat(chunks).toString()).toBe('abcdefghi');
  });

  it.each(['old-server', 'encoder'])('returns to staged processing only after aborting the previous session (%s)', async reason => {
    let sent = false;
    const { run, stage, row, cancel, imported } = hlsFixture(new ReadableStream({
      pull(c) {
        if (sent) c.error(new HlsStagingRequired('HLS_STREAM_FFMPEG_FAILED'));
        else { c.enqueue(Buffer.from('abcdef')); sent = true; }
      },
    }, { highWaterMark: 0 }));
    if (reason === 'old-server') api.initUploadSession.mockResolvedValueOnce({ uploadId: 'up', partSize: 4, totalParts: 1 });
    expect(await run()).toBe('stage');
    expect(api.abortUploadSession).toHaveBeenCalledOnce();
    expect(api.abortUploadSession.mock.invocationCallOrder[0]).toBeLessThan(stage.mock.invocationCallOrder[0]);
    expect(api.completeUploadSession).not.toHaveBeenCalled();
    expect(row()).toMatchObject({ status: 'downloading', target, capture: { fallback: true }, download: { streamReady: false } });
    expect(cancel).not.toHaveBeenCalled();
    expect(imported).not.toHaveBeenCalled();
    expect(sent).toBe(reason === 'encoder');
  });

  it('keeps a signing failure when main retires the failed stream', async () => {
    const { owner, run, emit, row, download } = hlsFixture(new Response('abcd').body!);
    api.signUploadParts.mockRejectedValueOnce(new Error('failed to sign'));
    await expect(run()).rejects.toMatchObject({ name: 'AbortError' });
    emit({ ...download, state: 'cancelled' });
    owner.cancelledCapture(download.downloadId);
    expect(row()).toMatchObject({ status: 'failed', error: 'failed to sign' });
  });

  it('does not re-run a playlist after a lost commit response', async () => {
    const { run, row, stage } = hlsFixture(new Response('abcd').body!);
    api.completeUploadSession.mockRejectedValue(new Error('offline'));
    api.reconcileUploadCompletion.mockResolvedValue({ state: 'unknown' });
    await run();
    await vi.waitFor(() => expect(row()).toMatchObject({ status: 'unavailable', unavailableFrom: 'unknown' }));
    expect(stage).not.toHaveBeenCalled();
    expect(api.abortUploadSession).not.toHaveBeenCalled();
  });

  it('cancels an active read without starting a fallback download', async () => {
    const stopped = vi.fn();
    const { owner, run, row, stage, download } = hlsFixture(new ReadableStream({ cancel: stopped }));
    const cancelled = expect(run()).rejects.toMatchObject({ name: 'AbortError' });
    await vi.waitFor(() => expect(api.signUploadParts).toHaveBeenCalledOnce());
    expect(await owner.cancelDownload(download.downloadId)).toBe(true);
    await cancelled;
    await vi.waitFor(() => expect(row().status).toBe('cancelled'));
    expect(stage).not.toHaveBeenCalled();
    expect(stopped).toHaveBeenCalledOnce();
    expect(api.completeUploadSession).not.toHaveBeenCalled();
  });
});

describe('live capture through the regular upload queue', () => {
  it('commits once with the frozen target after all signed batches, without any file handoff', async () => {
    const { run, imported, chunks, clean, row, text } = fixture();
    api.completeUploadSession.mockResolvedValue({ id: 54 });
    await run();
    await vi.waitFor(() => expect(row().status).toBe('imported'));
    expect(Buffer.concat(chunks).toString()).toBe(text);
    expect(api.initUploadSession).toHaveBeenCalledOnce();
    expect(api.initUploadSession).toHaveBeenCalledWith(expect.objectContaining({
      fileSize: text.length, parentId: 9, libraryId: 7, storageProvider: 'selected', strictParent: true,
    }));
    expect(api.signUploadParts).toHaveBeenCalledTimes(2);
    expect(api.completeUploadSession).toHaveBeenCalledOnce();
    expect(api.completeUploadSession.mock.calls[0][0].parts).toHaveLength(5);
    expect(imported).toHaveBeenCalledWith(expect.objectContaining({ target, nodeId: 54 }));
    expect(clean).not.toHaveBeenCalled();
  });

  it('cancels while init is pending and disposes the late session without signing', async () => {
    const { run, owner, row, chunks } = fixture();
    let release!: () => void;
    api.initUploadSession.mockImplementationOnce(() => new Promise(resolve => {
      release = () => resolve({ uploadId: 'late', mode: 'multipart', partSize: 4, totalParts: 5 });
    }));
    const stopped = expect(run()).rejects.toMatchObject({ name: 'AbortError' });
    await vi.waitFor(() => expect(api.initUploadSession).toHaveBeenCalledOnce());
    expect(await owner.cancelDownload(base.downloadId)).toBe(true);
    await stopped;
    release();
    await vi.waitFor(() => expect(api.abortUploadSession).toHaveBeenCalledWith('late'));
    expect(row().status).toBe('cancelled');
    expect(chunks).toHaveLength(0);
    expect(api.signUploadParts).not.toHaveBeenCalled();
    expect(api.completeUploadSession).not.toHaveBeenCalled();
  });

  it('keeps the original receipt if cancellation arrives during completion', async () => {
    const { run, owner, row } = fixture();
    let finish!: () => void;
    api.completeUploadSession.mockImplementationOnce(() => new Promise(resolve => {
      finish = () => resolve({ id: 45 });
    }));
    await run();
    await vi.waitFor(() => expect(api.completeUploadSession).toHaveBeenCalledOnce());
    expect(await owner.cancelDownload(base.downloadId)).toBe(false);
    finish();
    await vi.waitFor(() => expect(row()).toMatchObject({ status: 'imported', nodeId: 45 }));
    expect(api.abortUploadSession).not.toHaveBeenCalled();
  });

  it('never offers to upload a consumed body again when the commit is unknown', async () => {
    const { run, owner, row } = fixture();
    api.completeUploadSession.mockRejectedValue(new Error('reply lost'));
    api.reconcileUploadCompletion.mockResolvedValue({ state: 'unknown' });
    await run();
    await vi.waitFor(() => expect(row()).toMatchObject({ status: 'unavailable', unavailableFrom: 'unknown' }));
    expect(await owner.retryImport(base.downloadId)).toBe(false);
    expect(api.abortUploadSession).not.toHaveBeenCalled();
    expect(api.completeUploadSession).toHaveBeenCalledOnce();
  });

  it('preserves a signing failure when cleanup reports cancellation over both host channels', async () => {
    const { run, cancel, row, emit, owner } = fixture();
    api.signUploadParts.mockRejectedValue(new Error('signing failed'));
    await expect(run()).rejects.toMatchObject({ name: 'AbortError' });
    emit({ ...base, state: 'cancelled', receivedBytes: 0, totalBytes: 0 });
    owner.cancelledCapture(base.downloadId);
    expect(row()).toMatchObject({ status: 'failed', error: 'signing failed' });
    expect(cancel).toHaveBeenCalled();
    expect(api.completeUploadSession).not.toHaveBeenCalled();
  });

  it('rejects a capture whose account changes before the source becomes ready', async () => {
    let username = 'one';
    vi.stubGlobal('localStorage', { getItem: (key: string) => key === 'AUTH_USERNAME' ? username : null });
    const { run, row, cancel } = fixture();
    username = 'two';
    await expect(run()).rejects.toMatchObject({ name: 'AbortError' });
    expect(row().status).toBe('failed');
    expect(cancel).toHaveBeenCalled();
    expect(api.initUploadSession).not.toHaveBeenCalled();
  });

  it('keeps a live offer through a long queue and stops renewing it as soon as it starts', async () => {
    const { run, renew, row } = fixture();
    uploadManager.setMaxConcurrent(1);
    api.completeUploadSession.mockResolvedValue({ id: 54 });
    let release!: () => void;
    api.initUploadSession.mockImplementationOnce(() => new Promise((_, reject) => {
      release = () => reject(new Error('offline'));
    }));
    try {
      const prior = uploadManager.createBatch([{
        file: { name: 'prior', size: 4 } as File, sendPartBatch: vi.fn(), libraryId: 7, parentId: 9,
      }]);
      await vi.waitFor(() => expect(api.initUploadSession).toHaveBeenCalledOnce());
      vi.useFakeTimers();
      const done = run();
      await vi.advanceTimersByTimeAsync(600_001);
      expect(renew).toHaveBeenCalledTimes(10);
      expect(uploadManager.getSummary().queued).toBe(1);
      release();
      await prior.done;
      await done;
      await vi.advanceTimersByTimeAsync(120_000);
      expect(renew).toHaveBeenCalledTimes(10);
      expect(row().status).toBe('imported');
    } finally {
      uploadManager.setMaxConcurrent(10);
    }
  });

  it('does not start a queued stream against a replacement server', async () => {
    const { run, row, cancel } = fixture();
    uploadManager.setMaxConcurrent(1);
    let release!: () => void;
    api.initUploadSession.mockImplementationOnce(() => new Promise((_, reject) => {
      release = () => reject(new Error('offline'));
    }));
    try {
      const prior = uploadManager.createBatch([{
        file: { name: 'prior', size: 4 } as File, sendPartBatch: vi.fn(), libraryId: 7, parentId: 9,
      }]);
      await vi.waitFor(() => expect(api.initUploadSession).toHaveBeenCalledOnce());
      const stopped = expect(run()).rejects.toMatchObject({ name: 'AbortError' });
      expect(uploadManager.getSummary().queued).toBe(1);
      API_CONFIG.BASE_URL = 'https://other.invalid/api';
      release();
      await prior.done;
      await stopped;
      expect(row().status).toBe('failed');
      expect(cancel).toHaveBeenCalled();
      expect(api.initUploadSession).toHaveBeenCalledOnce();
      expect(api.signUploadParts).not.toHaveBeenCalled();
    } finally {
      uploadManager.setMaxConcurrent(10);
    }
  });
});

it('locks cancellation while committing and never retries an ambiguous completion', async () => {
  let fail!: (reason: unknown) => void;
  const completion = new Promise<never>((_, reject) => { fail = reject; });
  const manager = new UploadManager(async ({ input }) => {
    await input.beforeCommit?.();
    return completion;
  });
  const task = manager.createBatch([{ file: { name: 'test', size: 1 } as File, libraryId: 7, parentId: 9 }]);
  await Promise.resolve();
  await Promise.resolve();
  expect(manager.cancelTask(task.taskIds[0])).toBe(false);
  fail(new UploadCommitUnknownError('up', 'op', null));
  expect(await task.terminal).toBe('failed');
  expect(manager.retryTask(task.taskIds[0])).toBeNull();
});

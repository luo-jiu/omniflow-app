import { describe, expect, it, vi } from 'vitest';
import { API_CONFIG } from '@/config/api';
import { auth } from '@/utils/auth';
import type { EmbeddedBrowserDownloadEvent } from '../downloads/types';
import type { BrowserDownloadUploadResult } from '../downloads/services/browser-download-upload';
import { CapturedOutputWorkflowCoordinator, type CapturedOutputWorkflowCoordinatorOptions, type CapturedOutputWorkflowStorage } from './captured-output-workflow-coordinator';

const target = { libraryId: 7, id: 4, name: '视频', pathLabel: '/视频' };

function file(id: string, state: EmbeddedBrowserDownloadEvent['state'] = 'completed'): EmbeddedBrowserDownloadEvent {
  return { downloadId: id, fileName: id + '.mp4', receivedBytes: state === 'started' ? 0 : 100, totalBytes: 100,
    state, tempPath: '/stage/' + id, url: 'https://example.test/video?id=secret', pageUrl: 'https://example.test/#private' };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(res => { resolve = res; });
  return { promise, resolve };
}

function storage(): CapturedOutputWorkflowStorage {
  let data: string | null = null;
  return { getItem: () => data, removeItem: () => { data = null; }, setItem: (_, value) => { data = value; } };
}

function setup(options: CapturedOutputWorkflowCoordinatorOptions = {}) {
  let emit!: (event: EmbeddedBrowserDownloadEvent) => void;
  const clean = vi.fn(async () => true);
  const ack = vi.fn(async () => true);
  const cancel = vi.fn(async () => true);
  const journal = options.storage ?? storage();
  const owner = new CapturedOutputWorkflowCoordinator({
    getOwner: () => 'tester', storage: journal, cleanupDownload: clean, acknowledgeDownload: ack, cancelDownload: cancel,
    subscribeDownloads: listener => { emit = listener; return vi.fn(); },
    listPendingDownloads: async () => [], listActiveDownloads: async () => [], ...options,
  });
  const stop = owner.subscribe(vi.fn());
  return { owner, emit, clean, cancel, ack, journal, stop, row: () => owner.getSnapshot()[0] };
}

describe('browser download lifecycle', () => {
  it('shows download progress at once and keeps the same row pending across workspace changes', async () => {
    const { owner, emit, row, stop, clean } = setup();
    emit(file('one', 'started'));
    expect(row()).toMatchObject({ status: 'downloading', download: { receivedBytes: 0 } });
    stop();
    emit(file('one', 'progress'));
    emit(file('one'));
    owner.subscribe(vi.fn());
    expect(owner.getSnapshot()).toHaveLength(1);
    expect(row()).toMatchObject({ status: 'pending', download: { receivedBytes: 100 } });
    expect(clean).not.toHaveBeenCalled();
  });

  it('applies an early destination once, publishes upload progress and the final node, and cleans on success', async () => {
    const upload = deferred<BrowserDownloadUploadResult>();
    const startUpload = vi.fn((_download, _target, progress) => {
      progress(38);
      return { result: upload.promise, cancel: vi.fn() };
    });
    const { owner, emit, row, clean, ack } = setup({ startUpload });
    const onImported = vi.fn();
    owner.subscribeImports(onImported);
    emit(file('one', 'started'));
    owner.chooseTarget('one', target);
    expect(startUpload).not.toHaveBeenCalled();
    emit(file('one'));
    emit(file('one'));
    expect(row()).toMatchObject({ status: 'importing', target, uploadPercent: 38 });
    expect(startUpload).toHaveBeenCalledTimes(1);
    expect(owner.chooseTarget('one', target)).toBe(false);
    upload.resolve({ status: 'imported', nodeId: 55 });
    await vi.waitFor(() => expect(onImported).toHaveBeenCalledOnce());
    expect(row()).toMatchObject({ status: 'imported', nodeId: 55 });
    expect(clean).toHaveBeenCalledWith('/stage/one');
    expect(ack).toHaveBeenCalledWith('one');
  });

  it('retries only a definitively failed import, using the same staged file', async () => {
    const startUpload = vi.fn().mockReturnValueOnce({ result: Promise.resolve({ status: 'import-failed', error: '不可达' }) })
      .mockReturnValueOnce({ result: Promise.resolve({ status: 'imported', nodeId: 45 }) });
    const { owner, emit, row, clean } = setup({ startUpload });
    emit(file('one')); emit(file('two'));
    owner.chooseTarget('two', target);
    await vi.waitFor(() => expect(row().status).toBe('import-failed'));
    expect(clean).not.toHaveBeenCalled();
    await expect(owner.retryImport('two')).resolves.toBe(true);
    expect(startUpload.mock.calls.map(([download]) => download.tempPath)).toEqual(['/stage/two', '/stage/two']);
    expect(owner.getSnapshot().map(item => item.status)).toEqual(['imported', 'pending']);
  });

  it('allows another local save after cancelling the system dialog and keeps uncertain imports locked', async () => {
    const save = vi.fn().mockResolvedValueOnce({ canceled: true }).mockResolvedValueOnce({ canceled: false, filePath: '/out' });
    const { owner, emit, row, clean } = setup({
      startUpload: () => ({ result: Promise.resolve({ status: 'unknown' }), cancel: vi.fn() }),
      saveFile: save,
    });
    emit(file('one'));
    owner.chooseTarget('one', target);
    await vi.waitFor(() => expect(row().status).toBe('unknown'));
    await expect(owner.saveToDesktop('one')).resolves.toBe(false);
    expect(owner.chooseTarget('one', target)).toBe(false);
    await expect(owner.retryImport('one')).resolves.toBe(false);
    expect(clean).not.toHaveBeenCalled();
    await expect(owner.saveToDesktop('one')).resolves.toBe(true);
    expect(row().status).toBe('saved');
  });

  it('lets a stale active snapshot and late progress yield to a live terminal event', async () => {
    const active = deferred<EmbeddedBrowserDownloadEvent[]>();
    const { owner, emit, row, cancel } = setup({ listActiveDownloads: () => active.promise });
    emit(file('one', 'started'));
    await owner.cancelDownload('one');
    expect(cancel).toHaveBeenCalledWith('one');
    emit(file('one', 'cancelled'));
    active.resolve([file('one', 'progress')]);
    await active.promise;
    emit(file('one', 'progress'));
    expect(row().status).toBe('cancelled');
    await owner.discard('one');
    expect(owner.getSnapshot()).toEqual([]);
  });

  it('restores chosen targets on a host-backed transfer without logging sensitive URLs or paths', async () => {
    const { owner, emit, journal } = setup();
    emit(file('one', 'started'));
    owner.chooseTarget('one', target);
    const raw = journal.getItem('');
    expect(raw).toContain('example.test');
    expect(raw).not.toMatch(/secret|private|\/stage\//);
    const startUpload = vi.fn(() => ({ result: Promise.resolve({ status: 'imported' as const, nodeId: 7 }), cancel: vi.fn() }));
    const restored = setup({ storage: journal, startUpload, listPendingDownloads: async () => [file('one')] });
    await vi.waitFor(() => expect(restored.row()).toMatchObject({ status: 'imported', nodeId: 7 }));
    expect(startUpload).toHaveBeenCalledOnce();
  });

  it('restores an in-flight upload as unknown and identifies a missing staged file', async () => {
    const upload = deferred<BrowserDownloadUploadResult>();
    const { owner, emit, journal } = setup({ startUpload: () => ({ result: upload.promise, cancel: vi.fn() }) });
    emit(file('one')); emit(file('gone'));
    owner.chooseTarget('one', target);
    const restored = setup({ storage: journal, listPendingDownloads: async () => [file('one')] });
    await vi.waitFor(() => expect(restored.owner.getSnapshot()).toEqual(expect.arrayContaining([
      expect.objectContaining({ status: 'unknown' }), expect.objectContaining({ status: 'unavailable' }),
    ])));
    expect(restored.owner.getSnapshot()).toHaveLength(2);
    expect(restored.owner.chooseTarget('one', target)).toBe(false);
  });

  it('keeps failed network downloads in history and only discards the selected staged file', async () => {
    const { owner, emit, row, clean, ack } = setup();
    emit(file('one'));
    emit({ ...file('network', 'failed'), error: '断网' });
    expect(row()).toMatchObject({ status: 'failed', error: '断网' });
    await owner.discard('network');
    expect(clean).not.toHaveBeenCalled();
    await owner.discard('one');
    expect(ack).toHaveBeenCalledWith('one');
    expect(clean).toHaveBeenCalledWith('/stage/one');
  });

  it('cancels active downloads on logout and ignores their late completions even after another login', async () => {
    const { owner, emit, clean, cancel, journal } = setup();
    emit(file('running', 'started')); emit(file('stored'));
    await owner.clearForAuthSession();
    expect(cancel).toHaveBeenCalledWith('running');
    expect(clean).not.toHaveBeenCalledWith('/stage/running');
    expect(journal.getItem('')).toBeNull();
    owner.subscribe(vi.fn());
    emit(file('running')); emit(file('new'));
    expect(owner.getSnapshot().map(item => item.download.downloadId)).toEqual(['new']);
    expect(clean).toHaveBeenCalledWith('/stage/running');
  });
  it('does not drop an older selected target or an uncertain upload when more than 64 files await action', async () => {
    const { owner, emit, journal } = setup({ startUpload: () => ({ result: Promise.resolve({ status: 'unknown' }), cancel: vi.fn() }) });
    emit(file('old', 'started'));
    owner.chooseTarget('old', target);
    emit(file('uncertain'));
    owner.chooseTarget('uncertain', target);
    for (let i = 0; i < 66; i++) emit(file(String(i)));
    await vi.waitFor(() => expect(owner.getSnapshot().find(row => row.download.downloadId === 'uncertain')?.status).toBe('unknown'));
    const restored = setup({
      storage: journal,
      listActiveDownloads: async () => [file('old', 'progress')],
      listPendingDownloads: async () => [file('uncertain'), ...Array.from({ length: 66 }, (_, i) => file(String(i)))],
    });
    await vi.waitFor(() => expect(restored.owner.getSnapshot()).toHaveLength(68));
    expect(restored.owner.getSnapshot().find(row => row.download.downloadId === 'old')?.target).toEqual(target);
    expect(restored.owner.chooseTarget('uncertain', target)).toBe(false);
  });

  it('expires an idle staged file without asking the source site or uploading', async () => {
    vi.useFakeTimers();
    try {
      const { owner, emit, row, clean } = setup();
      emit({ ...file('one'), expiresAt: Date.now() + 2000 });
      await vi.advanceTimersByTimeAsync(2500);
      expect(row().status).toBe('expired');
      expect(owner.chooseTarget('one', target)).toBe(false);
      await expect(owner.saveToDesktop('one')).resolves.toBe(false);
      expect(clean).toHaveBeenCalledWith('/stage/one');
    } finally {
      vi.useRealTimers();
    }
  });

  it('cleans unseen old-account host snapshots before a new login can consume them', async () => {
    const active = deferred<EmbeddedBrowserDownloadEvent[]>();
    const staged = deferred<EmbeddedBrowserDownloadEvent[]>();
    const { owner, emit, clean, cancel } = setup({
      listActiveDownloads: () => active.promise,
      listPendingDownloads: () => staged.promise,
    });
    const clearing = owner.clearForAuthSession();
    owner.subscribe(vi.fn());
    emit(file('legit', 'started'));
    active.resolve([file('old-native', 'progress')]);
    staged.resolve([file('old-staged')]);
    await clearing;
    await vi.waitFor(() => expect(owner.getSnapshot().map(row => row.download.downloadId)).toEqual(['legit']));
    expect(clean).toHaveBeenCalledWith('/stage/old-staged');
    expect(cancel).toHaveBeenCalledWith('old-native');
    emit(file('old-native'));
    expect(owner.getSnapshot().map(row => row.download.downloadId)).toEqual(['legit']);
  });

  it('migrates the previous in-flight journal without treating the missing upload receipt as a known failure', async () => {
    const journal = storage();
    journal.setItem('', JSON.stringify({ version: 1, items: [{ download: file('old'), queuedAt: Date.now(), status: 'importing' }] }));
    const { owner, row } = setup({ storage: journal, listPendingDownloads: async () => [file('old')] });
    await vi.waitFor(() => expect(row()?.status).toBe('unknown'));
    expect(owner.chooseTarget('old', target)).toBe(false);
    expect(journal.getItem('')).not.toMatch(/secret|private|\/stage\//);
  });

  it('suppresses staged outputs of a different stored owner when switching accounts across a cold start', async () => {
    const { emit, journal } = setup();
    emit(file('private'));
    const other = setup({ storage: journal, getOwner: () => 'other', listPendingDownloads: async () => [file('private')] });
    await vi.waitFor(() => expect(other.ack).toHaveBeenCalledWith('private'));
    expect(other.owner.getSnapshot()).toEqual([]);
  });

  it('keeps an interrupted download visible and accepts a completion published just after recovery', async () => {
    const { owner, emit, journal } = setup();
    emit(file('slow', 'started')); owner.chooseTarget('slow', target);
    const startUpload = vi.fn(() => ({ result: Promise.resolve({ status: 'imported' as const, nodeId: 41 }), cancel: vi.fn() }));
    const recovered = setup({ storage: journal, startUpload });
    await vi.waitFor(() => expect(recovered.row()).toMatchObject({ status: 'failed', target, error: expect.stringContaining('中断') }));
    expect(recovered.owner.chooseTarget('slow', target)).toBe(false);
    recovered.emit(file('slow'));
    await vi.waitFor(() => expect(recovered.row()?.status).toBe('imported'));
    expect(startUpload).toHaveBeenCalledOnce();
  });

  it('keeps the verification warning when an uncertain staged output expires while offline', async () => {
    const now = Date.now();
    const { owner, emit, journal } = setup({ now: () => now, startUpload: () => ({
      result: Promise.resolve({ status: 'unknown' }), cancel: vi.fn(),
    }) });
    emit({ ...file('receipt'), expiresAt: now + 10_000 }); owner.chooseTarget('receipt', target);
    await vi.waitFor(() => expect(owner.getSnapshot()[0].status).toBe('unknown'));
    const recovered = setup({ now: () => now + 20_000, storage: journal });
    await vi.waitFor(() => expect(recovered.row()).toMatchObject({ status: 'expired', target, error: expect.stringContaining('核对') }));
    await expect(recovered.owner.saveToDesktop('receipt')).resolves.toBe(false);
    expect(recovered.owner.chooseTarget('receipt', target)).toBe(false);
    const reopened = setup({ now: () => now + 22_000, storage: journal });
    expect(reopened.row()).toMatchObject({ status: 'expired', error: expect.stringContaining('核对') });
  });

  it('does not declare a download missing or drop its destination when a host snapshot fails', async () => {
    const { owner, emit, journal } = setup();
    emit(file('later', 'started')); owner.chooseTarget('later', target);
    const recovered = setup({ storage: journal, listPendingDownloads: async () => { throw Error('IPC offline'); } });
    await Promise.resolve(); await Promise.resolve();
    expect(recovered.owner.getSnapshot()).toEqual([]);
    expect(journal.getItem('')).toContain('later');
    recovered.emit(file('later', 'progress'));
    expect(recovered.row()).toMatchObject({ target, status: 'downloading' });
  });

  it('clears an intended destination only while the download is running', async () => {
    const startUpload = vi.fn();
    const { owner, emit, row } = setup({ startUpload });
    emit(file('one', 'started')); owner.chooseTarget('one', target);
    expect(owner.clearTarget('one')).toBe(true);
    expect(owner.clearTarget('one')).toBe(false);
    emit(file('one'));
    expect(row()).toMatchObject({ status: 'pending' });
    expect(row().target).toBeUndefined();
    expect(startUpload).not.toHaveBeenCalled();
    expect(owner.clearTarget('one')).toBe(false);
  });

  it('does not restore a target for the same user ID at another backend', async () => {
    const backend = API_CONFIG.BASE_URL;
    const identity = vi.spyOn(auth, 'getUserInfo').mockReturnValue({ id: 781 });
    try {
      const { owner, emit, journal } = setup({ getOwner: undefined });
      emit(file('backend-a', 'started')); owner.chooseTarget('backend-a', target);
      API_CONFIG.BASE_URL = 'https://other.invalid/api';
      const restored = setup({ getOwner: undefined, storage: journal, listPendingDownloads: async () => [file('backend-a')] });
      await vi.waitFor(() => expect(restored.ack).toHaveBeenCalledWith('backend-a'));
      expect(restored.owner.getSnapshot()).toEqual([]);
    } finally {
      API_CONFIG.BASE_URL = backend;
      identity.mockRestore();
    }
  });

});

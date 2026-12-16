import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { EmbeddedBrowserCapturedResource } from '../types';
import { saveSelectedResources } from './embedded-browser-resource-download-actions';

const host = vi.hoisted(() => ({
  captureSession: vi.fn(() => 1), beginCapture: vi.fn(() => true),
  failCapture: vi.fn(), cancelledCapture: vi.fn(), finishLocalCapture: vi.fn(),
  save: vi.fn(),
}));
vi.mock('@douyinfe/semi-ui', () => ({ Toast: {} }));
vi.mock('../../workflows/captured-output-workflow-coordinator', () => ({ capturedOutputWorkflowCoordinator: host }));
vi.mock('./embedded-browser-resource.api', () => ({ downloadEmbeddedBrowserCapturedResource: host.save }));
const resource = (id: string, extra: Partial<EmbeddedBrowserCapturedResource> = {}): EmbeddedBrowserCapturedResource => ({
  tabId: 'tab', source: 'network', kind: 'media', capturedAt: 1, url: 'https://example.test/' + id, id, ...extra,
});
const target = { kind: 'library' as const, libraryId: 12, id: 34, name: 'Movies', pathLabel: '/Movies', storageProvider: 's3' };
const feedback = { toast: { info: vi.fn(), warning: vi.fn(), success: vi.fn(), error: vi.fn() }, writeText: vi.fn() };

describe('saving selected capture rows', () => {
  beforeEach(() => { vi.clearAllMocks(); host.save.mockResolvedValue({ ok: true }); });
  it('limits parallel live requests for a large direct batch and releases all reservations', async () => {
    const bridge = { reserveTaskStart: vi.fn(), releaseTaskStart: vi.fn(), sendCaptureUploadParts: vi.fn() };
    vi.stubGlobal('window', { location: { href: 'https://example.test/' }, electronEmbeddedBrowser: bridge });
    try {
      let release!: () => void;
      const first = new Promise<void>(resolve => { release = resolve; });
      host.save.mockImplementation(async () => { await first; return { ok: true }; });
      const saving = saveSelectedResources(Array.from({ length: 9 }, (_, i) => resource(i + '.mp4')), target, feedback);
      await vi.waitFor(() => expect(host.save).toHaveBeenCalledTimes(4));
      expect(bridge.reserveTaskStart).toHaveBeenCalledTimes(9);
      release();
      await saving;
      expect(bridge.releaseTaskStart).toHaveBeenCalledTimes(9);
      expect(host.save).toHaveBeenCalledTimes(9);
      for (const [, request] of host.save.mock.calls) expect(request.allowStream).toBe(true);
    } finally {
      vi.unstubAllGlobals();
    }
  });
  it('freezes the selected HLS mode on library saves only', async () => {
    const bridge = { reserveTaskStart: vi.fn(), releaseTaskStart: vi.fn(), sendCaptureStreamPart: vi.fn() };
    vi.stubGlobal('window', { location: { href: 'https://example.test/' }, electronEmbeddedBrowser: bridge });
    try {
      const hls = resource('clip.m3u8', { kind: 'manifest', ext: 'm3u8' });
      await saveSelectedResources([hls], target, feedback, new Map(), 'stream');
      await saveSelectedResources([hls], { kind: 'local', directoryPath: '/saved' }, feedback, new Map(), 'stream');
      expect(host.save.mock.calls[0][1].captureSave.hlsMode).toBe('stream');
      expect(host.save.mock.calls[1][1].captureSave.hlsMode).toBeUndefined();
    } finally {
      vi.unstubAllGlobals();
    }
  });
  it('sends direct, HLS and page resources to the chosen folder without opening local dialogs', async () => {
    const hls = resource('clip.m3u8', { kind: 'manifest', ext: 'm3u8' });
    await saveSelectedResources([resource('clip.mp4'), hls, resource('buffer', { url: 'blob:https://example.test/buffer', source: 'probe' })],
      target, feedback, new Map([[hls.id, { variantUrl: 'https://example.test/hd.m3u8' }]]));
    expect(host.save.mock.calls.map(([, request]) => request.captureSave.kind)).toEqual(['file', 'hls', 'page']);
    expect(host.save.mock.calls[1][1].captureSave.variantUrl).toBe('https://example.test/hd.m3u8');
    expect(host.beginCapture).toHaveBeenCalledTimes(3);
    for (const [index, [, request]] of host.save.mock.calls.entries()) {
      expect(request).toMatchObject({ captureSave: { destination: 'library' }, useSystemSaveDialog: false });
      expect(request.outputDirectoryPath).toBeUndefined();
      expect(host.beginCapture).toHaveBeenNthCalledWith(index + 1, expect.objectContaining({ downloadId: request.captureSave.downloadId }), target, 1);
    }
    expect(host.finishLocalCapture).not.toHaveBeenCalled();
  });
  it('continues after a failed file and retains the local destination for every row', async () => {
    host.save.mockResolvedValueOnce({ ok: false, error: 'HTTP 503' });
    await saveSelectedResources([resource('1.mp4'), resource('2.mp4')], { kind: 'local', directoryPath: '/saved' }, feedback);
    expect(host.save.mock.calls.map(([, request]) => request.outputDirectoryPath)).toEqual(['/saved', '/saved']);
    expect(host.failCapture).toHaveBeenCalledWith(host.save.mock.calls[0][1].captureSave.downloadId, 'HTTP 503');
    expect(host.finishLocalCapture).toHaveBeenCalledWith(host.save.mock.calls[1][1].captureSave.downloadId);
  });
  it('shows the recording guidance returned for a live HLS playlist', async () => {
    const message = 'Use recording for a live playlist';
    host.save.mockResolvedValueOnce({ ok: false, error: message });
    await saveSelectedResources([resource('live.m3u8', { kind: 'manifest', ext: 'm3u8' })], target, feedback);
    expect(feedback.toast.error).toHaveBeenCalledWith(message);
    expect(host.finishLocalCapture).not.toHaveBeenCalled();
  });
  it('saves a single MPD as its original manifest at the confirmed target', async () => {
    await saveSelectedResources([resource('stream.mpd', { kind: 'manifest', ext: 'mpd' })], target, feedback);
    expect(host.save).toHaveBeenCalledOnce();
    expect(host.save).toHaveBeenCalledWith('tab', expect.objectContaining({
      captureSave: { destination: 'library', downloadId: expect.any(String), kind: 'file' },
      resourceId: 'stream.mpd', suggestedFileName: 'stream.mpd', useSystemSaveDialog: false,
    }));
    expect(host.beginCapture).toHaveBeenCalledWith(expect.anything(), target, 1);
  });
  it('does not deliver a cancelled item and keeps the destination for the remaining selection', async () => {
    host.save.mockResolvedValueOnce({ cancelled: true, ok: false });
    await saveSelectedResources([resource('one.mp4'), resource('two.mp4')], { kind: 'local', directoryPath: '/saved' }, feedback);
    expect(host.cancelledCapture).toHaveBeenCalledWith(host.save.mock.calls[0][1].captureSave.downloadId);
    expect(host.finishLocalCapture).toHaveBeenCalledTimes(1);
    expect(host.finishLocalCapture).toHaveBeenCalledWith(host.save.mock.calls[1][1].captureSave.downloadId);
    expect(host.failCapture).not.toHaveBeenCalled();
  });
  it.each([{ ...target, storageProvider: '' }, { ...target, id: 0 }, { kind: 'local' as const, directoryPath: '' }])(
    'rejects an incomplete target before staging any files', async incomplete => {
      await expect(saveSelectedResources([resource('movie.mp4')], incomplete, feedback)).rejects.toThrow();
      expect(host.beginCapture).not.toHaveBeenCalled();
      expect(host.save).not.toHaveBeenCalled();
    },
  );
  it('stops a queued batch when the original authenticated session can no longer begin work', async () => {
    host.beginCapture.mockReturnValueOnce(true).mockReturnValueOnce(false);
    await saveSelectedResources([resource('1.mp4'), resource('2.mp4'), resource('3.mp4')], target, feedback);
    expect(host.save).toHaveBeenCalledTimes(1);
  });
});

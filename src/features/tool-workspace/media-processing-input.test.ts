import { afterEach, describe, expect, it, vi } from 'vitest';
import type { MediaProcessingInput } from './media-processing-input';
import { canMergeProcessingInputs, extractProcessingInput, mergeProcessingInputs, transcodeProcessingInput } from './media-processing-input';

const { link } = vi.hoisted(() => ({ link: vi.fn() }));
vi.mock('@/features/embedded-browser/resources/services/embedded-browser-resource-download-actions', () => ({ mergeCapturedResources: vi.fn(), transcodeCapturedResource: vi.fn() }));
vi.mock('@/features/file-explorer/services/file.api', () => ({ getFileLink: link }));

const video: MediaProcessingInput = { source: 'library', nodeId: 1, libraryId: 12, name: 'picture.mp4', role: 'video' };
const audio: MediaProcessingInput = { source: 'library', nodeId: 2, libraryId: 12, name: 'sound.wav', role: 'audio' };
const captured: MediaProcessingInput = { source: 'capture', resource: {
  capturedAt: 1, ext: 'm4s', id: 'opaque', kind: 'media', source: 'network', tabId: 'tab', url: 'https://cdn.test/sound.m4s',
} };

afterEach(() => { vi.unstubAllGlobals(); vi.clearAllMocks(); });

describe('selected media processing', () => {
  it('accepts exactly two complementary items and recognizes an unlabeled captured M4S', () => {
    expect(canMergeProcessingInputs([audio, video])).toBe(true);
    expect(canMergeProcessingInputs([captured, video])).toBe(true);
    for (const items of [[audio], [video, video], [video, audio, captured], [video, { ...audio, libraryId: 13 }]]) {
      expect(canMergeProcessingInputs(items)).toBe(false);
    }
  });

  it('dispatches exactly one extraction and preserves missing-track failures', async () => {
    const process = vi.fn().mockResolvedValueOnce({ ok: true, outputPath: '/out/picture-audio.m4a' })
      .mockResolvedValueOnce({ ok: false, error: 'MEDIA_VIDEO_TRACK_MISSING' });
    vi.stubGlobal('window', { electronEmbeddedBrowser: { processMediaSelection: process } });
    link.mockResolvedValueOnce('https://files.test/current-link');
    await extractProcessingInput(video, 'audio', '/out');
    await expect(extractProcessingInput(captured, 'video', '/temp/job')).rejects.toThrow('MEDIA_VIDEO_TRACK_MISSING');
    expect(link.mock.calls).toEqual([[1, 12, 120]]);
    expect(process.mock.calls).toEqual([
      [{ operation: 'extract', outputDirectoryPath: '/out', track: 'audio',
        file: { source: 'library', libraryId: 12, name: video.name, url: 'https://files.test/current-link' } }],
      [{ operation: 'extract', outputDirectoryPath: '/temp/job', track: 'video',
        file: { source: 'capture', tabId: 'tab', resourceId: 'opaque' } }],
    ]);
  });

  it('refreshes the signed library link for each action and sends only the opaque captured reference', async () => {
    const process = vi.fn(async () => ({ ok: true, outputPath: '/out/result.mp4' }));
    vi.stubGlobal('window', { electronEmbeddedBrowser: { processMediaSelection: process } });
    link.mockResolvedValueOnce('https://files.test/first').mockResolvedValueOnce('https://files.test/second');
    await transcodeProcessingInput(video, 'mp3', '/out');
    await mergeProcessingInputs([captured, video], '/out');
    expect(link.mock.calls).toEqual([[1, 12, 120], [1, 12, 120]]);
    expect(process.mock.calls).toEqual([
      [{ operation: 'transcode', outputDirectoryPath: '/out', outputFormat: 'mp3',
        file: { source: 'library', libraryId: 12, name: video.name, url: 'https://files.test/first' } }],
      [{ operation: 'merge', outputDirectoryPath: '/out',
        video: { source: 'library', libraryId: 12, name: video.name, url: 'https://files.test/second' },
        audio: { source: 'capture', tabId: 'tab', resourceId: 'opaque' } }],
    ]);
  });
});

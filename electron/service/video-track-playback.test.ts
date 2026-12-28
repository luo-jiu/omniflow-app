import { execFileSync } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { WebContents } from 'electron';
import { expect, it, vi } from 'vitest';
import { resolveDesktopFfmpegPath, resolveDesktopFfprobePath } from '../platform/mediaExecutable';
import { clearFileTransferRuntime, initializeFileTransferRuntime } from './fileTransferRuntime';
import { openLocalFilePreview, releaseWindowPreviews } from './local-file-preview';
import { probeVideoTracks, extractVideoSubtitle } from './video-tracks';
import { handleCompatibleAudio, openCompatibleAudio } from './video-compatible-audio';
import { preferredSubtitleTrack } from '../../src/shared/video-tracks';
import { findActiveTimedTextCue, parseTimedText } from '../../src/features/file-viewer/timed-text/subtitle';

it('reads a pinned local MKV through the range broker and supplies timed text and a scoped stereo stream', async context => {
  const binary = await resolveDesktopFfmpegPath();
  if (!binary || !await resolveDesktopFfprobePath()) return context.skip();
  const root = await mkdtemp(path.join(os.tmpdir(), 'of-tracks-'));
  const owner = { mainFrame: { url: 'https://app.test/#/libraries/3' }, isDestroyed: () => false } as WebContents;
  const input = path.join(root, 'fixture.mkv');
  const abort = new AbortController();
  try {
    const maps = Array.from({ length: 45 }, () => ['-map', '2:s']).flat();
    execFileSync(binary, [
      '-v', 'error', '-f', 'lavfi', '-i', 'color=c=black:s=32x32:r=2:d=8',
      '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000:duration=8',
      '-f', 'srt', '-i', 'pipe:0', '-map', '0:v', '-map', '1:a', ...maps,
      '-c:v', 'ffv1', '-c:a', 'eac3', '-ac', '6', '-c:s', 'copy', '-disposition:s', '0',
      '-metadata:s:s:0', 'language=eng', '-metadata:s:s:35', 'language=zho', '-metadata:s:s:35', 'title=简体中文',
      '-metadata:s:s:40', 'language=zho', '-metadata:s:s:40', 'title=繁體中文', input,
    ], { input: '1\n00:00:00,400 --> 00:00:01,100\nFirst\n\n2\n00:00:05,500 --> 00:00:06,800\nSecond\n\n', timeout: 10_000 });
    await initializeFileTransferRuntime();
    const { url } = await openLocalFilePreview(owner, input);
    const info = await probeVideoTracks(owner, url, null, abort.signal);
    expect(info.audio).toMatchObject({ codec: 'eac3', index: 1, channels: 6 });
    expect(info.subtitles).toHaveLength(45);
    expect(preferredSubtitleTrack(info.subtitles, 'zh-CN')?.index).toBe(37);
    const srt = await extractVideoSubtitle(owner, url, null, abort.signal, 37, { start: 4, duration: 3 });
    expect(findActiveTimedTextCue(parseTimedText(srt), 6)?.lines).toEqual(['Second']);
    const done = vi.fn();
    const stream = await openCompatibleAudio(owner, {
      kind: 'audio', id: 'fixture', sessionId: 'playback', url, libraryId: null, index: 1, start: 3,
    }, abort.signal, done);
    const read = () => handleCompatibleAudio(Object.assign(new Request(stream), { initiatorOrigin: 'https://app.test' }));
    expect(handleCompatibleAudio(new Request(stream)).status).toBe(403);
    const response = read();
    expect(response.status).toBe(200);
    expect(read().status).toBe(404);
    const data = Buffer.from(await response.arrayBuffer());
    const samples = execFileSync(binary, ['-v', 'error', '-i', 'pipe:0', '-f', 's16le', 'pipe:1'], {
      input: data, timeout: 5_000, maxBuffer: 2_000_000,
    });
    expect(samples.byteLength / (48_000 * 2 * 2)).toBeCloseTo(5, 0);
    expect(samples.some(byte => byte > 0)).toBe(true);
    await vi.waitFor(() => expect(done).toHaveBeenCalledOnce());
  } finally {
    abort.abort();
    releaseWindowPreviews(owner);
    await clearFileTransferRuntime();
    await rm(root, { recursive: true, force: true });
  }
}, 30_000);

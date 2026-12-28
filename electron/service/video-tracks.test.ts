import { PassThrough } from 'node:stream';
import type { WebContents } from 'electron';
import { beforeEach, expect, it, vi } from 'vitest';
import { extractVideoSubtitle, probeVideoTracks } from './video-tracks';

const io = vi.hoisted(() => ({
  open: vi.fn(), exec: vi.fn(), probe: vi.fn(), ffmpeg: vi.fn(), release: vi.fn(),
}));
vi.mock('./video-track-input', () => ({ openVideoTrackInput: io.open }));
vi.mock('node:child_process', () => ({ execFile: io.exec }));
vi.mock('../platform/mediaExecutable', () => ({
  resolveDesktopFfmpegPath: io.ffmpeg, resolveDesktopFfprobePath: io.probe,
}));

const owner = {} as WebContents;
const url = 'omniflow-local-file://preview/sample.mkv';
const signal = new AbortController().signal;
type Done = (error: Error | null, stdout: string) => void;

beforeEach(() => {
  vi.resetAllMocks();
  io.probe.mockResolvedValue('ffprobe');
  io.ffmpeg.mockResolvedValue('ffmpeg');
  io.open.mockImplementation(async (_owner, _url, _id, signal: AbortSignal) => ({
    args: ['-i', 'authorized-input'], signal, release: io.release,
  }));
});

function output(text: string) {
  io.exec.mockImplementationOnce((_bin, _args, _options, done: Done) => {
    done(null, text);
    return {};
  });
}

it('returns every subtitle in stream order, retains unsupported entries and prefers default audio', async () => {
  const captions = Array.from({ length: 45 }, (_, offset) => ({
    index: offset + 3, codec_type: 'subtitle', codec_name: offset === 0 ? 'hdmv_pgs_subtitle' : 'subrip',
    disposition: { default: offset === 40 ? 1 : 0, forced: offset === 1 ? 1 : 0 },
    tags: { language: 'zho', title: offset === 0 ? 'x'.repeat(400) : '简体中文\n' },
  })).reverse();
  output(JSON.stringify({ streams: [
    { index: 0, codec_type: 'video', codec_name: 'hevc', avg_frame_rate: '24000/1001' },
    { index: 1, codec_type: 'audio', codec_name: 'aac', channels: 2 },
    { index: 2, codec_type: 'audio', codec_name: 'eac3', channels: 6, disposition: { default: 1 } },
    ...captions,
  ] }));
  const result = await probeVideoTracks(owner, url, null, signal);
  expect(result.video).toEqual({ codec: 'hevc', frameRate: 23.976 });
  expect(result.audio).toEqual({ index: 2, codec: 'eac3', channels: 6 });
  expect(result.subtitles).toHaveLength(45);
  expect(result.subtitles[0]).toMatchObject({ index: 3, supported: false, title: 'x'.repeat(200) });
  expect(result.subtitles[1]).toMatchObject({ index: 4, forced: true, supported: true });
  expect(result.subtitles[40]).toEqual({
    index: 43, codec: 'subrip', isDefault: true, forced: false, supported: true, language: 'zho', title: '简体中文',
  });
  const [bin, args, options] = io.exec.mock.calls[0];
  expect(io.exec).toHaveBeenCalledOnce();
  expect(bin).toBe('ffprobe');
  expect(args[args.indexOf('-show_entries') + 1]).toContain('avg_frame_rate');
  expect(args[args.indexOf('-show_entries') + 1]).toContain('attached_pic');
  expect(args).not.toContain(url);
  expect(options.env).toMatchObject({ no_proxy: '127.0.0.1', NO_PROXY: '127.0.0.1' });
  expect(io.release).toHaveBeenCalledOnce();
});

it('skips cover art and prefers the first default video stream in index order', async () => {
  const cover = { index: 0, codec_type: 'video', codec_name: 'mjpeg', disposition: { attached_pic: 1, default: 1 } };
  const first = { index: 1, codec_type: 'video', codec_name: 'h264', avg_frame_rate: '25/1' };
  const primary = { index: 2, codec_type: 'video', codec_name: 'av1', avg_frame_rate: '30000/1001', disposition: { default: 1 } };
  output(JSON.stringify({ streams: [cover] }));
  output(JSON.stringify({ streams: [cover, first] }));
  output(JSON.stringify({ streams: [{ ...primary, index: 3, codec_name: 'vp9' }, primary, first, cover] }));
  expect((await probeVideoTracks(owner, url, null, signal)).video).toBeUndefined();
  expect((await probeVideoTracks(owner, url, null, signal)).video).toEqual({ codec: 'h264', frameRate: 25 });
  expect((await probeVideoTracks(owner, url, null, signal)).video).toEqual({ codec: 'av1', frameRate: 29.97 });
});

it.each(['0/0', '25/0', '0/1', '-1/2', '90000/1', '30/1/2', 'N/A', null])(
  'ignores invalid average frame rate %s while retaining the codec', async value => {
    output(JSON.stringify({ streams: [{ index: 0, codec_type: 'video', codec_name: 'h264', avg_frame_rate: value }] }));
    const result = await probeVideoTracks(owner, url, null, signal);
    expect(result.video?.codec).toBe('h264');
    expect(result.video?.frameRate).toBeUndefined();
  },
);

it('keeps the first audio track without a default and recognizes text versus image codecs', async () => {
  output(JSON.stringify({ streams: [
    { index: 0, codec_type: 'audio', codec_name: 'aac' },
    { index: 1, codec_type: 'audio', codec_name: 'ac3' },
    ...['ass', 'ssa', 'mov_text', 'webvtt', 'dvd_subtitle', 'unknown'].map((codec_name, i) =>
      ({ index: i + 2, codec_type: 'subtitle', codec_name })),
  ] }));
  const result = await probeVideoTracks(owner, url, 8, signal);
  expect(result.audio).toEqual({ index: 0, codec: 'aac', channels: 0 });
  expect(result.subtitles.map(track => track.supported)).toEqual([true, true, true, true, false, false]);
});

it('rejects malformed metadata and suppresses process errors with private arguments', async () => {
  output('invalid response containing private data');
  await expect(probeVideoTracks(owner, url, null, signal)).rejects.toThrow(/^VIDEO_TRACK_PROBE_FAILED$/);
  io.exec.mockImplementationOnce((_bin, _args, _options, done: Done) => {
    done(new Error('failed to run with private arguments'), '');
  });
  await expect(extractVideoSubtitle(owner, url, null, signal, 3)).rejects.toThrow(/^VIDEO_SUBTITLE_EXTRACTION_FAILED$/);
  expect(io.release).toHaveBeenCalledTimes(2);
});

it('rejects untrusted stream indexes and time ranges before opening a source', async () => {
  for (const index of [-1, 1.5, Infinity, 1_000]) {
    await expect(extractVideoSubtitle(owner, url, null, signal, index)).rejects.toThrow('INVALID_SUBTITLE_REQUEST');
  }
  for (const [start, duration] of [[-2, 5], [NaN, 10], [3, 0], [2, 601], [2, Infinity]]) {
    await expect(extractVideoSubtitle(owner, url, null, signal, 4, { start, duration })).rejects.toThrow('INVALID_SUBTITLE_REQUEST');
  }
  expect(io.open).not.toHaveBeenCalled();
});

it('avoids seeking past the first mov_text cue at the start of an MP4', async () => {
  output('');
  const source = 'omniflow-local-file://preview/sample.mp4';
  await expect(extractVideoSubtitle(owner, source, null, signal, 1, { start: 0, duration: 60 })).resolves.toBe('');
  expect(io.exec.mock.calls[0][1]).not.toContain('-ss');
});

it('restores absolute times for a window and ends a sparse subtitle read on the video clock', async () => {
  const expected = '1\n00:00:12,000 --> 00:00:15,000\n1 < 2\n';
  const kill = vi.fn();
  let stoppedEarly = false;
  io.exec.mockImplementationOnce((_bin, _args, _options, done: Done) => {
    const stderr = new PassThrough();
    kill.mockImplementation(() => {
      queueMicrotask(() => done(Object.assign(new Error('terminated'), { signal: 'SIGKILL' }),
        expected.replace('1 < 2', '{\\an8}<i>1 < 2</i>')));
      return true;
    });
    queueMicrotask(() => {
      stderr.write('out_time_us=59000000\n');
      stoppedEarly = kill.mock.calls.length > 0;
      stderr.end('out_time_us=63000000\n');
    });
    return { stderr, kill };
  });
  const result = await extractVideoSubtitle(owner, url, null, signal, 37, { start: 10, duration: 60 });
  expect(result).toBe(expected);
  expect(stoppedEarly).toBe(false);
  expect(kill).toHaveBeenCalledWith('SIGKILL');
  const [bin, args] = io.exec.mock.calls[0];
  expect(bin).toBe('ffmpeg');
  expect(args.indexOf('-ss')).toBeLessThan(args.indexOf('-i'));
  expect(args[args.indexOf('-output_ts_offset') + 1]).toBe('10.000');
  expect(args).toContain('0:37');
  expect(args.slice(-3)).toEqual(['-f', 'srt', 'pipe:1']);
  expect(io.release).toHaveBeenCalledOnce();
});

it('cancels a running read, discards late output and releases its grant', async () => {
  const controller = new AbortController();
  io.exec.mockImplementationOnce((_bin, _args, options, done: Done) => {
    expect(options.signal).toBe(controller.signal);
    controller.abort();
    done(null, 'late output');
  });
  await expect(extractVideoSubtitle(owner, url, null, controller.signal, 3)).rejects.toMatchObject({ name: 'AbortError' });
  await expect(probeVideoTracks(owner, url, null, controller.signal)).rejects.toMatchObject({ name: 'AbortError' });
  expect(io.open).toHaveBeenCalledOnce();
  expect(io.release).toHaveBeenCalledOnce();
});

const { resolveDesktopFfmpegPath, resolveDesktopFfprobePath } =
  await vi.importActual<typeof import('../platform/mediaExecutable')>('../platform/mediaExecutable');
const [ffmpeg, ffprobe] = await Promise.all([resolveDesktopFfmpegPath(), resolveDesktopFfprobePath()]);

it.skipIf(!ffmpeg || !ffprobe)('reads synthetic MKV subtitles in memory and never treats video as subtitle text', async () => {
  const { execFile, execFileSync } = await vi.importActual<typeof import('node:child_process')>('node:child_process');
  const mkv = execFileSync(ffmpeg!, [
    '-v', 'error', '-f', 'lavfi', '-i', 'color=size=32x32:rate=2:duration=30', '-f', 'srt', '-i', 'pipe:0',
    '-map', '0:v', '-map', '1:s', '-c:v', 'ffv1', '-g', '2', '-c:s', 'copy', '-metadata:s:s:0', 'language=zho',
    '-metadata:s:s:0', 'title=简体中文', '-f', 'matroska', 'pipe:1',
  ], { input: '1\n00:00:01,000 --> 00:00:02,000\nA\n\n2\n00:00:20,500 --> 00:00:22,000\nB\n\n', timeout: 5_000 });
  io.probe.mockResolvedValue(ffprobe);
  io.ffmpeg.mockResolvedValue(ffmpeg);
  io.exec.mockImplementation(execFile);
  io.open.mockResolvedValue({
    args: ['-protocol_whitelist', 'data', '-f', 'matroska', '-i', 'data:video/matroska;base64,' + mkv.toString('base64')],
    signal, release: io.release,
  });
  const info = await probeVideoTracks(owner, url, null, signal);
  expect(info.video).toEqual({ codec: 'ffv1', frameRate: 2 });
  expect(info.audio).toBeNull();
  expect(info.subtitles).toMatchObject([{ index: 1, codec: 'subrip', language: 'zho', title: '简体中文' }]);
  const read = (start: number) => extractVideoSubtitle(owner, url, null, signal, 1, { start, duration: 5 });
  expect(await read(0)).toContain('00:00:01,000');
  expect(await read(10)).toBe('');
  expect(await read(19)).toContain('00:00:20,500');
  expect((await extractVideoSubtitle(owner, url, null, signal, 1)).match(/-->/g)).toHaveLength(2);
  await expect(extractVideoSubtitle(owner, url, null, signal, 0)).rejects.toThrow('VIDEO_SUBTITLE_EXTRACTION_FAILED');
  expect(io.release).toHaveBeenCalledTimes(6);
});

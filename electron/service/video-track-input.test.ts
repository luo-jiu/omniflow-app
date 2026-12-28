import path from 'node:path';
import type { WebContents } from 'electron';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { openLocalFilePreview, releaseLocalFilePreview, releaseWindowPreviews } from './local-file-preview';
import type { MediaPreviewSource } from './mediaPreviewStream';
import { openVideoTrackInput, pinLibraryAudio } from './video-track-input';

const io = vi.hoisted(() => ({
  open: vi.fn(), stat: vi.fn(), release: vi.fn(),
  register: vi.fn<(read: MediaPreviewSource['read']) => void>(),
}));
vi.mock('node:fs/promises', () => ({ open: io.open, stat: io.stat }));
vi.mock('./fileTransferRuntime', () => ({
  getFileTransferDownloadUrlBroker: () => ({
    createMediaPreviewSource(read: MediaPreviewSource['read']) {
      io.register(read);
      return { url: 'http://127.0.0.1:1234/capture-preview/fixture', release: io.release };
    },
  }),
}));

function workspace() {
  return { mainFrame: { url: 'https://app.test/#/libraries/3' }, isDestroyed: () => false } as WebContents;
}
const owner = workspace();
const storage = 'https://storage.test/bucket/movie.mkv?X-Amz-Signature=fixture';
const content = 'https://api.test/api/v1/directory/content?token=fixture';
const signal = new AbortController().signal;

beforeEach(() => {
  vi.stubGlobal('__OMNIFLOW_API_BASE_URL__', 'https://api.test/api');
  vi.stubGlobal('__OMNIFLOW_STORAGE_ORIGINS__', ['https://storage.test']);
  const bytes = Buffer.from('0123456789');
  io.stat.mockResolvedValue({ isFile: () => true, size: bytes.length, mtimeMs: 10, dev: 1, ino: 7 });
  io.open.mockResolvedValue({
    stat: io.stat, close: async () => {},
    read: async (buffer: Buffer, offset: number, length: number, position: number) =>
      ({ bytesRead: bytes.copy(buffer, offset, position, position + length) }),
  });
});
afterEach(() => {
  releaseWindowPreviews(owner);
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

it('seeks through the pinned video handle, keeping both the path and preview grant out of argv', async () => {
  const file = path.resolve('test.mkv');
  const video = await openLocalFilePreview(owner, file);
  const input = await openVideoTrackInput(owner, video.url, null, signal);
  expect(input.args.join(' ')).not.toContain(file);
  expect(input.args.join(' ')).not.toContain(video.url);
  expect(input.args.slice(-2)).toEqual(['-i', 'http://127.0.0.1:1234/capture-preview/fixture']);
  expect(input.args).toContain('http,tcp');
  const read = io.register.mock.calls[0][0];
  const range = await read('bytes=6-8', signal);
  expect(range.status).toBe(206);
  expect(range.headers.get('Content-Range')).toBe('bytes 6-8/10');
  expect(await range.text()).toBe('678');
  expect(await (await read('bytes=0-2', signal)).text()).toBe('012');
  expect(io.open).toHaveBeenCalledOnce();
  await releaseLocalFilePreview(owner, video.url);
  expect(input.signal.aborted).toBe(true);
  input.release();
  expect(io.release).toHaveBeenCalledOnce();
});

it('refuses unrelated, changed and revoked local previews', async () => {
  const video = await openLocalFilePreview(owner, path.resolve('video.mp4'));
  const image = await openLocalFilePreview(owner, path.resolve('image.png'));
  await expect(openVideoTrackInput(workspace(), video.url, null, signal)).rejects.toThrow();
  await expect(openVideoTrackInput(owner, image.url, null, signal)).rejects.toThrow();
  io.stat.mockResolvedValueOnce({ size: 10, mtimeMs: 12 });
  await expect(openVideoTrackInput(owner, video.url, null, signal)).rejects.toThrow();
  await releaseLocalFilePreview(owner, video.url);
  await expect(openVideoTrackInput(owner, video.url, null, signal)).rejects.toThrow();
  expect(io.register).not.toHaveBeenCalled();
});

it.each([storage, content])('keeps granted object URLs inside the trusted reader and checks ETags on seeks', async url => {
  const request = vi.fn().mockResolvedValueOnce(new Response('one', { headers: { ETag: '"a"' } }))
    .mockResolvedValueOnce(new Response('two', { headers: { ETag: '"b"' } }));
  vi.stubGlobal('fetch', request);
  const input = await openVideoTrackInput(owner, url, 3, signal);
  expect(input.args.join(' ')).not.toContain(url);
  const read = io.register.mock.calls[0][0];
  expect(await (await read('bytes=0-2', signal)).text()).toBe('one');
  await expect(read('bytes=3-5', signal)).rejects.toThrow();
  const [address, options] = request.mock.calls[1];
  expect(address.href).toBe(url);
  expect(options).toMatchObject({ redirect: 'error', credentials: 'omit', cache: 'no-store' });
  expect(options.headers.get('Range')).toBe('bytes=3-5');
  expect(options.headers.get('If-Match')).toBe('"a"');
  input.release();
  expect(io.release).toHaveBeenCalledOnce();
});

it('rejects arbitrary paths and URLs, other workspaces and unapproved origins before issuing a lease', async () => {
  for (const url of ['file:///tmp/movie.mkv', 'pipe:0', 'https://storage.test/movie.mkv', 'https://api.test/api/other?token=fixture',
    'https://other.test/movie.mkv?sig=fixture', 'https://name@storage.test/movie.mkv?sig=fixture', content + '&more=1']) {
    await expect(openVideoTrackInput(owner, url, 3, signal)).rejects.toThrow();
  }
  await expect(openVideoTrackInput(owner, storage, 4, signal)).rejects.toThrow();
  await expect(openVideoTrackInput(owner, storage, null, signal)).rejects.toThrow();
  expect(io.register).not.toHaveBeenCalled();
});

it('withdraws only the cancelled lease and checks workspace ownership on every seek', async () => {
  const frame = { url: 'https://app.test/#/libraries/3' };
  const host = { mainFrame: frame, isDestroyed: () => false } as WebContents;
  const cancel = new AbortController();
  const first = await openVideoTrackInput(host, content, 3, cancel.signal);
  const second = await openVideoTrackInput(host, content, 3, signal);
  cancel.abort();
  expect(first.signal.aborted).toBe(true);
  expect(second.signal.aborted).toBe(false);
  frame.url = 'https://app.test/#/libraries/4';
  const read = io.register.mock.calls[1][0];
  vi.stubGlobal('fetch', vi.fn());
  await expect(read('bytes=1-2', signal)).rejects.toThrow();
  expect(fetch).not.toHaveBeenCalled();
  second.release();
  expect(io.release).toHaveBeenCalledTimes(2);
});

it('uses only the authorized URL in a floating audio session and aborts it on relock', async () => {
  const frame = { url: 'https://app.test/#/libraries/3' };
  const host = { mainFrame: frame, isDestroyed: () => false } as WebContents;
  const lock = new AbortController();
  const playback = pinLibraryAudio(host, content, 3, lock.signal);
  frame.url = 'https://app.test/#/libraries/4';
  expect(() => pinLibraryAudio(host, content, 3, signal)).toThrow();
  const input = await openVideoTrackInput(host, content, 3, signal, playback);
  const read = io.register.mock.calls[0][0];
  const request = vi.fn().mockResolvedValue(new Response('ok'));
  vi.stubGlobal('fetch', request);
  expect(await (await read('bytes=0-1', signal)).text()).toBe('ok');
  expect(request.mock.calls[0][0].href).toBe(content);
  lock.abort();
  expect(input.signal.aborted).toBe(true);
  await expect(read('bytes=2-4', signal)).rejects.toThrow();
  expect(request).toHaveBeenCalledOnce();
  expect(io.release).toHaveBeenCalledOnce();
});

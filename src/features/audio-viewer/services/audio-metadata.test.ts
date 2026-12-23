import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { readAudioMetadata } from './audio-metadata';

const url = 'https://bucket.test/media';
const local = 'omniflow-local-file://preview/track';
const fetchBinary = vi.fn();
const fetchBinaryAbort = vi.fn();
const read = (source = url) => readAudioMetadata(source, new AbortController().signal);
const bytes = (...values: (string | number[] | Buffer)[]) => Buffer.concat(values.map(value =>
  Buffer.isBuffer(value) ? value : typeof value === 'string' ? Buffer.from(value, 'utf8') : Buffer.from(value)));
function u32(n: number, le = false) {
  const result = Buffer.alloc(4);
  if (le) result.writeUInt32LE(n);
  else result.writeUInt32BE(n);
  return result;
}

function response(body: Buffer, start = 0) {
  return {
    status: 206, truncated: false, base64: body.toString('base64'), receivedBytes: body.length,
    headers: { 'content-range': [`bytes ${start}-${start + body.length - 1}/900000`] },
  };
}

function comments(...fields: string[]) {
  return bytes(u32(3, true), 'abc', u32(fields.length, true),
    ...fields.map(field => bytes(u32(Buffer.byteLength(field), true), field)));
}

function page(packet: Buffer, sequence = 0, continued = false) {
  return bytes('OggS', [0, continued ? 1 : 0], Buffer.alloc(12), u32(sequence, true), Buffer.alloc(4), [1, packet.length], packet);
}

beforeEach(() => {
  vi.stubGlobal('window', { electronAPI: { fetchBinary, fetchBinaryAbort } });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});

it.each([['\x01vorbis', '\x03vorbis'], ['OpusHead', 'OpusTags']])('reads %s comments continued across Ogg pages', async (head, marker) => {
  const tags = bytes(marker, comments('title=秋日', 'COMMENT=' + 'x'.repeat(244), 'ARTIST=甲', 'artist=乙', 'ARTIST=甲', 'album=乐章'), [1]);
  fetchBinary.mockResolvedValue(response(bytes(page(bytes(head)), page(tags.subarray(0, 255), 1), page(tags.subarray(255), 2, true))));
  await expect(read()).resolves.toEqual({ artist: '甲 / 乙', title: '秋日', album: '乐章' });
  expect(fetchBinary).toHaveBeenCalledOnce();
  expect(fetchBinary).toHaveBeenCalledWith(url, expect.objectContaining({
    headers: { Range: 'bytes=0-65535' }, maxBytes: 65536, requestId: expect.any(String),
  }));
});

it('reads FLAC comment blocks over a granted local range without desktop HTTP', async () => {
  const fields = comments('ARTIST=甲', 'ALBUM=测试');
  const data = bytes('fLaC', [0, 0, 0, 34], Buffer.alloc(34), [132, 0, 0, fields.length], fields);
  const fetch = vi.fn().mockResolvedValue(new Response(new Uint8Array(data), {
    status: 206, headers: { 'Content-Length': String(data.length), 'Content-Range': `bytes 0-${data.length - 1}/${data.length}` },
  }));
  vi.stubGlobal('fetch', fetch);
  await expect(read(local)).resolves.toEqual({ artist: '甲', album: '测试' });
  expect(fetch).toHaveBeenCalledWith(local, expect.objectContaining({
    headers: { Range: 'bytes=0-65535' }, credentials: 'omit', redirect: 'error', signal: expect.any(AbortSignal),
  }));
  expect(fetchBinary).not.toHaveBeenCalled();
});

it.each([3, 4])('reads ID3v2.%i with a large preceding frame and mixed UTF encodings', async version => {
  const size = (n: number) => bytes([0, 0, n >> 7, n & 127]);
  const frame = (name: string, data: Buffer) => bytes(name, version === 4 ? size(data.length) : u32(data.length), [0, 0], data);
  const frames = bytes(frame('APIC', Buffer.alloc(140)), frame('TIT2', bytes([3], '晨光')),
    frame('TPE1', bytes([1], Buffer.from('\uFEFF甲\0乙', 'utf16le'))), frame('TALB', bytes([0], 'Spring')));
  fetchBinary.mockResolvedValue(response(bytes('ID3', [version, 0, 0], size(frames.length), frames)));
  await expect(read()).resolves.toEqual({ artist: '甲 / 乙', album: 'Spring', title: '晨光' });
});

it.each([false, true])('skips M4A media and seek tables with bounded reads (long track: %s)', async long => {
  const atom = (name: string, body: Buffer) => bytes(u32(8 + body.length), Buffer.from(name, 'latin1'), body);
  const field = (name: string, value: string) => atom(name, atom('data', bytes(u32(1), u32(0), value)));
  const list = atom('ilst', bytes(field('©nam', '四季'), field('©ART', 'A'), field('©alb', 'B')));
  const labels = atom('udta', atom('meta', bytes(u32(0), list)));
  const movie = long ? bytes(u32(80008 + labels.length), 'moov', u32(80000), 'trak') : atom('moov', labels);
  const head = bytes(atom('ftyp', bytes('M4A ')), u32(800000), 'mdat');
  fetchBinary.mockResolvedValueOnce(response(head)).mockResolvedValueOnce(response(movie, 800012));
  if (long) fetchBinary.mockResolvedValueOnce(response(labels, 880020));
  await expect(read()).resolves.toEqual({ title: '四季', artist: 'A', album: 'B' });
  expect(fetchBinary).toHaveBeenCalledTimes(long ? 3 : 2);
  expect(fetchBinary).toHaveBeenNthCalledWith(2, url, expect.objectContaining({
    headers: { Range: 'bytes=800012-865547' }, maxBytes: 65536,
  }));
  if (long) expect(fetchBinary).toHaveBeenNthCalledWith(3, url, expect.objectContaining({
    headers: { Range: 'bytes=880020-945555' }, maxBytes: 65536,
  }));
});

it('accepts only the bounded prefix when a server ignores the requested range', async () => {
  const body = bytes(page(bytes('OpusHead')), page(bytes('OpusTags', comments('artist=歌手')), 1));
  const padded = bytes(body, Buffer.alloc(65536 - body.length));
  fetchBinary.mockResolvedValue({ ...response(padded), status: 200, truncated: true, headers: {} });
  await expect(read()).resolves.toEqual({ artist: '歌手' });
  expect(fetchBinary).toHaveBeenCalledOnce();
  expect(fetchBinary.mock.calls[0][1].maxBytes).toBe(65536);
});

it('cancels outstanding desktop reads and skips invalid sources and malformed data', async () => {
  const controller = new AbortController();
  fetchBinary.mockReturnValueOnce(new Promise(() => {}));
  const result = readAudioMetadata(url, controller.signal);
  controller.abort();
  await expect(result).resolves.toEqual({});
  expect(fetchBinaryAbort).toHaveBeenCalledWith(fetchBinary.mock.calls[0][1].requestId);
  await expect(readAudioMetadata(url, controller.signal)).resolves.toEqual({});
  for (const source of ['file:///example', 'data:text/plain,abc', 'https://u@bucket.test/track']) {
    await expect(read(source)).resolves.toEqual({});
  }
  expect(fetchBinary).toHaveBeenCalledOnce();
  for (const body of [bytes('fLaC', [132, 0, 0, 4], u32(0xffffffff)), bytes('ID3', [4, 0, 0, 255, 1, 2, 3]),
    bytes('OggS', Buffer.alloc(19)), bytes('RIFF', Buffer.alloc(36)), Buffer.alloc(65537)]) {
    fetchBinary.mockResolvedValueOnce(response(body));
    await expect(read()).resolves.toEqual({});
  }
});

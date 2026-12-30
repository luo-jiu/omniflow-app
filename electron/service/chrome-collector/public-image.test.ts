import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import type { RequestOptions } from 'node:https';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Duplex } from 'node:stream';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { resolveStagedMediaOutput, resolveTempImportStagingRoot } from '../stagedFilePolicy';
import { PublicImageError, stagePublicImage } from './public-image';

const mock = vi.hoisted(() => ({ lookup: vi.fn(), getPath: vi.fn(), interfaces: vi.fn() }));
vi.mock('electron', () => ({ app: { getPath: mock.getPath } }));
vi.mock('node:dns', () => ({ lookup: mock.lookup }));
vi.mock('node:os', async importOriginal => ({
  ...await importOriginal<typeof import('node:os')>(),
  networkInterfaces: mock.interfaces,
}));
vi.mock('node:http', async importOriginal => {
  const http = await importOriginal<typeof import('node:http')>();
  return { request: (opts: RequestOptions) => http.request({ ...opts, agent: fakeAgent(http.Agent, opts, false) }) };
});
vi.mock('node:https', async importOriginal => {
  const https = await importOriginal<typeof import('node:https')>();
  return { request: (opts: RequestOptions) => https.request({ ...opts, agent: fakeAgent(https.Agent, opts, true) }) };
});

const source = 'https://images.example/cat.png?ticket=private#fragment';
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64');
const sent: string[] = [];
const options: RequestOptions[] = [];
const replies: ((socket: Duplex) => void)[] = [];
let peer: string | undefined;
let temp: string;
let abort: AbortController;

// Exercise Node's request, HTTP parser and cancellation with an in-memory socket, no network.
function fakeAgent(Agent: typeof import('node:http').Agent, opts: RequestOptions, secure: boolean) {
  options.push(opts);
  const socket = Object.assign(new Duplex({
    read() {},
    write(data, _, done) {
      sent.push(data.toString());
      done();
      replies.shift()?.(socket);
    },
  }), { connecting: true, remoteAddress: peer ?? opts.hostname });
  setImmediate(() => {
    socket.connecting = false;
    socket.emit('connect');
    if (secure) socket.emit('secureConnect');
  });
  return Object.assign(new Agent(), { createConnection: () => socket });
}

function image(body = png, type = 'image/png', extra = '') {
  replies.push(socket => {
    socket.push(`HTTP/1.1 200 OK\r\nContent-Type: ${type}\r\nContent-Length: ${body.length}\r\n${extra}\r\n`);
    socket.push(body);
  });
}

function redirect(location: string) {
  replies.push(socket => socket.push(`HTTP/1.1 302 Found\r\nLocation: ${location}\r\nContent-Length: 0\r\n\r\n`));
}

function dns(...addresses: string[]) {
  mock.lookup.mockImplementationOnce((_, __, cb) => cb(null, addresses.map(address => ({ address }))));
}

beforeEach(async () => {
  temp = await mkdtemp(path.join(tmpdir(), 'omniflow-public-image-'));
  abort = new AbortController();
  mock.getPath.mockReturnValue(temp);
  mock.interfaces.mockReturnValue({ eth: [{ address: '8.8.4.4', family: 'IPv4' }] });
  mock.lookup.mockImplementation((_, __, cb) => cb(null, [{ address: '8.8.8.8' }]));
});

afterEach(async () => {
  vi.useRealTimers();
  abort.abort();
  vi.resetAllMocks();
  peer = undefined;
  sent.length = options.length = replies.length = 0;
  await rm(temp, { recursive: true, force: true });
});

async function failure(code: PublicImageError['code'], input = source) {
  const result = await stagePublicImage(input, abort.signal).catch(error => error);
  expect(result).toBeInstanceOf(PublicImageError);
  expect(result).toMatchObject({ code, message: code });
  expect(result.stack).not.toContain('ticket=private');
  const root = resolveTempImportStagingRoot(temp);
  if ((await readdir(temp)).length) expect(await readdir(root)).toEqual([]);
}

it('pins a fresh numeric connection, keeps TLS and Host authority and stages only image data', async () => {
  image(png, 'Image/PNG; q=1', 'Content-Disposition: attachment; filename="private.exe"\r\n');
  const result = await stagePublicImage(source, abort.signal);
  expect(result).toMatchObject({ fileName: 'cat.png', size: png.length, mimeType: 'image/png' });
  expect(result.filePath).toBe(path.join(result.cleanupPath, result.fileName));
  expect(path.dirname(result.cleanupPath)).toBe(resolveTempImportStagingRoot(temp));
  expect(await resolveStagedMediaOutput(temp, result.filePath)).toBeTruthy();
  expect(await readFile(result.filePath)).toEqual(png);
  expect(JSON.stringify(result)).not.toMatch(/private|ticket|images\.example/u);
  expect(mock.lookup).toHaveBeenCalledTimes(1);
  expect(options).toMatchObject([{ hostname: '8.8.8.8', servername: 'images.example', rejectUnauthorized: true, agent: false }]);
  expect(sent).toHaveLength(1);
  expect(sent[0]).toContain('GET /cat.png?ticket=private HTTP/1.1\r\nHost: images.example\r\n');
  expect(sent[0]).not.toMatch(/fragment|referer|authorization|cookie|origin/iu);
});

it.each([
  ['file:///etc/local', 'invalidSource'], ['blob:https://images.example/1', 'invalidSource'],
  ['https://bad%host/a', 'invalidSource'], ['https://images.example:8080/a', 'blockedSource'],
  ['https://u:private@images.example/file', 'blockedSource'], ['https://localhost./a', 'blockedSource'],
  ['https://host.local/a', 'blockedSource'], ['http://intranet/a', 'blockedSource'],
  ['http://127.1', 'blockedSource'], ['http://0x7f000001', 'blockedSource'],
  ['http://169.254.169.254', 'blockedSource'], ['http://100.64.0.1', 'blockedSource'],
  ['http://172.19.30.192', 'blockedSource'], ['http://8.8.4.4', 'blockedSource'],
  ['https://[::ffff:7f00:1]/x', 'blockedSource'], ['https://[64:ff9b::a00:1]/x', 'blockedSource'],
  ['http://[::1]/x', 'blockedSource'], ['http://[2002:7f00:1::]/x', 'blockedSource'],
  ['http://[fe80::1]/x', 'blockedSource'], ['http://[fd00::1]/x', 'blockedSource'],
] as const)('rejects %s without a request', async (input, code) => {
  await failure(code, input);
  expect(options).toHaveLength(0);
});

const tunnel = { family: 'IPv4', address: '198.18.0.1', netmask: '255.255.255.252', internal: false };
const thumbnailIP = '198.18.42.9';
const thumbnailPath = '/images?q=tbn%3Afixture_1-2&usqp=CAU';
const thumbnail = 'https://encrypted-tbn0.gstatic.com' + thumbnailPath;

async function blockedThumbnail(input = thumbnail) {
  image(); // An unintended request should fail the assertion without waiting for a timeout.
  await failure('blockedSource', input);
  expect(options).toHaveLength(0);
}

it.each([0, 1, 2, 3])('pins the anonymous HTTPS thumbnail request for encrypted-tbn%i', async index => {
  mock.interfaces.mockReturnValue({ utun12: [tunnel] });
  const host = 'encrypted-tbn' + index + '.gstatic.com';
  dns(thumbnailIP);
  image();
  const result = await stagePublicImage('https://' + host + thumbnailPath + '#fragment', abort.signal);
  expect(await readFile(result.filePath)).toEqual(png);
  expect(mock.lookup).toHaveBeenCalledWith(host, { all: true, verbatim: true }, expect.any(Function));
  expect(options).toMatchObject([{ hostname: thumbnailIP, servername: host, rejectUnauthorized: true, agent: false }]);
  expect(sent).toHaveLength(1);
  expect(sent[0]).toContain('GET ' + thumbnailPath + ' HTTP/1.1\r\nHost: ' + host + '\r\n');
  expect(sent[0]).not.toMatch(/fragment|referer|authorization|cookie|origin/iu);
});

it.each([
  {}, { en0: [tunnel] }, { utun: [tunnel] }, { utun2: [{ ...tunnel, internal: true }] },
  { utun2: [{ ...tunnel, netmask: '255.255.255.0' }] },
  { utun2: [{ ...tunnel, address: '198.19.0.1' }] },
  { utun2: [tunnel], en0: [{ ...tunnel, address: '198.18.7.1' }] },
])('blocks thumbnails with absent or ambiguous tunnel interfaces (%#)', async interfaces => {
  mock.interfaces.mockReturnValue(interfaces);
  dns(thumbnailIP);
  await blockedThumbnail();
});

it.each([
  [tunnel.address], ['198.18.0.2'], ['198.18.0.3'], ['198.18.7.2'], ['198.19.42.9'],
  ['192.168.1.1'], [thumbnailIP, '8.8.8.8'], ['8.8.8.8', thumbnailIP], [thumbnailIP, '198.18.42.10'],
])('rejects local, directly attached, out-of-pool and mixed thumbnail answers (%#)', async (...addresses) => {
  mock.interfaces.mockReturnValue({ utun2: [tunnel], utun7: [{ ...tunnel, address: '198.18.7.1' }] });
  dns(...addresses);
  await blockedThumbnail();
});

it.each([
  'https://' + thumbnailIP + thumbnailPath, thumbnail.replace('https:', 'http:'),
  thumbnail.replace('tbn0', 'tbn4'), thumbnail.replace('.com/', '.com.example/'),
  thumbnail.replace('/images?', '/image?'), thumbnail.replace('?q=', '?other='),
  thumbnail.replace('tbn%3A', ''), thumbnail.replace('fixture_1-2', ''),
  thumbnail + '&q=tbn:second', thumbnail.replace('fixture_1-2', 'a%2Fb'),
  thumbnail + '&url=https%3A%2F%2Fcdn.example%2Fimage',
])('keeps synthetic addresses blocked outside the thumbnail endpoint (%#)', async input => {
  mock.interfaces.mockReturnValue({ utun2: [tunnel] });
  dns(thumbnailIP);
  await blockedThumbnail(input);
});

it('does not send a thumbnail request to a different tunnel peer', async () => {
  mock.interfaces.mockReturnValue({ utun2: [tunnel] });
  dns(thumbnailIP);
  peer = '198.18.42.10';
  image();
  await failure('blockedSource', thumbnail);
  expect(options).toHaveLength(1);
  expect(sent).toEqual([]);
});

it.each([['/other', thumbnailIP], [thumbnailPath, '198.18.0.2']])(
  'rechecks both the endpoint and the address on thumbnail redirect to %s', async (next, address) => {
    mock.interfaces.mockReturnValue({ utun2: [tunnel] });
    dns(thumbnailIP);
    dns(address);
    redirect(next);
    image();
    await failure('blockedSource', thumbnail);
    expect(mock.lookup).toHaveBeenCalledTimes(2);
    expect(options).toHaveLength(1);
    expect(sent).toHaveLength(1);
  },
);

it('still checks thumbnail MIME and bytes after the tunnel connection', async () => {
  mock.interfaces.mockReturnValue({ utun2: [tunnel] });
  for (const type of ['text/html', 'image/jpeg']) {
    dns(thumbnailIP);
    image(png, type);
    await failure('notImage', thumbnail);
  }
  expect(sent).toHaveLength(2);
});

it('rejects a mixed DNS answer and rejects a mismatched peer before sending a request', async () => {
  dns('8.8.8.8', '10.0.0.1');
  await failure('blockedSource');
  expect(options).toHaveLength(0);
  peer = '127.0.0.1';
  await failure('blockedSource');
  expect(options).toHaveLength(1);
  expect(sent).toEqual([]);
});

it('resolves again on same-origin redirects and discards late private addresses', async () => {
  dns('8.8.8.8');
  dns('192.168.1.1');
  redirect('/other');
  await failure('blockedSource');
  expect(mock.lookup).toHaveBeenCalledTimes(2);
  expect(sent).toHaveLength(1);
});

it.each(['//127.0.0.1/x', 'file:///abc', 'https://a:private@host.example/', 'http://images.example/'])(
  'checks redirect %s before the next request', async location => {
    redirect(location);
    await failure('blockedSource');
    expect(sent).toHaveLength(1);
  },
);

it('caps redirect chains', async () => {
  for (let i = 0; i < 6; i++) redirect('/again');
  await failure('unavailable');
  expect(sent).toHaveLength(5);
});

it('follows HTTP to HTTPS with the new peer and a fresh request, without cookies or the initial query', async () => {
  replies.push(socket => socket.push('HTTP/1.1 301 Found\r\nLocation: https://cdn.example/secret.png\r\nSet-Cookie: private=1\r\n\r\n'));
  dns('8.8.8.8');
  dns('2606:4700:4700::1111');
  image();
  const result = await stagePublicImage('http://images.example/fetch?ticket=private', abort.signal);
  expect(result.fileName).toMatch(/^image-[0-9a-f]{12}\.png$/u);
  expect(sent).toHaveLength(2);
  expect(sent[1]).toContain('Host: cdn.example');
  expect(sent[1]).not.toMatch(/private|cookie|referer|authorization/iu);
  expect(options[1]).toMatchObject({ hostname: '2606:4700:4700::1111', servername: 'cdn.example' });
});

it.each([
  ['image/webp', 'UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEADsD+JaQAA3AAAAAA', 'cat.webp'],
  ['image/gif', 'R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==', 'cat.gif'],
  ['image/jpeg', '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAAB//EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AP//Z', 'diagram.jpeg'],
])('accepts a matching %s', async (type, bytes, name) => {
  image(Buffer.from(bytes, 'base64'), type);
  const result = await stagePublicImage('https://images.example/' + name, abort.signal);
  expect(result).toMatchObject({ fileName: name, mimeType: type });
});

it.each(['CON.png', 'aux.png', 'signature.png', 'img.svg', 'cat.jpg', '1234567890abcdef123456.png', '..%2Fbad.png'])(
  'uses a generated name for %s', async name => {
    image();
    const result = await stagePublicImage('https://images.example/' + name, abort.signal);
    expect(result.fileName).toMatch(/^image-[0-9a-f]{12}\.png$/u);
  },
);

it.each([
  ['image/png', png.subarray(0, 32)], ['image/png', Buffer.from('<svg/>')], ['image/gif', png], ['image/webp', png],
  ['image/jpeg', png], ['text/html', png], ['image/svg+xml', Buffer.from('<svg/>')], ['application/octet-stream', png],
  ['image/gif', Buffer.from('GIF89a<script>alert("spoof")</script>;')],
  ['image/jpeg', Buffer.concat([Buffer.from('ffd8ffe0', 'hex'), png, Buffer.from('ffd9', 'hex')])],
  ['image/webp', Buffer.from('524946462200000057454250565038201600000000000000000000000000000000000000000000000000', 'hex')],
])('rejects invalid %s and removes its job', async (type, body) => {
  image(body, type);
  await failure('notImage');
});

it.each(['Content-Encoding: gzip', 'Content-Type: text/html'])('rejects ambiguous response with %s', async header => {
  image(png, 'image/png', header + '\r\n');
  await failure('notImage');
});

it.each([206, 401, 404])('does not stage a non-success response (%s)', async status => {
  replies.push(socket => socket.push(`HTTP/1.1 ${status} unavailable\r\nContent-Type: image/png\r\n\r\n`));
  await failure('unavailable');
  expect(mock.getPath).not.toHaveBeenCalled();
});

it('masks lookup errors containing the source', async () => {
  mock.lookup.mockImplementationOnce((_, __, cb) => cb(new Error(source)));
  await failure('unavailable');
});

it('checks the signature across reads and appends even the last partial chunk', async () => {
  let stream: Duplex;
  replies.push(socket => {
    stream = socket;
    socket.push('HTTP/1.1 200 OK\r\nContent-Type: image/png\r\nTransfer-Encoding: chunked\r\n\r\n');
  });
  const pending = stagePublicImage(source, abort.signal);
  const root = resolveTempImportStagingRoot(temp);
  await vi.waitFor(async () => expect(await readdir(root)).toHaveLength(1));
  const file = path.join(root, (await readdir(root))[0], 'cat.png');
  let offset = 0;
  for (const end of [3, png.length - 2, png.length]) {
    stream!.push((end - offset).toString(16) + '\r\n');
    stream!.push(png.subarray(offset, end));
    stream!.push('\r\n');
    await vi.waitFor(async () => expect(await readFile(file)).toEqual(png.subarray(0, end)));
    offset = end;
  }
  stream!.push('0\r\n\r\n');
  expect((await pending).size).toBe(png.length);
});

it('checks advertised and streamed byte limits independently', async () => {
  replies.push(socket => socket.push('HTTP/1.1 200 OK\r\nContent-Type: image/png\r\nContent-Length: 26214401\r\n\r\n'));
  await failure('tooLarge');
  expect(mock.getPath).not.toHaveBeenCalled();
  replies.push(socket => {
    socket.push('HTTP/1.1 200 OK\r\nContent-Type: image/png\r\nTransfer-Encoding: chunked\r\n\r\n1900001\r\n');
    socket.push(Buffer.alloc(25 * 1024 * 1024 + 1));
  });
  await failure('tooLarge');
});

it('fails on an incomplete response and removes partial data', async () => {
  replies.push(socket => {
    socket.push('HTTP/1.1 200 OK\r\nContent-Type: image/png\r\nContent-Length: 1000\r\n\r\n');
    socket.push(png);
    socket.push(null);
  });
  await failure('unavailable');
});

it('cancels before DNS and ignores a late answer after a timeout', async () => {
  abort.abort();
  await failure('cancelled');
  expect(mock.lookup).not.toHaveBeenCalled();
  abort = new AbortController();
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  mock.lookup.mockImplementationOnce(() => {});
  const pending = failure('unavailable');
  await vi.advanceTimersByTimeAsync(30_000);
  await pending;
  mock.lookup.mock.calls[0][2](null, [{ address: '8.8.8.8' }]);
  expect(options).toHaveLength(0);
});

it('cancels while reading the body and cleans its job', async () => {
  replies.push(socket => {
    socket.push('HTTP/1.1 200 OK\r\nContent-Type: image/png\r\nContent-Length: 1000\r\n\r\n');
    socket.push(png);
  });
  const pending = failure('cancelled');
  await vi.waitFor(async () => expect(await readdir(resolveTempImportStagingRoot(temp))).toHaveLength(1));
  abort.abort();
  await pending;
});

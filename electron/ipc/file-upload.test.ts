import { EventEmitter, once } from 'node:events';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PresignedFilePart, PresignedFileReceipt } from '../../src/shared/upload-parts';
import { registerFileUploads } from './file-upload';
import { type IpcWorkspace } from './workspace-frame';

const appDocumentUrl = 'file:///app/index.html';

function senderContext() {
  const frame = { url: appDocumentUrl + '#/libraries/7', isDestroyed: () => false };
  const sender = Object.assign(new EventEmitter(), {
    isDestroyed: () => false, getURL: () => frame.url, mainFrame: frame, send: vi.fn(),
  });
  return { senderFrame: frame, sender };
}

function bridge() {
  const workspace = {
    getMainWindow: (webContents: Electron.WebContents) => ({ isDestroyed: () => false, webContents }),
    appDocumentUrl,
  } as IpcWorkspace;
  type Event = ReturnType<typeof senderContext>;
  type Put = (event: Event, args: PresignedFilePart) => Promise<PresignedFileReceipt>;
  type Abort = (event: Event, uploadId: string) => Promise<boolean>;
  const handlers = new Map<string, Put | Abort>();
  registerFileUploads({
    handle: (name: string, handler: Put | Abort) => handlers.set(name, handler),
  } as unknown as Electron.IpcMain, workspace);
  return {
    put: handlers.get('http:upload:presigned-put') as Put,
    abort: handlers.get('http:upload:abort') as Abort,
  };
}

describe('workspace file PUT', () => {
  let server: Server;
  let directory: string;
  let file: PresignedFilePart;
  let handle: (response: ServerResponse, request: IncomingMessage) => void;
  const { put, abort } = bridge();
  const owner = senderContext();
  const other = senderContext();
  const send = owner.sender.send;
  const payloads: string[] = [];

  beforeEach(async () => {
    payloads.length = 0;
    send.mockClear();
    directory = await mkdtemp(path.join(tmpdir(), 'upload-parts-'));
    const filePath = path.join(directory, 'sample.txt');
    await writeFile(filePath, 'abcdefghij');
    handle = res => res.writeHead(200, { ETag: '"hash"' }).end();
    server = createServer(async (req, res) => {
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      payloads.push(Buffer.concat(chunks).toString());
      handle(res, req);
    });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('test socket not available');
    file = {
      filePath, presignedUrl: 'http://127.0.0.1:' + address.port + '/upload?part=2',
      uploadId: 'upload', partNumber: 2, byteLength: 3, byteOffset: 4,
    };
  });
  afterEach(async () => {
    server.closeAllConnections();
    await new Promise<void>(resolve => server.close(() => resolve()));
    await rm(directory, { recursive: true, force: true });
    expect(owner.sender.listenerCount('destroyed')).toBe(0);
  });

  it('uploads the requested range, returns a sanitized receipt and settles progress only once', async () => {
    let method, url, length;
    handle = (res, req) => {
      method = req.method;
      url = req.url;
      length = req.headers['content-length'];
      res.writeHead(200, { ETag: '"abc"' }).end('discarded body');
    };
    const result = await put(owner, file);
    expect(payloads).toEqual(['efg']);
    expect([method, url, length]).toEqual(['PUT', '/upload?part=2', '3']);
    expect(result).toMatchObject({ status: 200, etag: 'abc', body: '', sourceSize: 10, sourceVersion: expect.any(String) });
    expect(send).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledWith('http:upload:progress', expect.objectContaining({ uploadedBytes: 3, percentage: 100 }));
    expect(await abort(owner, file.uploadId)).toBe(false);
  });

  it('replays the same file range on a temporary failure', async () => {
    handle = res => {
      if (payloads.length === 1) res.writeHead(503).end();
      else res.writeHead(200, { ETag: 'abc' }).end();
    };
    await expect(put(owner, file)).resolves.toMatchObject({ etag: 'abc' });
    expect(payloads).toEqual(['efg', 'efg']);
    expect(send).toHaveBeenCalledTimes(1);
  });

  it.each([301, 403, 200])('rejects redirects, authorization failures or missing ETags (%i)', async status => {
    handle = res => res.writeHead(status, { Location: file.presignedUrl }).end('unexpected body');
    await expect(put(owner, file)).rejects.toThrow(/^UPLOAD_(HTTP_301|HTTP_403|PUT_FAILED)$/);
    expect(payloads).toEqual(['efg']);
    expect(send).not.toHaveBeenCalled();
  });

  it('guards against changed files while waiting for the storage reply', async () => {
    let finish!: () => void;
    handle = res => { finish = () => res.writeHead(200, { ETag: 'abc' }).end(); };
    const result = put(owner, file);
    await vi.waitFor(() => expect(finish).toBeTypeOf('function'));
    await writeFile(file.filePath, 'modified');
    finish();
    await expect(result).rejects.toThrow('UPLOAD_SOURCE_CHANGED');
    expect(send).not.toHaveBeenCalled();
  });

  it('binds cancellation to the top-level owner and interrupts pending requests', async () => {
    handle = () => undefined;
    const result = put(owner, file);
    await vi.waitFor(() => expect(payloads.length).toBe(1));
    expect(await abort(other, file.uploadId)).toBe(false);
    expect(await abort({ ...owner, senderFrame: other.senderFrame }, file.uploadId)).toBe(false);
    expect(await abort(owner, file.uploadId)).toBe(true);
    await expect(result).rejects.toThrow();
    expect(send).not.toHaveBeenCalled();
  });

  it('rejects invalid ranges and child frames before opening a connection', async () => {
    await expect(put(owner, { ...file, byteLength: 3.5 })).rejects.toThrow();
    await expect(put(owner, { ...file, byteLength: 99 })).rejects.toThrow();
    await expect(put({ ...owner, senderFrame: other.senderFrame }, file)).rejects.toThrow();
    expect(payloads).toEqual([]);
  });

  it('cancels immediately while the file is opening, including on a document release', async () => {
    const result = put(owner, file);
    owner.sender.emit('render-process-gone');
    await expect(result).rejects.toThrow();
    expect(payloads).toEqual([]);
  });
});

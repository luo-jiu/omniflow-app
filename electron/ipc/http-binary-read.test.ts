import { EventEmitter } from 'node:events';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BINARY_READ_TIMEOUT_MS, MAX_CANCELLABLE_BINARY_READS, type BinaryFetchOptions } from '../../src/shared/binary-fetch';
import { readTextDocument } from '../../src/service/request/read-text-resource';
import { runtimeLogger } from '../runtimeLogger';
import { registerHttpIpc } from './http';

const { expose, invoke, request } = vi.hoisted(() => ({ expose: vi.fn(), invoke: vi.fn(), request: vi.fn() }));
vi.mock('electron', () => ({
  app: { isPackaged: true }, net: { request },
  contextBridge: { exposeInMainWorld: expose }, ipcRenderer: { invoke },
}));
import '../preload';

const bridge: Window['electronAPI'] = expose.mock.calls.find(([name]) => name === 'electronAPI')![1];
const documentUrl = 'file:///app/index.html';
const resource = 'https://example.test/document';
type Handler = (event: unknown, arg: string, options?: BinaryFetchOptions) => unknown;

function createSender() {
  const frame = { url: documentUrl + '#/libraries/7', detached: false, isDestroyed: () => false };
  const sender = Object.assign(new EventEmitter(), {
    mainFrame: frame, isDestroyed: () => false, getURL: () => frame.url,
  });
  return { sender, senderFrame: frame };
}

function createTransport() {
  const client = Object.assign(new EventEmitter(), {
    end: vi.fn(), abort: vi.fn(), setHeader: vi.fn(),
  });
  client.abort.mockImplementation(() => { client.emit('abort'); client.emit('close'); });
  return client;
}

function setup(libraryAccess?: Parameters<typeof registerHttpIpc>[1]) {
  const first = createSender();
  const second = createSender();
  const clients: ReturnType<typeof createTransport>[] = [];
  request.mockImplementation(() => {
    const client = createTransport();
    clients.push(client);
    return client;
  });
  const handlers = new Map<string, Handler>();
  registerHttpIpc({ handle: (channel: string, handler: Handler) => handlers.set(channel, handler) } as unknown as Electron.IpcMain, libraryAccess, {
    getMainWindow: sender => [first, second].some(event => Object.is(event.sender, sender))
      ? { isDestroyed: () => false, webContents: sender } as Electron.BrowserWindow : null,
    appDocumentUrl: documentUrl,
  });
  const read = (event: unknown, requestId: string, options?: BinaryFetchOptions) =>
    handlers.get('http:fetch-binary')!(event, resource, { requestId, ...options });
  const abort = (event: unknown, id: string) => handlers.get('http:fetch-binary:abort')!(event, id);
  invoke.mockImplementation(async (channel: string, arg: string, options?: BinaryFetchOptions) =>
    handlers.get(channel)!(first, arg, options));
  vi.stubGlobal('window', { electronAPI: bridge });
  return { first, second, clients, read, abort };
}

function respond(client: EventEmitter) {
  const response = Object.assign(new EventEmitter(), { statusCode: 200, headers: {} });
  client.emit('response', response);
  response.emit('data', Buffer.from('example'));
  return response;
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(runtimeLogger, 'debug').mockImplementation(() => {});
  vi.spyOn(runtimeLogger, 'error').mockImplementation(() => {});
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it('forwards redirect rejection through preload without weakening library grants or changing other calls', async () => {
  const headerFor = vi.fn();
  const { clients } = setup({ headerFor } as unknown as Parameters<typeof registerHttpIpc>[1]);
  async function send(redirect?: string) {
    const pending = bridge.fetch(resource, { method: 'POST', redirect });
    const options = request.mock.lastCall?.[0];
    clients[clients.length - 1].emit('error', new Error('ERR_UNSAFE_REDIRECT'));
    await expect(pending).rejects.toThrow('ERR_UNSAFE_REDIRECT');
    return options;
  }
  expect(await send()).not.toHaveProperty('redirect');
  expect(await send('error')).toMatchObject({ method: 'POST', redirect: 'error' });
  headerFor.mockReturnValue(['X-Test-Unlock', 'synthetic']);
  expect(await send('follow')).toMatchObject({ redirect: 'error' });
});

describe('cancellable binary IPC', () => {
  it('propagates a text viewer abort through preload, clears the transport and ignores late events', async () => {
    const { first, clients } = setup();
    const controller = new AbortController();
    const read = readTextDocument(resource, controller.signal);
    clients[0].emit('close');
    const response = respond(clients[0]);
    controller.abort();
    await expect(read).rejects.toMatchObject({ name: 'AbortError' });
    expect(clients[0].abort).toHaveBeenCalledOnce();
    response.emit('end');
    response.emit('error', new Error('late'));
    expect(runtimeLogger.error).not.toHaveBeenCalled();
    expect(first.sender.eventNames()).toEqual([]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('isolates matching request IDs by workspace and current top-level frame', async () => {
    const { first, second, clients, read, abort } = setup();
    const id = crypto.randomUUID();
    const a = read(first, id);
    const b = read(second, id);
    expect(abort({ ...first, senderFrame: { ...first.senderFrame } }, id)).toBe(false);
    await expect(read(first, id)).rejects.toThrow('Duplicate');
    expect(clients).toHaveLength(2);
    expect(abort(first, id)).toBe(true);
    expect(abort(first, id)).toBe(false);
    await expect(a).resolves.toBeNull();
    expect(clients[0].abort).toHaveBeenCalledOnce();
    expect(clients[1].abort).not.toHaveBeenCalled();
    respond(clients[1]).emit('end');
    await expect(b).resolves.toMatchObject({ status: 200, receivedBytes: 7, truncated: false });
    expect([first.sender.eventNames(), second.sender.eventNames()]).toEqual([[], []]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('rejects malformed or untrusted reads before opening a transport or attaching listeners', async () => {
    const { first, clients, read } = setup();
    const id = crypto.randomUUID();
    await expect(read(first, 'malformed')).rejects.toThrow('Invalid');
    await expect(read(first, id, { method: 'POST' })).rejects.toThrow('Invalid');
    await expect(read(createSender(), id)).rejects.toThrow('Invalid');
    await expect(read({ ...first, senderFrame: { ...first.senderFrame } }, id)).rejects.toThrow('Invalid');
    first.senderFrame.detached = true;
    await expect(read(first, id)).rejects.toThrow('Invalid');
    first.senderFrame.detached = false;
    first.senderFrame.url = 'https://example.test/index.html#/libraries/7';
    await expect(read(first, id)).rejects.toThrow('Invalid');
    expect(clients).toHaveLength(0);
    expect(first.sender.eventNames()).toEqual([]);
  });

  it.each(['destroyed', 'render-process-gone', 'refresh', 'library-change'])('releases all active requests on %s', async reason => {
    const { first, clients, read } = setup();
    const reads = Array.from({ length: MAX_CANCELLABLE_BINARY_READS }, () => read(first, crypto.randomUUID()));
    await expect(read(first, crypto.randomUUID())).rejects.toThrow('Too many');
    expect(clients).toHaveLength(MAX_CANCELLABLE_BINARY_READS);
    expect(first.sender.listenerCount('destroyed')).toBe(1);
    const navigate = (library: number, isMainFrame = true, isSameDocument = true) =>
      first.sender.emit('did-start-navigation', { isMainFrame, isSameDocument, url: documentUrl + '#/libraries/' + library });
    navigate(8, false);
    navigate(7);
    expect(clients.every(client => !client.abort.mock.calls.length)).toBe(true);
    if (reason === 'refresh') navigate(7, true, false);
    else if (reason === 'library-change') navigate(8);
    else first.sender.emit(reason);
    expect(await Promise.all(reads)).toEqual(reads.map(() => null));
    for (const client of clients) expect(client.abort).toHaveBeenCalledOnce();
    expect(first.sender.eventNames()).toEqual([]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('keeps the read live when the request writable closes before the response arrives', async () => {
    const { first, clients, read } = setup();
    const pending = read(first, crypto.randomUUID());
    clients[0].emit('close');
    const response = respond(clients[0]);
    response.emit('end');
    await expect(pending).resolves.toMatchObject({ status: 200, receivedBytes: 7, truncated: false });
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each(['error', 'aborted', 'abort'])('rejects a partial body on transport %s', async reason => {
    const { first, clients, read, abort } = setup();
    const id = crypto.randomUUID();
    const pending = read(first, id);
    const response = respond(clients[0]);
    if (reason === 'abort') clients[0].emit(reason);
    else response.emit(reason, new Error('stream failure'));
    response.emit('end');
    await expect(pending).rejects.toThrow(/interrupted|stream failure/);
    expect(abort(first, id)).toBe(false);
    expect(first.sender.eventNames()).toEqual([]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('caps the IPC deadline and releases a request ID after a transport setup failure', async () => {
    const { first, clients, read } = setup();
    const id = crypto.randomUUID();
    request.mockImplementationOnce(() => { throw new Error('setup failed'); });
    await expect(read(first, id)).rejects.toThrow('setup failed');
    expect(first.sender.eventNames()).toEqual([]);
    const pending = expect(read(first, id, { timeoutMs: Infinity })).rejects.toThrow('timed out');
    await vi.advanceTimersByTimeAsync(BINARY_READ_TIMEOUT_MS);
    await pending;
    expect(clients[0].abort).toHaveBeenCalledOnce();
    expect(first.sender.eventNames()).toEqual([]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('preserves legacy bounded reads through a synchronous transport abort', async () => {
    const { first, clients } = setup();
    const pending = bridge.fetchBinary(resource, { maxBytes: 3, timeoutMs: 100 });
    respond(clients[0]).emit('end');
    await expect(pending).resolves.toMatchObject({ base64: 'ZXhh', receivedBytes: 3, truncated: true });
    expect(clients[0].abort).toHaveBeenCalledOnce();
    expect(first.sender.eventNames()).toEqual([]);
    expect(vi.getTimerCount()).toBe(0);
  });
});

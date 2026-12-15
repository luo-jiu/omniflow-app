import { afterEach, describe, expect, it, vi } from 'vitest';
import { createHash } from 'node:crypto';
import { BINARY_READ_TIMEOUT_MS, MAX_CANCELLABLE_BINARY_READS } from '@/shared/binary-fetch';
import { readTextDocument, readTextResource } from './read-text-resource';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});
describe('raw text resource reads', () => {
  it.each([
    '{\r\n  "name": "中文", "id": 9007199254740993\r\n}\n',
    '[1, 2, 3]\n',
    'null',
    '\uFEFF{"a":1}',
    '',
  ])('preserves exact UTF-8 text without parsing JSON: %j', async text => {
    const fetchBinary = vi.fn(async () => ({ status: 200, base64: Buffer.from(text, 'utf8').toString('base64'), truncated: false }));
    vi.stubGlobal('window', { electronAPI: { fetchBinary } });
    await expect(readTextResource('https://example.test/file')).resolves.toBe(text);
    expect(fetchBinary).toHaveBeenCalledWith('https://example.test/file', {
      method: 'GET', requestId: expect.any(String), timeoutMs: BINARY_READ_TIMEOUT_MS,
    });
  });
  it.each([
    { status: 200, truncated: true },
    { status: 206, truncated: false },
  ])('rejects partial reads instead of allowing a truncated editor baseline (%j)', async response => {
    vi.stubGlobal('window', { electronAPI: { fetchBinary: async () => ({ ...response, base64: 'e30=' }) } });
    await expect(readTextResource('https://example.test/file')).rejects.toThrow('读取不完整');
  });

  it.each([
    { base64: 'e30=' },
    { status: 200, base64: undefined },
    { status: 200, base64: 'invalid!' },
    { status: 200, base64: '/w==' },
  ])('rejects malformed transport metadata and invalid file bytes (%j)', async response => {
    vi.stubGlobal('window', { electronAPI: { fetchBinary: async () => response } });
    await expect(readTextResource('https://example.test/file')).rejects.toThrow();
  });

  it('drops an inline document cancelled while the revision is being computed', async () => {
    const controller = new AbortController();
    const read = readTextDocument('data:text/plain;base64,e30=', controller.signal);
    controller.abort();
    await expect(read).rejects.toMatchObject({ name: 'AbortError' });
  });

  it('queues URLs, skips a cancelled waiter and aborts a pending GET without waiting for an IPC reply', async () => {
    vi.useFakeTimers();
    const fetchBinary = vi.fn().mockReturnValue(new Promise(() => {}));
    const fetchBinaryAbort = vi.fn().mockRejectedValue(new Error('disconnected'));
    vi.stubGlobal('window', { electronAPI: { fetchBinary, fetchBinaryAbort } });
    const controllers = Array.from({ length: 12 }, () => new AbortController());
    const reads = controllers.map((controller, index) => readTextDocument('https://example.test/' + index, controller.signal));
    const results = Promise.allSettled(reads);
    expect(fetchBinary).toHaveBeenCalledTimes(MAX_CANCELLABLE_BINARY_READS);
    controllers[3].abort();
    await expect(reads[3]).rejects.toMatchObject({ name: 'AbortError' });
    expect(fetchBinaryAbort).not.toHaveBeenCalled();
    controllers[1].abort();
    await expect(reads[1]).rejects.toMatchObject({ name: 'AbortError' });
    expect(fetchBinaryAbort).toHaveBeenCalledWith(fetchBinary.mock.calls[1][1].requestId);
    expect(fetchBinary).toHaveBeenNthCalledWith(4, 'https://example.test/4', expect.anything());
    for (const controller of controllers) controller.abort();
    expect((await results).every(result => result.status === 'rejected')).toBe(true);
    expect(fetchBinaryAbort).toHaveBeenCalledTimes(4);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('releases a stalled renderer IPC call and ignores a late reply', async () => {
    vi.useFakeTimers();
    const fetchBinary = vi.fn();
    const fetchBinaryAbort = vi.fn().mockResolvedValue(false);
    vi.stubGlobal('window', { electronAPI: { fetchBinary, fetchBinaryAbort } });
    let finish!: (response: unknown) => void;
    fetchBinary.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
    const controller = new AbortController();
    const stalled = expect(readTextDocument('https://example.test/stall', controller.signal)).rejects.toThrow('timed out');
    await vi.advanceTimersByTimeAsync(BINARY_READ_TIMEOUT_MS + 5_000);
    await stalled;
    controller.abort();
    finish({ status: 200, base64: 'e30=' });
    expect(fetchBinaryAbort).toHaveBeenCalledOnce();
    expect(fetchBinaryAbort).toHaveBeenCalledWith(fetchBinary.mock.calls[0][1].requestId);
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('large text decoding', () => {
  const source = '\uFEFF中文\r\n'.repeat(50_000);
  const url = 'data:text/plain;base64,' + Buffer.from(source).toString('base64');
  const revision = 'sha256:' + createHash('sha256').update(source).digest('hex');

  function installWorker() {
    const target = {
      terminate: vi.fn(), postMessage: vi.fn(),
      onmessage: vi.fn(), onerror: vi.fn(), onmessageerror: vi.fn(),
    };
    vi.stubGlobal('Worker', vi.fn(() => target));
    return target;
  }

  it('keeps short text on the caller and sends a large document to a disposable worker', async () => {
    const target = installWorker();
    await expect(readTextResource('data:text/plain;base64,e30=')).resolves.toBe('{}');
    expect(Worker).not.toHaveBeenCalled();
    const request = readTextDocument(url);
    await Promise.resolve();
    expect(target.postMessage).toHaveBeenCalledWith({ body: url.split(',')[1], hash: true });
    target.onmessage({ data: { content: source, revision } });
    await expect(request).resolves.toEqual({ content: source, revision });
    expect(target.terminate).toHaveBeenCalledOnce();
  });

  it('recovers from a worker load failure with identical BOM, line endings and SHA-256', async () => {
    const target = installWorker();
    const request = readTextDocument(url);
    await Promise.resolve();
    target.onerror();
    await expect(request).resolves.toEqual({ content: source, revision });
    expect(target.terminate).toHaveBeenCalledOnce();
  });

  it('bounds concurrent workers, skips a cancelled waiter and hands off a freed slot', async () => {
    const workers: Worker[] = [];
    vi.stubGlobal('Worker', class {
      constructor() { workers.push(this as unknown as Worker); }
      postMessage() {}
      terminate() {}
    });
    const controller = new AbortController();
    const first = readTextDocument(url);
    const second = readTextDocument(url);
    const third = readTextDocument(url, controller.signal);
    const fourth = readTextDocument(url);
    await Promise.resolve();
    expect(workers).toHaveLength(2);
    controller.abort();
    await expect(third).rejects.toMatchObject({ name: 'AbortError' });
    const finish = (worker: Worker) => worker.onmessage!.call(worker, new MessageEvent('message', { data: { content: source, revision } }));
    finish(workers[1]);
    await second;
    expect(workers).toHaveLength(3);
    finish(workers[0]);
    finish(workers[2]);
    await Promise.all([first, fourth]);
  });

  it('holds network slots through large decodes and keeps room for a small response', async () => {
    vi.useFakeTimers();
    const workers: Worker[] = [];
    vi.stubGlobal('Worker', class {
      constructor() { workers.push(this as unknown as Worker); }
      postMessage() {}
      terminate() {}
    });
    const body = url.split(',')[1];
    const fetchBinary = vi.fn(async (href: string) => ({ status: 200, base64: href.endsWith('/small') ? 'e30=' : body }));
    vi.stubGlobal('window', { electronAPI: { fetchBinary } });
    const controller = new AbortController();
    const large = () => readTextDocument('https://example.test/large', controller.signal);
    const inFlight = [large(), large()];
    await expect(readTextResource('https://example.test/small')).resolves.toBe('{}');
    expect(workers).toHaveLength(2);
    const others = Array.from({ length: 9 }, large);
    const all = Promise.allSettled([...inFlight, ...others]);
    await vi.advanceTimersByTimeAsync(0);
    expect(fetchBinary).toHaveBeenCalledTimes(4);
    expect(workers).toHaveLength(2);
    workers[0].onmessage!.call(workers[0], new MessageEvent('message', { data: { content: source, revision } }));
    await inFlight[0];
    expect(fetchBinary).toHaveBeenCalledTimes(5);
    expect(workers).toHaveLength(3);
    controller.abort();
    await all;
    expect(vi.getTimerCount()).toBe(0);
  });

  it('terminates an unresponsive worker and releases the decoder slot', async () => {
    vi.useFakeTimers();
    const target = installWorker();
    const stalled = expect(readTextDocument(url)).rejects.toThrow('timed out');
    await vi.advanceTimersByTimeAsync(60_000);
    await stalled;
    expect(target.terminate).toHaveBeenCalledOnce();
    expect(target.onmessage).toBeNull();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('terminates in-flight work and rejects partial or invalid output', async () => {
    const controller = new AbortController();
    const target = installWorker();
    const request = readTextDocument(url, controller.signal);
    await Promise.resolve();
    controller.abort();
    await expect(request).rejects.toMatchObject({ name: 'AbortError' });
    expect(target.terminate).toHaveBeenCalledOnce();
    await expect(readTextDocument(url, controller.signal)).rejects.toMatchObject({ name: 'AbortError' });
    expect(Worker).toHaveBeenCalledOnce();

    const invalid = readTextDocument(url);
    await Promise.resolve();
    target.onmessage({ data: null });
    await expect(invalid).rejects.toThrow(TypeError);
    expect(target.terminate).toHaveBeenCalledTimes(2);
  });
});

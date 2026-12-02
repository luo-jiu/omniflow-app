import { EventEmitter } from 'node:events';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { registerHttpIpc } from './http';

const { request } = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock('electron', () => ({ app: { isPackaged: true }, net: { request } }));

type Invoke = (event: unknown, url: string, options: { timeoutMs?: number }) => Promise<unknown>;

function setupBinaryRequest() {
  const client = Object.assign(new EventEmitter(), { end: vi.fn(), abort: vi.fn() });
  request.mockReturnValue(client);
  const handlers = new Map<string, Invoke>();
  registerHttpIpc({ handle: (channel: string, handler: Invoke) => handlers.set(channel, handler) } as unknown as Electron.IpcMain);
  const load = (channel = 'http:fetch-binary') => handlers.get(channel)!(null, 'http://localhost:8850/api/fixture', { timeoutMs: 50 });
  return { client, load };
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('binary HTTP request timeout', () => {
  it('aborts the transport when it stalls', async () => {
    const { client, load } = setupBinaryRequest();
    const result = expect(load()).rejects.toThrow('Binary HTTP request timed out');
    await vi.advanceTimersByTimeAsync(50);
    await result;
    expect(client.abort).toHaveBeenCalledOnce();
  });

  it('clears the transport timeout after receiving the binary body', async () => {
    const { client, load } = setupBinaryRequest();
    const result = load();
    const response = Object.assign(new EventEmitter(), { statusCode: 200, headers: {} });
    client.emit('response', response);
    response.emit('data', Buffer.from('small image'));
    response.emit('end');
    await expect(result).resolves.toMatchObject({ status: 200, receivedBytes: 11, truncated: false });
    await vi.advanceTimersByTimeAsync(50);
    expect(client.abort).not.toHaveBeenCalled();
  });
});

it('keeps a structured error and public Chinese message intact across HTTP chunk boundaries', async () => {
  const { client, load } = setupBinaryRequest();
  const result = load('http:fetch');
  const body = { code: 'A000001', message: '同一目录下已存在同名节点', data: null, request_id: 'fixture-1', reason: 'NODE_NAME_CONFLICT' };
  const bytes = Buffer.from(JSON.stringify(body));
  const split = bytes.indexOf(Buffer.from('同')) + 1;
  const response = Object.assign(new EventEmitter(), { statusCode: 409, headers: { 'content-type': 'application/json' } });
  client.emit('response', response);
  response.emit('data', bytes.subarray(0, split));
  response.emit('data', bytes.subarray(split));
  response.emit('end');
  await expect(result).resolves.toMatchObject({ status: 409, body });
});

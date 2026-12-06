import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { trackCopy } from './copy-task.api';

const { request } = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock('@/service/request/ipcRequest', () => ({ ipcRequest: request, IpcRequestError: class extends Error {} }));
vi.mock('@/utils/auth', () => ({ auth: { getUserInfo: () => ({ id: 42 }) } }));
vi.mock('@/features/user/preferences/app-language', () => ({ getCurrentAppLanguage: () => 'zh-CN' }));

const op = '04545786-bdf5-47ab-a857-f2b7fb374dca';
const input = { libraryId: 3, targetLibraryId: 4, nodeId: 10, parentId: 12 };
const running = { sourceLibraryId: 3, targetLibraryId: 4, sourceNodeId: 10, parentId: 12, operationId: op, state: 'running' };
const completed = { ...running, state: 'completed', result: { node: { id: 55, type: 'file', libraryId: 4, parentId: 12, name: 'sample' }, copiedCount: 1 } };
beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('crypto', { randomUUID: () => op, subtle: { digest: () => Promise.resolve(new Uint8Array([1, 2]).buffer) } });
  vi.stubGlobal('navigator', { locks: { request: (_: string, fn: () => unknown) => Promise.resolve(fn()) } });
  const values = new Map<string, string>();
  vi.stubGlobal('localStorage', { getItem: (k: string) => values.get(k), setItem: (k: string, v: string) => values.set(k, v), removeItem: (k: string) => values.delete(k) });
  vi.stubGlobal('window', { setTimeout });
  request.mockReset();
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

it('recovers a lost submission ACK using the exact same operation and suppresses short progress', async () => {
  request.mockRejectedValueOnce(new Error('connection closed')).mockResolvedValueOnce({ data: running }).mockResolvedValue({ data: completed });
  const slow = vi.fn();
  const result = trackCopy(input, slow);
  await vi.advanceTimersByTimeAsync(200);
  await expect(result).resolves.toEqual(completed.result);
  expect(request.mock.calls[0]).toEqual(request.mock.calls[1]);
  expect(JSON.parse(request.mock.calls[0][1].body).operationId).toBe(op);
  expect(request.mock.calls[2][0]).toBe(`/v1/copy-tasks/${op}?libraryId=3&targetLibraryId=4`);
  expect(slow).not.toHaveBeenCalled();
});

it('announces a slow copy once, then resolves only after the task is committed', async () => {
  request.mockResolvedValue({ data: running });
  const slow = vi.fn();
  const result = trackCopy(input, slow);
  await vi.advanceTimersByTimeAsync(2200);
  expect(slow).toHaveBeenCalledTimes(1);
  request.mockResolvedValue({ data: completed });
  await vi.advanceTimersByTimeAsync(900);
  await expect(result).resolves.toEqual(completed.result);
  expect(request.mock.calls.filter(([, init]) => init?.method === 'POST')).toHaveLength(1);
});

it('rejects a receipt for another repository before publishing it', async () => {
  request.mockResolvedValue({ data: { ...completed, targetLibraryId: 8 } });
  await expect(trackCopy(input, vi.fn())).rejects.toThrow(op);
});

it('reuses the saved operation after an unconfirmed response and a new click', async () => {
  const generate = vi.fn().mockReturnValueOnce(op).mockReturnValue('unexpected-second-operation');
  vi.stubGlobal('crypto', { randomUUID: generate, subtle: { digest: () => Promise.resolve(new Uint8Array([3]).buffer) } });
  request.mockRejectedValueOnce(new Error('offline')).mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce({ data: completed });
  await expect(trackCopy(input, vi.fn())).rejects.toThrow(op);
  await expect(trackCopy(input, vi.fn())).resolves.toEqual(completed.result);
  expect(generate).toHaveBeenCalledTimes(1);
});

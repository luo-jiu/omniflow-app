import { afterEach, expect, it, vi } from 'vitest';
import { readTextResource } from '@/service/request/read-text-resource';
import { BINARY_READ_TIMEOUT_MS, MAX_CANCELLABLE_BINARY_READS } from '@/shared/binary-fetch';
import { readSpreadsheet, SpreadsheetTooLargeError } from './read-spreadsheet';

const signedUrl = 'https://storage.test/sheet.xlsx?signature=opaque%2Bvalue';
const localUrl = 'omniflow-local-file://preview/example.xlsx';
const limit = 128 * 1024 * 1024;
const signal = new AbortController().signal;
const body = { status: 200, base64: 'UEsDBA==', receivedBytes: 4, truncated: false, headers: { 'content-length': ['4'] } };

afterEach(() => { vi.unstubAllGlobals(); });

it('keeps signed file data encoded for the worker and sends no account headers', async () => {
  const fetchBinary = vi.fn().mockResolvedValue(body);
  vi.stubGlobal('window', { electronAPI: { fetchBinary } });
  await expect(readSpreadsheet(signedUrl, undefined, signal)).resolves.toBe(body.base64);
  expect(fetchBinary).toHaveBeenCalledWith(signedUrl, {
    method: 'GET', maxBytes: limit, requestId: expect.any(String), timeoutMs: BINARY_READ_TIMEOUT_MS,
  });
});

it('reads only a local file grant with a matching size and never sends it to HTTP', async () => {
  const fetchBinary = vi.fn();
  vi.stubGlobal('window', { electronAPI: { fetchBinary } });
  const fetch = vi.fn().mockResolvedValue(new Response(new Uint8Array([80, 75, 3, 4]), {
    status: 206, headers: { 'Content-Length': '4' },
  }));
  vi.stubGlobal('fetch', fetch);
  await expect(readSpreadsheet(localUrl, 4, signal)).resolves.toEqual(new Uint8Array([80, 75, 3, 4]));
  expect(fetch).toHaveBeenCalledWith(localUrl, {
    headers: { Range: 'bytes=0-3' }, credentials: 'omit', redirect: 'error', signal,
  });
  await expect(readSpreadsheet(signedUrl, 4, signal)).rejects.toThrow();
  await expect(readSpreadsheet(localUrl, 0, signal)).rejects.toThrow();
  for (const url of [localUrl, 'file:///fixture.xlsx', 'https://user:pass@storage.test/fixture.xlsx', 'data:text/plain,test']) {
    await expect(readSpreadsheet(url, undefined, signal)).rejects.toThrow();
  }
  expect(fetch).toHaveBeenCalledOnce();
  expect(fetchBinary).not.toHaveBeenCalled();
});

it('allows a confirmed empty CSV without accepting an incomplete response or an invalid local grant', async () => {
  const empty = { ...body, receivedBytes: 0, base64: '', headers: { 'content-length': ['0'] } };
  const fetchBinary = vi.fn().mockResolvedValueOnce(empty).mockResolvedValueOnce({ ...empty, headers: body.headers });
  vi.stubGlobal('window', { electronAPI: { fetchBinary } });
  await expect(readSpreadsheet(localUrl, 0, signal, 'csv')).resolves.toHaveLength(0);
  await expect(readSpreadsheet(signedUrl, 0, signal, 'csv')).rejects.toThrow();
  await expect(readSpreadsheet(signedUrl, undefined, signal, 'csv')).resolves.toBe('');
  await expect(readSpreadsheet(signedUrl, undefined, signal, 'csv')).rejects.toThrow();
});

it('distinguishes a size rejection from corrupt data on either source', async () => {
  const fetchBinary = vi.fn().mockResolvedValueOnce({ ...body, truncated: true })
    .mockResolvedValueOnce({ ...body, receivedBytes: limit + 1 });
  vi.stubGlobal('window', { electronAPI: { fetchBinary } });
  vi.stubGlobal('fetch', vi.fn());
  await expect(readSpreadsheet(localUrl, limit + 1, signal)).rejects.toBeInstanceOf(SpreadsheetTooLargeError);
  expect(fetch).not.toHaveBeenCalled();
  await expect(readSpreadsheet(signedUrl, undefined, signal)).rejects.toBeInstanceOf(SpreadsheetTooLargeError);
  await expect(readSpreadsheet(signedUrl, undefined, signal)).rejects.toBeInstanceOf(SpreadsheetTooLargeError);
});

it.each([
  { status: 206 }, { status: 403 }, { receivedBytes: 0 }, { receivedBytes: 3 },
  { base64: '' }, { base64: 'UEsDBAAA' }, { headers: { 'content-length': '6' } },
])('rejects incomplete HTTP workbook bodies (%j)', async invalid => {
  const fetchBinary = vi.fn().mockResolvedValue({ ...body, ...invalid });
  vi.stubGlobal('window', { electronAPI: { fetchBinary } });
  await expect(readSpreadsheet(signedUrl, undefined, signal)).rejects.toThrow();
});

it('shares the workspace HTTP queue with text and cancels only the corresponding request', async () => {
  const fetchBinary = vi.fn().mockReturnValue(new Promise(() => {}));
  const fetchBinaryAbort = vi.fn().mockResolvedValue(true);
  vi.stubGlobal('window', { electronAPI: { fetchBinary, fetchBinaryAbort } });
  const text = new AbortController();
  const waiting = new AbortController();
  const active = new AbortController();
  const reads = Array.from({ length: MAX_CANCELLABLE_BINARY_READS }, () => readTextResource('https://storage.test/text', text.signal));
  const first = readSpreadsheet(signedUrl, undefined, waiting.signal);
  const second = readSpreadsheet(signedUrl, undefined, active.signal);
  const finished = Promise.allSettled([...reads, first, second]);
  expect(fetchBinary).toHaveBeenCalledTimes(MAX_CANCELLABLE_BINARY_READS);
  waiting.abort();
  await expect(first).rejects.toMatchObject({ name: 'AbortError' });
  expect(fetchBinaryAbort).not.toHaveBeenCalled();
  text.abort();
  await Promise.allSettled(reads);
  expect(fetchBinary).toHaveBeenCalledTimes(MAX_CANCELLABLE_BINARY_READS + 1);
  active.abort();
  await expect(second).rejects.toMatchObject({ name: 'AbortError' });
  expect(fetchBinaryAbort).toHaveBeenLastCalledWith(fetchBinary.mock.calls.at(-1)![1].requestId);
  await finished;
});

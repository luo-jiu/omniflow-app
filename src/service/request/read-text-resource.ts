import { BINARY_READ_TIMEOUT_MS, MAX_CANCELLABLE_BINARY_READS } from '@/shared/binary-fetch';
import { decodeTextResource, type DecodedTextResource } from './text-resource-codec';

const LARGE_BODY = 512 * 1024;
const DECODE_TIMEOUT_MS = 60_000;

class TextReadSlots {
  private readonly pending = new Set<() => void>();
  private available: number;

  constructor(limit: number) { this.available = limit; }

  async run(signal: AbortSignal | undefined, work: () => Promise<DecodedTextResource>) {
    signal?.throwIfAborted();
    if (this.available > 0) this.available--;
    else {
      await new Promise<void>((resolve, reject) => {
        const resume = () => {
          signal?.removeEventListener('abort', cancel);
          resolve();
        };
        const cancel = () => {
          this.pending.delete(resume);
          reject(signal?.reason);
        };
        signal?.addEventListener('abort', cancel, { once: true });
        this.pending.add(resume);
      });
    }
    try {
      signal?.throwIfAborted();
      const result = await work();
      signal?.throwIfAborted();
      return result;
    } finally {
      const next = this.pending.values().next().value;
      if (next) { this.pending.delete(next); next(); }
      else this.available++;
    }
  }
}

// A remote read holds its slot through decoding so the queue retains URLs alone.
const remoteReads = new TextReadSlots(MAX_CANCELLABLE_BINARY_READS);
const decoders = new TextReadSlots(2);

/** File bodies must bypass http:fetch's automatic JSON response parsing. */
async function fetchTextBody(url: string, signal?: AbortSignal): Promise<string> {
  const api = window.electronAPI;
  const requestId = crypto.randomUUID();
  let abort!: () => void;
  let deadline: ReturnType<typeof setTimeout> | undefined;
  try {
    const response = await new Promise<Awaited<ReturnType<typeof api.fetchBinary>>>((resolve, reject) => {
      const stop = (error: unknown) => {
        reject(error);
        // A disconnected window cannot acknowledge cancellation. Main also owns a deadline.
        try { void api.fetchBinaryAbort(requestId).catch(() => undefined); } catch { /* already gone */ }
      };
      abort = () => stop(signal?.reason);
      signal?.addEventListener('abort', abort, { once: true });
      deadline = setTimeout(() => stop(new Error('Binary HTTP request timed out')), BINARY_READ_TIMEOUT_MS + 5_000);
      api.fetchBinary(url, { method: 'GET', requestId, timeoutMs: BINARY_READ_TIMEOUT_MS }).then(resolve, reject);
    });
    signal?.throwIfAborted();
    if (!Number.isInteger(response?.status) || response.status < 200 || response.status >= 300) {
      throw new Error(`HTTP ${response?.status}`);
    }
    if (response.truncated || response.status === 206) throw new Error('文件正文读取不完整');
    if (typeof response.base64 !== 'string') throw new Error('未收到有效的文件正文');
    return response.base64;
  } finally {
    clearTimeout(deadline);
    signal?.removeEventListener('abort', abort);
  }
}

function decodeInWorker(body: string, hash: boolean, signal?: AbortSignal): Promise<DecodedTextResource> {
  let worker: Worker;
  try { worker = new Worker(new URL('./text-resource.worker.ts', import.meta.url), { type: 'module' }); }
  catch { return decodeTextResource(body, hash); }

  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      cleanup();
      reject(new Error('Text decoding timed out'));
    }, DECODE_TIMEOUT_MS);
    const cleanup = () => {
      clearTimeout(timeout);
      signal?.removeEventListener('abort', abort);
      worker.onmessage = worker.onerror = worker.onmessageerror = null;
      worker.terminate();
    };
    const abort = () => { cleanup(); reject(signal?.reason); };
    signal?.addEventListener('abort', abort, { once: true });
    worker.onmessage = ({ data }: MessageEvent<DecodedTextResource | null>) => {
      cleanup();
      if (data) resolve(data);
      else reject(new TypeError('Invalid UTF-8 file body'));
    };
    worker.onerror = worker.onmessageerror = () => {
      cleanup();
      resolve(decodeTextResource(body, hash));
    };
    try { worker.postMessage({ body, hash }); }
    catch { cleanup(); resolve(decodeTextResource(body, hash)); }
  });
}

export async function readTextDocument(url: string, signal?: AbortSignal, hash = true): Promise<DecodedTextResource> {
  signal?.throwIfAborted();
  const decode = (body: string) => body.length >= LARGE_BODY
    ? decoders.run(signal, () => decodeInWorker(body, hash, signal))
    : decodeTextResource(body, hash);
  if (!url.startsWith('data:text/plain;')) return remoteReads.run(signal, async () => decode(await fetchTextBody(url, signal)));
  const result = await decode(url.slice(url.indexOf(',') + 1));
  signal?.throwIfAborted();
  return result;
}

export async function readTextResource(url: string, signal?: AbortSignal): Promise<string> {
  return (await readTextDocument(url, signal, false)).content;
}

import { BINARY_READ_TIMEOUT_MS, MAX_CANCELLABLE_BINARY_READS } from '@/shared/binary-fetch';

export class ReadSlots {
  private readonly pending = new Set<() => void>();
  private available: number;

  constructor(limit: number) { this.available = limit; }

  async run<T>(signal: AbortSignal | undefined, work: () => Promise<T>) {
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

const remoteReads = new ReadSlots(MAX_CANCELLABLE_BINARY_READS);
type BinaryResponse = Awaited<ReturnType<Window['electronAPI']['fetchBinary']>>;
type ReadOptions = { signal?: AbortSignal; maxBytes?: number; rangeStart?: number };

async function fetchBinaryBody(url: string, { signal, maxBytes, rangeStart }: ReadOptions) {
  if (rangeStart !== undefined && (!Number.isSafeInteger(rangeStart) || rangeStart < 0 || !maxBytes
    || maxBytes < 1 || !Number.isSafeInteger(rangeStart + maxBytes))) throw new RangeError('Invalid byte range');
  const api = window.electronAPI;
  const requestId = crypto.randomUUID();
  let abort!: () => void;
  let deadline: ReturnType<typeof setTimeout> | undefined;
  try {
    const response = await new Promise<BinaryResponse>((resolve, reject) => {
      const stop = (error: unknown) => {
        reject(error);
        // A disconnected window cannot acknowledge cancellation. Main also owns a deadline.
        try { void api.fetchBinaryAbort(requestId).catch(() => undefined); } catch { /* already gone */ }
      };
      abort = () => stop(signal?.reason);
      signal?.addEventListener('abort', abort, { once: true });
      deadline = setTimeout(() => stop(new Error('Binary HTTP request timed out')), BINARY_READ_TIMEOUT_MS + 5_000);
      api.fetchBinary(url, {
        method: 'GET', requestId, timeoutMs: BINARY_READ_TIMEOUT_MS, maxBytes,
        ...(rangeStart !== undefined && maxBytes ? { headers: { Range: `bytes=${rangeStart}-${rangeStart + maxBytes - 1}` } } : {}),
      }).then(resolve, reject);
    });
    signal?.throwIfAborted();
    if (!Number.isInteger(response?.status) || response.status < 200 || response.status >= 300) {
      throw new Error(`HTTP ${response?.status}`);
    }
    return response;
  } finally {
    clearTimeout(deadline);
    signal?.removeEventListener('abort', abort);
  }
}

/** Signed file URLs carry their own authorization. Hold the slot through decoding so only URLs queue. */
export function readBinaryResource<T>(
  url: string,
  options: ReadOptions,
  consume: (response: BinaryResponse) => T | Promise<T>,
): Promise<T> {
  return remoteReads.run(options.signal, async () => consume(await fetchBinaryBody(url, options)));
}

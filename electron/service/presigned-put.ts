import http from 'node:http';
import https from 'node:https';

const IDLE_TIMEOUT_MS = 60_000;
const TRANSIENT_NETWORK_ERRORS = new Set(['ETIMEDOUT', 'ECONNRESET', 'EPIPE', 'EAI_AGAIN', 'ERR_STREAM_PREMATURE_CLOSE']);
const TRANSIENT_STATUSES = new Set([408, 429, 500, 502, 503, 504]);

export class StorageError extends Error {
  constructor(readonly status: number) { super('UPLOAD_HTTP_' + status); }
}

export function isRetryablePut(error: unknown): boolean {
  return error instanceof StorageError
    ? TRANSIENT_STATUSES.has(error.status)
    : TRANSIENT_NETWORK_ERRORS.has((error as NodeJS.ErrnoException)?.code ?? '');
}

/**
 * A presigned target receives no app credentials or redirects. The caller must await both
 * the body writer and reply, then dispose in finally, even if either side failed early.
 */
export function createPresignedPut(url: URL, byteLength: number, contentType: string | undefined, signal: AbortSignal) {
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.hash
    || !Number.isSafeInteger(byteLength) || byteLength < 1) throw new Error('UPLOAD_PUT_FAILED');
  signal.throwIfAborted();
  const transport = url.protocol === 'https:' ? https : http;
  const request = transport.request(url, {
    method: 'PUT', signal,
    headers: { 'Content-Length': byteLength, ...(contentType ? { 'Content-Type': contentType } : {}) },
  });
  const timeout = () => request.destroy(Object.assign(new Error('Upload timed out'), { code: 'ETIMEDOUT' }));
  // Socket inactivity timeouts alone do not cover DNS or an indefinitely blocked connection.
  const connectTimer = setTimeout(timeout, IDLE_TIMEOUT_MS);
  request.once('socket', socket => {
    if (socket.connecting) socket.once('connect', () => clearTimeout(connectTimer));
    else clearTimeout(connectTimer);
  });
  request.setTimeout(IDLE_TIMEOUT_MS, timeout);

  let complete = false;
  const reply = new Promise<{ status: number; etag: string }>((resolve, reject) => {
    request.on('error', reject);
    request.once('close', () => {
      if (!complete) reject(Object.assign(new Error('Upload interrupted'), { code: 'ERR_STREAM_PREMATURE_CLOSE' }));
    });
    request.once('response', response => {
      response.on('error', reject);
      const status = response.statusCode ?? 0;
      const etag = (response.headers.etag ?? '').trim().replace(/^"+|"+$/g, '');
      if (status < 200 || status >= 300 || !etag) {
        reject(status < 200 || status >= 300 ? new StorageError(status) : new Error('UPLOAD_PUT_FAILED'));
        response.destroy();
        return;
      }
      response.once('end', () => {
        complete = true;
        resolve({ status, etag });
      });
      // Ignore response bytes, including any proxy error pages or signed request details.
      response.resume();
    });
  });
  const dispose = () => {
    clearTimeout(connectTimer);
    if (!complete || !request.writableFinished) request.destroy();
  };
  return { request, reply, dispose };
}

import { readBinaryResource } from '@/service/request/read-binary-resource';
import { isLocalFileUrl } from '@/shared/local-file-preview';
import type { ThumbnailRequest } from '../components/spreadsheet-viewer/spreadsheet.worker';
import { readLocalRange } from './local-preview';

export const MAX_WORKBOOK_BYTES = 128 * 1024 * 1024;

export async function requestSpreadsheetRows(request: ThumbnailRequest, signal: AbortSignal) {
  if (typeof Worker === 'undefined' || signal.aborted) return null;
  const worker = new Worker(new URL('../components/spreadsheet-viewer/spreadsheet.worker.ts', import.meta.url), { type: 'module' });
  let stop!: () => void;
  try {
    return await new Promise<string[][] | null>(resolve => {
      stop = () => resolve(null);
      signal.addEventListener('abort', stop, { once: true });
      worker.onerror = worker.onmessageerror = stop;
      worker.onmessage = event => resolve(event.data);
      worker.postMessage(request);
    });
  } finally {
    signal.removeEventListener('abort', stop);
    worker.terminate();
  }
}

export class SpreadsheetTooLargeError extends Error {
  constructor() { super('Workbook exceeds the compressed size limit'); }
}

// The bridge uses padded Base64. Verify the exact byte count without decoding on the UI thread.
function encodedByteLength(body: string) {
  const padding = body.endsWith('==') ? 2 : body.endsWith('=') ? 1 : 0;
  return body.length / 4 * 3 - padding;
}

export async function readSpreadsheet(
  url: string,
  localFileSize: number | undefined,
  signal: AbortSignal,
  format: 'xlsx' | 'csv' = 'xlsx',
): Promise<Uint8Array<ArrayBuffer> | string> {
  signal.throwIfAborted();
  if (localFileSize !== undefined) {
    if (localFileSize > MAX_WORKBOOK_BYTES) throw new SpreadsheetTooLargeError();
    if (localFileSize === 0 && format === 'csv' && isLocalFileUrl(url)) return new Uint8Array();
    return readLocalRange(url, 0, localFileSize, signal);
  }

  return readRemoteSpreadsheet(url, signal, MAX_WORKBOOK_BYTES, format === 'csv');
}

export async function readRemoteSpreadsheet(url: string, signal: AbortSignal, maxBytes: number, allowEmpty = false) {
  const source = new URL(url);
  if (!['https:', 'http:'].includes(source.protocol) || source.username || source.password) {
    throw new Error('Invalid workbook URL');
  }
  // Leave the base64 body encoded until the parsing worker owns it.
  return readBinaryResource(url, { signal, maxBytes }, response => {
    const { base64, status, receivedBytes, truncated, headers } = response;
    if (truncated || receivedBytes > maxBytes) throw new SpreadsheetTooLargeError();
    const length = headers?.['content-length'];
    if (status !== 200 || !Number.isSafeInteger(receivedBytes) || receivedBytes < (allowEmpty ? 0 : 1)
      || typeof base64 !== 'string' || encodedByteLength(base64) !== receivedBytes
      || (length !== undefined && !headers['content-encoding'] && Number(length) !== receivedBytes)) {
      throw new Error('Incomplete workbook response');
    }
    return base64;
  });
}

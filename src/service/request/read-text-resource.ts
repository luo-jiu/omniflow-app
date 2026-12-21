import { readBinaryResource, ReadSlots } from './read-binary-resource';
import { decodeTextResource, type DecodedTextResource } from './text-resource-codec';

const LARGE_BODY = 512 * 1024;
const DECODE_TIMEOUT_MS = 60_000;

const decoders = new ReadSlots(2);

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
  if (!url.startsWith('data:text/plain;')) return readBinaryResource(url, { signal }, response => {
    if (response.truncated || response.status === 206) throw new Error('文件正文读取不完整');
    if (typeof response.base64 !== 'string') throw new Error('未收到有效的文件正文');
    return decode(response.base64);
  });
  const result = await decode(url.slice(url.indexOf(',') + 1));
  signal?.throwIfAborted();
  return result;
}

export async function readTextResource(url: string, signal?: AbortSignal): Promise<string> {
  return (await readTextDocument(url, signal, false)).content;
}

import { open, stat, type FileHandle } from 'node:fs/promises';
import type { Stats } from 'node:fs';
import { pipeline } from 'node:stream/promises';
import { setTimeout as wait } from 'node:timers/promises';
import type { PresignedFilePart, PresignedFileReceipt } from '../../src/shared/upload-parts';
import { createPresignedPut, isRetryablePut, StorageError } from './presigned-put';

const MAX_RETRIES = 2;

function sourceVersion(info: Stats): string {
  return [info.dev, info.ino, info.size, info.mtimeMs, info.ctimeMs].join('/');
}

function readFailure(): never { throw new Error('UPLOAD_READ_FAILED'); }
function changed(): never { throw new Error('UPLOAD_SOURCE_CHANGED'); }
function failed(): never { throw new Error('UPLOAD_PUT_FAILED'); }

function validate(input: PresignedFilePart) {
  const { uploadId, filePath, partNumber, byteOffset, byteLength, presignedUrl } = input;
  if (typeof uploadId !== 'string' || !uploadId || typeof filePath !== 'string' || !filePath
    || !Number.isSafeInteger(partNumber) || partNumber < 1
    || !Number.isSafeInteger(byteOffset) || byteOffset < 0
    || !Number.isSafeInteger(byteLength) || byteLength < 1
    || !Number.isSafeInteger(byteOffset + byteLength)) failed();
  let url: URL;
  try { url = new URL(presignedUrl); } catch { return failed(); }
  return url;
}

/** Consume response and body concurrently, including early rejections before the file finishes reading. */
async function putRange(
  input: PresignedFilePart, url: URL, file: FileHandle, signal: AbortSignal, progress: (bytes: number) => void,
) {
  const { byteOffset, byteLength, contentType } = input;
  const { request, reply, dispose } = createPresignedPut(url, byteLength, contentType, signal);
  const source = file.createReadStream({ start: byteOffset, end: byteOffset + byteLength - 1, highWaterMark: 1024 * 1024 });
  let sent = 0;
  source.on('data', chunk => {
    sent += chunk.length;
    if (sent < byteLength) progress(sent);
  });
  source.on('end', () => {
    if (sent !== byteLength) request.destroy(new Error('UPLOAD_SOURCE_CHANGED'));
  });
  try {
    const [result] = await Promise.all([reply, pipeline(source, request, { signal })]);
    if (sent !== byteLength) changed();
    return result;
  } catch (error) {
    source.destroy();
    request.destroy();
    throw error;
  } finally {
    dispose();
  }
}

export async function putFilePart(
  input: PresignedFilePart, signal: AbortSignal, progress: (bytes: number) => void,
): Promise<PresignedFileReceipt> {
  const url = validate(input);
  let version: string | undefined;
  for (let attempt = 0; ; attempt++) {
    signal.throwIfAborted();
    const file = await open(input.filePath, 'r').catch(readFailure);
    try {
      const info = await file.stat().catch(readFailure);
      if (!info.isFile()) readFailure();
      version ??= sourceVersion(info);
      if (version !== sourceVersion(info) || input.byteOffset + input.byteLength > info.size) changed();
      signal.throwIfAborted();
      const result = await putRange(input, url, file, signal, progress);
      const current = await stat(input.filePath).catch(readFailure);
      if (version !== sourceVersion(current)) changed();
      signal.throwIfAborted();
      progress(input.byteLength);
      return { ...result, body: '', sourceSize: info.size, sourceVersion: version };
    } catch (error) {
      signal.throwIfAborted();
      if (error instanceof Error && ['UPLOAD_SOURCE_CHANGED', 'UPLOAD_READ_FAILED'].includes(error.message)) throw error;
      if (!isRetryablePut(error) || attempt >= MAX_RETRIES) {
        if (error instanceof StorageError) throw error;
        failed();
      }
    } finally {
      await file.close();
    }
    await wait(250 * 2 ** attempt, undefined, { signal });
  }
}

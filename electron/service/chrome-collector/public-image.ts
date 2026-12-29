import { app } from 'electron';
import { randomBytes } from 'node:crypto';
import { open, rm } from 'node:fs/promises';
import type { IncomingMessage } from 'node:http';
import path from 'node:path';
import type { StagedImage } from '../../../src/shared/chrome-collector';
import { createTempImportJobDirectory } from '../stagedFilePolicy';
import { openPublicImage, PublicImageError } from './public-image-source';

export { PublicImageError };

const MAX_BYTES = 25 * 1024 * 1024;
const extensions = new Map([
  ['image/png', 'png'], ['image/jpeg', 'jpg'], ['image/gif', 'gif'], ['image/webp', 'webp'],
]);

function imageName(source: string, extension: string) {
  // Keep short, conventional names only. Never use a redirect, query or suggested download filename.
  const name = new URL(source).pathname.split('/').pop() ?? '';
  const match = /^([A-Za-z][a-z]{0,13}(?:[-_][a-z]{1,10})?(?:[-_]?\d{1,3})?)\.(png|jpe?g|gif|webp)$/u.exec(name);
  if (match && match[2].replace('jpeg', 'jpg') === extension
    && !/^(con|prn|aux|nul|com\d|lpt\d)$|(^|[-_])(token|sig|secret|auth|password|key|session|bearer)/iu.test(match[1])) return name;
  return `image-${randomBytes(6).toString('hex')}.${extension}`;
}

// Check container signatures and lengths without decoding untrusted pixels in the main process.
function matchesImage(mime: string, head: Buffer, tail: Buffer, size: number) {
  switch (mime) {
    case 'image/png':
      return size > 45 && head.subarray(0, 16).equals(Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex'))
        && head.readUInt32BE(16) > 0 && head.readUInt32BE(20) > 0 && head[26] === 0 && head[27] === 0 && head[28] <= 1
        && tail.equals(Buffer.from('0000000049454e44ae426082', 'hex'));
    case 'image/jpeg':
      return size > 32 && head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff && head[3] >= 0xc0
        && head.readUInt16BE(4) >= 2 && head.readUInt16BE(4) <= size - 6 && tail[10] === 0xff && tail[11] === 0xd9;
    case 'image/gif': {
      const firstBlock = 13 + (head[10] & 0x80 ? 6 << (head[10] & 7) : 0);
      return size > 24 && /^GIF8[79]a$/u.test(head.toString('latin1', 0, 6))
        && (head[firstBlock] === 0x2c || head[firstBlock] === 0x21)
        && head.readUInt16LE(6) > 0 && head.readUInt16LE(8) > 0 && tail[11] === 0x3b;
    }
    case 'image/webp': {
      const chunk = head.readUInt32LE(16);
      if (size <= 24 || head.toString('latin1', 0, 4) !== 'RIFF' || head.readUInt32LE(4) !== size - 8
        || head.toString('latin1', 8, 12) !== 'WEBP' || chunk > size - 20) return false;
      switch (head.toString('latin1', 12, 16)) {
        case 'VP8 ': return chunk >= 10 && head.readUIntBE(23, 3) === 0x9d012a;
        case 'VP8L': return chunk >= 5 && head[20] === 0x2f;
        case 'VP8X': return chunk === 10 && size > 30;
        default: return false;
      }
    }
    default:
      return false;
  }
}

async function writeImage(
  response: IncomingMessage, filePath: string, mime: string, signal: AbortSignal,
) {
  const file = await open(filePath, 'wx', 0o600);
  try {
    let size = 0;
    const head = Buffer.alloc(13 + 256 * 3 + 1); // Includes the first GIF block after any global colour table.
    let tail = Buffer.alloc(0);
    for await (const chunk of response) {
      signal.throwIfAborted();
      if (size + chunk.length > MAX_BYTES) throw new PublicImageError('tooLarge');
      if (size < head.length) chunk.copy(head, size);
      tail = chunk.length >= 12 ? chunk.subarray(-12) : Buffer.concat([tail, chunk]).subarray(-12);
      size += chunk.length;
      await file.writeFile(chunk, { signal });
    }
    const length = response.headers['content-length'];
    if (!response.complete || (length !== undefined && size !== Number(length))) throw new PublicImageError('unavailable');
    if (!matchesImage(mime, head, tail, size)) throw new PublicImageError('notImage');
    return size;
  } finally {
    await file.close();
  }
}

export async function stagePublicImage(source: string, signal: AbortSignal): Promise<StagedImage> {
  const deadline = new AbortController();
  const timer = setTimeout(() => deadline.abort(), 30_000);
  const active = AbortSignal.any([signal, deadline.signal]);
  let cleanupPath: string | undefined;
  let response: IncomingMessage | undefined;
  try {
    active.throwIfAborted();
    response = await openPublicImage(source, active);
    active.throwIfAborted();
    const mimeType = response.headers['content-type']?.split(';')[0].trim().toLowerCase() ?? '';
    const extension = extensions.get(mimeType);
    if (!extension || response.headersDistinct['content-type']?.length !== 1
      || (response.headers['content-encoding'] ?? 'identity').toLowerCase() !== 'identity') {
      throw new PublicImageError('notImage');
    }
    if (Number(response.headers['content-length']) > MAX_BYTES) throw new PublicImageError('tooLarge');

    const fileName = imageName(source, extension);
    cleanupPath = await createTempImportJobDirectory(app.getPath('temp'));
    active.throwIfAborted();
    const filePath = path.join(cleanupPath, fileName);
    const size = await writeImage(response, filePath, mimeType, active);
    active.throwIfAborted();
    return { filePath, fileName, size, mimeType, cleanupPath };
  } catch (error) {
    response?.destroy();
    if (cleanupPath) await rm(cleanupPath, { recursive: true, force: true, maxRetries: 2 }).catch(() => undefined);
    if (signal.aborted) throw new PublicImageError('cancelled');
    if (!active.aborted && error instanceof PublicImageError) throw error;
    throw new PublicImageError('unavailable');
  } finally {
    clearTimeout(timer);
  }
}

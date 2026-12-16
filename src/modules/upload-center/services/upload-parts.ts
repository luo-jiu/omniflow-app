import { getCurrentAppLanguage } from '@/features/user/preferences/app-language';
import { getTranslator } from '@/shared/i18n';
import type { SignedUploadRange } from '@/shared/upload-parts';
import { signUploadParts, type InitUploadSessionResult } from './upload-session.api';

type Receipt = { partNumber: number; etag: string };

export type UploadPartBatchSender = (batch: {
  uploadId: string;
  parts: SignedUploadRange[];
  signal: AbortSignal;
}) => Promise<Receipt[]>;

export type UploadStreamPartSender = (input: {
  uploadId: string;
  partNumber: number;
  partSize: number;
  presignedUrl: string;
  signal: AbortSignal;
}) => Promise<{ etag: string; byteLength: number; last: boolean }>;

const BATCH_SIZE = 4;
const MAX_PARTS = 10_000;

function invalidParts() {
  return new Error(getTranslator(getCurrentAppLanguage())('upload.feedback.invalidParts'));
}

/** The producer owns EOF detection. Never sign or request another part after the last receipt. */
export async function transferStreamParts(options: {
  session: InitUploadSessionResult;
  send: UploadStreamPartSender;
  signal: AbortSignal;
  assertOwner: () => void;
  onProgress?: (bytes: number, totalBytes?: number) => void;
}) {
  const { session, send, signal, assertOwner, onProgress } = options;
  const { uploadId, partSize } = session;
  if (session.streaming !== true || session.mode !== 'multipart' || session.totalParts !== 0
      || !Number.isSafeInteger(partSize) || partSize < 1) throw invalidParts();
  const parts: Receipt[] = [];
  let fileSize = 0;
  for (let partNumber = 1; partNumber <= MAX_PARTS; partNumber++) {
    signal.throwIfAborted();
    assertOwner();
    const signed = await signUploadParts({ uploadId, partNumbers: [partNumber] });
    signal.throwIfAborted();
    assertOwner();
    const ticket = signed?.parts?.[0];
    if (!Array.isArray(signed?.parts) || signed.parts.length !== 1 || ticket?.partNumber !== partNumber
        || typeof ticket.url !== 'string' || !ticket.url.trim()) throw invalidParts();
    const receipt = await send({ uploadId, partNumber, partSize, presignedUrl: ticket.url, signal });
    signal.throwIfAborted();
    assertOwner();
    if (typeof receipt?.etag !== 'string' || !receipt.etag.trim() || typeof receipt.last !== 'boolean'
        || !Number.isSafeInteger(receipt.byteLength) || receipt.byteLength < 1 || receipt.byteLength > partSize
        || (!receipt.last && receipt.byteLength !== partSize)) throw invalidParts();
    fileSize += receipt.byteLength;
    if (!Number.isSafeInteger(fileSize)) throw invalidParts();
    parts.push({ partNumber, etag: receipt.etag });
    if (receipt.last) {
      onProgress?.(fileSize, fileSize);
      return { parts, fileSize };
    }
    onProgress?.(fileSize);
  }
  throw invalidParts();
}

function fileUploadError(error: unknown) {
  const t = getTranslator(getCurrentAppLanguage());
  const message = error instanceof Error ? error.message : '';
  if (message.endsWith('UPLOAD_SOURCE_CHANGED')) return new Error(t('upload.feedback.fileChanged'));
  if (message.endsWith('UPLOAD_READ_FAILED')) return new Error(t('upload.feedback.readFailed'));
  const status = message.match(/UPLOAD_HTTP_(\d{3})$/)?.[1];
  if (status) return new Error(t('upload.feedback.storageFailed', { status: 'HTTP ' + status }));
  if (message.endsWith('UPLOAD_PUT_FAILED')) return new Error(t('request.error.uploadFailed'));
  return error;
}

export function filePartSender(filePath: string, size: number, contentType?: string): UploadPartBatchSender {
  let version: string | undefined;
  return async ({ uploadId, parts, signal }) => Promise.all(parts.map(async (part) => {
    signal.throwIfAborted();
    const result = await window.electronAPI.uploadPresignedPut({
      ...part, filePath, uploadId, contentType: contentType || undefined,
    }).catch(error => { throw fileUploadError(error); });
    version ??= result.sourceVersion;
    if (!version || result.sourceSize !== size || result.sourceVersion !== version) {
      throw new Error(getTranslator(getCurrentAppLanguage())('upload.feedback.fileChanged'));
    }
    return { partNumber: part.partNumber, etag: result.etag };
  }));
}

/** Validate the server's plan before any bytes leave the source. Only current parts need progress state. */
export async function transferUploadParts(options: {
  session: InitUploadSessionResult;
  fileSize: number;
  send: UploadPartBatchSender;
  signal: AbortSignal;
  assertOwner: () => void;
  onProgress?: (bytes: number) => void;
  trackFileProgress: boolean;
}): Promise<Receipt[]> {
  const { session, fileSize, send, signal, assertOwner, onProgress, trackFileProgress } = options;
  const { uploadId, mode, partSize, totalParts } = session;
  if (session.streaming || !Number.isSafeInteger(fileSize) || fileSize < 1
      || !Number.isSafeInteger(partSize) || partSize < 1 || !Number.isSafeInteger(totalParts)
      || totalParts < 1 || totalParts > MAX_PARTS || Math.ceil(fileSize / partSize) !== totalParts
      || (mode !== 'single' && mode !== 'multipart') || (mode === 'single' && partSize !== fileSize)) {
    throw invalidParts();
  }
  const receipts: Receipt[] = [];
  const active = new Map<number, { size: number; sent: number }>();
  let total = 0;
  function advance(partNumber: number, uploadedBytes: number) {
    const part = active.get(partNumber);
    if (signal.aborted || !part || !Number.isSafeInteger(uploadedBytes)) return;
    const sent = Math.min(uploadedBytes, part.size);
    if (sent <= part.sent) return;
    total += sent - part.sent;
    part.sent = sent;
    onProgress?.(total);
  }
  const unsubscribe = trackFileProgress && onProgress
    ? window.electronAPI.onUploadProgress(event => {
      if (event.uploadId === uploadId && typeof event.partNumber === 'number') advance(event.partNumber, event.uploadedBytes);
    }) : undefined;

  try {
    for (let first = 1; first <= totalParts; first += BATCH_SIZE) {
      signal.throwIfAborted();
      assertOwner();
      const length = Math.min(totalParts - first + 1, BATCH_SIZE);
      const partNumbers = Array.from({ length }, (_, i) => first + i);
      const signed = await signUploadParts({ uploadId, partNumbers });
      signal.throwIfAborted();
      assertOwner();
      if (!Array.isArray(signed?.parts) || signed.parts.length !== length) throw invalidParts();
      const urls = new Map(signed.parts.map(item => [item.partNumber, item.url]));
      const parts = partNumbers.map(partNumber => {
        const presignedUrl = urls.get(partNumber);
        if (typeof presignedUrl !== 'string' || !presignedUrl) throw invalidParts();
        const byteOffset = (partNumber - 1) * partSize;
        const byteLength = Math.min(partSize, fileSize - byteOffset);
        active.set(partNumber, { size: byteLength, sent: 0 });
        return { partNumber, byteOffset, byteLength, presignedUrl };
      });
      const completed = await send({ uploadId, parts, signal });
      signal.throwIfAborted();
      if (!Array.isArray(completed) || completed.length !== length) throw invalidParts();
      const etags = new Map(completed.map(item => [item.partNumber, item.etag]));
      for (const partNumber of partNumbers) {
        const etag = etags.get(partNumber);
        if (typeof etag !== 'string' || !etag.trim()) throw invalidParts();
        if (mode === 'multipart') receipts.push({ partNumber, etag });
        advance(partNumber, partSize);
      }
      active.clear();
    }
    return receipts;
  } finally {
    unsubscribe?.();
  }
}

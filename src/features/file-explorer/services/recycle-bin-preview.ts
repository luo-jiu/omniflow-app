import { API_CONFIG } from '@/config/api';
import { resolveNodeFileIdentity } from '@/features/file-identity';
import { requestSpreadsheetRows } from '@/features/file-viewer/services/read-spreadsheet';
import { ipcRequest } from '@/service/request/ipcRequest';
import { readBinaryResource } from '@/service/request/read-binary-resource';
import { decodeBase64 } from '@/service/request/text-resource-codec';
import { isLibraryContentUrl } from '@/shared/library-content-url';
import { splitFileBaseNameAndExt } from '@/utils/fileTreeSettings';
import { normalizeFileExtension } from '@/utils/preview-file-type';
import type { RecycleBinItem } from './file.api';

const TEXT_LIMIT = 256 * 1024;
const DOCUMENT_LIMIT = 16 * 1024 * 1024;
export const TABLE_LIMITS = { maxRows: 30, maxColumns: 8 };

export type RecyclePreview =
  | { kind: 'empty' | 'failed' | 'unsupported' }
  | { kind: 'large'; limit: number }
  | { kind: 'text'; text: string; truncatedAt?: number }
  | { kind: 'table'; format: 'csv' | 'xlsx'; rows: string[][] }
  | { kind: 'image'; blob: Blob }
  | { kind: 'audio' | 'video' | 'pdf'; src: string };

function previewKind(item: RecycleBinItem) {
  const ext = normalizeFileExtension(item.ext?.trim() || splitFileBaseNameAndExt(item.name).ext);
  const mime = item.mimeType?.split(';', 1)[0].trim().toLowerCase();
  // Treat markup and playlists as source. Never mount a document or a playlist player.
  if (['html', 'htm', 'xhtml', 'svg', 'm3u', 'm3u8', 'mpd', 'pls'].includes(ext)
    || mime === 'image/svg+xml' || mime === 'application/xhtml+xml'
    || mime?.includes('mpegurl') || mime === 'application/dash+xml') return 'text';
  if (ext === 'sqlite') return 'other';
  if (ext === 'csv' || mime === 'text/csv') return 'csv';
  if (ext === 'xlsx') return 'spreadsheet';
  return resolveNodeFileIdentity({ ...item, ext }).previewKind;
}

function decodeText(bytes: Uint8Array, partial: boolean): RecyclePreview {
  const encoding = bytes[0] === 0xff && bytes[1] === 0xfe ? 'utf-16le'
    : bytes[0] === 0xfe && bytes[1] === 0xff ? 'utf-16be' : 'utf-8';
  // A bounded prefix can end inside a code point. Leave that final character out.
  let text: string;
  try { text = new TextDecoder(encoding, { fatal: true }).decode(bytes, { stream: partial }); }
  catch { return { kind: 'unsupported' }; }
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code < 32 && code !== 9 && code !== 10 && code !== 13) return { kind: 'unsupported' };
  }
  if (!text && !partial) return { kind: 'empty' };
  return { kind: 'text', text, truncatedAt: partial ? bytes.length : undefined };
}

export async function readRecycleBinPreview(
  item: RecycleBinItem, libraryId: number, signal: AbortSignal,
): Promise<RecyclePreview> {
  signal.throwIfAborted();
  if (item.type !== 'file' || item.libraryId !== libraryId || !Number.isSafeInteger(libraryId)
    || libraryId <= 0 || !Number.isSafeInteger(item.id) || item.id <= 0) return { kind: 'failed' };
  const kind = previewKind(item);
  if (item.fileSize === 0) return { kind: 'empty' };
  if (kind === 'other') return { kind: 'unsupported' };
  if (kind !== 'text' && kind !== 'audio' && kind !== 'video' && (item.fileSize ?? 0) > DOCUMENT_LIMIT) {
    return { kind: 'large', limit: DOCUMENT_LIMIT };
  }

  const { data } = await ipcRequest<{ data?: string }>(
    `/v1/nodes/${item.id}/library/${libraryId}/recycle-link`,
    { method: 'GET', sensitiveResponse: true, privateDiagnosticLabel: 'recycle-link' },
  );
  signal.throwIfAborted();
  if (typeof data !== 'string' || !isLibraryContentUrl(new URL(data), API_CONFIG.BASE_URL)) return { kind: 'failed' };
  // The native player can seek with Range without copying a full movie through IPC.
  if (kind === 'audio' || kind === 'video') return { kind, src: data };

  const options = kind === 'text' ? { rangeStart: 0, maxBytes: TEXT_LIMIT } : { maxBytes: DOCUMENT_LIMIT };
  return readBinaryResource<RecyclePreview>(data, { signal, ...options }, async response => {
    const { status, receivedBytes, base64, headers, truncated } = response;
    if (kind !== 'text' && truncated) return { kind: 'large', limit: options.maxBytes };
    if (!Number.isSafeInteger(receivedBytes) || receivedBytes < 0 || receivedBytes > options.maxBytes
      || typeof base64 !== 'string' || base64.length !== Math.ceil(receivedBytes / 3) * 4) return { kind: 'failed' };
    let partial = truncated;
    if (status === 206 && kind === 'text') {
      const range = /^bytes 0-(\d+)\/(\d+|\*)$/.exec(String(headers?.['content-range']));
      if (!range || truncated || Number(range[1]) + 1 !== receivedBytes) return { kind: 'failed' };
      const total = Number(range[2]);
      if (range[2] !== '*' && (!Number.isSafeInteger(total) || total < receivedBytes)) return { kind: 'failed' };
      partial = range[2] === '*' || total > receivedBytes;
    } else if (status !== 200) return { kind: 'failed' };
    if (!partial && item.fileSize !== undefined && item.fileSize !== receivedBytes) return { kind: 'failed' };
    if (!receivedBytes) return { kind: 'empty' };
    if (kind === 'spreadsheet' || kind === 'csv') {
      const format = kind === 'csv' ? 'csv' : 'xlsx';
      const job = AbortSignal.any([signal, AbortSignal.timeout(6000)]);
      const rows = await requestSpreadsheetRows({ thumbnail: base64, format, ...TABLE_LIMITS }, job);
      if (!rows) return { kind: 'failed' };
      return { kind: 'table', format, rows };
    }
    const bytes = decodeBase64(base64);
    if (bytes.length !== receivedBytes) return { kind: 'failed' };
    if (kind === 'text') return decodeText(bytes, partial);
    if (kind === 'image') return { kind, blob: new Blob([bytes]) };
    if (!new TextDecoder().decode(bytes.subarray(0, 1024)).includes('%PDF-')) return { kind: 'unsupported' };
    const { renderPdfFirstPage } = await import('@/features/file-viewer/services/render-pdf-first-page');
    signal.throwIfAborted();
    const src = await renderPdfFirstPage(bytes, signal, 'preview');
    return src ? { kind: 'pdf', src } : { kind: 'failed' };
  });
}

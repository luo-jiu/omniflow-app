import { getFileLink } from '@/features/file-explorer/services/file.api';
import { normalizeFileExtension } from '@/utils/preview-file-type';
import type { FileLabelResult } from './file-label-results.api';

export type FileLabelDocumentPreview =
  | { kind: 'text'; lines: readonly string[] }
  | { kind: 'table'; rows: readonly (readonly string[])[] }
  | { kind: 'pdf'; url: string };

const MAX_TEXT_BYTES = 4096;
const MAX_PDF_BYTES = 4 * 1024 * 1024;
const UNKNOWN_SIZE_PDF_BYTES = 1024 * 1024;
const MAX_LINES = 6;
const MAX_COLUMNS = 3;
const TEXT_EXTENSIONS = new Set(['txt', 'text', 'md', 'markdown', 'log', 'json', 'jsonc', 'yaml', 'yml', 'toml', 'ini']);

function previewFormat(node: FileLabelResult) {
  if (node.type !== 'file' || node.fileSize === 0) return null;
  const ext = normalizeFileExtension(node.ext || /\.([^./]+)$/.exec(node.name)?.[1]);
  const mime = node.mimeType?.split(';', 1)[0].trim().toLowerCase();
  if (ext === 'pdf' || mime === 'application/pdf') {
    return node.fileSize === undefined || node.fileSize <= MAX_PDF_BYTES ? 'pdf' : null;
  }
  if (ext === 'csv' || mime === 'text/csv') return 'csv';
  if (ext === 'tsv' || mime === 'text/tab-separated-values') return 'tsv';
  return TEXT_EXTENSIONS.has(ext) || (!ext && mime === 'text/plain') ? 'text' : null;
}

export function isFileLabelDocumentPreviewSupported(node: FileLabelResult) {
  return previewFormat(node) !== null;
}

function clip(text: string, length: number) {
  return Array.from(text).slice(0, length).join('');
}

function tableRows(text: string, separator: string, partial: boolean) {
  const rows: string[][] = [];
  let cells: string[] = [];
  let cell = '';
  let quoted = false;
  function finishCell() {
    if (cells.length < MAX_COLUMNS) cells.push(clip(cell.trim(), 32));
    cell = '';
  }
  function finishRow() {
    finishCell();
    if (cells.some(Boolean)) rows.push(cells);
    cells = [];
  }
  for (let i = 0; i < text.length && rows.length < MAX_LINES; i += 1) {
    const character = text[i];
    if (quoted && character === '"' && text[i + 1] === '"') {
      cell += '"';
      i += 1;
    } else if (character === '"' && (quoted || !cell)) {
      quoted = !quoted;
    } else if (!quoted && character === separator) {
      finishCell();
    } else if (!quoted && character === '\n') {
      finishRow();
    } else {
      cell += quoted && character === '\n' ? ' ' : character;
    }
  }
  if (rows.length < MAX_LINES && !partial && !quoted && (cell || cells.length)) finishRow();
  return rows;
}

export async function loadFileLabelDocumentPreview(
  node: FileLabelResult,
  libraryId: number,
  isCurrent: () => boolean,
  signal?: AbortSignal,
): Promise<FileLabelDocumentPreview | null> {
  const format = previewFormat(node);
  if (!format || node.libraryId !== libraryId || !Number.isSafeInteger(node.id) || node.id <= 0) return null;
  const link = await getFileLink(node.id, libraryId);
  if (!isCurrent()) return null;
  const url = new URL(link);
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
  const maxBytes = format === 'pdf'
    ? node.fileSize === undefined ? UNKNOWN_SIZE_PDF_BYTES : MAX_PDF_BYTES
    : MAX_TEXT_BYTES;
  const response = await window.electronAPI.fetchBinary(url.href, {
    method: 'GET',
    ...(format === 'pdf' ? {} : { headers: { Range: `bytes=0-${MAX_TEXT_BYTES - 1}` } }),
    maxBytes,
    timeoutMs: 6000,
  });
  if (!isCurrent() || (response.status !== 200 && response.status !== 206)
    || !response.base64 || response.base64.length > Math.ceil(maxBytes / 3) * 4) return null;
  if (format === 'pdf' && (response.status !== 200 || response.truncated)) return null;
  const decoded = atob(response.base64);
  if (decoded.length > maxBytes) return null;
  const bytes = new Uint8Array(decoded.length);
  for (let index = 0; index < bytes.length; index += 1) bytes[index] = decoded.charCodeAt(index);

  if (format === 'pdf') {
    if (!decoded.slice(0, 1024).includes('%PDF-')) return null;
    const { renderFileLabelPdfThumbnail } = await import('./render-file-label-pdf-thumbnail');
    if (!isCurrent()) return null;
    const imageUrl = await renderFileLabelPdfThumbnail(bytes, signal);
    return isCurrent() && imageUrl ? { kind: 'pdf', url: imageUrl } : null;
  }

  let partial = response.truncated;
  if (response.status === 206) {
    const range = /^bytes 0-(\d+)\/(\d+|\*)$/.exec(String(response.headers?.['content-range'] ?? ''));
    if (!range || partial || Number(range[1]) + 1 !== bytes.length) return null;
    const total = Number(range[2]);
    if (range[2] !== '*' && (!Number.isSafeInteger(total) || total < bytes.length)) return null;
    partial = range[2] === '*' || total > bytes.length;
  }
  const encoding = bytes[0] === 0xff && bytes[1] === 0xfe
    ? 'utf-16le'
    : bytes[0] === 0xfe && bytes[1] === 0xff ? 'utf-16be' : 'utf-8';
  const text = new TextDecoder(encoding, { fatal: true }).decode(bytes, { stream: partial }).replace(/\r\n?/g, '\n');
  // Reject binary data from inputs that happen to have a textual extension.
  if (Array.from(text).some(character => {
    const code = character.charCodeAt(0);
    return code < 32 && code !== 9 && code !== 10;
  })) return null;

  if (format !== 'text') {
    const rows = tableRows(text, format === 'csv' ? ',' : '\t', partial);
    return rows.length > 0 ? { kind: 'table', rows } : null;
  }
  const lines = text.trimStart().split('\n').slice(0, MAX_LINES).map(line => clip(line, 64));
  return lines.some(line => line.trim()) ? { kind: 'text', lines } : null;
}

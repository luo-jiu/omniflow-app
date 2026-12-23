import { getFileLink } from '@/features/file-explorer/services/file.api';
import { resolveNodeFileIdentity } from '@/features/file-identity';
import type { ThumbnailRequest } from '@/features/file-viewer/components/spreadsheet-viewer/spreadsheet.worker';
import { readRemoteSpreadsheet } from '@/features/file-viewer/services/read-spreadsheet';
import { buildFileFullName } from '@/utils/fileTreeSettings';
import { normalizeFileExtension, resolvePreviewFileType, XLSX_MIME_TYPE } from '@/utils/preview-file-type';
import type { FileLabelResult } from './file-label-results.api';

export type FileLabelDocumentPreview =
  | { kind: 'text'; lines: readonly string[] }
  | { kind: 'table'; rows: readonly (readonly string[])[] }
  | { kind: 'pdf' | 'html'; url: string };

const MAX_TEXT_BYTES = 4096;
const MAX_HTML_BYTES = 32 * 1024;
const MAX_PDF_BYTES = 4 * 1024 * 1024;
const MAX_XLSX_BYTES = 2 * 1024 * 1024;
const UNKNOWN_SIZE_BYTES = 1024 * 1024;
const MAX_LINES = 22;
const MAX_ROWS = 16;
const MAX_COLUMNS = 7;
const EXTRA_SOURCE_EXTENSIONS = new Set([
  'c++', 'h++', 'ipp', 'inl', 'tpp', 'cppm', 'ixx', 'cu', 'cuh', 'm', 'mm',
  'rust', 'cs', 'csx', 'dart', 'scala', 'groovy', 'gradle', 'zig',
  'graphql', 'gql', 'cmd', 'mk', 'asm', 's', 'ex', 'exs', 'hs', 'jl', 'fs', 'fsx',
  'astro', 'jsonl', 'ndjson', 'rst', 'adoc', 'tex', 'bib', 'tf', 'nix', 'prisma',
]);
const TEXT_NAMES = new Set([
  'dockerfile', 'containerfile', 'makefile', 'gnumakefile', 'jenkinsfile',
  'gemfile', 'rakefile', 'readme', 'license', 'changelog', 'go.mod', 'go.sum', 'go.work',
  'cargo.lock', 'yarn.lock', 'composer.lock', 'poetry.lock',
]);

function supportsTextThumbnail(node: FileLabelResult, ext: string, mime?: string) {
  if (ext === 'sqlite' || (mime && /^(image|video|audio)\//.test(mime))) return false;
  // A .ts file may be a transport stream. Honor the same MIME and folder context as the viewer.
  if (ext === 'ts') return resolveNodeFileIdentity({ ...node, ext }).previewKind === 'text';
  if (EXTRA_SOURCE_EXTENSIONS.has(ext) || resolvePreviewFileType(undefined, ext) === 'text') return true;
  if (!ext && resolvePreviewFileType(mime) === 'text') return true;
  return TEXT_NAMES.has(buildFileFullName(node.name, node.ext).trim().toLowerCase());
}

function previewFormat(node: FileLabelResult) {
  if (node.type !== 'file') return null;
  const ext = normalizeFileExtension(node.ext || /\.([^./]+)$/.exec(node.name)?.[1]);
  // Skip common secret files before any MIME-based dispatch or link request.
  if (ext === 'env' || /^(?:\.env|id_(?:rsa|dsa|ecdsa|ed25519)$)/i.test(node.name.trim())) return null;
  const mime = node.mimeType?.split(';', 1)[0].trim().toLowerCase();
  if (ext === 'pdf' || mime === 'application/pdf') {
    return node.fileSize === undefined || (node.fileSize > 0 && node.fileSize <= MAX_PDF_BYTES) ? 'pdf' : null;
  }
  if (ext === 'xlsx' || mime === XLSX_MIME_TYPE) {
    return node.fileSize === undefined || (node.fileSize > 0 && node.fileSize <= MAX_XLSX_BYTES) ? 'xlsx' : null;
  }
  if (ext === 'csv' || mime === 'text/csv') return 'csv';
  if (ext === 'tsv' || mime === 'text/tab-separated-values') return 'tsv';
  if (ext === 'html' || ext === 'htm' || ext === 'xhtml'
    || (!ext && (mime === 'text/html' || mime === 'application/xhtml+xml'))) return 'html';
  return supportsTextThumbnail(node, ext, mime) ? 'text' : null;
}

export function isFileLabelDocumentPreviewSupported(node: FileLabelResult, includeWorkbook = true) {
  const format = previewFormat(node);
  return format !== null && (includeWorkbook || format !== 'xlsx');
}

function blankPage(format: ReturnType<typeof previewFormat>): FileLabelDocumentPreview | null {
  if (format === 'text' || format === 'html') return { kind: 'text', lines: [] };
  if (format === 'csv' || format === 'tsv') return { kind: 'table', rows: [] };
  return null;
}

export function resolveDocumentPreview(node: FileLabelResult, previews: ReadonlyMap<number, FileLabelDocumentPreview>) {
  // An empty document can be painted immediately, even before viewport observation.
  return node.fileSize === 0 ? blankPage(previewFormat(node)) : previews.get(node.id);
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
  for (let i = 0; i < text.length && rows.length < MAX_ROWS; i += 1) {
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
  if (rows.length < MAX_ROWS && !partial && !quoted && (cell || cells.length)) finishRow();
  return rows;
}

async function workbookRows(url: string, maxBytes: number, isCurrent: () => boolean, signal?: AbortSignal) {
  if (typeof Worker === 'undefined') return null;
  const deadline = AbortSignal.timeout(6000);
  const job = signal ? AbortSignal.any([signal, deadline]) : deadline;
  const thumbnail = await readRemoteSpreadsheet(url, job, maxBytes);
  if (!isCurrent() || job.aborted) return null;
  const worker = new Worker(new URL('../../file-viewer/components/spreadsheet-viewer/spreadsheet.worker.ts', import.meta.url), { type: 'module' });
  return new Promise<string[][] | null>(resolve => {
    const stop = () => resolve(null);
    job.addEventListener('abort', stop, { once: true });
    worker.onerror = worker.onmessageerror = stop;
    worker.onmessage = event => resolve(event.data);
    worker.postMessage({ thumbnail, maxRows: MAX_ROWS, maxColumns: MAX_COLUMNS } satisfies ThumbnailRequest);
  }).finally(() => worker.terminate());
}

export async function loadFileLabelDocumentPreview(
  node: FileLabelResult,
  libraryId: number,
  isCurrent: () => boolean,
  signal?: AbortSignal,
): Promise<FileLabelDocumentPreview | null> {
  const format = previewFormat(node);
  if (!format || signal?.aborted || node.libraryId !== libraryId || !Number.isSafeInteger(node.id) || node.id <= 0) return null;
  if (node.fileSize === 0) return blankPage(format);
  const link = await getFileLink(node.id, libraryId);
  if (!isCurrent()) return null;
  const url = new URL(link);
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
  if (format === 'xlsx') {
    const maxBytes = node.fileSize === undefined ? UNKNOWN_SIZE_BYTES : MAX_XLSX_BYTES;
    const rows = await workbookRows(url.href, maxBytes, isCurrent, signal).catch(() => null);
    return isCurrent() && rows ? { kind: 'table', rows } : null;
  }
  const maxBytes = format === 'pdf'
    ? node.fileSize === undefined ? UNKNOWN_SIZE_BYTES : MAX_PDF_BYTES
    : format === 'html' ? MAX_HTML_BYTES : MAX_TEXT_BYTES;
  const response = await window.electronAPI.fetchBinary(url.href, {
    method: 'GET',
    ...(format === 'pdf' ? {} : { headers: { Range: `bytes=0-${maxBytes - 1}` } }),
    maxBytes,
    timeoutMs: 6000,
  });
  if (!isCurrent() || (response.status !== 200 && response.status !== 206)) return null;
  if (node.fileSize === undefined && response.status === 200 && !response.truncated
    && response.receivedBytes === 0 && response.base64 === '') return blankPage(format);
  if (!response.base64 || response.base64.length > Math.ceil(maxBytes / 3) * 4) return null;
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

  if (!partial && !text.trim()) return blankPage(format);
  if (format === 'html') {
    const { renderHtmlThumbnail } = await import('./render-html-thumbnail');
    if (!isCurrent() || signal?.aborted) return null;
    const imageUrl = renderHtmlThumbnail(text);
    return imageUrl ? { kind: 'html', url: imageUrl } : null;
  }
  if (format !== 'text') {
    const rows = tableRows(text, format === 'csv' ? ',' : '\t', partial);
    return rows.length > 0 ? { kind: 'table', rows } : null;
  }
  const lines = text.trimStart().split('\n', MAX_LINES).map(line => clip(line, 96));
  return lines.some(line => line.trim()) ? { kind: 'text', lines } : null;
}

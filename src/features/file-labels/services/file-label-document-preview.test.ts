import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import ExcelJS from 'exceljs';
import { readWorkbookThumbnail } from '@/features/file-viewer/components/spreadsheet-viewer/workbook';
import type { ThumbnailRequest } from '@/features/file-viewer/components/spreadsheet-viewer/spreadsheet.worker';
import { XLSX_MIME_TYPE } from '@/utils/preview-file-type';
import { isFileLabelDocumentPreviewSupported, loadFileLabelDocumentPreview } from './file-label-document-preview';
import type { FileLabelResult } from './file-label-results.api';

const mocks = vi.hoisted(() => ({ getFileLink: vi.fn(), fetchBinary: vi.fn(), renderPdf: vi.fn() }));
vi.mock('@/features/file-explorer/services/file.api', () => ({ getFileLink: mocks.getFileLink }));
vi.mock('./render-file-label-pdf-thumbnail', () => ({ renderFileLabelPdfThumbnail: mocks.renderPdf }));

const documentNode: FileLabelResult = { id: 16, parentId: 12, libraryId: 42, name: 'notes', ext: 'txt', type: 'file' };
const isCurrent = () => true;

function respond(text: string, partial = false) {
  const bytes = Buffer.from(text, 'utf8');
  mocks.fetchBinary.mockResolvedValueOnce({
    status: partial ? 206 : 200,
    headers: partial ? { 'content-range': `bytes 0-${bytes.length - 1}/${bytes.length + 5}` } : {},
    truncated: false,
    base64: bytes.toString('base64'),
  });
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal('window', { electronAPI: { fetchBinary: mocks.fetchBinary } });
  mocks.getFileLink.mockResolvedValue('https://files.example.test/notes');
});
afterEach(() => vi.unstubAllGlobals());

it('projects a bounded signed prefix as actual inert text including markup characters', async () => {
  respond('第一行\r\n<script>文字</script>\n末尾', true);
  expect(await loadFileLabelDocumentPreview(documentNode, 42, isCurrent)).toEqual({
    kind: 'text', lines: ['第一行', '<script>文字</script>', '末尾'],
  });
  expect(mocks.getFileLink).toHaveBeenCalledWith(16, 42);
  expect(mocks.fetchBinary).toHaveBeenCalledWith('https://files.example.test/notes', {
    method: 'GET', headers: { Range: 'bytes=0-4095' }, maxBytes: 4096, timeoutMs: 6000,
  });
});

it('projects quoted CSV columns and only complete records from a partial response', async () => {
  respond('项目,数量,备注,四,五,六,七,隐藏\r\n"甲,乙",2,"引号""测试"\r\n"未结束', true);
  expect(await loadFileLabelDocumentPreview({ ...documentNode, ext: 'csv' }, 42, isCurrent)).toEqual({
    kind: 'table', rows: [['项目', '数量', '备注', '四', '五', '六', '七'], ['甲,乙', '2', '引号"测试']],
  });
});

it('skips binary and specialty formats and abandons a signed request when its card leaves scope', async () => {
  for (const ext of ['xls', 'zip']) {
    expect(isFileLabelDocumentPreviewSupported({ ...documentNode, ext })).toBe(false);
  }
  expect(await loadFileLabelDocumentPreview(documentNode, 42, () => false)).toBeNull();
  expect(mocks.fetchBinary).not.toHaveBeenCalled();
  respond('binary\u0000text');
  expect(await loadFileLabelDocumentPreview(documentNode, 42, isCurrent)).toBeNull();
});

it('uses blank pages for empty text documents and tables without requesting a file link', async () => {
  for (const ext of ['c', 'html', 'tsx', 'ts', 'go', 'css', 'js', 'md', 'txt']) {
    const node = { ...documentNode, ext, fileSize: 0 };
    expect(isFileLabelDocumentPreviewSupported(node), ext).toBe(true);
    expect(await loadFileLabelDocumentPreview(node, 42, isCurrent), ext).toEqual({ kind: 'text', lines: [] });
  }
  for (const ext of ['csv', 'tsv']) {
    expect(await loadFileLabelDocumentPreview({ ...documentNode, ext, fileSize: 0 }, 42, isCurrent))
      .toEqual({ kind: 'table', rows: [] });
  }
  for (const ext of ['pdf', 'xlsx', 'zip', 'env', 'mp4']) {
    expect(await loadFileLabelDocumentPreview({ ...documentNode, ext, fileSize: 0 }, 42, isCurrent), ext).toBeNull();
  }
  expect(mocks.getFileLink).not.toHaveBeenCalled();
  expect(mocks.fetchBinary).not.toHaveBeenCalled();
});

it('distinguishes a complete blank document from a blank prefix or failed read', async () => {
  respond(' \r\n\t');
  expect(await loadFileLabelDocumentPreview(documentNode, 42, isCurrent)).toEqual({ kind: 'text', lines: [] });
  respond('  ', true);
  expect(await loadFileLabelDocumentPreview(documentNode, 42, isCurrent)).toBeNull();
  const empty = { status: 200, receivedBytes: 0, base64: '', truncated: false };
  mocks.fetchBinary.mockResolvedValueOnce(empty).mockResolvedValueOnce(empty).mockResolvedValueOnce({ ...empty, status: 404 });
  expect(await loadFileLabelDocumentPreview(documentNode, 42, isCurrent)).toEqual({ kind: 'text', lines: [] });
  expect(await loadFileLabelDocumentPreview({ ...documentNode, fileSize: 128 }, 42, isCurrent)).toBeNull();
  expect(await loadFileLabelDocumentPreview(documentNode, 42, isCurrent)).toBeNull();
});

it('limits the thumbnail to 22 text lines of 96 characters or 16 table rows', async () => {
  const line = 'a'.repeat(98);
  respond(Array(24).fill(line).join('\n'));
  expect(await loadFileLabelDocumentPreview({ ...documentNode, ext: 'md' }, 42, isCurrent)).toEqual({
    kind: 'text', lines: Array(22).fill('a'.repeat(96)),
  });
  respond('A\tB\n'.repeat(20));
  expect(await loadFileLabelDocumentPreview({ ...documentNode, ext: 'tsv' }, 42, isCurrent)).toEqual({
    kind: 'table', rows: Array(16).fill(['A', 'B']),
  });
});

it('samples formatted visible cells from the first visible worksheet in an isolated worker', async () => {
  const book = new ExcelJS.Workbook();
  book.addWorksheet('Hidden').state = 'hidden';
  const sheet = book.addWorksheet('Visible');
  sheet.addRow(['hidden']);
  sheet.getRow(1).hidden = true;
  sheet.addRow(['secret', 'value', '🙂'.repeat(40), '3', '4', '5', '6', '7', 'extra']);
  sheet.getColumn(1).hidden = true;
  sheet.getCell('B3').value = { formula: '1/4', result: 0.25 };
  sheet.getCell('B3').numFmt = '0.0%';
  sheet.getCell('B18').value = 'extra';
  book.addWorksheet('Another').getCell('A1').value = 'Another';
  const bytes = Buffer.from(await book.xlsx.writeBuffer());
  const terminate = vi.fn();
  vi.stubGlobal('Worker', class {
    onmessage!: (event: { data: string[][] | null }) => void;
    terminate = terminate;
    async postMessage({ thumbnail, maxRows, maxColumns }: ThumbnailRequest) {
      const data = await readWorkbookThumbnail(Buffer.from(thumbnail, 'base64'), maxRows, maxColumns);
      this.onmessage({ data });
    }
  });
  mocks.fetchBinary.mockResolvedValue({ status: 200, base64: bytes.toString('base64'), receivedBytes: bytes.length, truncated: false });
  const node = { ...documentNode, name: 'book.XLSX', ext: undefined, fileSize: bytes.length };
  expect(isFileLabelDocumentPreviewSupported({ ...documentNode, ext: undefined, mimeType: XLSX_MIME_TYPE })).toBe(true);
  expect(isFileLabelDocumentPreviewSupported(node, false)).toBe(false);
  const preview = await loadFileLabelDocumentPreview(node, 42, isCurrent);
  expect(mocks.fetchBinary.mock.calls[0][1].maxBytes).toBe(2 * 1024 * 1024);
  expect(terminate).toHaveBeenCalledOnce();
  if (preview?.kind !== 'table') throw new Error('Expected a spreadsheet preview');
  expect(preview.rows).toHaveLength(16);
  expect(preview.rows[0]).toEqual(['value', '🙂'.repeat(32), '3', '4', '5', '6', '7']);
  expect(preview.rows[1][0]).toBe('25.0%');
});

it('rejects oversized, truncated and cancelled XLSX previews', async () => {
  const node = { ...documentNode, ext: 'xlsx' };
  const terminate = vi.fn();
  const controller = new AbortController();
  vi.stubGlobal('Worker', class {
    terminate = terminate;
    postMessage() { controller.abort(); }
  });
  expect(await loadFileLabelDocumentPreview({ ...node, fileSize: 2 * 1024 * 1024 + 1 }, 42, isCurrent)).toBeNull();
  expect(mocks.getFileLink).not.toHaveBeenCalled();
  const body = { status: 200, base64: 'UEsDBA==', receivedBytes: 4, truncated: false };
  mocks.fetchBinary.mockResolvedValueOnce({ ...body, truncated: true }).mockResolvedValueOnce(body);
  expect(await loadFileLabelDocumentPreview(node, 42, isCurrent)).toBeNull();
  expect(mocks.fetchBinary.mock.calls[0][1].maxBytes).toBe(1024 * 1024);
  expect(terminate).not.toHaveBeenCalled();
  expect(await loadFileLabelDocumentPreview(node, 42, isCurrent, controller.signal)).toBeNull();
  expect(terminate).toHaveBeenCalledOnce();
});

it('renders a complete small PDF and keeps oversized or truncated PDFs on the icon fallback', async () => {
  const pdf = { ...documentNode, ext: 'pdf', fileSize: 8192 };
  const oversized = { ...pdf, fileSize: 4 * 1024 * 1024 + 1 };
  expect(isFileLabelDocumentPreviewSupported(pdf)).toBe(true);
  expect(isFileLabelDocumentPreviewSupported(oversized)).toBe(false);
  expect(await loadFileLabelDocumentPreview(oversized, 42, isCurrent)).toBeNull();
  expect(mocks.getFileLink).not.toHaveBeenCalled();

  const body = '%PDF-1.7\nfixture';
  respond(body);
  mocks.renderPdf.mockResolvedValue('data:image/png;base64,preview');
  expect(await loadFileLabelDocumentPreview(pdf, 42, isCurrent)).toEqual({ kind: 'pdf', url: 'data:image/png;base64,preview' });
  expect(mocks.fetchBinary).toHaveBeenLastCalledWith('https://files.example.test/notes', {
    method: 'GET', maxBytes: 4 * 1024 * 1024, timeoutMs: 6000,
  });
  expect(mocks.renderPdf).toHaveBeenCalledWith(new TextEncoder().encode(body), undefined);

  mocks.fetchBinary.mockResolvedValueOnce({ status: 200, headers: {}, truncated: true, base64: Buffer.from(body).toString('base64') });
  expect(await loadFileLabelDocumentPreview({ ...pdf, fileSize: undefined }, 42, isCurrent)).toBeNull();
  expect(mocks.fetchBinary).toHaveBeenLastCalledWith('https://files.example.test/notes', {
    method: 'GET', maxBytes: 1024 * 1024, timeoutMs: 6000,
  });
  expect(mocks.renderPdf).toHaveBeenCalledOnce();
});

it('uses the bounded text preview for source files, scripts, configs, subtitles and extensionless project files', async () => {
  for (const ext of ['c', '.C++', 'cc', 'cpp', 'cxx', 'h', 'H++', 'hh', 'hpp', 'hxx', 'ipp', 'cppm', 'ixx', 'go', 'rs', 'rust',
    'js', 'tsx', 'py', 'java', 'cs', 'xml', 'css', 'sh', 'ps1', 'toml', 'properties', 'srt', 'ass', 'sql']) {
    expect(isFileLabelDocumentPreviewSupported({ ...documentNode, ext }), ext).toBe(true);
  }
  for (const name of ['main.C++', 'core.rs', 'Dockerfile', 'Makefile', 'CONTAINERFILE', 'go.mod', 'Cargo.lock']) {
    expect(isFileLabelDocumentPreviewSupported({ ...documentNode, name, ext: undefined }), name).toBe(true);
  }
  expect(isFileLabelDocumentPreviewSupported({ ...documentNode, name: 'go', ext: 'mod' })).toBe(true);
  respond('#include <iostream>\nint main() {\n  return 0;\n}', true);
  expect(await loadFileLabelDocumentPreview({ ...documentNode, ext: 'c++' }, 42, isCurrent)).toEqual({
    kind: 'text', lines: ['#include <iostream>', 'int main() {', '  return 0;', '}'],
  });
  expect(mocks.fetchBinary).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({
    headers: { Range: 'bytes=0-4095' }, maxBytes: 4096,
  }));
});

it('distinguishes TypeScript from transport streams and skips sensitive or binary sources before fetching', async () => {
  const ts = { ...documentNode, ext: 'ts' };
  expect(isFileLabelDocumentPreviewSupported(ts)).toBe(true);
  expect(isFileLabelDocumentPreviewSupported({ ...ts, parentBuiltInType: 'VIDEO', mimeType: 'application/typescript' })).toBe(true);
  for (const node of [
    { ...ts, mimeType: 'video/mp2t' },
    { ...ts, ext: 'mts', mimeType: 'video/mp2t' },
    { ...ts, parentBuiltInType: 'VIDEO' },
    { ...ts, ext: undefined, name: 'segment.TS', parentBuiltInType: 'VIDEO' },
    { ...documentNode, ext: 'sqlite' },
    { ...documentNode, ext: undefined, name: 'go' },
    { ...documentNode, name: 'backup.go', ext: 'zip' },
    { ...documentNode, name: '.env', ext: 'local' },
    { ...documentNode, name: '.env.production.json', ext: undefined },
    { ...documentNode, name: '.env', ext: 'html', mimeType: 'text/html' },
    { ...documentNode, name: 'project', ext: 'env' },
    { ...documentNode, name: 'id_ed25519', ext: undefined, mimeType: 'text/plain' },
    { ...documentNode, name: 'private', ext: 'pem', mimeType: 'text/plain' },
  ]) {
    expect(await loadFileLabelDocumentPreview(node, 42, isCurrent), node.name).toBeNull();
  }
  expect(mocks.getFileLink).not.toHaveBeenCalled();
  expect(mocks.fetchBinary).not.toHaveBeenCalled();
});

it('uses a bounded static image for HTML including uppercase, XHTML, and MIME-only pages', async () => {
  for (const node of [
    { ext: 'html' }, { ext: undefined, name: 'Index.HTM' }, { ext: 'xhtml' },
    { ext: undefined, mimeType: 'text/html; charset=utf-8' },
  ]) {
    respond('<!doctype html><h1>试读</h1><p>正文', true);
    const preview = await loadFileLabelDocumentPreview({ ...documentNode, ...node }, 42, isCurrent);
    if (preview?.kind !== 'html') throw new Error('Expected HTML thumbnail');
    expect(preview.url).toMatch(/^data:image\/svg\+xml/);
    expect(decodeURIComponent(preview.url)).toContain('<h1>试读</h1><p>正文</p>');
  }
  expect(mocks.fetchBinary).toHaveBeenLastCalledWith(expect.any(String), expect.objectContaining({
    headers: { Range: 'bytes=0-32767' }, maxBytes: 32768,
  }));
  respond('a'.repeat(32769));
  expect(await loadFileLabelDocumentPreview({ ...documentNode, ext: 'html' }, 42, isCurrent)).toBeNull();
  respond('<h1>Plain text</h1>');
  expect(await loadFileLabelDocumentPreview({ ...documentNode, mimeType: 'text/html' }, 42, isCurrent))
    .toEqual({ kind: 'text', lines: ['<h1>Plain text</h1>'] });
});

import { afterEach, beforeEach, expect, it, vi } from 'vitest';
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
  respond('项目,数量,备注,隐藏\r\n"甲,乙",2,"引号""测试"\r\n"未结束', true);
  expect(await loadFileLabelDocumentPreview({ ...documentNode, ext: 'csv' }, 42, isCurrent)).toEqual({
    kind: 'table', rows: [['项目', '数量', '备注'], ['甲,乙', '2', '引号"测试']],
  });
});

it('skips binary and specialty formats and abandons a signed request when its card leaves scope', async () => {
  for (const ext of ['xlsx', 'zip']) {
    expect(isFileLabelDocumentPreviewSupported({ ...documentNode, ext })).toBe(false);
  }
  expect(await loadFileLabelDocumentPreview(documentNode, 42, () => false)).toBeNull();
  expect(mocks.fetchBinary).not.toHaveBeenCalled();
  respond('binary\u0000text');
  expect(await loadFileLabelDocumentPreview(documentNode, 42, isCurrent)).toBeNull();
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

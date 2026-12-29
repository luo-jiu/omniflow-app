import type { ReactNode } from 'react';
import ExcelJS from 'exceljs';
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { CompactModal } from '@/components/ui/compact-modal';
import { API_CONFIG } from '@/config/api';
import type { ThumbnailRequest } from '@/features/file-viewer/components/spreadsheet-viewer/spreadsheet.worker';
import { I18nProvider } from '@/shared/i18n/react';
import type { RecycleBinItem } from '../services/file.api';
import { readRecycleBinPreview } from '../services/recycle-bin-preview';
import { RecycleBinPreview } from './RecycleBinPreview';

const mocks = vi.hoisted(() => ({
  ipcRequest: vi.fn(), fetchBinary: vi.fn(), fetchBinaryAbort: vi.fn(), renderPdfFirstPage: vi.fn(),
}));
vi.mock('@/service/request/ipcRequest', () => ({ ipcRequest: mocks.ipcRequest }));
vi.mock('@/features/file-viewer/services/render-pdf-first-page', () => ({ renderPdfFirstPage: mocks.renderPdfFirstPage }));
vi.mock('@/features/user/preferences/app-language', () => ({ getCurrentAppLanguage: () => 'zh-CN' }));
vi.mock('@douyinfe/semi-ui', () => ({ Toast: {} }));
vi.mock('@/components/ui/compact-modal', () => ({
  CompactModal: ({ title, children }: { title: ReactNode; children: ReactNode }) => <section>{title}{children}</section>,
}));

const item: RecycleBinItem = { id: 31, libraryId: 7, parentId: 2, type: 'file', name: 'notes', ext: 'txt', deletedAt: '2026-11-16' };
const link = API_CONFIG.BASE_URL + '/v1/directory/content?token=fixture';
const close = vi.fn();
const modal = (file: RecycleBinItem, locale: 'zh-CN' | 'en-US' = 'zh-CN', libraryId = file.libraryId) =>
  <I18nProvider locale={locale}><RecycleBinPreview item={file} libraryId={libraryId} onClose={close} /></I18nProvider>;
const request = (file: Partial<RecycleBinItem>) =>
  readRecycleBinPreview({ ...item, ...file }, item.libraryId, new AbortController().signal);
function visibleText(node: ReactTestInstance): string[] {
  return node.children.flatMap(child => typeof child === 'string' ? [child] : visibleText(child));
}

function body(value: string | Buffer) {
  const bytes = typeof value === 'string' ? Buffer.from(value) : value;
  return { status: 200, receivedBytes: bytes.length, base64: bytes.toString('base64'), truncated: false };
}

let ui: ReactTestRenderer;
beforeEach(() => {
  mocks.ipcRequest.mockResolvedValue({ data: link });
  mocks.fetchBinaryAbort.mockResolvedValue(true);
  vi.stubGlobal('window', { electronAPI: mocks });
});
afterEach(() => {
  if (ui) act(() => ui.unmount());
  vi.restoreAllMocks();
  vi.resetAllMocks();
  vi.unstubAllGlobals();
});

it('uses only the protected Trash endpoint and renders a read-only code prefix without interpreting markup', async () => {
  const source = '<img src="https://remote.invalid/"><script>alert(1)</script>中文';
  const bytes = Buffer.concat([Buffer.from(source), Buffer.from('字').subarray(0, 2)]);
  mocks.fetchBinary.mockResolvedValue({
    ...body(bytes), status: 206, headers: { 'content-range': `bytes 0-${bytes.length - 1}/1024` },
  });
  const file = { ...item, fileSize: 1024, ext: 'html' };
  await act(async () => { ui = create(modal(file)); });
  expect(mocks.ipcRequest).toHaveBeenCalledWith('/v1/nodes/31/library/7/recycle-link',
    { method: 'GET', sensitiveResponse: true, privateDiagnosticLabel: 'recycle-link' });
  expect(mocks.fetchBinary).toHaveBeenCalledWith(link, expect.objectContaining({
    headers: { Range: 'bytes=0-262143' }, maxBytes: 256 * 1024, requestId: expect.any(String),
  }));
  const dialog = ui.root.findByType(CompactModal);
  expect(dialog.props).toMatchObject({ centered: true, visible: true, footer: null, closeOnEsc: true });
  expect(ui.root.findAllByType('img')).toHaveLength(0);
  expect(ui.root.findByType('pre').children).toEqual([source]);
  expect(ui.root.findByType('pre').props['aria-label']).toBe('notes.html');
  expect(visibleText(dialog)).toEqual(['notes.html', source]);
  expect(ui.root.findByType('pre').props['aria-description']).toContain('仅显示前');
  act(() => ui.update(modal(file, 'en-US')));
  expect(ui.root.findByType('pre').props['aria-description']).toContain('Showing only the first');
  expect(mocks.ipcRequest).toHaveBeenCalledOnce();
  act(() => dialog.props.onCancel());
  expect(close).toHaveBeenCalledOnce();
});

it('skips folders, mismatched libraries, empty, unknown and oversized files before requesting a link', async () => {
  expect((await request({ type: 'dir' })).kind).toBe('failed');
  expect((await request({ libraryId: 8 })).kind).toBe('failed');
  expect((await request({ fileSize: 0 })).kind).toBe('empty');
  expect((await request({ ext: 'zip' })).kind).toBe('unsupported');
  await act(async () => { ui = create(modal({ ...item, ext: 'pdf', fileSize: 20 * 1024 * 1024 })); });
  expect(ui.root.findByProps({ role: 'status' }).children.join('')).toContain('16 MB');
  expect(ui.root.findByProps({ title: 'notes.pdf' })).toBeDefined();
  expect(mocks.ipcRequest).not.toHaveBeenCalled();
});

it('rejects off-site and non-content URLs, binary text, bad byte ranges and clipped image data', async () => {
  for (const data of ['https://other.invalid/v1/directory/content?token=fixture', link + '&extra=1', 'data:text/plain,hello']) {
    mocks.ipcRequest.mockResolvedValueOnce({ data });
    expect((await request({ ext: 'mp4' })).kind).toBe('failed');
  }
  expect(mocks.fetchBinary).not.toHaveBeenCalled();
  mocks.fetchBinary.mockResolvedValueOnce(body('a\x00b'));
  expect((await request({ ext: 'ts' })).kind).toBe('unsupported');
  mocks.fetchBinary.mockResolvedValueOnce({ ...body('a'), status: 206, headers: { 'content-range': 'bytes 2-2/3' } });
  expect((await request({ ext: 'txt' })).kind).toBe('failed');
  mocks.fetchBinary.mockResolvedValueOnce({ ...body('image'), truncated: true });
  expect((await request({ ext: 'png' })).kind).toBe('large');
});

it('shows only the filename and a short status when access expires, without exposing the request or storage key', async () => {
  mocks.ipcRequest.mockRejectedValueOnce(new Error(link));
  await act(async () => { ui = create(modal({ ...item, storageKey: 'hidden/object' }, 'en-US')); });
  expect(ui.root.findByProps({ title: 'notes.txt' })).toBeDefined();
  expect(ui.root.findByProps({ role: 'status' }).children.join('')).toBe('Can’t load this preview.');
  expect(visibleText(ui.root)).toEqual(['notes.txt', 'Can’t load this preview.']);
  expect(JSON.stringify(ui.toJSON())).not.toMatch(/token=|hidden\/object/);
  expect(mocks.fetchBinary).not.toHaveBeenCalled();
});

it('keeps playlist references inert and shows a PDF as only the first rendered page', async () => {
  const playlist = '#EXTM3U\nhttps://other.invalid/example.ts';
  mocks.fetchBinary.mockResolvedValueOnce(body(playlist)).mockResolvedValueOnce(body('%PDF-1.7'));
  expect(await request({ mimeType: 'application/vnd.apple.mpegurl' })).toMatchObject({ kind: 'text', text: playlist });
  mocks.renderPdfFirstPage.mockResolvedValueOnce('data:image/png;base64,AA==');
  const image = { src: '', removeAttribute: vi.fn() };
  await act(async () => {
    ui = create(modal({ ...item, ext: 'pdf' }), { createNodeMock: () => image });
  });
  expect(mocks.renderPdfFirstPage).toHaveBeenCalledWith(expect.any(Uint8Array), expect.any(AbortSignal), 'preview');
  expect(image.src).toBe('data:image/png;base64,AA==');
  expect(visibleText(ui.root)).toEqual(['notes.pdf']);
  expect(ui.root.findByType('img').props['aria-description']).toContain('PDF');
});

it('uses the sheet worker to show only bounded visible cells and literal CSV fields', async () => {
  const book = new ExcelJS.Workbook();
  book.addWorksheet('Hidden').state = 'veryHidden';
  const sheet = book.addWorksheet('Visible');
  sheet.getRow(1).hidden = true;
  sheet.getColumn(1).hidden = true;
  sheet.getCell('B1').value = 'hidden row';
  sheet.getCell('A2').value = 'hidden column';
  sheet.getCell('B2').value = { formula: '1/4', result: 0.25 };
  sheet.getCell('B2').numFmt = '0.0%';
  sheet.getCell('B3').value = { formula: 'A1+1' };
  sheet.getCell('C3').value = '中'.repeat(500);
  sheet.getCell('J32').value = 'out of range';
  book.addWorksheet('Next').getCell('A1').value = 'another sheet';
  const source = body(Buffer.from(await book.xlsx.writeBuffer()));
  const csv = body('编号,说明,备注\r\n001,"中文, ""引号""\n第二行",=A2+1\n002,普通值,<img src=/remote>');
  mocks.fetchBinary.mockResolvedValueOnce(source).mockResolvedValueOnce(csv);

  // Run the actual worker handler with a local message port.
  const scope = { onmessage: vi.fn(), postMessage: vi.fn() };
  vi.stubGlobal('self', scope);
  await import('@/features/file-viewer/components/spreadsheet-viewer/spreadsheet.worker');
  const terminate = vi.fn();
  let pending!: Promise<void>;
  vi.stubGlobal('Worker', class {
    terminate = terminate;
    onmessage!: (event: { data: string[][] | null }) => void;
    postMessage(data: ThumbnailRequest) {
      scope.postMessage.mockImplementation(rows => this.onmessage({ data: rows }));
      pending = scope.onmessage({ data });
    }
  });
  await act(async () => { ui = create(modal({ ...item, ext: 'xlsx' })); });
  await act(async () => { await pending; });
  const table = ui.root.findByType('table');
  expect(table.findAllByType('tr')).toHaveLength(30);
  expect(table.findAllByType('td')).toHaveLength(30 * 8);
  expect(table.findByProps({ title: '25.0%' })).toBeDefined();
  expect(table.findByProps({ title: '=A1+1' })).toBeDefined();
  expect(table.findByProps({ title: '中'.repeat(256) })).toBeDefined();
  expect(JSON.stringify(ui.toJSON())).not.toMatch(/hidden row|hidden column|out of range|another sheet/);
  expect(visibleText(ui.root)).toEqual(['notes.xlsx', ...visibleText(table)]);
  expect(table.props['aria-description']).toContain('第一张可见工作表');
  await act(async () => { ui.update(modal({ ...item, id: 32, ext: 'CSV', mimeType: 'text/plain' }, 'en-US')); });
  await act(async () => { await pending; });
  const fields = ui.root.findByType('table').findAllByType('span').map(cell => cell.props.title);
  expect(fields).toEqual(['编号', '说明', '备注', '001', '中文, "引号"\n第二行', '=A2+1', '002', '普通值', '<img src=/remote>']);
  expect(ui.root.findAllByType('img')).toHaveLength(0);
  expect(ui.root.findByType('table').props['aria-description']).toContain('30 rows and 8 columns');
  expect(terminate).toHaveBeenCalledTimes(2);
});

it('rejects oversized and clipped sheets and terminates the active parse on close', async () => {
  const terminate = vi.fn();
  const postMessage = vi.fn();
  vi.stubGlobal('Worker', class { terminate = terminate; postMessage = postMessage; });
  const csv = body('1,2,3');
  mocks.fetchBinary.mockResolvedValueOnce({ ...csv, truncated: true }).mockResolvedValueOnce(csv);
  expect((await request({ ext: 'xlsx', fileSize: 16 * 1024 * 1024 + 1 })).kind).toBe('large');
  expect(mocks.ipcRequest).not.toHaveBeenCalled();
  expect((await request({ ext: 'csv' })).kind).toBe('large');
  expect(postMessage).not.toHaveBeenCalled();
  await act(async () => { ui = create(modal({ ...item, mimeType: 'text/csv' })); });
  expect(postMessage).toHaveBeenCalledWith({ thumbnail: csv.base64, format: 'csv', maxRows: 30, maxColumns: 8 });
  expect(terminate).not.toHaveBeenCalled();
  await act(async () => { ui.unmount(); });
  expect(terminate).toHaveBeenCalledOnce();
});

it('ignores a late link after switching files and cancels an in-flight body on unmount', async () => {
  let finish!: (link: { data: string }) => void;
  mocks.ipcRequest.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
  mocks.fetchBinary.mockReturnValue(new Promise(() => {}));
  await act(async () => { ui = create(modal(item)); });
  await act(async () => { ui.update(modal({ ...item, id: 32, name: 'new' })); });
  await act(async () => { finish({ data: link }); });
  expect(mocks.fetchBinary).toHaveBeenCalledOnce();
  expect(ui.root.findByProps({ title: 'new.txt' })).toBeDefined();
  await act(async () => { ui.update(modal(item, 'zh-CN', 8)); });
  expect(ui.toJSON()).toBeNull();
  expect(mocks.fetchBinaryAbort).toHaveBeenCalledWith(mocks.fetchBinary.mock.calls[0][1].requestId);
});

it('shows an image via a temporary blob and revokes it on decoder error without exposing the link', async () => {
  mocks.fetchBinary.mockResolvedValueOnce(body('image'));
  const createUrl = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:preview');
  const revokeUrl = vi.spyOn(URL, 'revokeObjectURL');
  const image = { src: '', removeAttribute: vi.fn() };
  await act(async () => {
    ui = create(modal({ ...item, ext: 'png' }), { createNodeMock: () => image });
  });
  expect(image.src).toBe('blob:preview');
  expect(createUrl).toHaveBeenCalledWith(expect.any(Blob));
  act(() => ui.root.findByType('img').props.onError());
  expect(revokeUrl).toHaveBeenCalledWith('blob:preview');
  expect(ui.root.findByProps({ role: 'status' }).children.join('')).toContain('无法加载预览');
  expect(JSON.stringify(ui.toJSON())).not.toContain(link);
});

it.each([['mp4', 'video'], ['mp3', 'audio']] as const)('streams %s without autoplay and releases it on close', async (ext, tag) => {
  const player = { src: '', pause: vi.fn(), removeAttribute: vi.fn(), load: vi.fn() };
  await act(async () => {
    ui = create(modal({ ...item, ext, fileSize: 2 ** 32 }), { createNodeMock: () => player });
  });
  expect(mocks.fetchBinary).not.toHaveBeenCalled();
  expect(player.src).toBe(link);
  const media = ui.root.findByType(tag);
  expect(media.props.autoPlay).toBeFalsy();
  expect(media.props.controlsList).toContain('nodownload');
  act(() => ui.unmount());
  expect(player.pause).toHaveBeenCalledOnce();
  expect(player.removeAttribute).toHaveBeenCalledWith('src');
  expect(player.load).toHaveBeenCalledOnce();
});

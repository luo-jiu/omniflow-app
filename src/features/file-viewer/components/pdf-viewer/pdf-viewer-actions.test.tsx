import type { ComponentProps } from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { afterEach, describe, expect, it, vi } from 'vitest';
import PdfViewer from './index';

const toastError = vi.hoisted(() => vi.fn());
const load = vi.hoisted(() => vi.fn<(options: unknown) => unknown>(() => ({ promise: new Promise(() => {}), destroy: vi.fn() })));

vi.mock('@douyinfe/semi-ui', () => ({
  Button: ({ disabled, onClick, 'aria-label': label }: ComponentProps<'button'>) => (
    <button disabled={disabled} onClick={onClick} aria-label={label} />
  ),
  Toast: { error: toastError },
}));
vi.mock('pdfjs-dist', () => ({
  GlobalWorkerOptions: {},
  getDocument: load,
  PDFDataRangeTransport: class {
    constructor(readonly length: number) {}
    onDataRange = vi.fn();
  },
}));

const source = 'https://storage.example.test/document.pdf?signature=example';
let renderer: TestRenderer.ReactTestRenderer;

function mount(pdfFileAction: (action: 'open' | 'save', url: string, fileName?: string) => Promise<'ok' | 'cancel'>) {
  vi.stubGlobal('window', { electronAPI: { pdfFileAction } });
  act(() => {
    renderer = TestRenderer.create(<PdfViewer
      accountScope={null}
      libraryId={null}
      nodeId={null}
      contentRevision={null}
      tabId="pdf-tab"
      url={source}
      fileName="示例.pdf"
    />);
  });
}

function getButton(label: string) {
  return renderer.root.findAllByType('button').find(button => button.props['aria-label'] === label)!;
}

afterEach(() => {
  act(() => renderer?.unmount());
  vi.unstubAllGlobals();
  toastError.mockReset();
});

describe('PDF viewer desktop actions', () => {
  it('uses the desktop route and blocks duplicate actions until the operation settles', async () => {
    let finishOpen!: (result: 'ok') => void;
    const pdfFileAction = vi.fn()
      .mockReturnValueOnce(new Promise(resolve => { finishOpen = resolve; }))
      .mockResolvedValueOnce('cancel');
    mount(pdfFileAction);

    expect(renderer.root.findAllByType('a')).toHaveLength(0);
    act(() => {
      const open = getButton('新窗口打开').props.onClick;
      open();
      open();
    });
    expect(pdfFileAction.mock.calls).toEqual([['open', source, '示例.pdf']]);
    expect(getButton('下载').props.disabled).toBe(true);

    await act(async () => finishOpen('ok'));
    await act(async () => getButton('下载').props.onClick());
    expect(pdfFileAction.mock.calls[1]).toEqual(['save', source, '示例.pdf']);
    expect(getButton('下载').props.disabled).toBe(false);
    expect(toastError).not.toHaveBeenCalled();
  });

  it('reports an open failure and releases the document controls for retry', async () => {
    mount(vi.fn().mockRejectedValue(new Error('cannot open')));
    await act(async () => getButton('新窗口打开').props.onClick());
    expect(toastError).toHaveBeenCalledWith('无法在系统 PDF 阅读器中打开文件');
    expect(getButton('新窗口打开').props.disabled).toBe(false);
  });
});

it('requests only PDF.js ranges for a large local PDF and cancels pending reads on unmount', async () => {
  const url = 'omniflow-local-file://preview/reader.pdf';
  const size = 128 * 1024 * 1024;
  const fetchRange = vi.fn().mockResolvedValueOnce(new Response('%%EOF', {
    status: 206, headers: { 'Content-Length': '5' },
  })).mockReturnValueOnce(new Promise(() => {}));
  vi.stubGlobal('fetch', fetchRange);
  vi.stubGlobal('window', {});
  act(() => {
    renderer = TestRenderer.create(<PdfViewer accountScope={null} libraryId={null} nodeId={null}
      contentRevision={null} tabId="pdf-tab" url={url} localFileSize={size} />);
  });
  expect(renderer.root.findAllByType('a')).toHaveLength(0);
  expect(fetchRange).not.toHaveBeenCalled();
  const options = load.mock.lastCall![0] as { range: import('pdfjs-dist').PDFDataRangeTransport };
  expect(options).toMatchObject({ range: { length: size }, disableStream: true, disableAutoFetch: true });
  await act(async () => options.range.requestDataRange(size - 5, size));
  expect(fetchRange).toHaveBeenCalledWith(url, expect.objectContaining({ headers: { Range: `bytes=${size - 5}-${size - 1}` } }));
  expect(options.range.onDataRange).toHaveBeenCalledWith(size - 5, new TextEncoder().encode('%%EOF'));
  options.range.requestDataRange(0, 65536);
  const request = fetchRange.mock.lastCall![1];
  expect(request.signal.aborted).toBe(false);
  act(() => renderer.unmount());
  expect(request.signal.aborted).toBe(true);
});

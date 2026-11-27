import type { ComponentProps } from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { afterEach, describe, expect, it, vi } from 'vitest';
import PdfViewer from './index';

const toastError = vi.hoisted(() => vi.fn());

vi.mock('@douyinfe/semi-ui', () => ({
  Button: ({ disabled, onClick, 'aria-label': label }: ComponentProps<'button'>) => (
    <button disabled={disabled} onClick={onClick} aria-label={label} />
  ),
  Toast: { error: toastError },
}));
vi.mock('pdfjs-dist', () => ({
  GlobalWorkerOptions: {},
  getDocument: () => ({ promise: new Promise(() => {}), destroy: vi.fn() }),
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

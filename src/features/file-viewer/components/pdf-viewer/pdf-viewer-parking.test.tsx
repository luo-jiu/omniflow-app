import type { ComponentProps } from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ViewerSessionAdapter } from '@/features/file-viewer/session';
import type { PdfViewerSnapshot } from './pdf-viewer-session';
import PdfViewer from './index';

let adapter: ViewerSessionAdapter<PdfViewerSnapshot>;
const session = { capture: vi.fn(), notifyRetentionChanged: vi.fn() };

vi.mock('@/features/file-viewer/session', () => ({
  useViewerSession: (options: { adapter: typeof adapter }) => {
    adapter = options.adapter;
    return session;
  },
}));
vi.mock('@douyinfe/semi-ui', () => ({
  Button: ({ onClick, 'aria-label': label }: ComponentProps<'button'>) => (
    <button onClick={onClick} aria-label={label} />
  ),
  Toast: {},
}));
vi.mock('pdfjs-dist', () => ({
  GlobalWorkerOptions: {},
  getDocument: () => ({
    promise: Promise.resolve({ numPages: 60, destroy: vi.fn() }),
    destroy: vi.fn(),
  }),
}));

const snapshot = {
  currentPage: 48, zoom: 1, scrollTop: 47000, scrollRatio: 0.75,
  anchorPage: 48, anchorOffsetRatio: 0,
};
const pdf = (active: boolean) => (
  <PdfViewer accountScope={null} libraryId={null} nodeId={null} contentRevision={null}
    tabId="pdf-tab" url="https://example.test/long.pdf" active={active} />
);
let renderer: TestRenderer.ReactTestRenderer;

afterEach(() => {
  act(() => renderer?.unmount());
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe('PDF progress when a tab is hidden', () => {
  it.each([false, true])('waits for a visible stage before applying a late snapshot (zero size %s)', async zeroSize => {
    const writes = vi.fn();
    let top = 0;
    const stage = {
      clientWidth: 700,
      clientHeight: 600,
      scrollHeight: 60000,
      get scrollTop() { return top; },
      set scrollTop(value: number) { writes(value); top = value; },
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    };
    let resize!: () => void;
    vi.stubGlobal('window', { setTimeout, clearTimeout });
    vi.stubGlobal('ResizeObserver', class {
      constructor(callback: (entries: unknown[]) => void) {
        resize = () => callback([{ contentRect: { width: stage.clientWidth, height: stage.clientHeight } }]);
      }
      observe() {}
      disconnect() {}
    });

    await act(async () => {
      renderer = TestRenderer.create(pdf(true), {
        createNodeMock: ({ props }) => props.className === 'viewer-stage' ? stage : null,
      });
    });
    if (zeroSize) {
      stage.clientHeight = 0;
      stage.scrollHeight = 0;
      act(resize);
    } else {
      act(() => renderer.update(pdf(false)));
    }

    act(() => adapter.restore(snapshot));
    expect(writes).not.toHaveBeenCalled();
    expect(adapter.capture()).toEqual(snapshot);

    stage.clientHeight = 600;
    stage.scrollHeight = 60000;
    act(() => { renderer.update(pdf(true)); resize(); });
    expect(writes).toHaveBeenCalledWith(snapshot.scrollTop);
    expect(adapter.capture()?.currentPage).toBe(48);
  });

  it('protects a pending native save until the dialog returns', async () => {
    let finish!: () => void;
    const dialog = new Promise<void>(resolve => { finish = resolve; });
    vi.stubGlobal('window', { electronAPI: { pdfFileAction: () => dialog } });
    await act(async () => { renderer = TestRenderer.create(pdf(true)); });
    act(() => {
      renderer.root.findByProps({ 'aria-label': '下载' }).props.onClick();
      renderer.update(pdf(false));
    });
    expect(adapter.getPinReasons()).toEqual(['busy']);
    await act(async () => finish());
    expect(adapter.getPinReasons()).toEqual([]);
    expect(session.notifyRetentionChanged).toHaveBeenCalledOnce();
  });
});

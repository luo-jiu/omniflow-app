import React, { createRef } from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { afterEach, describe, expect, it, vi } from 'vitest';

import EmbeddedBrowserPanel, { type EmbeddedBrowserHandle } from './EmbeddedBrowserPanel';

vi.mock('@douyinfe/semi-ui', () => ({ Toast: {} }));

let renderer: TestRenderer.ReactTestRenderer | undefined;

function setupBrowserBridge() {
  type StateListener = Parameters<Window['electronEmbeddedBrowser']['onStateChange']>[0];
  let stateListener: StateListener | undefined;
  const bridge = {
    activateTab: vi.fn(async () => undefined),
    deactivate: vi.fn(async () => undefined),
    onLibraryFileDropResult: vi.fn(() => () => undefined),
    onStateChange: vi.fn((listener: StateListener) => {
      stateListener = listener;
      return () => { stateListener = undefined; };
    }),
    navigate: vi.fn(async () => undefined),
    openMappedFile: vi.fn(async () => undefined),
    openTab: vi.fn(async () => undefined),
    reload: vi.fn(async () => undefined),
    emitState: (payload: Parameters<StateListener>[0]) => stateListener?.(payload),
  };
  vi.stubGlobal('window', { electronEmbeddedBrowser: bridge });
  return bridge;
}

function panel(tabId: string, url: string, pickerOpen = false) {
  return <EmbeddedBrowserPanel
    activeTabId={tabId}
    currentUrl={url}
    suspendForDownloadPicker={pickerOpen}
    onSubmitDraft={() => undefined}
  />;
}

afterEach(() => {
  act(() => renderer?.unmount());
  renderer = undefined;
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it.each([
  { entry: 'ordinary page', file: null },
  { entry: 'mapped file', file: { sourceUrl: 'https://files.test/chapter.pdf', fileName: 'chapter.pdf' } },
])('restores the native view for a returning $entry when mount effects replay', async ({ file }) => {
  const bridge = setupBrowserBridge();
  const tabId = 'returning-tab';
  const url = 'https://example.test/page';
  const onFileHandled = vi.fn();
  const tree = () => (
    <EmbeddedBrowserPanel activeTabId={tabId} currentUrl={url} pendingFileOpen={file}
      onPendingFileOpenHandled={onFileHandled} onSubmitDraft={() => undefined} />
  );

  // React 18's test renderer omits StrictMode's mount replay. Invalidate every
  // passive effect together so React cleans them all up before setting them up again.
  let generation = 0;
  const originalEffect = React.useEffect;
  vi.spyOn(React, 'useEffect').mockImplementation((setup, deps) => {
    originalEffect(setup, deps && [...deps, generation]);
  });
  act(() => { renderer = TestRenderer.create(tree()); });
  generation++;
  await act(async () => { renderer!.update(tree()); });

  expect(bridge.deactivate).toHaveBeenCalledOnce();
  expect(bridge.activateTab.mock.calls).toEqual([[tabId]]);
  expect(bridge.activateTab.mock.invocationCallOrder[0]).toBeGreaterThan(
    bridge.deactivate.mock.invocationCallOrder[0],
  );
  if (file) {
    expect(bridge.openMappedFile.mock.calls).toEqual([[tabId, url, file.sourceUrl, file.fileName]]);
    expect(bridge.openTab).not.toHaveBeenCalled();
    expect(onFileHandled.mock.calls).toEqual([[tabId]]);
  } else {
    expect(bridge.openTab.mock.calls).toEqual([[tabId, url]]);
    expect(bridge.openMappedFile).not.toHaveBeenCalled();
  }
});

it('keeps the page surface clear during open, navigation and reload, and shows actual errors', async () => {
  const bridge = setupBrowserBridge();
  const ref = createRef<EmbeddedBrowserHandle>();
  const tabId = 'browser-tab';
  const url = 'https://example.test/';
  await act(async () => {
    renderer = TestRenderer.create(
      <EmbeddedBrowserPanel ref={ref} activeTabId={tabId} currentUrl={url} onSubmitDraft={() => undefined} />,
    );
  });
  const notices = () => renderer!.root.findAllByProps({ className: 'embedded-browser-status' });
  expect(notices()).toHaveLength(0);

  await act(async () => {
    ref.current?.navigate(tabId, url);
    bridge.emitState({ tabId, state: 'loading', message: '正在打开网页...' });
  });
  expect(bridge.navigate).toHaveBeenCalledWith(tabId, url);
  expect(notices()).toHaveLength(0);

  await act(async () => bridge.emitState({ tabId, state: 'error', message: '网页暂时无法访问' }));
  expect(notices()).toHaveLength(1);
  expect(JSON.stringify(renderer!.toJSON())).toContain('网页暂时无法访问');

  await act(async () => ref.current?.reload());
  expect(bridge.reload).toHaveBeenCalledWith(tabId);
  expect(notices()).toHaveLength(0);
});

describe('embedded browser download modal suspension', () => {
  it('reattaches the same native tab without replaying the download navigation', async () => {
    const bridge = setupBrowserBridge();
    const downloadUrl = 'https://example.test/download.pdf';
    await act(async () => {
      renderer = TestRenderer.create(panel('browser-tab', downloadUrl));
    });
    expect(bridge.openTab.mock.calls).toEqual([['browser-tab', downloadUrl]]);

    await act(async () => renderer?.update(panel('browser-tab', downloadUrl, true)));
    expect(bridge.deactivate).toHaveBeenCalledOnce();
    await act(async () => renderer?.update(panel('browser-tab', downloadUrl)));

    expect(bridge.activateTab.mock.calls).toEqual([['browser-tab']]);
    expect(bridge.openTab).toHaveBeenCalledOnce();
  });

  it('shows the native download handoff without detaching the page or repeating navigation', async () => {
    const bridge = setupBrowserBridge();
    const url = 'https://example.test/download.pdf';
    await act(async () => { renderer = TestRenderer.create(panel('source', url)); });
    await act(async () => bridge.emitState({ tabId: 'source', state: 'ready', details: 'download-handoff' }));
    expect(JSON.stringify(renderer!.toJSON())).toContain('此网址返回了下载文件');
    expect(bridge.deactivate).not.toHaveBeenCalled();
    expect(bridge.openTab).toHaveBeenCalledTimes(1);
    await act(async () => bridge.emitState({ tabId: 'source', state: 'loading' }));
    expect(JSON.stringify(renderer!.toJSON())).not.toContain('此网址返回了下载文件');
  });

  it('defers an initial native attach while the picker is open', async () => {
    const bridge = setupBrowserBridge();
    const url = 'https://example.test/page';
    await act(async () => { renderer = TestRenderer.create(panel('source', url, true)); });
    expect(bridge.openTab).not.toHaveBeenCalled();
    await act(async () => renderer?.update(panel('source', url)));
    expect(bridge.openTab.mock.calls).toEqual([['source', url]]);
  });

  it('opens a newly selected browser tab after suspension ends', async () => {
    const bridge = setupBrowserBridge();
    const downloadUrl = 'https://example.test/download.pdf';
    const newUrl = 'https://example.test/page';
    await act(async () => {
      renderer = TestRenderer.create(panel('previous-tab', downloadUrl));
    });
    await act(async () => renderer?.update(panel('new-tab', newUrl, true)));
    expect(bridge.openTab).toHaveBeenCalledOnce();

    await act(async () => renderer?.update(panel('new-tab', newUrl)));

    expect(bridge.activateTab).not.toHaveBeenCalled();
    expect(bridge.openTab.mock.calls).toEqual([
      ['previous-tab', downloadUrl],
      ['new-tab', newUrl],
    ]);
  });
});

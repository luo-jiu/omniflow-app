import { createRef } from 'react';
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
    openTab: vi.fn(async () => undefined),
    reload: vi.fn(async () => undefined),
    emitState: (payload: Parameters<StateListener>[0]) => stateListener?.(payload),
  };
  vi.stubGlobal('window', { electronEmbeddedBrowser: bridge });
  return bridge;
}

function panel(tabId: string, url: string, download: { tabId: string; url: string } | null = null) {
  return <EmbeddedBrowserPanel
    activeTabId={tabId}
    currentUrl={url}
    suspendForDownload={download}
    onSubmitDraft={() => undefined}
  />;
}

afterEach(() => {
  act(() => renderer?.unmount());
  renderer = undefined;
  vi.unstubAllGlobals();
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

    await act(async () => renderer?.update(panel('browser-tab', downloadUrl, { tabId: 'browser-tab', url: downloadUrl })));
    expect(bridge.deactivate).toHaveBeenCalledOnce();
    await act(async () => renderer?.update(panel('browser-tab', downloadUrl)));

    expect(bridge.activateTab.mock.calls).toEqual([['browser-tab']]);
    expect(bridge.openTab).toHaveBeenCalledOnce();
  });

  it('does not load the completed download URL when its handoff was restored before the browser tab', async () => {
    const bridge = setupBrowserBridge();
    const downloadUrl = 'https://example.test/download.pdf';
    await act(async () => {
      renderer = TestRenderer.create(panel('browser-tab', downloadUrl, {
        tabId: 'browser-tab',
        url: downloadUrl,
      }));
    });
    expect(JSON.stringify(renderer!.toJSON())).toContain('此网址返回了下载文件');
    await act(async () => renderer?.update(panel('browser-tab', downloadUrl)));

    expect(bridge.activateTab.mock.calls).toEqual([['browser-tab']]);
    expect(bridge.openTab).not.toHaveBeenCalled();
  });

  it('opens a newly selected browser tab after suspension ends', async () => {
    const bridge = setupBrowserBridge();
    const downloadUrl = 'https://example.test/download.pdf';
    const newUrl = 'https://example.test/page';
    await act(async () => {
      renderer = TestRenderer.create(panel('previous-tab', downloadUrl));
    });
    await act(async () => renderer?.update(panel('new-tab', newUrl, { tabId: 'previous-tab', url: downloadUrl })));
    expect(bridge.openTab).toHaveBeenCalledOnce();

    await act(async () => renderer?.update(panel('new-tab', newUrl)));

    expect(bridge.activateTab).not.toHaveBeenCalled();
    expect(bridge.openTab.mock.calls).toEqual([
      ['previous-tab', downloadUrl],
      ['new-tab', newUrl],
    ]);
  });
});

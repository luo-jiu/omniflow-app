import TestRenderer, { act } from 'react-test-renderer';
import { afterEach, describe, expect, it, vi } from 'vitest';

import EmbeddedBrowserPanel from './EmbeddedBrowserPanel';

vi.mock('@douyinfe/semi-ui', () => ({ Toast: {} }));

let renderer: TestRenderer.ReactTestRenderer | undefined;

function setupBrowserBridge() {
  const bridge = {
    activateTab: vi.fn(async () => undefined),
    deactivate: vi.fn(async () => undefined),
    onLibraryFileDropResult: vi.fn(() => () => undefined),
    onStateChange: vi.fn(() => () => undefined),
    openTab: vi.fn(async () => undefined),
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

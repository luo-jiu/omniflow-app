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
    setBounds: vi.fn(async () => undefined),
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
    suspendForLibraryPicker={pickerOpen}
    onSubmitDraft={() => undefined}
  />;
}

afterEach(() => {
  act(() => renderer?.unmount());
  renderer = undefined;
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('resizes the native webpage with the detached document when its capture panel opens and closes', () => {
  const bridge = setupBrowserBridge();
  const host = { windowId: 'detached', libraryId: 3 };
  let width = 1150;
  let radius = 14;
  let notify!: () => void;
  let paint!: () => void;
  const viewport = {
    getComputedStyle: () => ({
      borderBottomLeftRadius: radius + 'px',
      borderBottomRightRadius: width === 890 ? '0px' : radius + 'px',
    }),
    ResizeObserver: class {
      constructor(onResize: () => void) { notify = onResize; }
      observe() {}
      disconnect() {}
    },
    requestAnimationFrame: (callback: () => void) => { paint = callback; return 1; },
    cancelAnimationFrame: vi.fn(), addEventListener: vi.fn(), removeEventListener: vi.fn(),
  };
  act(() => {
    renderer = TestRenderer.create(<EmbeddedBrowserPanel windowHost={host} activeTabId={null} onSubmitDraft={() => {}} />, {
      createNodeMock: node => node.props.className === 'embedded-browser-host' ? {
        ownerDocument: { defaultView: viewport }, getBoundingClientRect: () => ({ left: 0, top: 76, width, height: 700 }),
      } : null,
    });
  });
  expect(bridge.setBounds).toHaveBeenCalledWith({ x: 0, y: 76, width, height: 700, bottomRadius: 14, squareRight: false }, host);
  for (const next of [890, 1150]) {
    width = next;
    notify();
    paint();
    expect(bridge.setBounds).toHaveBeenLastCalledWith({
      x: 0, y: 76, width, height: 700, bottomRadius: 14, squareRight: next === 890,
    }, host);
  }
  radius = 0;
  notify();
  paint();
  expect(bridge.setBounds).toHaveBeenLastCalledWith({ x: 0, y: 76, width, height: 700 }, host);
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
  // effect together so layout cleanups run before replaying the passive attach.
  let generation = 0;
  const originalLayoutEffect = React.useLayoutEffect;
  vi.spyOn(React, 'useLayoutEffect').mockImplementation((setup, deps) => {
    originalLayoutEffect(setup, deps && [...deps, generation]);
  });
  const originalEffect = React.useEffect;
  vi.spyOn(React, 'useEffect').mockImplementation((setup, deps) => {
    originalEffect(setup, deps && [...deps, generation]);
  });
  act(() => { renderer = TestRenderer.create(tree()); });
  generation++;
  await act(async () => { renderer!.update(tree()); });

  expect(bridge.deactivate).toHaveBeenCalledOnce();
  expect(bridge.activateTab.mock.calls).toEqual([[tabId, undefined]]);
  expect(bridge.activateTab.mock.invocationCallOrder[0]).toBeGreaterThan(
    bridge.deactivate.mock.invocationCallOrder[0],
  );
  if (file) {
    expect(bridge.openMappedFile.mock.calls).toEqual([[tabId, url, file.sourceUrl, file.fileName, undefined]]);
    expect(bridge.openTab).not.toHaveBeenCalled();
    expect(onFileHandled.mock.calls).toEqual([[tabId]]);
  } else {
    expect(bridge.openTab.mock.calls).toEqual([[tabId, url, undefined]]);
    expect(bridge.openMappedFile).not.toHaveBeenCalled();
  }
});

it('detaches the old native host during the workspace commit and restores the same tab on return', async () => {
  const bridge = setupBrowserBridge();
  const openedTabs = new Set<string>();
  const renderedTools = vi.fn();
  function Tools() {
    React.useLayoutEffect(() => { renderedTools(); }, []);
    return <section />;
  }
  const browser = <EmbeddedBrowserPanel activeTabId="source" currentUrl="https://example.test/page"
    openedTabs={openedTabs} onSubmitDraft={() => undefined} />;
  await act(async () => { renderer = TestRenderer.create(browser); });
  expect(bridge.deactivate).not.toHaveBeenCalled();
  await act(async () => { renderer!.update(<Tools />); });
  expect(bridge.deactivate.mock.calls).toEqual([[undefined]]);
  expect(bridge.deactivate.mock.invocationCallOrder[0]).toBeLessThan(renderedTools.mock.invocationCallOrder[0]);
  await act(async () => { renderer!.update(browser); });
  expect(bridge.activateTab.mock.calls).toEqual([['source', undefined]]);
  expect(bridge.openTab).toHaveBeenCalledOnce();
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
  expect(bridge.navigate).toHaveBeenCalledWith(tabId, url, undefined);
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
    expect(bridge.openTab.mock.calls).toEqual([['browser-tab', downloadUrl, undefined]]);

    await act(async () => renderer?.update(panel('browser-tab', downloadUrl, true)));
    expect(bridge.deactivate).toHaveBeenCalledOnce();
    await act(async () => renderer?.update(panel('browser-tab', downloadUrl)));

    expect(bridge.activateTab.mock.calls).toEqual([['browser-tab', undefined]]);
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
    expect(bridge.openTab.mock.calls).toEqual([['source', url, undefined]]);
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
      ['previous-tab', downloadUrl, undefined],
      ['new-tab', newUrl, undefined],
    ]);
  });
});

it('moves an opened mapped page to another window and back without sending the file twice', async () => {
  const bridge = setupBrowserBridge();
  const opened = new Set<string>();
  const url = 'https://example.test/player';
  const tabId = 'recording';
  const child = { libraryId: 3, windowId: 'aux' };
  const tree = (inChild: boolean) => <EmbeddedBrowserPanel key={inChild ? 'child' : 'main'}
    windowHost={inChild ? child : undefined} openedTabs={opened} activeTabId={tabId} currentUrl={url}
    pendingFileOpen={{ fileName: 'track.flac', sourceUrl: 'https://files.test/track' }} onSubmitDraft={() => undefined} />;
  await act(async () => { renderer = TestRenderer.create(tree(false)); });
  await act(async () => { renderer!.update(tree(true)); });
  await act(async () => { renderer!.update(tree(false)); });
  expect(bridge.openMappedFile).toHaveBeenCalledOnce();
  expect(bridge.openTab).not.toHaveBeenCalled();
  expect(bridge.activateTab.mock.calls).toEqual([[tabId, child], [tabId, undefined]]);
  expect(bridge.deactivate.mock.calls).toEqual([[undefined], [child]]);
});

it('registers a blank tab with its own host while keeping the new-tab page visible', async () => {
  const bridge = setupBrowserBridge();
  const child = { libraryId: 3, windowId: 'aux' };
  await act(async () => {
    renderer = TestRenderer.create(<EmbeddedBrowserPanel activeTabId="new" windowHost={child} currentUrl=""
      onSubmitDraft={() => undefined} />);
  });
  expect(bridge.activateTab).toHaveBeenCalledWith('new', child);
  expect(bridge.openTab).not.toHaveBeenCalled();
  expect(renderer!.root.findAllByProps({ className: 'embedded-browser-empty-input' })).toHaveLength(1);
});

import React from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Toast } from '@douyinfe/semi-ui';
import { resolveBrowserFileMapping } from '@/features/browser-file-mappings/services/browser-file-mapping.api';
import EmbeddedBrowserPanel from '@/features/embedded-browser/components/EmbeddedBrowserPanel';
import { subscribeWebUrlRequests } from '@/features/embedded-browser/services/embedded-browser-navigation';
import { cacheResolvedFaviconDataUrl } from '@/features/embedded-browser/services/favicon-cache';
import { getFileLink } from '@/features/file-explorer/services/file.api';
import { createDefaultLibraryDetailWorkspaceState, type LibraryDetailWorkspaceState } from '@/features/library-workspace/workspace-state';
import type { BrowserPageTabEvent } from '@/shared/browser-page-tab';
import BrowserNavigationBar from '../BrowserNavigationBar';
import BrowserTabRail from '../BrowserTabRail';
import BrowserToolbarActions from '../BrowserToolbarActions';
import { createBrowserTab } from '../browser-tabs';
import { useBrowserAddress, useBrowserFaviconOwner, useBrowserPageState } from './use-browser-address';
import { useBrowserCapture, useBrowserPanes } from './use-browser-panes';
import { useBrowserTabs } from './use-browser-tabs';

vi.mock('@douyinfe/semi-ui', () => ({ Toast: { error: vi.fn(), warning: vi.fn() } }));
vi.mock('@/features/browser-file-mappings/services/browser-file-mapping.api', () => ({ resolveBrowserFileMapping: vi.fn() }));
vi.mock('@/features/file-explorer/services/file.api', () => ({ getFileLink: vi.fn() }));
vi.mock('@/features/embedded-browser/services/favicon-cache', () => ({ cacheResolvedFaviconDataUrl: vi.fn() }));
vi.mock('@/features/embedded-browser/resources/model/capture-panel-session', () => ({ forgetCapturePanelTab: vi.fn() }));
vi.mock('@/features/embedded-browser/use-browser-memory-saver', () => ({ useBrowserMemoryPolicy: vi.fn() }));
const handle = vi.hoisted(() => ({ navigate: vi.fn(), reload: vi.fn() }));
vi.mock('@/features/embedded-browser/components/EmbeddedBrowserPanel', async () => {
  const { forwardRef, useImperativeHandle } = await import('react');
  return { default: forwardRef((_props, ref) => { useImperativeHandle(ref, () => handle); return null; }) };
});
vi.mock('@/features/embedded-browser/history/BrowserHistoryPage', () => ({ default: () => null }));
vi.mock('@/features/embedded-browser/passwords/components/BrowserCredentialBars', () => ({ default: () => null }));
vi.mock('@/features/embedded-browser/site-info/BrowserSiteInfoButton', () => ({ BrowserSiteInfoButton: () => null }));
vi.mock('@/service/workspace-tab-windows', () => ({
  supportsWorkspaceTabWindows: () => false, controlWorkspaceTabWindow: vi.fn(),
  onWorkspaceTabWindowStack: () => vi.fn(), onWorkspaceTabWindowClosed: () => vi.fn(),
}));
vi.mock('../AuxiliaryBrowserWindow', () => ({ default: () => null }));
vi.mock('../BrowserBookmarkBar', () => ({ default: () => null }));
vi.mock('../BrowserCaptureAside', () => ({ default: () => null }));
vi.mock('../BrowserNavigationBar', () => ({ default: ({ children }: React.PropsWithChildren) => children }));
vi.mock('../BrowserSettingsWorkspace', () => ({ default: () => null }));
vi.mock('../BrowserTabRail', () => ({ default: () => null }));
vi.mock('../BrowserToolbarActions', () => ({ default: () => null }));
vi.mock('../BrowserWorkspaceDownloads', () => ({ default: () => null }));
vi.mock('../layout-styles', () => ({ BrowserWorkspace: 'section', BrowserWorkspaceMain: 'main' }));
vi.mock('../use-workspace-bookmarks', () => ({ useWorkspaceBookmarks: () => ({ sharedBookmarkBar: { bookmarks: [] } }) }));

function channel<T>() {
  const listeners = new Set<(value: T) => void>();
  const subscribe = vi.fn((fn: (value: T) => void) => {
    listeners.add(fn);
    return () => { listeners.delete(fn); };
  });
  return { listeners, subscribe, emit: (payload: T) => act(() => { listeners.forEach(fn => fn(payload)); }) };
}

const pages = channel<BrowserPageTabEvent>();
const history = channel<string>();
const states = channel<{ tabId: string; url: string; state: string; details?: string; iconUrl?: string }>();
const links = channel<{ url: string }>();
const closeTab = vi.fn();
const frame = vi.fn<(callback: FrameRequestCallback) => number>(() => 1);
const actions = { onRefreshDirectory: vi.fn(), onOpenHlsDownloadWorkspace: vi.fn(), onOpenMpdDownloadWorkspace: vi.fn(), onOpenMediaProcessing: vi.fn(), savePreferenceKey: null };
let view: ReactTestRenderer;
let snapshot: LibraryDetailWorkspaceState;
let openFile: ReturnType<typeof useBrowserAddress>['handleOpenFileInBrowser'];

function Host({ libraryId = 14, initial = createDefaultLibraryDetailWorkspaceState() }: { libraryId?: number; initial?: LibraryDetailWorkspaceState }) {
  const [browserModeOpen, setBrowserModeOpen] = React.useState(initial.browserModeOpen);
  const [searchMode, setSearchMode] = React.useState(initial.searchMode);
  const [workspaceDisplayMode, setWorkspaceDisplayMode] = React.useState(initial.workspaceDisplayMode);
  const capture = useBrowserCapture(libraryId, initial.browserResourcePanelVisible);
  const { restoreWidth } = capture;
  const browser = useBrowserTabs(initial, React.useRef<HTMLDivElement>(null), workspaceDisplayMode === 'browser');
  const address = useBrowserAddress(browser.navigation, { setBrowserModeOpen, setWorkspaceDisplayMode, setSearchMode }, initial.browserInput, libraryId);
  const { browserInput, openWebUrl, handleOpenFileInBrowser } = address;
  const faviconCacheOwnerKey = useBrowserFaviconOwner(11);
  React.useEffect(() => subscribeWebUrlRequests(openWebUrl), [openWebUrl]);
  React.useEffect(() => restoreWidth(), [restoreWidth]);
  useBrowserPageState(address.pageState, faviconCacheOwnerKey);
  const panels = useBrowserPanes(browser.panes, address.controls, capture, workspaceDisplayMode, browserModeOpen, {
    libraryId, userId: 11, faviconCacheOwnerKey,
  });
  const { activeBrowserTabId, browserTabs } = browser;
  openFile = handleOpenFileInBrowser;
  snapshot = { ...initial, browserModeOpen, browserInput, searchMode, workspaceDisplayMode, activeBrowserTabId, browserTabs };
  return <>{panels.rail}{panels.navigation}{panels.history}{panels.renderMain(0, false, actions)}</>;
}

const rail = () => view.root.findByType(BrowserTabRail).props;
const panel = () => view.root.findByType(EmbeddedBrowserPanel).props;
const address = () => view.root.findByType(BrowserNavigationBar).props;
const toolbar = () => view.root.findByType(BrowserToolbarActions).props;
const start = (open = true) => {
  const initial = createDefaultLibraryDetailWorkspaceState();
  initial.browserTabs = [createBrowserTab('source')];
  initial.activeBrowserTabId = 'source';
  if (open) { initial.browserModeOpen = true; initial.workspaceDisplayMode = 'browser'; }
  act(() => { view = create(<Host initial={initial} />); });
};

beforeEach(() => {
  vi.stubGlobal('document', {});
  vi.stubGlobal('localStorage', { getItem: () => null });
  vi.stubGlobal('window', {
    document, requestAnimationFrame: frame, addEventListener: vi.fn(), removeEventListener: vi.fn(),
    electronEmbeddedBrowser: {
      closeTab, history: { onOpen: history.subscribe }, onPageTab: pages.subscribe,
      onOpenWebUrl: links.subscribe, onStateChange: states.subscribe,
    },
  });
});
afterEach(() => {
  act(() => view.unmount());
  vi.unstubAllGlobals();
  vi.clearAllMocks();
  expect([pages, history, states, links].map(group => group.listeners.size)).toEqual([0, 0, 0, 0]);
});

it('adopts a native guest once, rejects missing sources and replaces a last script-closed page without revealing the browser', () => {
  start(false);
  const child = { type: 'open', tabId: 'child', sourceTabId: 'source', url: 'about:blank', background: true } as const;
  pages.emit(child);
  pages.emit(child);
  expect(snapshot.browserTabs.map(tab => tab.id)).toEqual(['source', 'child']);
  history.emit('source');
  pages.emit({ ...child, sourceTabId: 'gone', tabId: 'orphan' });
  expect(closeTab.mock.calls).toEqual([['orphan']]);
  pages.emit({ type: 'close', tabId: 'child' });
  pages.emit({ type: 'close', tabId: 'source' });
  expect(snapshot).toMatchObject({ browserModeOpen: false, workspaceDisplayMode: 'file-viewer', browserTabs: [{ url: '', kind: 'page' }] });
  expect(closeTab).toHaveBeenCalledTimes(1);
  expect(pages.subscribe).toHaveBeenCalledTimes(1);
  expect(links.subscribe).toHaveBeenCalledTimes(1);
});

it('protects a draft through redirects and ignores late events after the associated tab closes', () => {
  start();
  const onClose = rail().onClose;
  act(() => { address().onEditingChange(true); address().onInput('draft'); });
  const ready = { tabId: 'source', url: 'https://fixture.test/final', state: 'ready' };
  states.emit(ready);
  expect(snapshot.browserInput).toBe('draft');
  act(() => address().onEditingChange(false));
  expect(snapshot.browserInput).toBe(ready.url);
  states.emit({ ...ready, url: 'https://fixture.test/loading', state: 'loading' });
  expect(snapshot.browserInput).toBe(ready.url);
  states.emit({ ...ready, details: 'page-favicon-updated', iconUrl: 'data:image/png,fixture' });
  expect(cacheResolvedFaviconDataUrl).toHaveBeenCalledWith(expect.objectContaining({ ownerKey: 'user:11' }));
  expect(rail().onClose).toBe(onClose);
  expect(states.subscribe).toHaveBeenCalledTimes(1);
  history.emit('source');
  history.emit('source');
  expect(snapshot.browserTabs.map(tab => tab.kind)).toEqual(['page', 'history']);
  act(() => onClose(snapshot.activeBrowserTabId));
  expect(closeTab).not.toHaveBeenCalled();
  act(() => onClose('source'));
  states.emit(ready);
  expect(snapshot.browserInput).toBe('');
  expect(closeTab.mock.calls).toEqual([['source']]);
});

it('keeps pending file handoffs per tab and reports failures before creating a guest', async () => {
  start();
  const payload = { nodeId: 90, fileExt: ' .PDF ', fileName: 'sample.pdf' };
  const mapping = { siteUrl: 'https://fixture.test/open', fileExt: 'pdf', id: 20, ownerUserId: 11 };
  vi.mocked(resolveBrowserFileMapping).mockRejectedValueOnce(new Error('resource not found')).mockResolvedValue(mapping);
  vi.mocked(getFileLink).mockRejectedValueOnce(new Error('link unavailable')).mockResolvedValue('https://fixture.test/file');
  await act(() => openFile(payload));
  await act(() => openFile(payload));
  expect(Toast.warning).toHaveBeenCalledTimes(1);
  expect(Toast.error).toHaveBeenCalledWith('link unavailable');
  expect(snapshot.browserTabs).toHaveLength(1);
  await act(() => openFile(payload));
  const opened = snapshot.activeBrowserTabId!;
  expect(resolveBrowserFileMapping).toHaveBeenLastCalledWith('pdf');
  expect(getFileLink).toHaveBeenLastCalledWith(90, 14, 300);
  expect(panel().pendingFileOpen).toEqual({ sourceUrl: 'https://fixture.test/file', fileName: payload.fileName });
  act(() => { rail().onAdd(); });
  expect(panel().pendingFileOpen).toBeNull();
  act(() => rail().onSelect(opened));
  act(() => panel().onPendingFileOpenHandled('source'));
  expect(panel().pendingFileOpen.fileName).toBe(payload.fileName);
  act(() => panel().onPendingFileOpenHandled(opened));
  expect(panel().pendingFileOpen).toBeNull();
  act(() => toolbar().onSettings());
  act(() => rail().onClose(opened));
  expect(closeTab.mock.calls).toEqual([[opened]]);
});

it('does not route a delayed file link into a newly mounted library', async () => {
  start();
  vi.mocked(resolveBrowserFileMapping).mockResolvedValue({ siteUrl: 'https://fixture.test/open', fileExt: 'pdf', id: 20, ownerUserId: 11 });
  let resolve!: (url: string) => void;
  vi.mocked(getFileLink).mockReturnValueOnce(new Promise<string>(done => { resolve = done; }));
  const pending = openFile({ nodeId: 91, fileName: 'later.pdf', fileExt: 'pdf' });
  await Promise.resolve();
  act(() => view.update(<Host key="second" libraryId={15} />));
  await act(async () => { resolve('https://fixture.test/file'); await pending; });
  expect(snapshot.browserTabs).toEqual([]);
  expect(snapshot.workspaceDisplayMode).toBe('file-viewer');
  expect(pages.listeners.size).toBe(1);
});

it('navigates the selected guest only, with one frame for bookmarks and immediate submission for the address', () => {
  start();
  const bookmark = { kind: 'url', title: 'Demo', url: 'example.test' };
  act(() => { address().bookmarkBar.props.onOpen(bookmark); });
  expect(snapshot.browserTabs[0]).toMatchObject({ title: 'Demo', titleSource: 'bookmark', url: 'https://example.test' });
  expect(frame).toHaveBeenCalledTimes(1);
  act(() => { rail().onAdd(); });
  act(() => { frame.mock.calls[0][0](0); });
  expect(handle.navigate).not.toHaveBeenCalled();
  act(() => { address().onSubmit('  two words  '); });
  expect(handle.navigate.mock.calls).toEqual([[snapshot.activeBrowserTabId, 'https://www.google.com/search?q=two%20words']]);
  act(() => { rail().onAdd(); });
  act(() => { address().bookmarkBar.props.onOpen(bookmark); });
  act(() => { frame.mock.calls[1][0](1); });
  expect(handle.navigate).toHaveBeenLastCalledWith(snapshot.activeBrowserTabId, 'https://example.test');
  expect(snapshot.browserTabs).toHaveLength(3);
});

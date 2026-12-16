import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { afterEach, expect, it, vi } from 'vitest';
import BrowserPerformanceSettings from '@/features/embedded-browser/components/BrowserPerformanceSettings';
import type { BrowserBookmarkItem } from '@/features/embedded-browser/services/browser-bookmark.api';
import AuxiliaryBrowserWindow from './AuxiliaryBrowserWindow';
import BrowserCaptureAside from './BrowserCaptureAside';
import BrowserToolbarActions from './BrowserToolbarActions';
import { RetainedToolWorkspaces } from '@/features/tool-workspace/retained-workspaces';
import { releaseRetainedToolWorkspaces, useToolActivity } from '@/features/tool-workspace/retained-workspace-store';
import ToolWorkspace from '@/features/tool-workspace';
import { hlsWorkspaceKey } from '@/features/tool-workspace/types';
import { createBrowserInternalTab, createBrowserTab } from './browser-tabs';

// Only the native window/IPC and unrelated feature panels are replaced. The
// bookmark button, tab rail and EmbeddedBrowserPanel run their real handlers.
vi.mock('react-dom', async importOriginal => ({
  ...await importOriginal<typeof import('react-dom')>(),
  createPortal: (children: React.ReactNode) => children,
}));
vi.mock('@douyinfe/semi-ui', () => ({
  ConfigProvider: ({ children }: React.PropsWithChildren) => children,
  Popover: ({ children }: React.PropsWithChildren) => children,
  Select: 'select',
  Toast: { useToast: () => [{}, null] },
}));
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: { id: 701 } }) }));
vi.mock('@douyinfe/semi-icons', () => ({
  IconClose: () => null, IconPlus: () => null, IconGlobeStroke: () => null, IconMore: () => null,
}));
vi.mock('./BrowserBookmarkManagement', () => ({ default: () => null }));
vi.mock('@/features/tool-workspace', () => ({ default: function MockToolWorkspace(props: React.ComponentProps<typeof ToolWorkspace>) {
  useToolActivity(Boolean(props.hlsWorkspace?.hlsRequests.length));
  return null;
} }));
vi.mock('./BrowserCaptureAside', () => ({ default: () => null }));
vi.mock('./BrowserWorkspaceDownloads', () => ({ default: () => null }));
vi.mock('./AuxiliaryWorkspaceWindow', () => ({ AuxiliaryWindowShell: 'section' }));
vi.mock('@/features/embedded-browser/services/browser-bookmark.api', () => ({
  matchBrowserBookmark: vi.fn(async () => ({ matched: false, bookmark: null })),
}));

let renderer: TestRenderer.ReactTestRenderer | undefined;
afterEach(() => {
  act(() => renderer?.unmount());
  renderer = undefined;
  releaseRetainedToolWorkspaces();
  vi.unstubAllGlobals();
});

it('opens a new-tab bookmark on the active detached page and hides the bar on webpages and settings', async () => {
  const navigate = vi.fn();
  const bridge = {
    onCredentialCaptured: vi.fn(() => () => {}), onCredentialAutoFilled: vi.fn(() => () => {}),
    navigate, activateTab: vi.fn(), deactivate: vi.fn(), openTab: vi.fn(),
    onStateChange: () => () => {}, onLibraryFileDropResult: () => () => {},
  };
  vi.stubGlobal('window', { electronEmbeddedBrowser: bridge });
  vi.stubGlobal('localStorage', { getItem: () => null, removeItem: vi.fn() });
  const target = { document: { body: {} }, addEventListener: vi.fn(), removeEventListener: vi.fn() } as unknown as Window;
  const link: BrowserBookmarkItem = {
    id: 18, ownerUserId: 52, sortOrder: 0, kind: 'url', title: '参考资料', url: 'https://example.test/reference',
  };
  const firstBlank = createBrowserTab();
  const secondBlank = createBrowserTab();
  const settings = createBrowserInternalTab('settings');
  const openedTabs = new Set<string>();
  const observedNavigation = vi.fn();
  function DetachedWindow() {
    const [tabs, setTabs] = React.useState([firstBlank, secondBlank, settings]);
    const [activeId, onSelect] = React.useState(firstBlank.id);
    return <AuxiliaryBrowserWindow target={target} windowId="detached" libraryId={3} rootNodeId={null}
      rail={{ tabs, activeId, onSelect, cacheOwnerKey: 'test', onClose: vi.fn(), onAdd: vi.fn(), onStart: vi.fn() }}
      openedTabs={openedTabs} normalizeUrl={value => value} onFileHandled={vi.fn()}
      onNavigate={(id, url) => {
        observedNavigation(id, url);
        setTabs(items => items.map(tab => tab.id === id ? { ...tab, url } : tab));
      }}
      bookmarkBar={{ bookmarks: [link], getDisplayIcon: () => undefined, faviconCacheOwnerKey: 'test',
        reloadBookmarks: vi.fn(), invalidateDisplayIcon: vi.fn() }}
      onMoveBookmark={vi.fn()} onBookmark={vi.fn()} onHistory={vi.fn()} historyTabs={null} onSettings={vi.fn()} settings={<p>设置内容</p>}
      downloadPreferenceKey={null} onRefreshDirectory={vi.fn()} onRevealDownload={vi.fn()} />;
  }
  await act(async () => { renderer = TestRenderer.create(<DetachedWindow />); });
  const root = renderer!.root;
  const bookmarkButtons = () => root.findAll(node => node.type === 'button' && node.props.title === link.title);
  const select = (id: string) => act(() => root.findByProps({ 'data-workspace-tab-id': id }).props.onClick());
  expect(bookmarkButtons()).toHaveLength(1);
  select(secondBlank.id);
  await act(async () => bookmarkButtons()[0].props.onClick());
  expect(observedNavigation.mock.calls).toEqual([[secondBlank.id, link.url]]);
  expect(navigate.mock.calls).toEqual([[secondBlank.id, link.url, { windowId: 'detached', libraryId: 3 }]]);
  expect(bookmarkButtons()).toHaveLength(0);
  select(firstBlank.id);
  expect(bookmarkButtons()).toHaveLength(1);
  select(settings.id);
  expect(root.findByType('p').children).toEqual(['设置内容']);
  expect(bookmarkButtons()).toHaveLength(0);
});

it('opens the Memory Saver menu in the detached settings document and dismisses it on an outside press there', async () => {
  const main = { body: { id: 'main' }, getElementById: () => null };
  const detached = Object.assign(new EventTarget(), { body: { id: 'detached' }, getElementById: () => null });
  const target = Object.assign(new EventTarget(), { document: detached }) as unknown as Window;
  vi.stubGlobal('document', main);
  vi.stubGlobal('window', Object.assign(new EventTarget(), { document: main }));
  vi.stubGlobal('localStorage', { getItem: () => null });
  const tab = createBrowserInternalTab('settings');
  const select = { triggerRef: { current: { ownerDocument: detached } }, optionContainerEl: { current: null }, close: vi.fn() };
  await act(async () => {
    renderer = TestRenderer.create(<AuxiliaryBrowserWindow target={target} windowId="detached" libraryId={3} rootNodeId={null}
      rail={{ tabs: [tab], activeId: tab.id, onSelect: vi.fn(), cacheOwnerKey: 'test', onClose: vi.fn(), onAdd: vi.fn(), onStart: vi.fn() }}
      openedTabs={new Set()} normalizeUrl={value => value} onFileHandled={vi.fn()} onNavigate={vi.fn()}
      bookmarkBar={{ bookmarks: [], getDisplayIcon: () => undefined, faviconCacheOwnerKey: 'test', reloadBookmarks: vi.fn(), invalidateDisplayIcon: vi.fn() }}
      onMoveBookmark={vi.fn()} onBookmark={vi.fn()} onHistory={vi.fn()} historyTabs={null} onSettings={vi.fn()}
      settings={<BrowserPerformanceSettings onBack={vi.fn()} />} downloadPreferenceKey={null}
      onRefreshDirectory={vi.fn()} onRevealDownload={vi.fn()} />, { createNodeMock: node => node.type === 'select' ? select : null });
  });
  const menus = renderer!.root.findAllByType('select');
  const menu = menus.find(item => item.props.value === 'balanced')!;
  const hls = menus.find(item => item.props.value === 'auto')!;
  expect(hls.props.getPopupContainer()).toBe(detached.body);
  expect(hls.props.optionList.map((item: { value: string }) => item.value)).toEqual(['auto', 'stream', 'compatible']);
  expect(menu.props.getPopupContainer()).toBe(detached.body);
  // The descriptions need more space than the trigger. Expand toward the window interior.
  expect(menu.props['data-detached-select-corner']).toBe('bottomRight');
  expect(menu.props.dropdownMatchSelectWidth).toBe(false);
  expect(menu.props.dropdownStyle.width).toBeGreaterThan(menu.props.style.width);
  act(() => menu.props.onDropdownVisibleChange(true));
  detached.dispatchEvent(new Event('mousedown'));
  expect(select.close).toHaveBeenCalledOnce();
  act(() => menu.props.onDropdownVisibleChange(false));
  detached.dispatchEvent(new Event('mousedown'));
  expect(select.close).toHaveBeenCalledOnce();
});

it('keeps captured HLS sources when returning to the detached browser, and restores only their original warehouse on return', async () => {
  const bridge = { onCredentialCaptured: () => () => {}, onCredentialAutoFilled: () => () => {},
    deactivate: vi.fn(), activateTab: vi.fn(), openTab: vi.fn(), onStateChange: () => () => {}, onLibraryFileDropResult: () => () => {} };
  vi.stubGlobal('window', { electronEmbeddedBrowser: bridge });
  vi.stubGlobal('localStorage', { getItem: () => null, removeItem: vi.fn() });
  const target = { document: { body: {} }, addEventListener: vi.fn(), removeEventListener: vi.fn() } as unknown as Window;
  const tab = createBrowserTab();
  const element = (libraryId: number) => <><RetainedToolWorkspaces /><AuxiliaryBrowserWindow target={target} windowId="aux" libraryId={libraryId} rootNodeId={null}
    rail={{ tabs: [tab], activeId: tab.id, onSelect: vi.fn(), cacheOwnerKey: 'test', onClose: vi.fn(), onAdd: vi.fn(), onStart: vi.fn() }}
    openedTabs={new Set()} normalizeUrl={value => value} onFileHandled={vi.fn()} onNavigate={vi.fn()}
    bookmarkBar={{ bookmarks: [], getDisplayIcon: () => undefined, faviconCacheOwnerKey: 'test', reloadBookmarks: vi.fn(), invalidateDisplayIcon: vi.fn() }}
    onMoveBookmark={vi.fn()} onBookmark={vi.fn()} onHistory={vi.fn()} historyTabs={null} onSettings={vi.fn()} settings={null}
    downloadPreferenceKey={null} onRefreshDirectory={vi.fn()} onRevealDownload={vi.fn()} /></>;
  const doc = { createElement: () => ({ style: {}, remove: vi.fn(), addEventListener: vi.fn(), removeEventListener: vi.fn(), ownerDocument: { body: {} } }) };
  vi.stubGlobal('document', doc);
  await act(async () => { renderer = TestRenderer.create(element(3), { createNodeMock: node =>
    node.props.className === 'workspace-pane active' ? { ownerDocument: doc, append: vi.fn() } : null }); });
  const root = renderer!.root;
  act(() => root.findByType(BrowserToolbarActions).props.onToggleCapture());
  const source = (id: string, tabId = tab.id) => ({ resource: { id, tabId }, selection: { variantUrl: id + '/720' } });
  const first = source('same'), second = source('second'), anotherTab = source('same', 'other-tab');
  await act(async () => { root.findByType(BrowserCaptureAside).props.onOpenHlsDownloadWorkspace([first, second, first]); });
  await act(async () => { await vi.dynamicImportSettled(); });
  const tool = root.findByType(ToolWorkspace);
  const original = tool.props.hlsWorkspace.hlsRequests;
  expect(original).toHaveLength(2);
  expect(tool.props.hlsWorkspace.activeHlsKey).toBeNull();
  act(() => tool.props.hlsWorkspace.onSelectHls(hlsWorkspaceKey(second.resource)));
  expect(tool.props.hlsWorkspace.activeHlsKey).toBe(hlsWorkspaceKey(second.resource));

  act(() => root.find(node => node.type === 'button' && node.findAllByProps({ name: 'back' }).length > 0).props.onClick());
  expect(root.findByType(ToolWorkspace)).toBe(tool);
  expect(tool.props.visible).toBe(false);
  act(() => root.findByType(BrowserCaptureAside).props.onOpenHlsDownloadWorkspace([
    { ...first, selection: { variantUrl: 'different' } }, anotherTab,
  ]));
  expect(root.findByType(ToolWorkspace)).toBe(tool);
  expect(tool.props.visible).toBe(true);
  expect(tool.props.hlsWorkspace.hlsRequests).toHaveLength(3);
  expect(tool.props.hlsWorkspace.hlsRequests[0].resource).toBe(anotherTab.resource);
  expect(tool.props.hlsWorkspace.hlsRequests[1]).toBe(original[0]);
  expect(tool.props.hlsWorkspace.hlsRequests[2]).toBe(original[1]);
  expect(tool.props.hlsWorkspace.activeHlsKey).toBe(hlsWorkspaceKey(second.resource));
  act(() => tool.props.hlsWorkspace.onRemoveHls(hlsWorkspaceKey(second.resource)));
  expect(tool.props.hlsWorkspace.activeHlsKey).toBeNull();
  expect(tool.props.hlsWorkspace.hlsRequests.map((row: typeof first) => row.resource)).toEqual([anotherTab.resource, first.resource]);
  act(() => root.find(node => node.type === 'button' && node.findAllByProps({ name: 'back' }).length > 0).props.onClick());
  act(() => root.findByType(BrowserCaptureAside).props.onOpenHlsDownloadWorkspace([second]));
  expect(tool.props.hlsWorkspace.hlsRequests[0].id).toBeGreaterThan(3);
  expect(tool.props.hlsWorkspace.hlsRequests[0].resource).toBe(second.resource);
  expect(tool.props.hlsWorkspace.activeHlsKey).toBeNull();
  await act(async () => renderer!.update(element(4)));
  expect(tool.props.visible).toBe(false);
  expect(tool.props.libraryId).toBe(3);
  await act(async () => renderer!.update(element(3)));
  expect(tool.props.visible).toBe(true);
  expect(root.findByType(ToolWorkspace)).toBe(tool);
  expect(tool.props.hlsWorkspace.hlsRequests).toHaveLength(3);
});

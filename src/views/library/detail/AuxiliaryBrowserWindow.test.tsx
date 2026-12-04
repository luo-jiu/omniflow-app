import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { afterEach, expect, it, vi } from 'vitest';
import type { BrowserBookmarkItem } from '@/features/embedded-browser/services/browser-bookmark.api';
import AuxiliaryBrowserWindow from './AuxiliaryBrowserWindow';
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
  Toast: { useToast: () => [{}, null] },
}));
vi.mock('@douyinfe/semi-icons', () => ({
  IconClose: () => null, IconPlus: () => null, IconGlobeStroke: () => null, IconMore: () => null,
}));
vi.mock('./BrowserBookmarkManagement', () => ({ default: () => null }));
vi.mock('@/features/tool-workspace', () => ({ default: () => null }));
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
      onBookmark={vi.fn()} onHistory={vi.fn()} historyTabs={null} onSettings={vi.fn()} settings={<p>设置内容</p>}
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

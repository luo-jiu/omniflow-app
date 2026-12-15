import TestRenderer, { act } from 'react-test-renderer';
import { expect, it, vi } from 'vitest';
import { getCachedFaviconDataUrl } from '@/features/embedded-browser/services/favicon-cache';
import { createDefaultLibraryDetailWorkspaceState, normalizeLibraryDetailWorkspaceState, type BrowserTab } from './workspace-state';
import { applyBrowserPageState, createBrowserInternalTab, createBrowserTab, getBrowserContentTitle, getBrowserTabTitle } from './browser-tabs';
import { BrowserTabVisual } from './bookmark-visuals';
import { getTranslator } from '@/shared/i18n';
import { getDefaultBookmarkTitle } from '@/features/embedded-browser/bookmarks/tree';

vi.mock('@/features/embedded-browser/services/favicon-cache', () => ({
  getCachedFaviconDataUrl: vi.fn(() => ''),
}));

const iconUrl = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16"><rect width="16" height="16" fill="green"/></svg>');
const tab: BrowserTab = { id: 'page', title: 'Example', url: 'https://example.test/', iconSourceUrl: '/favicon.svg', iconUrl };

it('translates restored empty and settings tabs while preserving a real page or bookmark named 新标签页', () => {
  const blank = { ...createBrowserTab(), title: '新标签页', titleSource: undefined };
  const settings = createBrowserInternalTab('settings');
  const page = applyBrowserPageState(createBrowserTab(), { title: '新标签页', url: 'https://example.test/', titleSource: 'page' });
  const restored = normalizeLibraryDetailWorkspaceState({
    ...createDefaultLibraryDetailWorkspaceState(), browserTabs: [blank, settings, page, createBrowserInternalTab('history')],
  }).browserTabs;

  expect(restored.map(item => getBrowserTabTitle(item, getTranslator('zh-CN')))).toEqual(['新标签页', '设置', '新标签页', '历史记录']);
  expect(restored.map(item => getBrowserTabTitle(item, getTranslator('en-US')))).toEqual(['New tab', 'Settings', '新标签页', 'History']);
  expect(getDefaultBookmarkTitle(page.url, getBrowserContentTitle(page))).toBe('新标签页');
  expect(getDefaultBookmarkTitle(page.url, getBrowserContentTitle(restored[0]))).toBe('example.test');
});

it('replaces the site icon with the spinner and restores the site icon once loading ends', () => {
  let renderer!: TestRenderer.ReactTestRenderer;
  act(() => { renderer = TestRenderer.create(<BrowserTabVisual tab={{ ...tab, isLoading: true }} />); });
  expect(renderer.root.findAllByType('img')).toHaveLength(0);
  expect(renderer.root.findByType('svg').props.className).toContain('lucide-loader-circle');

  act(() => renderer.update(<BrowserTabVisual tab={{ ...tab, isLoading: false }} />));
  expect(renderer.root.findByType('svg').props.className).toMatch(/lucide-globe/);
  act(() => renderer.root.findByType('img').props.onLoad());
  expect(renderer.root.findAllByType('svg')).toHaveLength(0);
  expect(renderer.root.findByType('img').props.src).toBe(iconUrl);

  act(() => renderer.root.findByType('img').props.onError());
  expect(renderer.root.findByType('svg').props.className).toMatch(/lucide-globe/);
  act(() => renderer.unmount());
});

it('keeps the page identity when released and clears the live marker on wake or restart', () => {
  const page = { ...createBrowserTab('a'), title: 'Notes', url: 'https://example.test/', iconUrl, canGoBack: true };
  const sleeping = applyBrowserPageState(page, { state: 'idle', details: 'memory-release', isLoading: false });
  expect(sleeping).toMatchObject({ ...page, isDiscarded: true, isLoading: false });
  expect(applyBrowserPageState(sleeping, { state: 'loading', isLoading: true }).isDiscarded).toBe(false);
  const restored = normalizeLibraryDetailWorkspaceState({
    ...createDefaultLibraryDetailWorkspaceState(), browserTabs: [sleeping],
  });
  expect(restored.browserTabs[0].isDiscarded).toBeUndefined();
});

it('preserves an explicit clear through later IPC events and restoration even with an old origin icon', () => {
  const cleared = applyBrowserPageState(tab, { url: 'https://example.test/next', iconSourceUrl: '', iconUrl: '' });
  const titled = applyBrowserPageState(cleared, { title: 'New document' });
  const [restored] = normalizeLibraryDetailWorkspaceState({
    ...createDefaultLibraryDetailWorkspaceState(), browserTabs: [titled],
  }).browserTabs;
  expect(restored).toMatchObject({ title: 'New document', iconSourceUrl: '', iconUrl: '' });
  const getCached = vi.mocked(getCachedFaviconDataUrl).mockReturnValue(iconUrl);
  let renderer!: TestRenderer.ReactTestRenderer;
  try {
    act(() => { renderer = TestRenderer.create(<BrowserTabVisual tab={restored} />); });
    expect(getCached).not.toHaveBeenCalled();
    expect(renderer.root.findAllByType('img')).toHaveLength(0);
    act(() => renderer.update(<BrowserTabVisual tab={{ ...restored, iconUrl: undefined }} />));
    expect(renderer.root.findByType('img').props.src).toBe(iconUrl);
  } finally {
    act(() => renderer.unmount());
    getCached.mockReset();
  }
});

it('ignores load and error callbacks from the previous icon after its source changes', () => {
  let renderer!: TestRenderer.ReactTestRenderer;
  act(() => { renderer = TestRenderer.create(<BrowserTabVisual tab={tab} />); });
  const old = renderer.root.findByType('img').props;
  act(() => old.onLoad());
  const replacement = iconUrl.replace('green', 'blue');
  act(() => renderer.update(<BrowserTabVisual tab={{ ...tab, iconUrl: replacement }} />));
  act(() => old.onLoad());
  expect(renderer.root.findByType('img').props.style.display).toBe('none');
  act(() => renderer.root.findByType('img').props.onLoad());
  act(() => old.onError());
  expect(renderer.root.findAllByType('svg')).toHaveLength(0);
  expect(renderer.root.findByType('img').props.src).toBe(replacement);
  act(() => renderer.unmount());
});

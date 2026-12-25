import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { afterEach, expect, it, vi } from 'vitest';
import {
  createBrowserBookmark, deleteBrowserBookmark, fetchBrowserBookmarkTree, matchBrowserBookmark, moveBrowserBookmark,
  updateBrowserBookmark, type BrowserBookmarkItem,
} from '@/features/embedded-browser/services/browser-bookmark.api';
import type { BrowserTab } from './workspace-state';
import { useWorkspaceBookmarks } from './use-workspace-bookmarks';

const onLoadError = vi.fn();
vi.mock('@/features/embedded-browser/services/browser-bookmark.api', () => ({
  createBrowserBookmark: vi.fn(), deleteBrowserBookmark: vi.fn(), fetchBrowserBookmarkTree: vi.fn(),
  matchBrowserBookmark: vi.fn(), moveBrowserBookmark: vi.fn(), updateBrowserBookmark: vi.fn(),
  resolveBrowserBookmarkFavicon: vi.fn(),
}));
vi.mock('@/features/embedded-browser/services/favicon-cache', () => ({ cacheResolvedFaviconDataUrl: vi.fn() }));

const link: BrowserBookmarkItem = { id: 12, ownerUserId: 22, sortOrder: 0, kind: 'url', title: 'Page', url: 'https://example.test/' };
const tab: BrowserTab = { id: 'page', title: link.title, url: link.url!, iconUrl: 'data:image/png,fixture', iconSourceUrl: 'https://example.test/icon.png' };
const tree = vi.mocked(fetchBrowserBookmarkTree);
const match = vi.mocked(matchBrowserBookmark);

function pending<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

let state: ReturnType<typeof useWorkspaceBookmarks>;
let view: ReactTestRenderer;
function Host({ active = null }: { active?: BrowserTab | null }) {
  state = useWorkspaceBookmarks(active, 'user:22', onLoadError);
  return null;
}
afterEach(() => {
  act(() => view.unmount());
  vi.resetAllMocks();
});

it('keeps the latest tree, ignores failures from an unmounted library and reports current failures', async () => {
  const old = pending<BrowserBookmarkItem[]>();
  tree.mockReturnValueOnce(old.promise).mockResolvedValueOnce([link]);
  await act(async () => { view = create(<Host key="a" />); });
  await act(() => state.sharedBookmarkBar.reloadBookmarks());
  await act(async () => old.resolve([]));
  expect(state.sharedBookmarkBar.bookmarks).toEqual([link]);
  const late = pending<BrowserBookmarkItem[]>();
  tree.mockReturnValueOnce(late.promise).mockResolvedValueOnce([]);
  void state.sharedBookmarkBar.reloadBookmarks();
  await act(async () => view.update(<Host key="b" />));
  await act(async () => late.reject(new Error('old')));
  expect(state.sharedBookmarkBar.bookmarks).toEqual([]);
  expect(onLoadError).not.toHaveBeenCalled();
  const current = new Error('current');
  tree.mockRejectedValueOnce(current);
  await act(() => state.sharedBookmarkBar.reloadBookmarks());
  expect(onLoadError).toHaveBeenCalledWith(current);
  expect(tree).toHaveBeenCalledTimes(5);
});

it('rechecks the visible star before changing a bookmark and refreshes both toolbar and bar', async () => {
  tree.mockResolvedValue([link]);
  await act(async () => { view = create(<Host />); });
  match.mockResolvedValueOnce({ matched: true, bookmark: { ...link, id: 99 } });
  await act(async () => { expect(await state.changeBrowserBookmark(tab, { matched: true, bookmark: link })).toBeNull(); });
  expect(deleteBrowserBookmark).not.toHaveBeenCalled();
  expect(createBrowserBookmark).not.toHaveBeenCalled();
  match.mockResolvedValueOnce({ matched: false });
  vi.mocked(createBrowserBookmark).mockResolvedValueOnce(link);
  await act(async () => { expect(await state.changeBrowserBookmark(tab, { matched: false })).toEqual(link); });
  expect(createBrowserBookmark).toHaveBeenCalledWith({ kind: 'url', title: tab.title, url: tab.url, iconUrl: tab.iconSourceUrl });
  expect(state.sharedBookmarkBar.getDisplayIcon(link)?.dataUrl).toBe(tab.iconUrl);
  expect(state.sharedBookmarkBar.getDisplayIcon({ ...link, url: 'https://other.test' })).toBeUndefined();
  const beforeMove = state.sharedBookmarkBar.getDisplayIcon;
  tree.mockResolvedValueOnce([{ ...link, id: 77, kind: 'folder', children: [link] }]);
  await act(() => state.moveSavedBookmark(link.id, null));
  expect(state.sharedBookmarkBar.getDisplayIcon).toBe(beforeMove);
  expect(moveBrowserBookmark).toHaveBeenCalledWith(link.id, { parentId: null });
  match.mockResolvedValueOnce({ matched: true, bookmark: link });
  tree.mockResolvedValueOnce([]);
  await act(async () => { await state.changeBrowserBookmark(tab, { matched: true, bookmark: link }); });
  expect(deleteBrowserBookmark).toHaveBeenCalledWith(link.id);
  expect(state.sharedBookmarkBar.getDisplayIcon(link)).toBeUndefined();
  expect(tree).toHaveBeenCalledTimes(5);
});

it('persists an active icon once and changes its display signature after confirmation', async () => {
  const updated = { ...link, iconUrl: tab.iconSourceUrl };
  const save = pending<BrowserBookmarkItem>();
  vi.mocked(updateBrowserBookmark).mockReturnValueOnce(save.promise);
  match.mockResolvedValue({ matched: true, bookmark: link });
  tree.mockResolvedValueOnce([link]).mockResolvedValueOnce([updated]);
  await act(async () => { view = create(<Host active={tab} />); });
  expect(state.sharedBookmarkBar.getDisplayIcon(link)?.dataUrl).toBe(tab.iconUrl);
  expect(state.sharedBookmarkBar.getDisplayIcon(updated)).toBeUndefined();
  match.mockResolvedValue({ matched: true, bookmark: updated });
  await act(async () => save.resolve(updated));
  expect(updateBrowserBookmark).toHaveBeenCalledTimes(1);
  expect(tree).toHaveBeenCalledTimes(2);
  expect(state.sharedBookmarkBar.getDisplayIcon(updated)?.dataUrl).toBe(tab.iconUrl);
  act(() => state.sharedBookmarkBar.invalidateDisplayIcon(link.id));
  expect(state.sharedBookmarkBar.getDisplayIcon(updated)).toBeUndefined();
});

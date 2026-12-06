import type { PropsWithChildren } from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { expect, it, vi } from 'vitest';
import { BookmarkDialog } from './BookmarkDialog';
import {
  moveBrowserBookmark, updateBrowserBookmark, type BrowserBookmarkItem,
} from '@/features/embedded-browser/services/browser-bookmark.api';
import BrowserBookmarkManagement from './BrowserBookmarkManagement';
import { BookmarkLocationPicker } from './BookmarkFolderBrowser';

vi.mock('./BookmarkDialog', () => ({
  BookmarkDialog: ({ children }: PropsWithChildren) => children,
}));
vi.mock('./BookmarkFolderBrowser', () => ({ BookmarkLocationPicker: () => null, BookmarkManagerDialog: () => null }));
vi.mock('./bookmark-visuals', () => ({ BookmarkFolderIcon: () => null }));
vi.mock('@/features/embedded-browser/browser-window-feedback', () => ({
  useBrowserWindowFeedback: () => ({ toast: { error: vi.fn(), success: vi.fn() } }),
}));
vi.mock('@/features/embedded-browser/services/browser-bookmark.api', () => ({
  moveBrowserBookmark: vi.fn(), updateBrowserBookmark: vi.fn(),
}));

it('keeps the chosen folder in the draft and retries only the move after a successful rename', async () => {
  const item: BrowserBookmarkItem = { id: 2, kind: 'url', sortOrder: 1, title: 'One', ownerUserId: 42, url: 'https://example.test' };
  const folder: BrowserBookmarkItem = { id: 3, kind: 'folder', sortOrder: 2, title: 'Reading', ownerUserId: 42 };
  vi.mocked(updateBrowserBookmark).mockResolvedValue({ ...item, title: 'Two' });
  vi.mocked(moveBrowserBookmark).mockRejectedValueOnce(new Error('offline')).mockResolvedValue({ ...item, parentId: folder.id });
  let view!: TestRenderer.ReactTestRenderer;
  const reload = vi.fn(async () => {});
  const ownerDocument = new EventTarget() as Document;
  act(() => {
    view = TestRenderer.create(<BrowserBookmarkManagement bookmarks={[item, folder]} context={{ action: 'edit', item }}
      currentPage={{ url: '' }} ownerDocument={ownerDocument} faviconCacheOwnerKey="isolated"
      onCloseContext={vi.fn()} getDisplayIcon={() => undefined} invalidateDisplayIcon={vi.fn()} reloadBookmarks={reload} />);
  });
  act(() => view.root.findAllByType('input')[0].props.onChange({ currentTarget: { value: 'Two' } }));
  act(() => view.root.findByProps({ 'aria-haspopup': 'dialog' }).props.onClick());
  act(() => view.root.findByType(BookmarkLocationPicker).props.onConfirm(folder.id));
  expect(moveBrowserBookmark).not.toHaveBeenCalled();
  await act(async () => view.root.findByType(BookmarkDialog).props.onOk());
  expect(updateBrowserBookmark).toHaveBeenCalledWith(item.id, { title: 'Two' });
  expect(reload).toHaveBeenCalledOnce();
  await act(async () => view.root.findByType(BookmarkDialog).props.onOk());
  expect(updateBrowserBookmark).toHaveBeenCalledTimes(1);
  expect(moveBrowserBookmark).toHaveBeenCalledTimes(2);
  expect(moveBrowserBookmark).toHaveBeenLastCalledWith(item.id, { parentId: folder.id });
  expect(view.root.findAllByType(BookmarkDialog)).toHaveLength(0);
  act(() => view.unmount());
});

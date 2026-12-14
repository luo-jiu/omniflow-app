import { Fragment, type ComponentProps } from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { afterEach, expect, it, vi } from 'vitest';
import type { BrowserBookmarkItem } from '@/features/embedded-browser/services/browser-bookmark.api';
import { openNativeMenu } from '@/service/overlay/native-menu.api';
import type { NativeDirectoryMenuResult } from '@/shared/directory-menu';
import { BookmarkMenuPopup } from './BookmarkMenuPopup';
import BrowserBookmarkBar from './BrowserBookmarkBar';
import BrowserBookmarkManagement from './BrowserBookmarkManagement';

vi.mock('@/service/overlay/native-menu.api', () => ({ openNativeMenu: vi.fn() }));
vi.mock('@douyinfe/semi-ui', () => ({ Toast: { error: vi.fn() } }));
vi.mock('./bookmark-visuals', () => ({ BookmarkFolderIcon: () => null, BookmarkVisual: () => null }));
vi.mock('./BrowserBookmarkManagement', () => ({ default: () => null }));
vi.mock('./BookmarkMenuPopup', () => ({
  BookmarkMenuPopup: ({ items }: ComponentProps<typeof BookmarkMenuPopup>) => {
    function renderRows(rows: typeof items) {
      return rows.map(item => 'render' in item && (
        <Fragment key={item.key}>
          {item.render?.(item.label)}
          {item.children && renderRows(item.children)}
        </Fragment>
      ));
    }
    return <>{renderRows(items)}</>;
  },
}));

let renderer: ReactTestRenderer | undefined;
afterEach(() => {
  act(() => renderer?.unmount());
  renderer = undefined;
  vi.resetAllMocks();
});

it('keeps the open bookmark cascade while a nested native menu is pending or cancelled', async () => {
  const link: BrowserBookmarkItem = {
    id: 3, ownerUserId: 25, parentId: 2, kind: 'url', sortOrder: 0,
    title: 'Reference', url: 'https://example.test/reference',
  };
  const folder: BrowserBookmarkItem = {
    id: 1, ownerUserId: 25, kind: 'folder', sortOrder: 0, title: 'Reading',
    children: [{ id: 2, ownerUserId: 25, parentId: 1, kind: 'folder', sortOrder: 0, title: 'Guides', children: [link] }],
  };
  const onOpen = vi.fn();
  const ownerDocument = { defaultView: null } as Document;
  act(() => {
    renderer = create(<BrowserBookmarkBar bookmarks={[folder]} ownerDocument={ownerDocument} workspaceWindowId="detached"
      currentPage={{ url: '' }} onOpen={onOpen} getDisplayIcon={() => undefined} faviconCacheOwnerKey="test"
      reloadBookmarks={vi.fn()} invalidateDisplayIcon={vi.fn()} />);
  });
  const root = renderer!.root;
  const folderButton = root.findByProps({ title: folder.title });
  act(() => folderButton.props.onClick({ currentTarget: { isConnected: true } }));

  function openNestedNativeMenu() {
    let finish!: (result: NativeDirectoryMenuResult) => void;
    const result = new Promise<NativeDirectoryMenuResult>(resolve => { finish = resolve; });
    vi.mocked(openNativeMenu).mockReturnValueOnce({ result, cancel: vi.fn() });
    const event = { clientX: 120, clientY: 130, preventDefault: vi.fn(), stopPropagation: vi.fn() };
    const nestedRow = root.findByProps({ title: link.title }).parent!;
    act(() => { nestedRow.props.onContextMenu(event); });
    expect(openNativeMenu).toHaveBeenLastCalledWith(expect.objectContaining({ workspaceWindowId: 'detached', x: 120, y: 130 }));
    return finish;
  }

  const context = () => root.findByType(BrowserBookmarkManagement).props.context;
  const cancel = openNestedNativeMenu();
  expect(root.findAllByType(BookmarkMenuPopup)).toHaveLength(1);
  expect(folderButton.props['aria-expanded']).toBe(true);
  expect(context()).toBeNull();
  await act(async () => cancel({ type: 'cancel' }));
  expect(root.findAllByType(BookmarkMenuPopup)).toHaveLength(1);
  expect(onOpen).not.toHaveBeenCalled();
  expect(context()).toBeNull();

  const choose = openNestedNativeMenu();
  await act(async () => choose({ type: 'action', key: 'edit' }));
  expect(root.findAllByType(BookmarkMenuPopup)).toHaveLength(0);
  expect(folderButton.props['aria-expanded']).toBe(false);
  expect(context()).toEqual({ action: 'edit', item: link });
  expect(onOpen).not.toHaveBeenCalled();
});

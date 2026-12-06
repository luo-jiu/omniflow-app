import type { ComponentProps } from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { afterEach, expect, it, vi } from 'vitest';
import type { BookmarkDialog } from './BookmarkDialog';
import { moveBrowserBookmark, type BrowserBookmarkItem } from '@/features/embedded-browser/services/browser-bookmark.api';
import { BookmarkLocationPicker, BookmarkManagerDialog } from './BookmarkFolderBrowser';
import { bookmarkFolderPath, bookmarkMoveTarget, indexBookmarks } from './bookmark-folder-navigation';

vi.mock('@/features/embedded-browser/services/favicon-cache', () => ({ getCachedFaviconDataUrl: () => '' }));
vi.mock('@douyinfe/semi-icons', () => ({ IconChevronRightStroked: () => null }));
vi.mock('@douyinfe/semi-ui', () => ({ Toast: { error: vi.fn() }, Select: Object.assign(() => null, { Option: () => null }) }));
vi.mock('@/features/embedded-browser/services/browser-bookmark.api', () => ({ moveBrowserBookmark: vi.fn() }));
vi.mock('./BookmarkDialog', () => ({
  BookmarkDialog: ({ title, children, onOk, confirmDisabled }: ComponentProps<typeof BookmarkDialog>) => (
    <section><h2>{title}</h2>{children}
      {onOk && <button data-confirm disabled={confirmDisabled} onClick={onOk} />}
    </section>
  ),
}));

function folder(id: number, children: BrowserBookmarkItem[] = []): BrowserBookmarkItem {
  return { id, ownerUserId: 7, kind: 'folder', sortOrder: id, title: 'Folder ' + id, children };
}
const link: BrowserBookmarkItem = { id: 10, ownerUserId: 7, kind: 'url', sortOrder: 1, title: 'Example', url: 'https://example.test' };
const bookmarks = [folder(20, [folder(30), link]), folder(40, [folder(50)]), folder(60)];
const ownerDocument = { addEventListener: vi.fn(), removeEventListener: vi.fn() } as unknown as Document;
let view: ReactTestRenderer;
afterEach(() => { if (view) act(() => view.unmount()); vi.clearAllMocks(); });

it('chooses an empty folder, filters out URLs and the edited subtree, and can confirm the root', async () => {
  const onConfirm = vi.fn();
  act(() => {
    view = create(<BookmarkLocationPicker bookmarks={bookmarks} ownerDocument={ownerDocument}
      initialParentId={20} excludeFolderId={40} onCancel={vi.fn()} onConfirm={onConfirm} />);
  });
  const cards = () => view.root.findAll(node => node.type === 'button' && node.props['data-bookmark-entry'] !== undefined);
  expect(cards().map(node => node.props['data-bookmark-entry'])).toEqual([30]);
  expect(cards()[0].props.draggable).toBeUndefined();
  act(() => cards()[0].props.onClick());
  expect(view.root.findByProps({ 'aria-current': 'location' }).props.title).toBe('Folder 30');
  act(() => cards()[0].props.onDoubleClick());
  expect(cards()).toHaveLength(0);
  await act(async () => view.root.findByProps({ 'data-confirm': true }).props.onClick());
  expect(onConfirm).toHaveBeenLastCalledWith(30);

  const root = view.root.findByType('nav').findAllByType('button')[0];
  act(() => root.props.onClick());
  expect(cards().map(node => node.props['data-bookmark-entry'])).toEqual([20, 60]);
  await act(async () => view.root.findByProps({ 'data-confirm': true }).props.onClick());
  expect(onConfirm).toHaveBeenLastCalledWith(null);
});

it('moves a link to another folder or the root and supports dropping between siblings', async () => {
  const reload = vi.fn(async () => {});
  act(() => {
    view = create(<BookmarkManagerDialog bookmarks={bookmarks} ownerDocument={ownerDocument}
      getDisplayIcon={() => undefined} reloadBookmarks={reload} onClose={vi.fn()} faviconCacheOwnerKey="fixture"
      onCreate={vi.fn()} onEdit={vi.fn()} onContextMenu={vi.fn()} />);
  });
  const row = (id: number) => view.root.findByProps({ role: 'treeitem', 'data-bookmark-entry': id });
  act(() => row(20).props.onDoubleClick());
  const event = (clientY: number) => ({
    currentTarget: { getBoundingClientRect: () => ({ left: 0, top: 0, height: 24, width: 160 }) },
    preventDefault: vi.fn(), stopPropagation: vi.fn(), clientY, clientX: 50, dataTransfer: { setData: vi.fn() },
  });
  for (const [target, y, expected] of [[40, 12, { parentId: 40 }], [30, 2, { parentId: 20, beforeId: 30 }],
    [0, 12, { parentId: null }]] as const) {
    act(() => row(10).props.onDragStart(event(y)));
    const dest = target ? row(target) : view.root.findByType('nav').findAllByType('button')[0];
    await act(async () => dest.props.onDrop(event(y)));
    expect(moveBrowserBookmark).toHaveBeenLastCalledWith(10, expected);
  }
  expect(reload).toHaveBeenCalledTimes(3);
});

it('rejects a cyclic folder move, self drop and stale target and resolves paths in tree order', () => {
  const index = indexBookmarks(bookmarks);
  expect(bookmarkFolderPath(bookmarks, 30).map(item => item.id)).toEqual([20, 30]);
  expect(bookmarkMoveTarget(index, 20, { id: 30, position: 'inside' })).toBeNull();
  expect(bookmarkMoveTarget(index, 20, { id: 10, position: 'after' })).toBeNull();
  expect(bookmarkMoveTarget(index, 20, { id: 20, position: 'before' })).toBeNull();
  expect(bookmarkMoveTarget(index, 20, { id: 999, position: 'after' })).toBeNull();
});

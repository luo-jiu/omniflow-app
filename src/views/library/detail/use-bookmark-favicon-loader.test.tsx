import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { afterEach, expect, it, vi } from 'vitest';
import { resolveBrowserBookmarkFavicon, updateBrowserBookmark, type BrowserBookmarkItem } from '@/features/embedded-browser/services/browser-bookmark.api';
import { useBookmarkFaviconLoader, type ObserveBookmarkIcon } from './use-bookmark-favicon-loader';
import type { BookmarkIconDisplayEntry } from './bookmark-visual-helpers';

vi.mock('@/features/embedded-browser/services/browser-bookmark.api', () => ({
  resolveBrowserBookmarkFavicon: vi.fn(), updateBrowserBookmark: vi.fn(),
}));
vi.mock('@/features/embedded-browser/services/favicon-cache', () => ({ cacheResolvedFaviconDataUrl: vi.fn() }));
afterEach(() => vi.resetAllMocks());

const links: BrowserBookmarkItem[] = Array.from({ length: 80 }, (_, id) => ({
  kind: 'url', id, ownerUserId: 22, sortOrder: id, title: String(id), url: `https://example.test/${id}`,
}));
const tree: BrowserBookmarkItem[] = [{ kind: 'folder', id: 81, title: 'Nested', sortOrder: 0, ownerUserId: 22, children: links }];

function setup(items = tree) {
  let observe!: ObserveBookmarkIcon;
  const setBookmarks = vi.fn();
  const setIcons = vi.fn();
  function Host({ owner }: { owner: string }) {
    observe = useBookmarkFaviconLoader(owner, items, setBookmarks, setIcons);
    return null;
  }
  let view!: ReactTestRenderer;
  act(() => { view = create(<Host owner="user:22" />); });
  // 初次挂载会清理已失效的图标。下面仅记录可见行触发的写入。
  setIcons.mockClear();
  const row = (item: BrowserBookmarkItem) => {
    let report!: (entries: { isIntersecting: boolean }[]) => void;
    class Observer {
      constructor(cb: typeof report) { report = cb; }
      observe() {}
      disconnect() {}
    }
    const element = { ownerDocument: { defaultView: { IntersectionObserver: Observer } } } as unknown as HTMLElement;
    const remove = observe(element, item);
    return { reveal: () => report([{ isIntersecting: true }]), remove };
  };
  return { row, setBookmarks, setIcons, switchOwner: (owner: string) => act(() => view.update(<Host owner={owner} />)), unmount: () => act(() => view.unmount()) };
}

it('resolves visible deep bookmarks past 24 failures, bounds simultaneous reads and drops offscreen work', async () => {
  const host = setup();
  const reads = new Map<number, () => void>();
  vi.mocked(resolveBrowserBookmarkFavicon).mockImplementation(item => new Promise(resolve => {
    reads.set(item.id, () => resolve({ dataUrl: item.id === 79 ? 'data:image/png,fixture' : '', iconUrl: '' }));
  }));
  const rows = links.map(host.row);
  expect(reads.size).toBe(0);
  // A duplicate rendered in another window shares the in-flight request for this bookmark.
  const duplicate = host.row(links[0]);
  for (const row of rows.slice(0, 30)) row.reveal();
  duplicate.reveal();
  rows[79].reveal();
  expect([...reads.keys()]).toEqual([0, 1, 2]);
  rows[5].remove();
  for (const finish of reads.values()) { finish(); await new Promise(resolve => setTimeout(resolve, 0)); }
  expect(reads.has(5)).toBe(false);
  expect(reads.has(79)).toBe(true);
  expect(vi.mocked(resolveBrowserBookmarkFavicon).mock.calls.filter(([item]) => item.id === 0)).toHaveLength(1);
  expect(host.setIcons.mock.calls[0][0]({})[79].dataUrl).toBe('data:image/png,fixture');
  host.unmount();
});

it('shares a concurrent request between two bookmarks for the same URL and fills both rows', async () => {
  const first = links[0];
  const second = { ...first, id: 99 };
  const host = setup([first, second]);
  vi.mocked(resolveBrowserBookmarkFavicon).mockResolvedValue({ dataUrl: 'data:image/png,same', iconUrl: '' });
  host.row(first).reveal();
  host.row(second).reveal();
  await new Promise(resolve => setTimeout(resolve, 0));
  expect(resolveBrowserBookmarkFavicon).toHaveBeenCalledTimes(1);
  const icons = host.setIcons.mock.calls.reduce<Record<number, BookmarkIconDisplayEntry>>((entries, [update]) => update(entries), {});
  expect(icons[0]).toEqual(icons[99]);
  expect(icons[99].dataUrl).toBe('data:image/png,same');
  host.unmount();
});

it('drops old-account favicon results before caching or writing the source URL', async () => {
  const host = setup();
  let finish!: () => void;
  vi.mocked(resolveBrowserBookmarkFavicon).mockReturnValue(new Promise(resolve => {
    finish = () => resolve({ dataUrl: 'data:image/png,fixture', iconUrl: 'https://example.test/icon.png' });
  }));
  host.row(links[79]).reveal();
  host.switchOwner('user:44');
  host.switchOwner('user:22');
  finish();
  await new Promise(resolve => setTimeout(resolve, 0));
  expect(host.setIcons).not.toHaveBeenCalled();
  expect(updateBrowserBookmark).not.toHaveBeenCalled();
  host.unmount();
});

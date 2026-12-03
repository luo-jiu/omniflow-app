import { act, create } from 'react-test-renderer';
import { expect, it, vi } from 'vitest';
import type { BrowserBookmarkItem } from '@/features/embedded-browser/services/browser-bookmark.api';
import { matchBrowserBookmark } from '@/features/embedded-browser/services/browser-bookmark.api';
import { useBrowserToolbarBookmark } from './browser-toolbar-bookmark';

vi.mock('@/features/embedded-browser/services/browser-bookmark.api', () => ({
  matchBrowserBookmark: vi.fn(async () => ({ matched: false })),
}));

it('matches private visits against the stored key locally and continues to fetch ordinary matches', async () => {
  const bookmark: BrowserBookmarkItem = { id: 11, title: 'Saved download', ownerUserId: 1, sortOrder: 0, kind: 'url',
    url: 'https://fixture.test/download/', urlMatchKey: 'https://fixture.test/download' };
  const tree = [{ ...bookmark, id: 36 }, { ...bookmark, id: 12, kind: 'folder' as const, children: [bookmark] }];
  function Star({ url }: { url: string }) {
    const match = useBrowserToolbarBookmark(url, tree);
    return <span>{match.bookmark?.id ?? '-'}</span>;
  }
  const privateUrl = 'https://fixture.test/download/?X-Amz-Signature=fixture#part';
  const view = create(<Star url={privateUrl} />);
  try {
    await act(async () => {});
    expect(view.root.findByType('span').children).toEqual(['11']);
    for (const url of ['https://fixture.test/oauth/callback?code=x', 'https://user:pw@fixture.test/download', 'file:///fixture']) {
      await act(async () => view.update(<Star url={url} />));
      expect(view.root.findByType('span').children).toEqual(['-']);
    }
    expect(matchBrowserBookmark).not.toHaveBeenCalled();
    const ordinary = 'https://fixture.test/video?id=15&q=search';
    await act(async () => view.update(<Star url={ordinary} />));
    expect(matchBrowserBookmark).toHaveBeenCalledWith(ordinary);
  } finally { view.unmount(); }
});

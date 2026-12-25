import { useCallback, useEffect, useRef, useState } from 'react';
import { getDefaultBookmarkTitle, getPersistableBookmarkIconUrl } from '@/features/embedded-browser/bookmarks/tree';
import {
  createBrowserBookmark, deleteBrowserBookmark, fetchBrowserBookmarkTree, matchBrowserBookmark,
  moveBrowserBookmark, updateBrowserBookmark, type BrowserBookmarkItem, type BrowserBookmarkMatchResult,
} from '@/features/embedded-browser/services/browser-bookmark.api';
import { getBookmarkIconDisplaySignature, type BookmarkIconDisplayEntry } from './bookmark-visual-helpers';
import { getBrowserContentTitle } from './browser-tabs';
import { useBrowserToolbarBookmark } from './browser-toolbar-bookmark';
import { useBookmarkFaviconLoader } from './use-bookmark-favicon-loader';
import type { BrowserTab } from './workspace-state';

// 主窗口与拆出的浏览器窗口共用同一棵书签树和图标，各窗口仍按自己的活动地址匹配星标。
export function useWorkspaceBookmarks(
  activeTab: BrowserTab | null,
  faviconCacheOwnerKey: string,
  onLoadError: (error: unknown) => void,
) {
  const [bookmarks, setBookmarks] = useState<BrowserBookmarkItem[]>([]);
  const [icons, setIcons] = useState<Record<number, BookmarkIconDisplayEntry>>({});
  const requestVersion = useRef(0);
  const lastIconSync = useRef('');
  const bookmarkMatch = useBrowserToolbarBookmark(activeTab?.url ?? '', bookmarks);
  const observeIcon = useBookmarkFaviconLoader(faviconCacheOwnerKey, bookmarks, setBookmarks, setIcons);

  const reloadBookmarks = useCallback(async () => {
    const version = ++requestVersion.current;
    try {
      const tree = await fetchBrowserBookmarkTree();
      if (version === requestVersion.current) setBookmarks(tree);
    } catch (error) {
      if (version === requestVersion.current) onLoadError(error);
    }
  }, [onLoadError]);

  useEffect(() => {
    void reloadBookmarks();
    return () => { requestVersion.current += 1; };
  }, [reloadBookmarks]);

  const getDisplayIcon = useCallback((item: BrowserBookmarkItem) => {
    const entry = icons[item.id];
    return entry && entry.signature === getBookmarkIconDisplaySignature(item) ? entry : undefined;
  }, [icons]);

  const invalidateDisplayIcon = useCallback((id: number) => {
    setIcons(current => {
      if (!current[id]) return current;
      const next = { ...current };
      delete next[id];
      return next;
    });
  }, []);

  const changeBrowserBookmark = useCallback(async (tab: BrowserTab, match: BrowserBookmarkMatchResult) => {
    const current = await matchBrowserBookmark(tab.url);
    // 其他窗口可能刚改过相同网址。星标或目标已变时只刷新，不替用户修改另一条书签。
    if (current.matched !== match.matched || current.bookmark?.id !== match.bookmark?.id) {
      await reloadBookmarks();
      return null;
    }
    if (current.bookmark && current.matched) {
      await deleteBrowserBookmark(current.bookmark.id);
      await reloadBookmarks();
      return null;
    }
    const created = await createBrowserBookmark({
      kind: 'url', url: tab.url, title: getDefaultBookmarkTitle(tab.url, getBrowserContentTitle(tab)),
      iconUrl: getPersistableBookmarkIconUrl(tab.iconSourceUrl) || null,
    });
    const dataUrl = tab.iconUrl;
    if (dataUrl) {
      setIcons(previous => ({ ...previous, [created.id]: { dataUrl, signature: getBookmarkIconDisplaySignature(created) } }));
    }
    await reloadBookmarks();
    return created;
  }, [reloadBookmarks]);

  const moveSavedBookmark = useCallback(async (id: number, parentId: number | null) => {
    await moveBrowserBookmark(id, { parentId });
    await reloadBookmarks();
  }, [reloadBookmarks]);

  useEffect(() => {
    const bookmark = bookmarkMatch.bookmark;
    if (!bookmarkMatch.matched || !bookmark?.id) return;
    const dataUrl = String(activeTab?.iconUrl || '').trim();
    const iconUrl = getPersistableBookmarkIconUrl(activeTab?.iconSourceUrl);
    if (dataUrl) {
      const signature = getBookmarkIconDisplaySignature(bookmark);
      setIcons(current => {
        const entry = current[bookmark.id];
        return entry?.dataUrl === dataUrl && entry.signature === signature
          ? current : { ...current, [bookmark.id]: { dataUrl, signature } };
      });
    }
    if (!iconUrl || bookmark.iconUrl === iconUrl) return;
    const key = `${bookmark.id}:${iconUrl}`;
    if (lastIconSync.current === key) return;
    lastIconSync.current = key;
    void updateBrowserBookmark(bookmark.id, { iconUrl }).then(() => {
      const signature = getBookmarkIconDisplaySignature({ iconUrl, url: bookmark.url });
      setIcons(current => {
        const entry = current[bookmark.id];
        return !entry?.dataUrl || entry.signature === signature
          ? current : { ...current, [bookmark.id]: { ...entry, signature } };
      });
      void reloadBookmarks();
    }).catch(() => undefined);
  }, [activeTab?.iconSourceUrl, activeTab?.iconUrl, bookmarkMatch, reloadBookmarks]);

  return {
    bookmarkMatch, changeBrowserBookmark, moveSavedBookmark,
    sharedBookmarkBar: { bookmarks, observeIcon, getDisplayIcon, faviconCacheOwnerKey, reloadBookmarks, invalidateDisplayIcon },
  };
}

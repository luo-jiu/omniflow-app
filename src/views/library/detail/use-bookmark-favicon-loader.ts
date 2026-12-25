import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import type { Dispatch, SetStateAction } from 'react';
import { collectURLBookmarkItems, getPersistableBookmarkIconUrl, replaceBookmarkIconInTree } from '@/features/embedded-browser/bookmarks/tree';
import { resolveBrowserBookmarkFavicon, updateBrowserBookmark, type BrowserBookmarkItem } from '@/features/embedded-browser/services/browser-bookmark.api';
import { cacheResolvedFaviconDataUrl } from '@/features/embedded-browser/services/favicon-cache';
import { getBookmarkIconDisplaySignature, type BookmarkIconDisplayEntry } from './bookmark-visual-helpers';

export type ObserveBookmarkIcon = (element: HTMLElement, item: BrowserBookmarkItem) => () => void;

export function useBookmarkFaviconLoader(
  ownerKey: string,
  bookmarks: BrowserBookmarkItem[],
  setBookmarks: Dispatch<SetStateAction<BrowserBookmarkItem[]>>,
  setIcons: Dispatch<SetStateAction<Record<number, BookmarkIconDisplayEntry>>>,
): ObserveBookmarkIcon {
  const owner = useMemo(() => ({ key: ownerKey }), [ownerKey]);
  const current = useRef<{ owner: typeof owner; items: Map<number, BrowserBookmarkItem> }>();
  useLayoutEffect(() => {
    current.current = { owner, items: new Map(collectURLBookmarkItems(bookmarks).map(item => [item.id, item])) };
    return () => { current.current = undefined; };
  }, [bookmarks, owner]);

  // 布局阶段已按 URL 书签建立索引。树变更后才清理失效图标，账号切换不额外清理。
  useEffect(() => {
    const items = current.current?.items;
    if (!items) return;
    setIcons(icons => {
      let changed = false;
      const next: Record<number, BookmarkIconDisplayEntry> = {};
      for (const [key, entry] of Object.entries(icons)) {
        const id = Number(key);
        if (items.has(id)) next[id] = entry;
        else changed = true;
      }
      return changed ? next : icons;
    });
  }, [bookmarks, setIcons]);

  return useMemo(() => {
    const waiting = new Map<HTMLElement, BrowserBookmarkItem>();
    const inFlight = new Set<string>();
    const requests = new Map<string, ReturnType<typeof resolveBrowserBookmarkFavicon>>();
    const ownerId = /^user:(\d+)$/.exec(owner.key)?.[1];
    const isCurrent = (item: BrowserBookmarkItem) => {
      const entry = current.current?.items.get(item.id);
      return current.current?.owner === owner && (!ownerId || Number(ownerId) === item.ownerUserId)
        && entry?.ownerUserId === item.ownerUserId
        && entry.url === item.url && entry.iconUrl === item.iconUrl;
    };
    async function load(item: BrowserBookmarkItem) {
      const sourceKey = JSON.stringify([item.url, item.iconUrl || '']);
      let request = requests.get(sourceKey);
      if (!request) {
        request = resolveBrowserBookmarkFavicon(item).finally(() => requests.delete(sourceKey));
        requests.set(sourceKey, request);
      }
      const result = await request;
      if (!isCurrent(item) || !result?.dataUrl) return;
      const { dataUrl } = result;
      const storeIcon = (signature: string) => setIcons(previous => ({ ...previous, [item.id]: { dataUrl, signature } }));
      cacheResolvedFaviconDataUrl({ ownerKey: owner.key, dataUrl, iconUrl: result.iconUrl || getPersistableBookmarkIconUrl(item.iconUrl), pageUrl: item.url });
      storeIcon(getBookmarkIconDisplaySignature(item));
      const iconUrl = getPersistableBookmarkIconUrl(result.iconUrl);
      if (!iconUrl || iconUrl === item.iconUrl) return;
      await updateBrowserBookmark(item.id, { iconUrl });
      if (!isCurrent(item)) return;
      storeIcon(getBookmarkIconDisplaySignature({ url: item.url, iconUrl }));
      setBookmarks(previous => replaceBookmarkIconInTree(previous, item.id, iconUrl));
    }
    function pump() {
      for (const [element, item] of waiting) {
        const key = `${item.id}:${getBookmarkIconDisplaySignature(item)}`;
        if (inFlight.has(key) || !isCurrent(item)) {
          waiting.delete(element);
          continue;
        }
        if (inFlight.size >= 3) continue;
        waiting.delete(element);
        inFlight.add(key);
        void load(item).catch(() => { /* Unavailable sites keep the fallback icon. */ }).finally(() => {
          inFlight.delete(key);
          pump();
        });
      }
    }
    return (element, item) => {
      const Observer = element.ownerDocument.defaultView?.IntersectionObserver;
      if (!Observer || !owner.key) return () => {};
      let observed = true;
      const observer = new Observer(([entry]) => {
        if (!observed) return;
        if (entry.isIntersecting) {
          waiting.set(element, item);
          pump();
        } else waiting.delete(element);
      });
      observer.observe(element);
      return () => { observed = false; observer.disconnect(); waiting.delete(element); };
    };
  }, [owner, setBookmarks, setIcons]);
}

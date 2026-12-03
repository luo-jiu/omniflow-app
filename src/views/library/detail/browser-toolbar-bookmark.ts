import { useEffect, useMemo, useState } from 'react';
import { browserHistoryUrl } from '@/shared/browser-history-url';
import { collectURLBookmarkItems } from '@/features/embedded-browser/bookmarks/tree';
import { matchBrowserBookmark, type BrowserBookmarkItem, type BrowserBookmarkMatchResult } from '@/features/embedded-browser/services/browser-bookmark.api';

const emptyMatch: BrowserBookmarkMatchResult = { matched: false, bookmark: null };

function bookmarkMatchKey(raw: string) {
  try {
    const url = new URL(raw);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
    url.search = '';
    url.hash = '';
    return url.href.replace(/\/+$/, '');
  } catch { return null; }
}

function matchStoredBookmark(url: string, tree: BrowserBookmarkItem[]): BrowserBookmarkMatchResult {
  const key = bookmarkMatchKey(url);
  if (!key) return emptyMatch;
  let first: BrowserBookmarkItem | null = null;
  // The server ignores query/fragment/trailing slashes and returns the lowest matching ID.
  for (const item of collectURLBookmarkItems(tree)) {
    if ((item.urlMatchKey || bookmarkMatchKey(item.url!)) === key && (!first || item.id < first.id)) first = item;
  }
  return first ? { matched: true, bookmark: first } : emptyMatch;
}

export function useBrowserToolbarBookmark(url: string, bookmarks: BrowserBookmarkItem[]) {
  const [result, setResult] = useState({ url: '', match: emptyMatch });
  const localOnly = useMemo(() => !browserHistoryUrl(url), [url]);
  const localMatch = useMemo(() => localOnly && url ? matchStoredBookmark(url, bookmarks) : emptyMatch,
    [localOnly, url, bookmarks]);
  useEffect(() => {
    if (localOnly) return;
    let current = true;
    void matchBrowserBookmark(url).then(
      match => { if (current) setResult({ url, match }); },
      () => { if (current) setResult({ url, match: emptyMatch }); },
    );
    return () => { current = false; };
  }, [url, bookmarks, localOnly]);
  if (localOnly) return localMatch;
  return url && result.url === url ? result.match : emptyMatch;
}

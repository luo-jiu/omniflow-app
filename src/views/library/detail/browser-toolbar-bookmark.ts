import { useEffect, useState } from 'react';
import { matchBrowserBookmark, type BrowserBookmarkItem, type BrowserBookmarkMatchResult } from '@/features/embedded-browser/services/browser-bookmark.api';

const emptyMatch: BrowserBookmarkMatchResult = { matched: false, bookmark: null };

export function useBrowserToolbarBookmark(url: string, bookmarks: BrowserBookmarkItem[]) {
  const [result, setResult] = useState({ url: '', match: emptyMatch });
  useEffect(() => {
    if (!url) return;
    let current = true;
    void matchBrowserBookmark(url).then(
      match => { if (current) setResult({ url, match }); },
      () => { if (current) setResult({ url, match: emptyMatch }); },
    );
    return () => { current = false; };
  }, [url, bookmarks]);
  return url && result.url === url ? result.match : emptyMatch;
}

import React from 'react';
import { Toast } from '@douyinfe/semi-ui';
import { resolveBrowserFileMapping } from '@/features/browser-file-mappings/services/browser-file-mapping.api';
import { isURLBookmark } from '@/features/embedded-browser/bookmarks/tree';
import type { EmbeddedBrowserHandle } from '@/features/embedded-browser/components/EmbeddedBrowserPanel';
import { cacheResolvedFaviconDataUrl } from '@/features/embedded-browser/services/favicon-cache';
import { getFileLink } from '@/features/file-explorer/services/file.api';
import { isBrowserInternalTab } from '@/features/library-workspace/workspace-state';
import { normalizeWebUrl } from '@/shared/web-url';
import type { BrowserBookmarkBarProps } from '../BrowserBookmarkBar';
import { applyBrowserPageState, createEmptyBrowserTab, getBrowserContentTitle } from '../browser-tabs';
import { useBrowserAddressEditing } from '../use-browser-address-editing';
import type { useBrowserTabs } from './use-browser-tabs';

type Navigation = ReturnType<typeof useBrowserTabs>['navigation'];
type Switches = {
  setBrowserModeOpen: (open: true) => void;
  setWorkspaceDisplayMode: (mode: 'browser') => void;
  setSearchMode: (mode: 'web') => void;
};

export function normalizeBrowserUrl(input: string) {
  const trimmed = String(input || '').trim();
  if (!trimmed) return '';
  if (!/\s/.test(trimmed)) {
    if (/^[a-zA-Z][a-zA-Z\d+\-.]*:/.test(trimmed)) return trimmed;
    if (/^(localhost|(\d{1,3}\.){3}\d{1,3})(:\d+)?([/?#].*)?$/i.test(trimmed)) return 'http://' + trimmed;
    if (/^[^\s]+\.[^\s]+/.test(trimmed)) return 'https://' + trimmed;
  }
  return 'https://www.google.com/search?q=' + encodeURIComponent(trimmed);
}

export function browserErrorMessage(error: unknown) {
  return (error as { message?: string } | null)?.message;
}

export function useBrowserAddress(
  { activeBrowserTab, activeBrowserTabId, select, append, update, preferredPage, revealPage, layoutRef }: Navigation,
  { setBrowserModeOpen, setWorkspaceDisplayMode, setSearchMode }: Switches,
  initialInput: string,
  libraryId: number,
) {
  const browserRef = React.useRef<EmbeddedBrowserHandle | null>(null);
  const [browserInput, setBrowserInput] = React.useState(initialInput);
  const [bookmarkBarVisible, setBookmarkBarVisible] = React.useState(true);
  const { urlAtFocus, onEditingChange } = useBrowserAddressEditing(activeBrowserTab?.url ?? '', setBrowserInput);
  const lastPrimaryBrowserTab = React.useRef(activeBrowserTabId);
  React.useLayoutEffect(() => {
    if (lastPrimaryBrowserTab.current === activeBrowserTabId) return;
    lastPrimaryBrowserTab.current = activeBrowserTabId;
    setBrowserInput(activeBrowserTab?.url ?? '');
    setBookmarkBarVisible(Boolean(activeBrowserTab && !isBrowserInternalTab(activeBrowserTab) && !activeBrowserTab.url));
  }, [activeBrowserTab, activeBrowserTabId]);

  const showWeb = React.useCallback(() => {
    setBrowserModeOpen(true);
    setWorkspaceDisplayMode('browser');
    setSearchMode('web');
  }, [setBrowserModeOpen, setSearchMode, setWorkspaceDisplayMode]);

  const openWebUrl = React.useCallback((input: string, windowId = 'main') => {
    const url = normalizeWebUrl(input);
    if (!url) return;
    const next = createEmptyBrowserTab();
    append({ ...next.tab, title: url, url });
    select(next.id, windowId);
    if (windowId !== 'main') return;
    setBrowserModeOpen(true);
    setBookmarkBarVisible(false);
    setWorkspaceDisplayMode('browser');
    setBrowserInput(url);
    setSearchMode('web');
  }, [append, select, setBrowserModeOpen, setSearchMode, setWorkspaceDisplayMode]);

  const createTab = React.useCallback((windowId = 'main', showWorkspace = true) => {
    const next = createEmptyBrowserTab();
    append(next.tab);
    select(next.id, windowId);
    if (windowId === 'main' && showWorkspace) {
      setBrowserModeOpen(true);
      setBookmarkBarVisible(true);
      setWorkspaceDisplayMode('browser');
      setBrowserInput('');
      setSearchMode('web');
    }
    return next.id;
  }, [append, select, setBrowserModeOpen, setSearchMode, setWorkspaceDisplayMode]);

  const openEmbeddedBrowser = React.useCallback(() => {
    if (!activeBrowserTab) {
      createTab();
      return;
    }
    setBrowserModeOpen(true);
    setBookmarkBarVisible(!isBrowserInternalTab(activeBrowserTab) && !activeBrowserTab.url);
    setWorkspaceDisplayMode('browser');
    setBrowserInput(activeBrowserTab.url);
  }, [activeBrowserTab, createTab, setBrowserModeOpen, setWorkspaceDisplayMode]);

  const revealBrowserMedia = React.useCallback((tabId: string) => {
    const tab = revealPage(tabId);
    if (!tab) return;
    setBrowserModeOpen(true);
    setWorkspaceDisplayMode('browser');
    setBookmarkBarVisible(false);
    setBrowserInput(tab.url);
    setSearchMode('web');
  }, [revealPage, setBrowserModeOpen, setSearchMode, setWorkspaceDisplayMode]);

  const openBookmarkURL = React.useCallback<BrowserBookmarkBarProps['onOpen']>((item) => {
    if (!isURLBookmark(item)) return;
    const url = normalizeBrowserUrl(item.url || '');
    if (!url) {
      Toast.warning('当前书签缺少有效网址');
      return;
    }
    const existing = preferredPage();
    const titleSource = item.title ? 'bookmark' : 'url';
    const patch = { title: item.title || url, titleSource, url } as const;
    if (existing) {
      update(existing, tab => ({ ...tab, ...patch }));
      select(existing);
    } else {
      const next = createEmptyBrowserTab();
      append({ ...next.tab, ...patch });
      select(next.id);
    }
    setBrowserInput(url);
    setBrowserModeOpen(true);
    setBookmarkBarVisible(false);
    setWorkspaceDisplayMode('browser');
    setSearchMode('web');
    // New guests load their initial URL on mount. An existing one may have lost focus by the next frame.
    if (existing) window.requestAnimationFrame(() => {
      if (layoutRef.current.windows.main.activeId === existing) browserRef.current?.navigate(existing, url);
    });
  }, [append, layoutRef, preferredPage, select, setBrowserModeOpen, setSearchMode, setWorkspaceDisplayMode, update]);

  const submitBrowserDraft = React.useCallback((draft: string) => {
    const url = normalizeBrowserUrl(draft);
    if (!url) return;
    const id = preferredPage() ?? createTab();
    setBrowserInput(url);
    setBrowserModeOpen(true);
    setBookmarkBarVisible(false);
    setWorkspaceDisplayMode('browser');
    update(id, tab => {
      const title = getBrowserContentTitle(tab);
      return { ...tab, kind: 'page', url, title: title || url, titleSource: title ? tab.titleSource ?? 'page' : 'url' };
    });
    browserRef.current?.navigate(id, url);
  }, [createTab, preferredPage, setBrowserModeOpen, setWorkspaceDisplayMode, update]);

  const handleOpenFileInBrowser = React.useCallback(async (payload: { fileExt: string; fileName: string; nodeId: number }) => {
    const normalizedExt = String(payload.fileExt || '').trim().replace(/^\./, '').toLowerCase();
    if (!normalizedExt) {
      Toast.warning('当前文件缺少后缀映射信息');
      return;
    }
    try {
      const mapping = await resolveBrowserFileMapping(normalizedExt);
      let sourceUrl: string;
      try {
        sourceUrl = await getFileLink(payload.nodeId, libraryId, 300);
      } catch (error) {
        Toast.error(browserErrorMessage(error) || '获取文件链接失败，请刷新后重试');
        return;
      }
      const next = createEmptyBrowserTab();
      append({ ...next.tab, title: payload.fileName, url: mapping.siteUrl }, { fileName: payload.fileName, sourceUrl });
      select(next.id);
      showWeb();
      setBrowserInput(mapping.siteUrl);
    } catch (error) {
      const message = browserErrorMessage(error);
      if (String(message || '').includes('resource not found')) {
        Toast.warning(`未找到 .${normalizedExt} 的浏览器打开映射，请先到设置中配置`);
        return;
      }
      Toast.error(message || '在浏览器打开失败');
    }
  }, [append, libraryId, select, showWeb]);

  const reloadBrowser = React.useCallback(() => {
    if (!activeBrowserTab?.url) {
      setBrowserInput('');
      setBookmarkBarVisible(true);
    }
    browserRef.current?.reload();
  }, [activeBrowserTab?.url]);

  return {
    browserInput, openWebUrl, openEmbeddedBrowser, revealBrowserMedia, handleOpenFileInBrowser,
    pageState: { activeBrowserTabId, update, setBrowserInput, urlAtFocus },
    controls: {
      browserRef, browserInput, setBrowserInput, bookmarkBarVisible, setBookmarkBarVisible, onEditingChange,
      openBookmarkURL, reloadBrowser, submitBrowserDraft, createTab, showWeb, activeBrowserTab, activeBrowserTabId, openWebUrl,
    },
  };
}

export function useBrowserFaviconOwner(id: unknown, username?: string) {
  return React.useMemo(() => {
    const userId = Number(id);
    if (Number.isFinite(userId) && userId > 0) return `user:${userId}`;
    const name = String(username || '').trim();
    return name ? `user:${name}` : '';
  }, [id, username]);
}

export function useBrowserPageState(
  { activeBrowserTabId, update, setBrowserInput, urlAtFocus }: ReturnType<typeof useBrowserAddress>['pageState'],
  faviconCacheOwnerKey: string,
) {
  React.useEffect(() => window.electronEmbeddedBrowser.onStateChange(payload => {
    if (!payload.tabId) return;
    if (payload.details === 'page-favicon-updated' && payload.iconUrl) {
      cacheResolvedFaviconDataUrl({
        ownerKey: faviconCacheOwnerKey,
        dataUrl: payload.iconUrl,
        iconUrl: payload.iconSourceUrl,
        pageUrl: payload.url,
      });
    }
    update(payload.tabId, tab => applyBrowserPageState(tab, payload));
    if (urlAtFocus.current === null && payload.tabId === activeBrowserTabId && payload.state === 'ready' && payload.url) {
      setBrowserInput(payload.url);
    }
  }), [activeBrowserTabId, faviconCacheOwnerKey, setBrowserInput, update, urlAtFocus]);
}

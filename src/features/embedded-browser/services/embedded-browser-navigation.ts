import type { BrowserPageTabEvent } from '@/shared/browser-page-tab';
import { normalizeWebUrl } from '@/shared/web-url';

/** Forward shell navigation requests to the active workspace's tab owner. */
export function subscribeWebUrlRequests(listener: (url: string) => void): () => void {
  return window.electronEmbeddedBrowser?.onOpenWebUrl?.((payload) => {
    const url = normalizeWebUrl(payload?.url);
    if (url) listener(url);
  }) ?? (() => undefined);
}

export function subscribeBrowserHistoryShortcut(listener: (tabId: string) => void): () => void {
  return window.electronEmbeddedBrowser?.history?.onOpen(listener) ?? (() => undefined);
}

export function subscribeBrowserPageTabs(listener: (event: BrowserPageTabEvent) => void): () => void {
  return window.electronEmbeddedBrowser?.onPageTab?.(event => {
    if (!event || typeof event.tabId !== 'string' || !event.tabId.trim()) return;
    if (event.type === 'close') {
      listener(event);
      return;
    }
    if (event.type !== 'open' || typeof event.sourceTabId !== 'string' || !event.sourceTabId.trim()
      || event.sourceTabId === event.tabId || typeof event.background !== 'boolean') return;
    const url = event.url === 'about:blank' ? event.url : normalizeWebUrl(event.url);
    if (url) listener({ ...event, url });
  }) ?? (() => undefined);
}

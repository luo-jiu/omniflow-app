import type { BrowserHistoryBridge } from '@/shared/browser-history';

export function browserHistory(): BrowserHistoryBridge {
  const bridge = window.electronEmbeddedBrowser?.history;
  if (!bridge) throw new Error('Browser history unavailable');
  return bridge;
}

export function onBrowserHistoryChanged(listener: Parameters<BrowserHistoryBridge['onChanged']>[0]) {
  return window.electronEmbeddedBrowser?.history?.onChanged(listener);
}

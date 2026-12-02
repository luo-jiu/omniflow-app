import {
  BROWSER_SETTINGS_TAB_ID,
} from './layout-constants';
import type { BrowserTab } from './workspace-state';
import type { EmbeddedBrowserStatePayload } from '../../../../electron/service/embedded-browser/contracts/tab-state';

function createBrowserTabId() {
  return `browser-tab:${crypto.randomUUID()}`;
}

export function createBrowserTab(): BrowserTab {
  return {
    canGoBack: false,
    canGoForward: false,
    id: createBrowserTabId(),
    kind: 'page',
    title: '新标签页',
    url: '',
  };
}

export function createBrowserSettingsTab(): BrowserTab {
  return {
    canGoBack: false,
    canGoForward: false,
    id: `${BROWSER_SETTINGS_TAB_ID}:${crypto.randomUUID()}`,
    kind: 'settings',
    title: '设置',
    url: '',
  };
}

export function isBrowserSettingsTab(tab: BrowserTab | null | undefined) {
  return tab?.kind === 'settings';
}

export function applyBrowserPageState(tab: BrowserTab, payload: EmbeddedBrowserStatePayload): BrowserTab {
  return {
    ...tab,
    canGoBack: payload.canGoBack ?? tab.canGoBack,
    canGoForward: payload.canGoForward ?? tab.canGoForward,
    iconSourceUrl: payload.iconSourceUrl ?? tab.iconSourceUrl,
    iconUrl: payload.iconUrl ?? tab.iconUrl,
    isLoading: payload.isLoading ?? tab.isLoading,
    title: payload.title || tab.title || tab.url || '新标签页',
    url: payload.url ?? tab.url,
  };
}

export function updateBrowserTabList(
  tabs: BrowserTab[],
  tabId: string,
  updater: (tab: BrowserTab) => BrowserTab,
) {
  return tabs.map((tab) => (tab.id === tabId ? updater(tab) : tab));
}

export function createEmptyBrowserTab() {
  const nextTab = createBrowserTab();
  return {
    id: nextTab.id,
    tab: nextTab,
  };
}

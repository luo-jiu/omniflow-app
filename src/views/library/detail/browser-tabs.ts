import {
  BROWSER_SETTINGS_TAB_ID,
} from './layout-constants';
import type { BrowserTab } from './workspace-state';
import type { EmbeddedBrowserStatePayload } from '../../../../electron/service/embedded-browser/contracts/tab-state';
import type { Translate } from '@/shared/i18n';

function createBrowserTabId() {
  return `browser-tab:${crypto.randomUUID()}`;
}

export function createBrowserTab(): BrowserTab {
  return {
    canGoBack: false,
    canGoForward: false,
    id: createBrowserTabId(),
    kind: 'page',
    title: '',
    titleSource: 'system',
    url: '',
  };
}

export function createBrowserSettingsTab(): BrowserTab {
  return {
    canGoBack: false,
    canGoForward: false,
    id: `${BROWSER_SETTINGS_TAB_ID}:${crypto.randomUUID()}`,
    kind: 'settings',
    title: '',
    titleSource: 'system',
    url: '',
  };
}

export function isBrowserSettingsTab(tab: BrowserTab | null | undefined) {
  return tab?.kind === 'settings';
}

export function applyBrowserPageState(tab: BrowserTab, payload: EmbeddedBrowserStatePayload): BrowserTab {
  const url = payload.url ?? tab.url;
  const systemTitle = payload.titleSource === 'system' && !url;
  return {
    ...tab,
    canGoBack: payload.canGoBack ?? tab.canGoBack,
    canGoForward: payload.canGoForward ?? tab.canGoForward,
    iconSourceUrl: payload.iconSourceUrl ?? tab.iconSourceUrl,
    iconUrl: payload.iconUrl ?? tab.iconUrl,
    isLoading: payload.isLoading ?? tab.isLoading,
    title: systemTitle ? '' : payload.title || tab.title,
    titleSource: systemTitle ? 'system' : payload.title ? 'page' : tab.titleSource,
    url,
  };
}

export function getBrowserContentTitle(tab: BrowserTab | null | undefined): string | undefined {
  if (!tab || tab.kind === 'settings' || tab.titleSource === 'system' || tab.titleSource === 'url') return undefined;
  return tab.title || undefined;
}

export function getBrowserTabTitle(tab: BrowserTab, t: Translate): string {
  if (isBrowserSettingsTab(tab)) return t('browser.settings.title');
  return getBrowserContentTitle(tab) || tab.url || t('browser.tab.blank');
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

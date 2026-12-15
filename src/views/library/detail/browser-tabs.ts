import { isBrowserInternalTab, type BrowserTab, type BrowserInternalTabKind } from './workspace-state';
import { activateWorkspaceTab, locateWorkspaceTab, openWorkspaceContent, type WorkspaceTabLayout } from '@/features/workspace-tabs/layout';
import type { EmbeddedBrowserStatePayload } from '../../../../electron/service/embedded-browser/contracts/tab-state';
import type { BrowserPageTabEvent } from '@/shared/browser-page-tab';
import type { Translate } from '@/shared/i18n';

function createBrowserTabId() {
  return `browser-tab:${crypto.randomUUID()}`;
}

export function createBrowserTab(id = createBrowserTabId()): BrowserTab {
  return {
    canGoBack: false,
    canGoForward: false,
    id,
    kind: 'page',
    title: '',
    titleSource: 'system',
    url: '',
  };
}

export function placeBrowserPageTab(layout: WorkspaceTabLayout, event: Extract<BrowserPageTabEvent, { type: 'open' }>) {
  const windowId = locateWorkspaceTab(layout, event.sourceTabId)?.windowId;
  if (!windowId) return null;
  const { activeId } = layout.windows[windowId];
  const nextLayout = openWorkspaceContent(layout, windowId, event.tabId);
  return {
    windowId,
    layout: event.background && activeId ? activateWorkspaceTab(nextLayout, windowId, activeId) : nextLayout,
    tab: { ...createBrowserTab(event.tabId), url: event.url, titleSource: 'url' } satisfies BrowserTab,
  };
}

export function createBrowserInternalTab(kind: BrowserInternalTabKind): BrowserTab {
  return {
    canGoBack: false,
    canGoForward: false,
    id: `browser-internal:${kind}:${crypto.randomUUID()}`,
    kind,
    title: '',
    titleSource: 'system',
    url: '',
  };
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
    isDiscarded: payload.state ? payload.details === 'memory-release' : tab.isDiscarded,
    title: systemTitle ? '' : payload.title || tab.title,
    titleSource: systemTitle ? 'system' : payload.title ? 'page' : tab.titleSource,
    url,
  };
}

export function getBrowserContentTitle(tab: BrowserTab | null | undefined): string | undefined {
  if (!tab || isBrowserInternalTab(tab) || tab.titleSource === 'system' || tab.titleSource === 'url') return undefined;
  return tab.title || undefined;
}

export function getBrowserTabTitle(tab: BrowserTab, t: Translate): string {
  if (tab.kind === 'history') return t('browser.history.title');
  if (tab.kind === 'settings') return t('browser.settings.title');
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

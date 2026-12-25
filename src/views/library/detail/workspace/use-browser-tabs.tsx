import React from 'react';
import { useBrowserMemoryPolicy } from '@/features/embedded-browser/use-browser-memory-saver';
import { forgetCapturePanelTab } from '@/features/embedded-browser/resources/model/capture-panel-session';
import { isBrowserInternalTab, type BrowserInternalTabKind, type BrowserTab, type LibraryDetailWorkspaceState } from '@/features/library-workspace/workspace-state';
import { locateWorkspaceTab, openWorkspaceContent, reconcileWorkspaceTabs } from '@/features/workspace-tabs/layout';
import { useWorkspaceTabWindows } from '@/features/workspace-tabs/use-workspace-tab-windows';
import { controlWorkspaceTabWindow } from '@/service/workspace-tab-windows';
import type { BrowserPageTabEvent } from '@/shared/browser-page-tab';
import BrowserSettingsWorkspace, { type BrowserSettingsSection } from '../BrowserSettingsWorkspace';
import { createBrowserInternalTab, placeBrowserPageTab, updateBrowserTabList } from '../browser-tabs';

type PendingFile = { fileName: string; sourceUrl: string };
type Settings = { section: BrowserSettingsSection | null; cookieUrl?: string };

export function useBrowserTabs(
  initial: Pick<LibraryDetailWorkspaceState, 'browserTabs' | 'activeBrowserTabId'>,
  primaryContentRef: React.RefObject<HTMLDivElement>,
  visible: boolean,
) {
  const [browserTabs, setBrowserTabs] = React.useState(initial.browserTabs);
  const [settings, setSettings] = React.useState<Record<string, Settings>>({});
  const [pending, setPending] = React.useState<Record<string, PendingFile>>({});
  const openedBrowserViews = React.useRef(new Set<string>());
  const { ids, browserDataById } = React.useMemo(() => {
    const ids: string[] = [];
    const browserDataById = new Map<string, BrowserTab>();
    for (const tab of browserTabs) {
      const id = tab.id;
      ids.push(id);
      browserDataById.set(id, tab);
    }
    return { ids, browserDataById };
  }, [browserTabs]);
  const closeContents = React.useRef<(ids: string[], closeNative?: boolean) => void>(() => {});
  const windows = useWorkspaceTabWindows(ids, initial.activeBrowserTabId,
    closing => closeContents.current(closing), ordered => {
      setBrowserTabs(current => {
        const sorted = new Map(current.map(tab => [tab.id, tab]));
        const moved = ordered.flatMap(id => sorted.has(id) ? [sorted.get(id)!] : []);
        const order = new Set(ordered);
        let i = 0;
        return current.map(tab => order.has(tab.id) ? moved[i++] : tab);
      });
    }, primaryContentRef);
  useBrowserMemoryPolicy(windows.layout, visible);
  const { current: layoutRef, change } = windows;
  const activeBrowserTabId = windows.layout.windows.main.activeId;
  // Cached IDs need not be unique. Activation uses the first match, navigation accepts any page.
  const uniqueIds = browserDataById.size === browserTabs.length;
  const activeBrowserTab = React.useMemo(() => {
    if (!activeBrowserTabId) return null;
    if (uniqueIds) return browserDataById.get(activeBrowserTabId) ?? null;
    return browserTabs.find(tab => tab.id === activeBrowserTabId) ?? null;
  }, [activeBrowserTabId, browserDataById, browserTabs, uniqueIds]);

  const preferredPage = React.useCallback(() => {
    const pages = uniqueIds ? null : new Set(browserTabs.filter(tab => !isBrowserInternalTab(tab)).map(tab => tab.id));
    const isPage = (id: string) => {
      if (pages) return pages.has(id);
      const tab = browserDataById.get(id);
      return tab && !isBrowserInternalTab(tab);
    };
    if (activeBrowserTabId && isPage(activeBrowserTabId)) return activeBrowserTabId;
    const items = layoutRef.current.windows.main.tabs;
    for (let i = items.length - 1; i >= 0; i--) {
      if (isPage(items[i].id)) return items[i].id;
    }
    return null;
  }, [activeBrowserTabId, browserDataById, browserTabs, layoutRef, uniqueIds]);

  const select = React.useCallback((id: string, windowId = 'main') => {
    change(layout => openWorkspaceContent(layout, windowId, id));
  }, [change]);
  const append = React.useCallback((tab: BrowserTab, file?: PendingFile) => {
    setBrowserTabs(previous => [...previous, tab]);
    if (file) setPending(previous => ({ ...previous, [tab.id]: file }));
  }, []);
  const update = React.useCallback((id: string, updater: (tab: BrowserTab) => BrowserTab) => {
    setBrowserTabs(previous => updateBrowserTabList(previous, id, updater));
  }, []);
  const clearPending = React.useCallback((id: string) => {
    setPending(previous => {
      if (!previous[id]) return previous;
      const next = { ...previous };
      delete next[id];
      return next;
    });
  }, []);

  const openInternal = React.useCallback((kind: BrowserInternalTabKind, windowId = 'main', section?: BrowserSettingsSection | null, cookieUrl?: string) => {
    const group = layoutRef.current.windows[windowId];
    if (!group) return false;
    const existing = group.tabs.find(item => browserDataById.get(item.id)?.kind === kind);
    const next = existing ? null : createBrowserInternalTab(kind);
    if (next) append(next);
    const id = existing?.id ?? next!.id;
    if (kind === 'settings' && section !== undefined) setSettings(current => ({ ...current, [id]: { section, cookieUrl } }));
    select(id, windowId);
    return windowId === 'main';
  }, [append, browserDataById, layoutRef, select]);

  const revealPage = React.useCallback((id: string) => {
    const tab = browserDataById.get(id);
    if (!tab || isBrowserInternalTab(tab)) return;
    const windowId = locateWorkspaceTab(layoutRef.current, id)?.windowId ?? 'main';
    select(id, windowId);
    if (windowId === 'main') return tab;
    controlWorkspaceTabWindow(windowId, 'focus');
  }, [browserDataById, layoutRef, select]);

  closeContents.current = (closingIds, closeNative = true) => {
    const closing = new Set(closingIds);
    change(layout => reconcileWorkspaceTabs(layout, Object.values(layout.windows)
      .flatMap(window => window.tabs.filter(tab => !closing.has(tab.id)).map(tab => tab.id))));
    for (const id of closing) {
      forgetCapturePanelTab(id);
      openedBrowserViews.current.delete(id);
      if (closeNative && !isBrowserInternalTab(browserDataById.get(id))) void window.electronEmbeddedBrowser.closeTab(id);
    }
    setBrowserTabs(prev => prev.filter(tab => !closing.has(tab.id)));
    setSettings(previous => Object.fromEntries(Object.entries(previous).filter(([id]) => !closing.has(id))));
    setPending(previous => Object.fromEntries(Object.entries(previous).filter(([id]) => !closing.has(id))));
  };

  const closeTab = React.useCallback((id: string, closeNative: boolean) => {
    const layout = layoutRef.current;
    const windowId = locateWorkspaceTab(layout, id)?.windowId;
    if (!windowId) return false;
    closeContents.current([id], closeNative);
    return windowId === 'main' && layout.windows.main.tabs.length === 1;
  }, [layoutRef]);

  const adopt = React.useCallback((event: Extract<BrowserPageTabEvent, { type: 'open' }>) => {
    const layout = layoutRef.current;
    if (locateWorkspaceTab(layout, event.tabId)) return false;
    const placed = placeBrowserPageTab(layout, event);
    if (!placed) {
      void window.electronEmbeddedBrowser.closeTab(event.tabId);
      return false;
    }
    // The main process owns navigation and has already created the guest.
    openedBrowserViews.current.add(event.tabId);
    append(placed.tab);
    change(() => placed.layout);
    return !event.background && placed.windowId === 'main';
  }, [append, change, layoutRef]);

  const tabsFor = (id: string) => (windows.layout.windows[id]?.tabs ?? []).flatMap(
    group => browserDataById.get(group.id) ?? [],
  );
  const renderSettings = (id: string) => <BrowserSettingsWorkspace section={settings[id]?.section ?? null} cookieUrl={settings[id]?.cookieUrl}
    onSectionChange={section => setSettings(previous => ({ ...previous, [id]: { section } }))} />;

  return {
    browserTabs, browserDataById, activeBrowserTabId,
    navigation: { activeBrowserTab, activeBrowserTabId, append, update, select, preferredPage, revealPage, layoutRef },
    panes: { tabsFor, renderSettings, openInternal, closeTab, adopt, select, update, layoutRef, openedBrowserViews, windows, pending, clearPending },
  };
}

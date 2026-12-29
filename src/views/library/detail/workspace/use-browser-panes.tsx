import React from 'react';
import { Toast } from '@douyinfe/semi-ui';
import AuxiliaryBrowserWindow from '../AuxiliaryBrowserWindow';
import EmbeddedBrowserPanel from '@/features/embedded-browser/components/EmbeddedBrowserPanel';
import BrowserHistoryPage from '@/features/embedded-browser/history/BrowserHistoryPage';
import BrowserCredentialBars from '@/features/embedded-browser/passwords/components/BrowserCredentialBars';
import { subscribeBrowserHistoryShortcut, subscribeBrowserPageTabs } from '@/features/embedded-browser/services/embedded-browser-navigation';
import { BrowserSiteInfoButton } from '@/features/embedded-browser/site-info/BrowserSiteInfoButton';
import { isBrowserInternalTab, type WorkspaceDisplayMode } from '@/features/library-workspace/workspace-state';
import { locateWorkspaceTab } from '@/features/workspace-tabs/layout';
import { controlWorkspaceTabWindow } from '@/service/workspace-tab-windows';
import BrowserBookmarkBar from '../BrowserBookmarkBar';
import BrowserCaptureAside from '../BrowserCaptureAside';
import BrowserNavigationBar from '../BrowserNavigationBar';
import BrowserTabRail, { type BrowserRailProps } from '../BrowserTabRail';
import BrowserToolbarActions from '../BrowserToolbarActions';
import BrowserWorkspaceDownloads from '../BrowserWorkspaceDownloads';
import { getBrowserContentTitle } from '../browser-tabs';
import { SIDE_PANEL_COLLAPSE_ANIMATION_MS, loadBrowserResourcePanelWidth, saveBrowserResourcePanelWidth } from '../layout-constants';
import { BrowserWorkspace, BrowserWorkspaceMain } from '../layout-styles';
import { useBrowserHistoryShortcut } from '../use-browser-history-shortcut';
import { useWorkspaceBookmarks } from '../use-workspace-bookmarks';
import { browserErrorMessage, normalizeBrowserUrl, type useBrowserAddress } from './use-browser-address';
import type { useBrowserTabs } from './use-browser-tabs';

type Panes = ReturnType<typeof useBrowserTabs>['panes'];
type Controls = ReturnType<typeof useBrowserAddress>['controls'];
type CaptureProps = Pick<React.ComponentProps<typeof BrowserCaptureAside>,
  'onRefreshDirectory' | 'onOpenHlsDownloadWorkspace' | 'onOpenMpdDownloadWorkspace' | 'onOpenMediaProcessing' | 'savePreferenceKey'>;
type AuxiliaryProps = Pick<React.ComponentProps<typeof AuxiliaryBrowserWindow>,
  'toolOwner' | 'onRefreshDirectory' | 'downloadPreferenceKey' | 'onRevealDownload' | 'rootNodeId'>;
type DownloadProps = Pick<React.ComponentProps<typeof BrowserWorkspaceDownloads>, 'preferenceKey' | 'onReveal' | 'onImportSuccess'>;

function showBookmarkLoadError(error: unknown) {
  Toast.error(browserErrorMessage(error) || '书签加载失败');
}

export function useBrowserCapture(libraryId: number, initialVisible?: boolean) {
  const [visible, setVisible] = React.useState(Boolean(initialVisible));
  const [width, setWidth] = React.useState(() => loadBrowserResourcePanelWidth(libraryId));
  const toggle = React.useCallback(() => setVisible(current => !current), []);
  const restoreWidth = React.useCallback(() => setWidth(loadBrowserResourcePanelWidth(libraryId)), [libraryId]);
  const resize = (next: number) => {
    setWidth(next);
    saveBrowserResourcePanelWidth(libraryId, next);
  };
  return { visible, width, toggle, restoreWidth, resize };
}

function useBrowserPageCommands(
  { openInternal, closeTab, adopt, layoutRef, windows }: Panes,
  { createTab, showWeb }: Controls,
  mode: WorkspaceDisplayMode,
) {
  const openBrowserInternalPage = React.useCallback((...args: Parameters<typeof openInternal>) => {
    if (openInternal(...args)) showWeb();
  }, [openInternal, showWeb]);
  const openMainHistory = React.useCallback(() => openBrowserInternalPage('history'), [openBrowserInternalPage]);
  useBrowserHistoryShortcut(mode === 'browser' ? window : null, openMainHistory, windows.primaryContentRef);
  React.useEffect(() => subscribeBrowserHistoryShortcut(tabId => {
    const layout = layoutRef.current;
    const windowId = locateWorkspaceTab(layout, tabId)?.windowId;
    if (!windowId || layout.windows[windowId]?.activeId !== tabId) return;
    if (windowId === 'main' && mode !== 'browser') return;
    openBrowserInternalPage('history', windowId);
  }), [layoutRef, openBrowserInternalPage, mode]);

  const closeBrowserTab = React.useCallback((id: string, closeNative = true) => {
    // A script can close the last main tab while another workspace is visible.
    if (closeTab(id, closeNative)) createTab('main', closeNative);
  }, [closeTab, createTab]);

  React.useEffect(() => subscribeBrowserPageTabs(event => {
    if (event.type === 'close') closeBrowserTab(event.tabId, false);
    else if (adopt(event)) showWeb();
  }), [adopt, closeBrowserTab, showWeb]);

  return { openBrowserInternalPage, openMainHistory, closeBrowserTab };
}

export function useBrowserPanes(
  panes: Panes, controls: Controls, capture: ReturnType<typeof useBrowserCapture>,
  mode: WorkspaceDisplayMode, browserModeOpen: boolean,
  { libraryId, userId, backendScope, faviconCacheOwnerKey }: {
    libraryId: number; userId: unknown; backendScope?: string; faviconCacheOwnerKey: string;
  },
) {
  const { windows, tabsFor, select, update, openedBrowserViews, renderSettings, pending, clearPending } = panes;
  const { activeBrowserTab, activeBrowserTabId, browserInput, setBrowserInput, browserRef, createTab, openWebUrl,
    bookmarkBarVisible, setBookmarkBarVisible, onEditingChange, openBookmarkURL, submitBrowserDraft, reloadBrowser } = controls;
  const internal = isBrowserInternalTab(activeBrowserTab);
  const nativeBrowserSurface = browserModeOpen && !internal;
  const [downloadButtonHost, setDownloadButtonHost] = React.useState<HTMLSpanElement | null>(null);
  const [downloadPickerId, setDownloadPickerId] = React.useState<string | null>(null);
  const { openBrowserInternalPage, openMainHistory, closeBrowserTab } = useBrowserPageCommands(panes, controls, mode);
  const { sharedBookmarkBar, bookmarkMatch, changeBrowserBookmark, moveSavedBookmark } = useWorkspaceBookmarks(
    activeBrowserTab, faviconCacheOwnerKey, showBookmarkLoadError,
  );
  React.useEffect(() => {
    if (browserModeOpen && activeBrowserTab?.url && bookmarkBarVisible) setBookmarkBarVisible(false);
  }, [activeBrowserTab?.url, bookmarkBarVisible, browserModeOpen, setBookmarkBarVisible]);

  function railProps(windowId: string): BrowserRailProps {
    return {
      tabs: tabsFor(windowId), activeId: windows.layout.windows[windowId]?.activeId ?? null, cacheOwnerKey: faviconCacheOwnerKey,
      onSelect: id => select(id, windowId),
      onClose: closeBrowserTab,
      onAdd: () => createTab(windowId),
      onStart: (event, id) => windows.start(event, id, windowId),
    };
  }

  function historyTabs(windowId: string, activeId: string | null, tabs = tabsFor(windowId)) {
    return tabs.filter(tab => tab.kind === 'history').map(tab => {
      const active = tab.id === activeId;
      return <div key={JSON.stringify([tab.id, backendScope, userId])}
        className={active ? 'workspace-pane active' : undefined} hidden={!active}
        style={active ? { display: 'flex', flex: 1, minWidth: 0, minHeight: 0 } : { display: 'none' }}>
        <BrowserHistoryPage libraryId={libraryId} tabId={tab.id} active={active} onOpenUrl={url => openWebUrl(url, windowId)}
          onNewTab={() => createTab(windowId)} />
      </div>;
    });
  }

  const mainRail = browserModeOpen ? railProps('main') : null;
  const navigation = nativeBrowserSurface ? (
    <BrowserNavigationBar tab={activeBrowserTab} input={browserInput} onInput={setBrowserInput}
      siteInfo={activeBrowserTab?.url && <BrowserSiteInfoButton tabId={activeBrowserTab.id} url={activeBrowserTab.url}
        title={getBrowserContentTitle(activeBrowserTab)} onSettings={(section, cookieUrl) => openBrowserInternalPage('settings', 'main', section ?? null, cookieUrl)} />}
      bookmarkBar={bookmarkBarVisible && !activeBrowserTab?.url ? (
        <BrowserBookmarkBar key={activeBrowserTabId} {...sharedBookmarkBar} ownerDocument={document} onOpen={openBookmarkURL}
          currentPage={{ url: browserInput, title: getBrowserContentTitle(activeBrowserTab), iconSourceUrl: activeBrowserTab?.iconSourceUrl }} />
      ) : null}
      onEditingChange={onEditingChange} onSubmit={submitBrowserDraft} onReload={reloadBrowser}>
      <BrowserToolbarActions key={activeBrowserTabId} tab={activeBrowserTab} bookmark={bookmarkMatch}
        bookmarks={sharedBookmarkBar.bookmarks} onMoveBookmark={moveSavedBookmark} onBookmark={changeBrowserBookmark} onDownloadButton={setDownloadButtonHost}
        captureVisible={capture.visible} onToggleCapture={capture.toggle}
        onHistory={openMainHistory} onSettings={() => openBrowserInternalPage('settings')} />
    </BrowserNavigationBar>
  ) : null;

  function renderMain(boundsSyncSignal: number, suspendForLibraryPicker: boolean, actions: CaptureProps) {
    return mode === 'browser' && activeBrowserTab?.kind !== 'history' ? (
      <div className="workspace-pane active">
        <BrowserWorkspace data-shell-part="browser-workspace">
          <BrowserWorkspaceMain>
            {activeBrowserTab?.kind === 'settings' ? renderSettings(activeBrowserTab.id) : (
              <EmbeddedBrowserPanel ref={browserRef} openedTabs={openedBrowserViews.current} activeTabId={activeBrowserTabId}
                boundsSyncDurationMs={SIDE_PANEL_COLLAPSE_ANIMATION_MS} boundsSyncSignal={boundsSyncSignal}
                currentUrl={activeBrowserTab?.url ?? ''}
                pendingFileOpen={activeBrowserTabId ? pending[activeBrowserTabId] ?? null : null}
                onPendingFileOpenHandled={clearPending} suspendForLibraryPicker={suspendForLibraryPicker} onSubmitDraft={submitBrowserDraft} />
            )}
          </BrowserWorkspaceMain>
          {capture.visible && !internal ? (
            <BrowserCaptureAside key={libraryId + ':' + activeBrowserTabId} width={capture.width} libraryId={libraryId} savePreferenceKey={actions.savePreferenceKey}
              onRefreshDirectory={actions.onRefreshDirectory} onResize={capture.resize}
              activeTabId={activeBrowserTabId} currentPageUrl={activeBrowserTab?.url ?? ''}
              onOpenHlsDownloadWorkspace={actions.onOpenHlsDownloadWorkspace} onOpenMpdDownloadWorkspace={actions.onOpenMpdDownloadWorkspace}
              onOpenMediaProcessing={actions.onOpenMediaProcessing} />
          ) : null}
        </BrowserWorkspace>
      </div>
    ) : null;
  }

  function renderAuxiliary({ toolOwner, onRefreshDirectory, downloadPreferenceKey, onRevealDownload, rootNodeId }: AuxiliaryProps) {
    return windows.windowIds.map(windowId => {
      const target = windows.auxiliary.current.get(windowId)?.window;
      if (!target || target.closed) return null;
      const rail = railProps(windowId);
      return <AuxiliaryBrowserWindow toolOwner={toolOwner} key={windowId} onRefreshDirectory={onRefreshDirectory} target={target} windowId={windowId} libraryId={libraryId}
        rail={rail} openedTabs={openedBrowserViews.current} normalizeUrl={normalizeBrowserUrl}
        onNavigate={(id, url, title) => update(id, tab => ({
          ...tab, url, title: title || url, titleSource: title ? 'bookmark' : 'url',
        }))}
        pendingFileOpen={rail.activeId ? pending[rail.activeId] : undefined}
        onFileHandled={clearPending}
        bookmarkBar={sharedBookmarkBar} onMoveBookmark={moveSavedBookmark} onBookmark={changeBrowserBookmark} onHistory={() => openBrowserInternalPage('history', windowId)}
        onSettings={(section, cookieUrl) => openBrowserInternalPage('settings', windowId, section, cookieUrl)}
        downloadPreferenceKey={downloadPreferenceKey} onRevealDownload={target => {
          controlWorkspaceTabWindow('main', 'focus');
          onRevealDownload(target);
        }}
        historyTabs={historyTabs(windowId, rail.activeId, rail.tabs)}
        rootNodeId={rootNodeId} settings={rail.activeId ? renderSettings(rail.activeId) : null} />;
    });
  }

  function renderDownloads({ preferenceKey, onReveal, onImportSuccess }: DownloadProps) {
    return <BrowserWorkspaceDownloads libraryId={libraryId} preferenceKey={preferenceKey}
      buttonHost={mode === 'browser' ? downloadButtonHost : null} pickerId={downloadPickerId}
      onPickerChange={setDownloadPickerId} onReveal={onReveal} onImportSuccess={onImportSuccess} />;
  }

  return {
    nativeBrowserSurface, navigation, renderMain, renderAuxiliary, renderDownloads,
    rail: mainRail && <BrowserTabRail {...mainRail} />,
    credentials: mode === 'browser' && !internal && <BrowserCredentialBars key={activeBrowserTabId} tabId={activeBrowserTabId} />,
    history: historyTabs('main', mode === 'browser' ? activeBrowserTabId : null, mainRail?.tabs),
  };
}

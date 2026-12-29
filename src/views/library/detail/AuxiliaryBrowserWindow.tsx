import { useI18n } from '@/shared/i18n/react';
import React from 'react';
import { createPortal } from 'react-dom';
import { ConfigProvider } from '@douyinfe/semi-ui';
import { BrowserWindowFeedbackProvider } from '@/features/embedded-browser/components/BrowserWindowFeedbackProvider';
import OutlineIcon from '@/components/ui/outline-icon';
import EmbeddedBrowserPanel, { type EmbeddedBrowserHandle } from '@/features/embedded-browser/components/EmbeddedBrowserPanel';
import type { TreeLocateNodeDetail } from '@/features/file-explorer/services/tree-locate';
import { ToolWorkspaceOutlet } from '@/features/tool-workspace/retained-workspaces';
import { subscribeToolWorkspaces, useToolSession } from '@/features/tool-workspace/retained-workspace-store';
import { WorkspaceViewerInputProvider } from '@/features/workspace-tabs/viewer-input-scope';
import BrowserTabRail, { type BrowserRailProps } from './BrowserTabRail';
import BrowserBookmarkBar, { type BrowserBookmarkBarProps } from './BrowserBookmarkBar';
import BrowserCredentialBars from '@/features/embedded-browser/passwords/components/BrowserCredentialBars';
import BrowserNavigationBar from './BrowserNavigationBar';
import { BrowserSiteInfoButton } from '@/features/embedded-browser/site-info/BrowserSiteInfoButton';
import { useBrowserAddressEditing } from './use-browser-address-editing';
import BrowserToolbarActions, { type BrowserToolbarActionsProps } from './BrowserToolbarActions';
import BrowserCaptureAside from './BrowserCaptureAside';
import BrowserWorkspaceDownloads from './BrowserWorkspaceDownloads';
import { useBrowserToolbarBookmark } from './browser-toolbar-bookmark';
import { BrowserWorkspace, BrowserWorkspaceMain, ContentToolbar } from './layout-styles';
import { loadBrowserResourcePanelWidth, saveBrowserResourcePanelWidth } from './layout-constants';
import { useBrowserHistoryShortcut } from './use-browser-history-shortcut';
import { AuxiliaryWindowShell } from './AuxiliaryWorkspaceWindow';
import { getBrowserContentTitle } from './browser-tabs';

type Props = {
  toolOwner?: string;
  target: Window;
  windowId: string;
  libraryId: number;
  rootNodeId: number | null;
  rail: BrowserRailProps;
  openedTabs: Set<string>;
  pendingFileOpen?: { fileName: string; sourceUrl: string };
  onFileHandled: (id: string) => void;
  normalizeUrl: (value: string) => string;
  onNavigate: (id: string, url: string, bookmarkTitle?: string) => void;
  bookmarkBar: Omit<BrowserBookmarkBarProps, 'onOpen' | 'currentPage' | 'ownerDocument'>;
  onBookmark: BrowserToolbarActionsProps['onBookmark'];
  onMoveBookmark: BrowserToolbarActionsProps['onMoveBookmark'];
  onSettings: (section?: 'cookies' | null, cookieUrl?: string) => void;
  onHistory: () => void;
  historyTabs: React.ReactNode;
  settings: React.ReactNode;
  downloadPreferenceKey: string | null;
  onRefreshDirectory: (id: number) => Promise<void> | void;
  onRevealDownload: (target: TreeLocateNodeDetail) => void;
};

export default function AuxiliaryBrowserWindow({ toolOwner, target, windowId, libraryId, rootNodeId, rail, openedTabs,
  pendingFileOpen, onFileHandled, normalizeUrl, onNavigate, bookmarkBar, onBookmark, onMoveBookmark, onHistory, onSettings, settings, historyTabs,
  downloadPreferenceKey, onRevealDownload, onRefreshDirectory }: Props) {
  const { t } = useI18n();
  const host = React.useMemo(() => ({ windowId, libraryId }), [windowId, libraryId]);
  const tab = rail.tabs.find(item => item.id === rail.activeId) ?? null;
  const ref = React.useRef<EmbeddedBrowserHandle>(null);
  const [input, setInput] = React.useState(tab?.url ?? '');
  const { urlAtFocus, onEditingChange } = useBrowserAddressEditing(tab?.url ?? '', setInput);
  const previousTabId = React.useRef(tab?.id);
  const [capture, setCapture] = React.useState(false);
  const [width, setWidth] = React.useState(() => loadBrowserResourcePanelWidth(libraryId));
  const [downloadButton, setDownloadButton] = React.useState<HTMLSpanElement | null>(null);
  const [picker, setPicker] = React.useState<string | null>(null);
  const hlsOwner = toolOwner ?? JSON.stringify([downloadPreferenceKey, libraryId]);
  const toolSession = useToolSession(hlsOwner, libraryId, windowId);
  const processingTab = React.useSyncExternalStore(subscribeToolWorkspaces, toolSession.getProcessingTab);
  const bookmark = useBrowserToolbarBookmark(tab?.url ?? '', bookmarkBar.bookmarks);
  React.useLayoutEffect(() => {
    if (previousTabId.current !== tab?.id || urlAtFocus.current === null) setInput(tab?.url ?? '');
    previousTabId.current = tab?.id;
  }, [tab?.id, tab?.url, urlAtFocus]);
  React.useLayoutEffect(() => { setPicker(null); }, [tab?.id, hlsOwner]);
  const submit = (value: string, bookmarkTitle?: string) => {
    const url = normalizeUrl(value);
    if (!tab || !url) return;
    setInput(url);
    onNavigate(tab.id, url, bookmarkTitle);
    ref.current?.navigate(tab.id, url);
  };
  useBrowserHistoryShortcut(target, onHistory);
  const showProcessing = tab?.kind !== 'history' && tab?.kind !== 'settings' && Boolean(tab && processingTab === tab.id);
  return createPortal(<ConfigProvider getPopupContainer={() => target.document.body}>
    <BrowserWindowFeedbackProvider target={target}>
      <AuxiliaryWindowShell target={target} windowId={windowId}>
        <ContentToolbar className="primary-content-toolbar" role="toolbar" aria-label={t('browser.tabs.toolbar')}>
          <div className="toolbar-spacer"><BrowserTabRail {...rail} /></div>
        </ContentToolbar>
        {historyTabs}
        {showProcessing && <ContentToolbar role="toolbar" aria-label={t('browser.toolbar.processing')}>
          <button type="button" className="toolbar-action-btn" title={t('browser.toolbar.backToPage')} onClick={() => toolSession.setProcessingTab(null)}>
            <OutlineIcon name="back" />
          </button>
        </ContentToolbar>}
        <ToolWorkspaceOutlet session={toolSession} visible={showProcessing}
          rootNodeId={rootNodeId} selectedTreeNode={null} onRefreshDirectory={onRefreshDirectory} />
        {tab?.kind === 'history' ? null : tab?.kind === 'settings' ? (
          <WorkspaceViewerInputProvider window={target} windowId={windowId} focused>
            {settings}
          </WorkspaceViewerInputProvider>
        ) : showProcessing ? null : <>
          <BrowserNavigationBar tab={tab} input={input} onInput={setInput} onEditingChange={onEditingChange}
            siteInfo={tab?.url && <BrowserSiteInfoButton tabId={tab.id} url={tab.url} title={getBrowserContentTitle(tab)}
              host={host} onSettings={(section, cookieUrl) => onSettings(section ?? null, cookieUrl)} />}
            bookmarkBar={tab && !tab.url && <BrowserBookmarkBar key={`bookmarks:${tab.id}`} {...bookmarkBar} workspaceWindowId={windowId}
              ownerDocument={target.document} currentPage={{ url: input, title: getBrowserContentTitle(tab), iconSourceUrl: tab.iconSourceUrl }}
              onOpen={item => { if (item.url) submit(item.url, item.title); }} />}
            onSubmit={submit} onReload={() => ref.current?.reload()}>
            <BrowserToolbarActions key={tab?.id} host={host} tab={tab} bookmark={bookmark} onBookmark={onBookmark}
              bookmarks={bookmarkBar.bookmarks} onMoveBookmark={onMoveBookmark}
              onDownloadButton={setDownloadButton} captureVisible={capture}
              onToggleCapture={() => setCapture(value => !value)} onHistory={onHistory} onSettings={() => onSettings()} />
          </BrowserNavigationBar>
          <BrowserCredentialBars key={`credentials:${tab?.id}`} tabId={tab?.id} />
          <BrowserWorkspace data-shell-part="browser-workspace">
            <BrowserWorkspaceMain>
              <EmbeddedBrowserPanel ref={ref} windowHost={host} openedTabs={openedTabs}
                activeTabId={tab?.id ?? null} currentUrl={tab?.url} onSubmitDraft={submit}
                pendingFileOpen={pendingFileOpen} onPendingFileOpenHandled={onFileHandled} />
            </BrowserWorkspaceMain>
            {capture && <BrowserCaptureAside key={libraryId + ':' + rail.activeId} width={width} libraryId={libraryId} savePreferenceKey={downloadPreferenceKey}
              host={host} onRefreshDirectory={onRefreshDirectory} activeTabId={rail.activeId} currentPageUrl={tab?.url}
              onResize={next => { setWidth(next); saveBrowserResourcePanelWidth(libraryId, next); }}
              onOpenHlsDownloadWorkspace={sources => {
                if (!sources.length) return;
                toolSession.send({ kind: 'hls-download', sources });
                toolSession.setProcessingTab(tab?.id ?? null);
              }}
              onOpenMpdDownloadWorkspace={sources => {
                if (!sources.length) return;
                toolSession.send({ kind: 'mpd-download', sources });
                toolSession.setProcessingTab(tab?.id ?? null);
              }}
              onOpenMediaProcessing={resources => {
                toolSession.send({ kind: 'resources', resources });
                toolSession.setProcessingTab(tab?.id ?? null);
              }} />}
          </BrowserWorkspace>
          <BrowserWorkspaceDownloads key={tab?.id} libraryId={libraryId} preferenceKey={downloadPreferenceKey}
            buttonHost={downloadButton} host={host} pickerId={picker} onPickerChange={setPicker} onReveal={onRevealDownload} />
        </>}
      </AuxiliaryWindowShell>
    </BrowserWindowFeedbackProvider>
  </ConfigProvider>, target.document.body);
}

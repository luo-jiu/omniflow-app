import { capturedInputs, useMediaProcessingQueue } from '@/features/tool-workspace/media-processing-queue';
import { useI18n } from '@/shared/i18n/react';
import React from 'react';
import { createPortal } from 'react-dom';
import { ConfigProvider } from '@douyinfe/semi-ui';
import { BrowserWindowFeedbackProvider } from '@/features/embedded-browser/components/BrowserWindowFeedbackProvider';
import OutlineIcon from '@/components/ui/outline-icon';
import EmbeddedBrowserPanel, { type EmbeddedBrowserHandle } from '@/features/embedded-browser/components/EmbeddedBrowserPanel';
import type { TreeLocateNodeDetail } from '@/features/file-explorer/services/tree-locate';
import ToolWorkspace from '@/features/tool-workspace';
import type { ToolWorkspaceMediaRequest } from '@/features/tool-workspace/types';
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
  onSettings: (section?: 'cookies' | null, cookieUrl?: string) => void;
  onHistory: () => void;
  historyTabs: React.ReactNode;
  settings: React.ReactNode;
  downloadPreferenceKey: string | null;
  onRefreshDirectory: (id: number) => Promise<void> | void;
  onRevealDownload: (target: TreeLocateNodeDetail) => void;
};

export default function AuxiliaryBrowserWindow({ target, windowId, libraryId, rootNodeId, rail, openedTabs,
  pendingFileOpen, onFileHandled, normalizeUrl, onNavigate, bookmarkBar, onBookmark, onHistory, onSettings, settings, historyTabs,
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
  const [capturePickerOpen, setCapturePickerOpen] = React.useState(false);
  const [picker, setPicker] = React.useState<string | null>(null);
  const mediaQueue = useMediaProcessingQueue();
  const [processing, setProcessing] = React.useState<ToolWorkspaceMediaRequest | null>(null);
  const bookmark = useBrowserToolbarBookmark(tab?.url ?? '', bookmarkBar.bookmarks);
  React.useLayoutEffect(() => {
    if (previousTabId.current !== tab?.id || urlAtFocus.current === null) setInput(tab?.url ?? '');
    previousTabId.current = tab?.id;
  }, [tab?.id, tab?.url, urlAtFocus]);
  React.useLayoutEffect(() => { setPicker(null); setProcessing(null); }, [tab?.id]);
  const submit = (value: string, bookmarkTitle?: string) => {
    const url = normalizeUrl(value);
    if (!tab || !url) return;
    setInput(url);
    onNavigate(tab.id, url, bookmarkTitle);
    ref.current?.navigate(tab.id, url);
  };
  useBrowserHistoryShortcut(target, onHistory);
  return createPortal(<ConfigProvider getPopupContainer={() => target.document.body}>
    <BrowserWindowFeedbackProvider target={target}>
      <AuxiliaryWindowShell data-workspace-window={windowId}>
        <ContentToolbar className="primary-content-toolbar" role="toolbar" aria-label={t('browser.tabs.toolbar')}>
          <div className="toolbar-spacer"><BrowserTabRail {...rail} /></div>
        </ContentToolbar>
        {historyTabs}
        {tab?.kind === 'history' ? null : tab?.kind === 'settings' ? settings : processing ? <>
          <ContentToolbar role="toolbar" aria-label={t('browser.toolbar.processing')}>
            <button type="button" className="toolbar-action-btn" title={t('browser.toolbar.backToPage')} onClick={() => setProcessing(null)}>
              <OutlineIcon name="back" />
            </button>
          </ContentToolbar>
          <ToolWorkspace mediaQueue={mediaQueue} libraryId={libraryId} rootNodeId={rootNodeId} selectedTreeNode={null}
            mediaProcessingRequest={processing} onRefreshDirectory={onRefreshDirectory} />
        </> : <>
          <BrowserNavigationBar tab={tab} input={input} onInput={setInput} onEditingChange={onEditingChange}
            siteInfo={tab?.url && <BrowserSiteInfoButton tabId={tab.id} url={tab.url} title={getBrowserContentTitle(tab)}
              host={host} onSettings={(section, cookieUrl) => onSettings(section ?? null, cookieUrl)} />}
            onSubmit={submit} onReload={() => ref.current?.reload()}>
            <BrowserToolbarActions key={tab?.id} workspaceWindowId={windowId} tab={tab} bookmark={bookmark} onBookmark={onBookmark}
              onDownloadButton={setDownloadButton} captureVisible={capture}
              onToggleCapture={() => setCapture(value => !value)} onHistory={onHistory} onSettings={() => onSettings()} />
          </BrowserNavigationBar>
          {tab && !tab.url && <BrowserBookmarkBar key={`bookmarks:${tab.id}`} {...bookmarkBar}
            ownerDocument={target.document} currentPage={{ url: input, title: getBrowserContentTitle(tab), iconSourceUrl: tab.iconSourceUrl }}
            onOpen={item => { if (item.url) submit(item.url, item.title); }} />}
          <BrowserCredentialBars key={`credentials:${tab?.id}`} tabId={tab?.id} />
          <BrowserWorkspace>
            <BrowserWorkspaceMain>
              <EmbeddedBrowserPanel ref={ref} windowHost={host} openedTabs={openedTabs}
                activeTabId={tab?.id ?? null} currentUrl={tab?.url} onSubmitDraft={submit} suspendForLibraryPicker={!!picker || capturePickerOpen}
                pendingFileOpen={pendingFileOpen} onPendingFileOpenHandled={onFileHandled} />
            </BrowserWorkspaceMain>
            {capture && <BrowserCaptureAside key={libraryId + ':' + rail.activeId} width={width} libraryId={libraryId}
              onPickerChange={setCapturePickerOpen} onRefreshDirectory={onRefreshDirectory} getPopupContainer={() => target.document.body} activeTabId={rail.activeId} currentPageUrl={tab?.url}
              onResize={next => { setWidth(next); saveBrowserResourcePanelWidth(libraryId, next); }}
              onOpenHlsDownloadWorkspace={(resource, manifest, plan, selection) => setProcessing({ kind: 'hls-download', id: Date.now(), resource, manifest, plan, selection })}
              onOpenMpdDownloadWorkspace={(resource, manifest, plan) => setProcessing({ kind: 'mpd-download', id: Date.now(), resource, manifest, plan })}
              onOpenMediaProcessing={resources => {
                mediaQueue.dispatch({ type: 'add', inputs: capturedInputs(resources) });
                setProcessing({ kind: 'resources', id: Date.now() });
              }} />}
          </BrowserWorkspace>
          <BrowserWorkspaceDownloads key={tab?.id} libraryId={libraryId} preferenceKey={downloadPreferenceKey}
            buttonHost={downloadButton} host={host} pickerId={picker} onPickerChange={setPicker} onReveal={onRevealDownload} />
        </>}
      </AuxiliaryWindowShell>
    </BrowserWindowFeedbackProvider>
  </ConfigProvider>, target.document.body);
}

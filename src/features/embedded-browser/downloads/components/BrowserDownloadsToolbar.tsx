import { getTranslator } from '@/shared/i18n';
import { getCurrentAppLanguage } from '@/features/user/preferences/app-language';
import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Toast } from '@douyinfe/semi-ui';
import { openOverlaySession, openWorkspaceDownloadsOverlay, type OverlaySession } from '@/service/overlay/overlay.api';
import type { BrowserDownloadAction, BrowserDownloadsOverlayResult } from '@/service/overlay/types';
import type { BrowserWorkspaceHost } from '@/shared/browser-workspace-host';
import { getAppPopupContainer } from '@/utils/popup-container';
import { runtimeLogger } from '@/utils/runtimeLogger';
import { buildBrowserDownloadsOverlayProps } from '../services/browser-downloads-overlay';
import type { BrowserDownloadItem } from '../types';
import { BrowserDownloadsButton } from './BrowserDownloadsPanel';
import { BrowserDownloadsPopover } from './BrowserDownloadsPopover';

function DownloadsSurface({ button, items, host, onResult }: {
  host?: BrowserWorkspaceHost;
  button: HTMLButtonElement;
  items: BrowserDownloadItem[];
  onResult: (result: BrowserDownloadsOverlayResult) => void;
}) {
  const viewport = button.ownerDocument?.defaultView ?? window;
  const [anchor, setAnchor] = useState(() => button.getBoundingClientRect());
  useLayoutEffect(() => {
    const measure = () => setAnchor(button.getBoundingClientRect());
    const observer = new ResizeObserver(measure);
    observer.observe(button);
    const toolbar = button.closest('[role="toolbar"]');
    if (toolbar) observer.observe(toolbar);
    viewport.addEventListener('resize', measure);
    return () => {
      observer.disconnect();
      viewport.removeEventListener('resize', measure);
    };
  }, [button, viewport]);

  const props = useMemo(() => buildBrowserDownloadsOverlayProps(items, anchor, viewport), [items, anchor, viewport]);
  const latest = useRef({ props, onResult });
  const session = useRef<OverlaySession<'browser-downloads'> | null>(null);
  useLayoutEffect(() => {
    const previous = latest.current.props;
    latest.current = { props, onResult };
    if (session.current && previous !== props) {
      void session.current.updateProps(props).catch(error => runtimeLogger.warn('更新下载气泡失败', error));
    }
  }, [props, onResult]);

  useLayoutEffect(() => {
    if (!window.electronOverlay) return;
    const opened = host
      ? openWorkspaceDownloadsOverlay(host, latest.current.props)
      : openOverlaySession('browser-downloads', latest.current.props);
    session.current = opened;
    void opened.result.then(result => {
      if (session.current !== opened) return;
      session.current = null;
      latest.current.onResult(result);
    }, error => {
      if (session.current !== opened) return;
      session.current = null;
      Toast.error(getTranslator(getCurrentAppLanguage())('browser.download.openFailed'));
      runtimeLogger.warn('打开下载气泡失败', error);
      latest.current.onResult({ type: 'cancel' });
    });
    return () => {
      if (session.current !== opened) return;
      session.current = null;
      void opened.cancel().catch(error => runtimeLogger.warn('关闭下载气泡失败', error));
    };
  }, [host]);

  if (window.electronOverlay) return null;
  return createPortal(
    <BrowserDownloadsPopover props={props} onResolve={onResult} onCancel={() => onResult({ type: 'cancel' })} />,
    host ? viewport.document.body : getAppPopupContainer(),
  );
}

export function BrowserDownloadsToolbar({ items, picking, host, onAction }: {
  host?: BrowserWorkspaceHost;
  items: BrowserDownloadItem[];
  picking: boolean;
  onAction: (action: BrowserDownloadAction, id: string) => boolean;
}) {
  const buttonRef = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  function handleResult(result: BrowserDownloadsOverlayResult) {
    if (result.type === 'action') {
      const accepted = onAction(result.action, result.downloadId);
      // The picker temporarily takes over. Return to the same download list on confirm or cancel.
      if (result.action === 'choose-directory' && accepted) return;
    }
    setOpen(false);
    if (result.type === 'cancel') buttonRef.current?.focus({ preventScroll: true });
  }
  const visible = open && !picking;
  return (
    <>
      <BrowserDownloadsButton buttonRef={buttonRef} items={items} open={visible} onToggle={() => setOpen(value => !value)} />
      {visible && buttonRef.current && <DownloadsSurface button={buttonRef.current} host={host} items={items} onResult={handleResult} />}
    </>
  );
}

import { useI18n } from '@/shared/i18n/react';
import { getTranslator } from '@/shared/i18n';
import { getCurrentAppLanguage } from '@/features/user/preferences/app-language';
import React from 'react';
import { Toast } from '@douyinfe/semi-ui';
import styled from 'styled-components';

import type { BrowserWorkspaceHost } from '@/shared/browser-workspace-host';

type EmbeddedBrowserPanelProps = {
  windowHost?: BrowserWorkspaceHost;
  // Shared by the browser presentation surfaces in this workspace session.
  openedTabs?: Set<string>;
  activeTabId: string | null;
  boundsSyncDurationMs?: number;
  boundsSyncSignal?: number;
  currentUrl?: string;
  onPendingFileOpenHandled?: (tabId: string) => void;
  onSubmitDraft: (value: string) => void;
  pendingFileOpen?: {
    fileName: string;
    sourceUrl: string;
  } | null;
  suspendForLibraryPicker?: boolean;
};

export type EmbeddedBrowserHandle = {
  navigate: (tabId: string, url: string) => void;
  reload: () => void;
};

type BrowserNotice = {
  details?: string;
  kind: 'load-failed' | 'download';
  diagnostic?: string;
  meta?: string[];
  tabId: string;
};

type EmbeddedBrowserPanelMode = 'idle' | 'blank' | 'attached';

const EMBEDDED_BROWSER_EMPTY_VISUAL_OFFSET_PX = -100;

function syncEmbeddedBrowserBounds(host: HTMLElement, windowHost?: BrowserWorkspaceHost) {
  const rect = host.getBoundingClientRect();
  void window.electronEmbeddedBrowser.setBounds({
    x: Math.round(rect.left),
    y: Math.round(rect.top),
    width: Math.round(rect.width),
    height: Math.round(rect.height),
  }, windowHost);
}

const BrowserSurface = styled.div`
  flex: 1;
  min-height: 0;
  display: flex;
  position: relative;
  overflow: hidden;
  background: var(--app-bg);

  .embedded-browser-host {
    flex: 1;
    width: 100%;
    height: 100%;
    min-width: 0;
    min-height: 0;
    position: relative;
    background: var(--app-bg);
  }

  .embedded-browser-status {
    position: absolute;
    inset: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 24px;
    background: var(--app-bg);
    color: var(--app-text-muted);
    font-size: 14px;
    text-align: center;
    pointer-events: none;
  }

  .embedded-browser-empty {
    position: absolute;
    inset: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 16px;
    background: var(--app-bg);
  }

  .embedded-browser-empty-anchor {
    width: min(576px, 100%);
    display: flex;
    flex-direction: column;
    align-items: center;
    transform: translateY(var(--embedded-browser-empty-offset));
  }

  .embedded-browser-empty-header {
    width: 100%;
    min-height: 102px;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 9px;
    margin-bottom: 13px;
    text-align: center;
  }

  .embedded-browser-empty-title {
    margin: 0;
    color: var(--app-text);
    font-size: 40px;
    font-weight: 700;
    line-height: 1.1;
  }

  .embedded-browser-empty-subtitle {
    margin: 0;
    color: var(--app-text-muted);
    font-size: 13px;
    line-height: 1.6;
  }

  .embedded-browser-empty-form {
    width: 100%;
    margin: 0;
    display: flex;
    align-items: center;
    gap: 7px;
  }

  .embedded-browser-empty-input {
    flex: 1;
    min-width: 0;
    height: 38px;
    border-radius: 8px;
    border: 1px solid var(--app-border);
    background: var(--app-bg-elevated);
    color: var(--app-text);
    padding: 0 11px;
    outline: none;
    font-size: 11px;
  }

  .embedded-browser-empty-input:focus {
    border-color: var(--semi-color-primary);
  }

  .embedded-browser-empty-submit {
    height: 31px;
    border-radius: 8px;
    border: none;
    background: var(--semi-color-primary);
    color: var(--app-accent-foreground);
    padding: 0 13px;
    cursor: pointer;
    flex-shrink: 0;
    font-size: 11px;
    font-weight: 600;
  }
`;

const EmbeddedBrowserPanel = React.forwardRef<EmbeddedBrowserHandle, EmbeddedBrowserPanelProps>(
  ({
    activeTabId,
    windowHost,
    openedTabs,
    boundsSyncDurationMs = 0,
    boundsSyncSignal = 0,
    currentUrl = '',
    onPendingFileOpenHandled,
    onSubmitDraft,
    pendingFileOpen = null,
    suspendForLibraryPicker = false,
  }, ref) => {
    const { locale, t } = useI18n();
    const hostRef = React.useRef<HTMLDivElement | null>(null);
    const nativeViewSuspendedRef = React.useRef(false);
    const lastNativeAttachRef = React.useRef<{
      pendingKey: string | null;
      tabId: string | null;
    }>({
      pendingKey: null,
      tabId: null,
    });
    const [emptyDraftValue, setEmptyDraftValue] = React.useState('');
    const [notice, setNotice] = React.useState<BrowserNotice | null>(null);
    const panelMode: EmbeddedBrowserPanelMode = !activeTabId
      ? 'idle'
      : currentUrl
        ? 'attached'
        : 'blank';

    const requestNavigation = React.useCallback(
      async (nextTabId: string, nextUrl: string) => {
        const normalizedUrl = String(nextUrl || '').trim();
        setNotice(null);
        if (!normalizedUrl) {
          return;
        }

        try {
          openedTabs?.add(nextTabId);
          await window.electronEmbeddedBrowser.navigate(nextTabId, normalizedUrl, windowHost);
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          if (message.includes('ERR_ABORTED')) {
            return;
          }
          setNotice({ tabId: nextTabId, kind: 'load-failed', details: message });
        }
      },
      [openedTabs, windowHost],
    );

    React.useImperativeHandle(ref, () => ({
      navigate: (nextTabId: string, nextUrl: string) => {
        void requestNavigation(nextTabId, nextUrl);
      },
      reload: () => {
        if (!activeTabId) {
          return;
        }
        setNotice(null);
        if (!String(currentUrl || '').trim()) {
          setEmptyDraftValue('');
          void window.electronEmbeddedBrowser.deactivate(windowHost);
          return;
        }
        void window.electronEmbeddedBrowser.reload(activeTabId);
      },
    }), [activeTabId, currentUrl, requestNavigation, windowHost]);

    React.useEffect(() => (
      window.electronEmbeddedBrowser.onStateChange((payload) => {
        if (!payload.tabId || payload.tabId !== activeTabId) return;
        if (payload.state === 'error') {
          setNotice({
            tabId: payload.tabId,
            kind: 'load-failed',
            diagnostic: payload.message,
            details: payload.details,
            meta: payload.meta,
          });
        } else if (payload.state === 'ready' && payload.details === 'download-handoff') {
          setNotice({ tabId: payload.tabId, kind: 'download' });
        } else if (payload.state === 'loading' || payload.state === 'ready') {
          setNotice(null);
        }
      })
    ), [activeTabId]);

    React.useEffect(() => {
      return window.electronEmbeddedBrowser.onLibraryFileDropResult((payload) => {
        if (payload.tabId !== activeTabId) return;
        const locale = getCurrentAppLanguage();
        const translate = getTranslator(locale);
        const file = { name: payload.fileName };
        if (payload.status === 'preparing') {
          Toast.info(translate('browser.panel.preparing', file));
          return;
        }
        if (payload.status === 'delivered') {
          Toast.success(translate('browser.panel.delivered', file));
          return;
        }
        Toast.error((locale === 'zh-CN' && payload.error) || translate('browser.panel.deliveryFailed', file));
      });
    }, [activeTabId]);

    React.useEffect(() => {
      const wasSuspended = nativeViewSuspendedRef.current;
      nativeViewSuspendedRef.current = suspendForLibraryPicker;
      if (suspendForLibraryPicker) {
        void window.electronEmbeddedBrowser.deactivate(windowHost);
        return;
      }
      if (panelMode !== 'attached') {
        setNotice(null);
        setEmptyDraftValue('');
        lastNativeAttachRef.current = {
          pendingKey: null,
          tabId: null,
        };
        // A blank tab still owns its toolbar actions and capture queries. Selecting
        // it registers the tab without creating a WebContentsView.
        if (activeTabId) void window.electronEmbeddedBrowser.activateTab(activeTabId, windowHost);
        else void window.electronEmbeddedBrowser.deactivate(windowHost);
        return;
      }
      if (!activeTabId) {
        return;
      }
      const pendingKey = pendingFileOpen
        ? `${activeTabId}::${currentUrl}::${pendingFileOpen.sourceUrl}::${pendingFileOpen.fileName}`
        : null;
      const needsPendingDispatch = pendingKey !== null && lastNativeAttachRef.current.pendingKey !== pendingKey;
      const needsTabAttach = lastNativeAttachRef.current.tabId !== activeTabId;
      if (!needsPendingDispatch && !needsTabAttach) {
        if (wasSuspended) {
          // Restore the live view without replaying navigation or a mapped file request.
          void window.electronEmbeddedBrowser.activateTab(activeTabId, windowHost);
        }
        return;
      }
      setEmptyDraftValue('');
      setNotice(null);
      // Reserve this attachment before navigation can publish a download event or tab update.
      lastNativeAttachRef.current = { pendingKey, tabId: activeTabId };
      const openCurrentTab = async () => {
        try {
          if (openedTabs?.has(activeTabId)) {
            await window.electronEmbeddedBrowser.activateTab(activeTabId, windowHost);
          } else if (pendingFileOpen) {
            openedTabs?.add(activeTabId);
            await window.electronEmbeddedBrowser.openMappedFile(
              activeTabId,
              currentUrl,
              pendingFileOpen.sourceUrl,
              pendingFileOpen.fileName,
              windowHost,
            );
          } else {
            openedTabs?.add(activeTabId);
            await window.electronEmbeddedBrowser.openTab(activeTabId, currentUrl, windowHost);
          }
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          setNotice({ tabId: activeTabId, kind: 'load-failed', details: message });
        } finally {
          if (pendingFileOpen) {
            onPendingFileOpenHandled?.(activeTabId);
          }
        }
      };

      void openCurrentTab();
    }, [activeTabId, currentUrl, onPendingFileOpenHandled, panelMode, pendingFileOpen, suspendForLibraryPicker, openedTabs, windowHost]);

    React.useLayoutEffect(() => {
      const host = hostRef.current;
      if (!host) {
        return;
      }

      const win = host.ownerDocument.defaultView!;
      let rafId = 0;
      const syncBounds = () => {
        rafId = 0;
        syncEmbeddedBrowserBounds(host, windowHost);
      };

      const requestSync = () => {
        if (rafId) {
          return;
        }
        rafId = win.requestAnimationFrame(syncBounds);
      };

      // A detached toolbar and webpage follow the child document's layout cycle.
      const resizeObserver = new win.ResizeObserver(requestSync);
      resizeObserver.observe(host);
      win.addEventListener('resize', requestSync);
      requestSync();

      return () => {
        resizeObserver.disconnect();
        win.removeEventListener('resize', requestSync);
        if (rafId) {
          win.cancelAnimationFrame(rafId);
        }
      };
    }, [windowHost]);

    React.useLayoutEffect(() => {
      if (!boundsSyncSignal) {
        return;
      }

      const host = hostRef.current;
      if (!host) {
        return;
      }

      let rafId = 0;
      const win = host.ownerDocument.defaultView!;
      const startedAt = win.performance.now();
      const syncUntil = startedAt + Math.max(0, boundsSyncDurationMs) + 80;

      const syncFrame = () => {
        syncEmbeddedBrowserBounds(host, windowHost);
        if (win.performance.now() < syncUntil) {
          rafId = win.requestAnimationFrame(syncFrame);
          return;
        }
        rafId = 0;
      };

      rafId = win.requestAnimationFrame(syncFrame);

      return () => {
        if (rafId) {
          win.cancelAnimationFrame(rafId);
        }
      };
    }, [boundsSyncDurationMs, boundsSyncSignal, windowHost]);

    React.useEffect(() => {
      return () => {
        // React can restart effects while keeping the tab's dispatch record.
        nativeViewSuspendedRef.current = true;
        void window.electronEmbeddedBrowser.deactivate(windowHost);
      };
    }, [windowHost]);

    const activeNotice = notice?.tabId === activeTabId ? notice : null;
    const statusMessage = activeNotice?.kind === 'load-failed'
      ? (locale === 'zh-CN' && activeNotice.diagnostic) || t('browser.panel.loadFailed')
      : activeNotice?.kind === 'download'
        ? t('browser.panel.download')
        : panelMode === 'idle' ? t('browser.navigation.placeholder') : '';
    return (
      <BrowserSurface
        style={
          {
            ['--embedded-browser-empty-offset' as string]: `${EMBEDDED_BROWSER_EMPTY_VISUAL_OFFSET_PX}px`,
          } as React.CSSProperties
        }
      >
        <div ref={hostRef} className="embedded-browser-host" />
        {panelMode === 'blank' ? (
          <div className="embedded-browser-empty">
            <div className="embedded-browser-empty-anchor">
              <div className="embedded-browser-empty-header">
                <h1 className="embedded-browser-empty-title">Omniflow</h1>
                <p className="embedded-browser-empty-subtitle">{t('browser.panel.subtitle')}</p>
              </div>
              <form
                className="embedded-browser-empty-form"
                onSubmit={(event) => {
                  event.preventDefault();
                  onSubmitDraft(emptyDraftValue);
                }}
              >
                <input
                  data-browser-address-field="new-tab"
                  data-browser-address-tab={activeTabId ?? ''}
                  className="embedded-browser-empty-input"
                  value={emptyDraftValue}
                  onChange={(event) => setEmptyDraftValue(event.target.value)}
                  placeholder={t('browser.panel.placeholder')}
                />
                <button type="submit" className="embedded-browser-empty-submit">
                  {t('browser.panel.open')}
                </button>
              </form>
            </div>
          </div>
        ) : null}
        {statusMessage ? (
          <div className="embedded-browser-status">
            <div>
              <div>{statusMessage}</div>
              {activeNotice?.details ? (
                <div style={{ marginTop: 8, fontSize: 12, opacity: 0.72 }}>{activeNotice.details}</div>
              ) : null}
              {activeNotice?.meta?.length ? (
                <div style={{ marginTop: 8, fontSize: 12, opacity: 0.72, whiteSpace: 'pre-wrap' }}>
                  {activeNotice.meta.join('\n')}
                </div>
              ) : null}
            </div>
          </div>
        ) : null}
      </BrowserSurface>
    );
  },
);

EmbeddedBrowserPanel.displayName = 'EmbeddedBrowserPanel';

export default EmbeddedBrowserPanel;

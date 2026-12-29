import { useI18n } from '@/shared/i18n/react';
import { getTranslator } from '@/shared/i18n';
import { getCurrentAppLanguage } from '@/features/user/preferences/app-language';
import React from 'react';
import { Toast } from '@douyinfe/semi-ui';
import styled from 'styled-components';
import BrowserAddressCombobox from './BrowserAddressCombobox';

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

function syncEmbeddedBrowserBounds(host: HTMLElement, windowHost?: BrowserWorkspaceHost) {
  const rect = host.getBoundingClientRect();
  const style = host.ownerDocument.defaultView!.getComputedStyle(host);
  const bottomRadius = parseFloat(style.borderBottomLeftRadius);
  void window.electronEmbeddedBrowser.setBounds({
    x: Math.round(rect.left),
    y: Math.round(rect.top),
    width: Math.round(rect.width),
    height: Math.round(rect.height),
    ...(bottomRadius > 0 && { bottomRadius, squareRight: parseFloat(style.borderBottomRightRadius) === 0 }),
  }, windowHost);
}

const BrowserSurface = styled.div`
  flex: 1;
  min-height: 0;
  display: flex;
  position: relative;
  overflow: hidden;
  background: var(--workspace-canvas, var(--app-bg));

  /* Only the built-in home shares the canvas. Keep a solid backing while a
     native page is loading or suspended, including its error notices. */
  &[data-browser-mode="attached"] { background: var(--app-bg); }

  .embedded-browser-host {
    flex: 1;
    width: 100%;
    height: 100%;
    min-width: 0;
    min-height: 0;
    position: relative;
  }

  .embedded-browser-status {
    position: absolute;
    inset: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 24px;
    background: inherit;
    color: var(--app-text-muted);
    font-size: 14px;
    text-align: center;
    pointer-events: none;
  }

  .embedded-browser-empty {
    position: absolute;
    inset: 0;
    display: flex;
    justify-content: center;
    padding: 0 16px 12px;
    container: browser-home / size;
  }

  .embedded-browser-empty-anchor {
    width: min(720px, 100%);
    min-width: 0;
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    /* Reserve more space below the field for history without moving it on focus. */
    grid-template-rows: max(76px, 42% - 64px) minmax(0, 1fr);
  }

  .embedded-browser-empty-header {
    display: flex;
    align-items: flex-end;
    justify-content: center;
    box-sizing: border-box;
    padding-bottom: 24px;
  }

  .embedded-browser-empty-title {
    margin: 0;
    color: var(--app-text);
    font-size: 40px;
    font-weight: 700;
    line-height: 1.1;
  }

  .embedded-browser-empty-search {
    --search-height: 52px;
    --suggestion-height: 40px;
    --suggestion-inset: 8px;
    --search-chrome: calc(var(--search-height) + var(--suggestion-inset));
    grid-row: 2;
    align-self: start;
    box-sizing: border-box;
    /* Fit whole rows below the field, including when this tab is detached. */
    max-height: min(100%, var(--search-chrome) + max(var(--suggestion-height),
      round(down, 100% - var(--search-chrome), var(--suggestion-height))));
    display: flex;
    flex-direction: column;
    /* Preserve the capsule ends when history expands the same surface. */
    border-radius: min(var(--app-radius-large), calc(var(--search-height) / 2));
    border: 1px solid var(--app-border);
    background: var(--app-bg-elevated);
    box-shadow: var(--app-shadow), 0 3px 12px color-mix(in srgb, var(--app-text) 6%, transparent);
    overflow: hidden;
  }

  .embedded-browser-empty-search:focus-within {
    border-color: color-mix(in srgb, var(--app-accent) 45%, var(--app-border));
    box-shadow: var(--app-shadow), 0 4px 18px color-mix(in srgb, var(--app-text) 9%, transparent);
  }

  .embedded-browser-empty-form {
    position: relative;
    flex: none;
    height: calc(var(--search-height) - 2px);
    display: flex;
    align-items: center;
    margin: 0;
    color: var(--app-text-muted);
  }

  .embedded-browser-empty-form > .app-outline-icon {
    position: absolute;
    left: 17px;
    pointer-events: none;
  }

  .embedded-browser-empty-input {
    width: 100%;
    min-width: 0;
    height: 100%;
    box-sizing: border-box;
    padding: 0 54px 0 45px;
    border: 0;
    background: transparent;
    color: var(--app-text);
    outline: none;
    font-size: 15px;
    &::placeholder { color: var(--app-text-muted); }
  }

  .embedded-browser-empty-submit {
    position: absolute;
    right: 7px;
    display: grid;
    place-items: center;
    width: 36px;
    height: 36px;
    padding: 0;
    border: 0;
    border-radius: var(--app-radius-large);
    background: color-mix(in srgb, var(--app-accent) 13%, var(--app-bg-elevated));
    color: var(--app-accent);
    cursor: pointer;
    /* Animate only the button. The SVG inherits its color without a second transition. */
    transition: background-color 180ms ease-out, color 80ms ease-in-out 24ms, box-shadow 210ms ease-out;
    &:hover, &:focus-visible {
      background: var(--app-accent);
      color: var(--app-accent-foreground);
      box-shadow: 0 0 9px color-mix(in srgb, var(--app-accent) 34%, transparent);
    }
    @media (prefers-reduced-motion: reduce) {
      transition: none;
    }
  }

  @container browser-home (height < 260px) {
    .embedded-browser-empty-anchor { grid-template-rows: 56px minmax(0, 1fr); }
    .embedded-browser-empty-header { padding-bottom: 12px; }
    .embedded-browser-empty-title { font-size: 30px; }
  }
  @container browser-home (height < 164px) {
    .embedded-browser-empty-header { display: none; }
    .embedded-browser-empty-anchor { grid-template-rows: 8px minmax(0, 1fr); }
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
      syncBounds();

      return () => {
        resizeObserver.disconnect();
        win.removeEventListener('resize', requestSync);
        if (rafId) {
          win.cancelAnimationFrame(rafId);
        }
      };
    }, [windowHost, panelMode]);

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

    React.useLayoutEffect(() => {
      return () => {
        // Detach on the same commit that removes this host and its capture sidebar.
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
      <BrowserSurface data-browser-mode={panelMode}>
        <div ref={hostRef} className="embedded-browser-host" />
        {panelMode === 'blank' ? (
          <div className="embedded-browser-empty">
            <div className="embedded-browser-empty-anchor">
              <div className="embedded-browser-empty-header">
                <h1 className="embedded-browser-empty-title">Omniflow</h1>
              </div>
              <div className="embedded-browser-empty-search">
                <BrowserAddressCombobox key={activeTabId} kind="new-tab" tabId={activeTabId} currentUrl=""
                  input={emptyDraftValue} onInput={setEmptyDraftValue} onSubmit={onSubmitDraft}
                  formClassName="embedded-browser-empty-form" inputClassName="embedded-browser-empty-input"
                  placeholder={t('browser.panel.placeholder')} />
              </div>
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

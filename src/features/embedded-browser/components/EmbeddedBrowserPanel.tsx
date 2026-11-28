import React from 'react';
import { Toast } from '@douyinfe/semi-ui';
import styled from 'styled-components';
import type { EmbeddedBrowserDownloadEvent } from '../downloads/types';

type EmbeddedBrowserPanelProps = {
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
  suspendForDownload?: Pick<EmbeddedBrowserDownloadEvent, 'tabId' | 'url'> | null;
};

export type EmbeddedBrowserHandle = {
  navigate: (tabId: string, url: string) => void;
  reload: () => void;
};

type BrowserNotice = {
  details?: string;
  message: string;
  meta?: string[];
  tabId: string;
};

type EmbeddedBrowserPanelMode = 'idle' | 'blank' | 'attached';

const EMBEDDED_BROWSER_EMPTY_VISUAL_OFFSET_PX = -100;

function syncEmbeddedBrowserBounds(host: HTMLElement) {
  const rect = host.getBoundingClientRect();
  void window.electronEmbeddedBrowser.setBounds({
    x: Math.round(rect.left),
    y: Math.round(rect.top),
    width: Math.round(rect.width),
    height: Math.round(rect.height),
  });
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
    boundsSyncDurationMs = 0,
    boundsSyncSignal = 0,
    currentUrl = '',
    onPendingFileOpenHandled,
    onSubmitDraft,
    pendingFileOpen = null,
    suspendForDownload = null,
  }, ref) => {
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
          await window.electronEmbeddedBrowser.navigate(nextTabId, normalizedUrl);
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          if (message.includes('ERR_ABORTED')) {
            return;
          }
          setNotice({ tabId: nextTabId, message: '页面加载失败', details: message });
        }
      },
      [],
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
          void window.electronEmbeddedBrowser.deactivate();
          return;
        }
        void window.electronEmbeddedBrowser.reload(activeTabId);
      },
    }), [activeTabId, currentUrl, requestNavigation]);

    React.useEffect(() => (
      window.electronEmbeddedBrowser.onStateChange((payload) => {
        if (!payload.tabId || payload.tabId !== activeTabId) return;
        if (payload.state === 'error') {
          setNotice({
            tabId: payload.tabId,
            message: payload.message || '页面加载失败',
            details: payload.details,
            meta: payload.meta,
          });
        } else if (payload.state === 'loading') {
          setNotice(null);
        }
      })
    ), [activeTabId]);

    React.useEffect(() => {
      return window.electronEmbeddedBrowser.onLibraryFileDropResult((payload) => {
        if (payload.tabId !== activeTabId) return;
        if (payload.status === 'preparing') {
          Toast.info(`正在准备 ${payload.fileName}`);
          return;
        }
        if (payload.status === 'delivered') {
          Toast.success(`已将 ${payload.fileName} 交给网页`);
          return;
        }
        Toast.error(payload.error || `无法将 ${payload.fileName} 交给网页`);
      });
    }, [activeTabId]);

    React.useEffect(() => {
      const wasSuspended = nativeViewSuspendedRef.current;
      nativeViewSuspendedRef.current = Boolean(suspendForDownload);
      if (suspendForDownload) {
        if (activeTabId && lastNativeAttachRef.current.tabId !== activeTabId
          && !pendingFileOpen && suspendForDownload.tabId === activeTabId
          && suspendForDownload.url === currentUrl) {
          // The handoff may have been restored before its browser view was mounted.
          lastNativeAttachRef.current = { pendingKey: null, tabId: activeTabId };
          setNotice({ tabId: activeTabId, message: '此网址返回了下载文件' });
        }
        void window.electronEmbeddedBrowser.deactivate();
        return;
      }
      if (panelMode !== 'attached') {
        setNotice(null);
        setEmptyDraftValue('');
        lastNativeAttachRef.current = {
          pendingKey: null,
          tabId: null,
        };
        void window.electronEmbeddedBrowser.deactivate();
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
          // Reattach without reopening an aborted navigation that produced the download.
          void window.electronEmbeddedBrowser.activateTab(activeTabId);
        }
        return;
      }
      setEmptyDraftValue('');
      setNotice(null);
      const openCurrentTab = async () => {
        try {
          if (pendingFileOpen) {
            await window.electronEmbeddedBrowser.openMappedFile(
              activeTabId,
              currentUrl,
              pendingFileOpen.sourceUrl,
              pendingFileOpen.fileName,
            );
          } else {
            await window.electronEmbeddedBrowser.openTab(activeTabId, currentUrl);
          }
          lastNativeAttachRef.current = {
            pendingKey,
            tabId: activeTabId,
          };
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          setNotice({ tabId: activeTabId, message: '页面加载失败', details: message });
        } finally {
          if (pendingFileOpen) {
            onPendingFileOpenHandled?.(activeTabId);
          }
        }
      };

      void openCurrentTab();
    }, [activeTabId, currentUrl, onPendingFileOpenHandled, panelMode, pendingFileOpen, suspendForDownload]);

    React.useLayoutEffect(() => {
      const host = hostRef.current;
      if (!host) {
        return;
      }

      let rafId = 0;
      const syncBounds = () => {
        rafId = 0;
        syncEmbeddedBrowserBounds(host);
      };

      const requestSync = () => {
        if (rafId) {
          return;
        }
        rafId = window.requestAnimationFrame(syncBounds);
      };

      const resizeObserver = new ResizeObserver(() => {
        requestSync();
      });
      resizeObserver.observe(host);
      window.addEventListener('resize', requestSync);
      requestSync();

      return () => {
        resizeObserver.disconnect();
        window.removeEventListener('resize', requestSync);
        if (rafId) {
          window.cancelAnimationFrame(rafId);
        }
      };
    }, []);

    React.useLayoutEffect(() => {
      if (!boundsSyncSignal) {
        return;
      }

      const host = hostRef.current;
      if (!host) {
        return;
      }

      let rafId = 0;
      const startedAt = window.performance.now();
      const syncUntil = startedAt + Math.max(0, boundsSyncDurationMs) + 80;

      const syncFrame = () => {
        syncEmbeddedBrowserBounds(host);
        if (window.performance.now() < syncUntil) {
          rafId = window.requestAnimationFrame(syncFrame);
          return;
        }
        rafId = 0;
      };

      rafId = window.requestAnimationFrame(syncFrame);

      return () => {
        if (rafId) {
          window.cancelAnimationFrame(rafId);
        }
      };
    }, [boundsSyncDurationMs, boundsSyncSignal]);

    React.useEffect(() => {
      return () => {
        void window.electronEmbeddedBrowser.deactivate();
      };
    }, []);

    const activeNotice = notice?.tabId === activeTabId ? notice : null;
    const statusMessage = activeNotice?.message || (panelMode === 'idle' ? '输入网址后回车' : '');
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
                <p className="embedded-browser-empty-subtitle">输入网址或关键词开始</p>
              </div>
              <form
                className="embedded-browser-empty-form"
                onSubmit={(event) => {
                  event.preventDefault();
                  onSubmitDraft(emptyDraftValue);
                }}
              >
                <input
                  className="embedded-browser-empty-input"
                  value={emptyDraftValue}
                  onChange={(event) => setEmptyDraftValue(event.target.value)}
                  placeholder="输入网址或关键词"
                />
                <button type="submit" className="embedded-browser-empty-submit">
                  进入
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

import { useLayoutEffect, useRef, useState } from 'react';
import styled from 'styled-components';
import OutlineIcon from '@/components/ui/outline-icon';
import { focusVisibleStyles } from '@/components/ui/theme-foundation-styles';
import { registerAuthSessionRuntime } from '@/service/auth-session-release';
import { openBrowserSiteInfoOverlay } from '@/service/overlay/overlay.api';
import type { BrowserSiteInfoOverlayProps, BrowserSiteInfoOverlayResult } from '@/service/overlay/types';
import type { BrowserSiteSecurity } from '@/shared/browser-site-security';
import type { BrowserWorkspaceHost } from '@/shared/browser-workspace-host';
import { useI18n } from '@/shared/i18n/react';

const Trigger = styled.button`
  height: 24px;
  min-width: 24px;
  padding: 0 4px;
  border: 0;
  border-radius: var(--app-radius-large);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  background: var(--app-hover-bg);
  color: var(--app-text);
  cursor: pointer;
  font: inherit;
  font-size: 12px;
  white-space: nowrap;
  -webkit-app-region: no-drag;
  &:hover, &[aria-expanded='true'] { background: var(--app-control-selected-bg); }
  ${focusVisibleStyles}
`;

interface Props {
  tabId: string;
  url: string;
  title?: string;
  host?: BrowserWorkspaceHost;
  onSettings: (section?: 'cookies', cookieUrl?: string) => void;
}

export function BrowserSiteInfoButton(props: Props) {
  if (typeof window === 'undefined' || !window.electronOverlay || !window.electronEmbeddedBrowser?.siteSecurity) return null;
  let url: URL;
  try { url = new URL(props.url); } catch { return null; }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
  return <SiteButton key={JSON.stringify([props.tabId, props.url])} {...props} address={url} />;
}

function SiteButton({ tabId, address, title, host, onSettings }: Props & { address: URL }) {
  const { t } = useI18n();
  const field = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [security, setSecurity] = useState<BrowserSiteSecurity | null>(null);
  const origin = address.origin;
  useLayoutEffect(() => {
    const bridge = window.electronEmbeddedBrowser?.siteSecurity;
    if (!bridge) return;
    let revision = 0;
    const reset = () => { ++revision; setSecurity(null); setOpen(false); };
    function read() {
      const request = ++revision;
      setSecurity(null);
      void bridge.read(tabId).then(next => {
        if (revision !== request) return;
        if (next?.origin === origin) setSecurity(next);
        else setOpen(false);
      }).catch(() => { if (revision === request) reset(); });
    }
    const off = bridge.onChanged(id => { if (id === tabId) read(); });
    const unregister = registerAuthSessionRuntime({ dispose: reset });
    read();
    return () => { ++revision; off(); unregister(); };
  }, [tabId, origin]);

  const status = security?.status ?? 'unknown';
  const warn = status === 'http' || status === 'insecure' || status === 'certificate-error';
  const label = t('browser.siteInfo.button') + ' · ' + t(`browser.siteInfo.${status}`);
  function finish(result: BrowserSiteInfoOverlayResult) {
    setOpen(false);
    if (result.type === 'open-cookies') onSettings('cookies', address.origin + address.pathname);
    else if (result.type === 'open-settings') onSettings();
    else field.current?.focus({ preventScroll: true });
  }
  return <>
    <Trigger type="button" ref={field} data-browser-site-info={status} aria-label={label} title={label}
      aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(value => !value)}>
      {warn ? <><OutlineIcon name="alert" inheritColor />{t('browser.siteInfo.warning')}</>
        : <OutlineIcon name="site-controls" variant="rounded" inheritColor />}
    </Trigger>
    {open && field.current && <SiteInfoSession button={field.current} host={host} tabId={tabId} security={security}
      origin={origin} hostname={address.host} title={title || ''} onFinish={finish} />}
  </>;
}

function SiteInfoSession({ button, host, tabId, security, origin, hostname, title, onFinish }: {
  button: HTMLButtonElement;
  host?: BrowserWorkspaceHost;
  tabId: string;
  security: BrowserSiteSecurity | null;
  origin: string;
  hostname: string;
  title: string;
  onFinish: (result: BrowserSiteInfoOverlayResult) => void;
}) {
  const latest = useRef({ security, title, onFinish });
  latest.current = { security, title, onFinish };
  const update = useRef<() => void>();
  useLayoutEffect(() => {
    const owner = button.ownerDocument.defaultView!;
    let cookieCount: number | null = null;
    let active = true;
    function props(): BrowserSiteInfoOverlayProps {
      const rect = button.getBoundingClientRect();
      const anchor = { leftFraction: rect.left / owner.innerWidth, bottomFraction: rect.bottom / owner.innerHeight };
      return { anchor, host: hostname, origin, title: latest.current.title, security: latest.current.security, cookieCount };
    }
    const session = openBrowserSiteInfoOverlay(host, props());
    const refresh = () => { if (active) void session.updateProps(props()).catch(() => {}); };
    update.current = refresh;
    const observer = new owner.ResizeObserver(refresh);
    observer.observe(button);
    const toolbar = button.closest('[role="toolbar"]');
    if (toolbar) observer.observe(toolbar);
    owner.addEventListener('resize', refresh);
    void window.electronEmbeddedBrowser.siteSecurity.readCookieCount(tabId).then(data => {
      if (active && data?.origin === origin) { cookieCount = data.count; refresh(); }
    }).catch(() => {});
    void session.result.then(result => { if (active) latest.current.onFinish(result); })
      .catch(() => { if (active) latest.current.onFinish({ type: 'cancel' }); });
    return () => {
      active = false;
      update.current = undefined;
      observer.disconnect();
      owner.removeEventListener('resize', refresh);
      void session.cancel().catch(() => {});
    };
  }, [button, host, tabId, origin, hostname]);
  useLayoutEffect(() => { update.current?.(); }, [security, title]);
  return null;
}

import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { afterEach, expect, it, vi } from 'vitest';
import { I18nProvider } from '@/shared/i18n/react';
import type { BrowserSiteInfoOverlayProps } from '@/service/overlay/types';
import { BrowserSiteInfoPanel } from './BrowserSiteInfoPanel';
import { BrowserSiteInfoButton } from './BrowserSiteInfoButton';

const site: BrowserSiteInfoOverlayProps = {
  anchor: { leftFraction: 0.3, bottomFraction: 0.12 }, host: 'example.test', origin: 'https://example.test',
  title: 'Example article', cookieCount: 3, security: {
    origin: 'https://example.test', status: 'secure', fileSystemPermission: 'ask', protocol: 'TLS 1.3', cipher: 'AES_128_GCM', error: '',
    certificates: [{ subject: 'CN=example.test', issuer: 'Local CA', validFrom: 1000, validTo: 2000, serialNumber: '01', fingerprint256: 'AA:07' }],
  },
};

let view: ReactTestRenderer;
afterEach(() => { act(() => view?.unmount()); vi.unstubAllGlobals(); });
function mount(props: BrowserSiteInfoOverlayProps) {
  const onResolve = vi.fn();
  act(() => { view = create(<I18nProvider locale="en-US"><BrowserSiteInfoPanel props={props} onResolve={onResolve} onCancel={vi.fn()} /></I18nProvider>); });
  return onResolve;
}
function click(action: string) {
  act(() => view.root.findByProps({ 'data-site-action': action }).props.onClick());
}
function visible() { return JSON.stringify(view.toJSON()); }

it('opens the verified connection and certificate, returning to the same site menu', () => {
  mount(site);
  expect(visible()).toContain('Connection is secure');
  click('connection');
  expect(visible()).toContain('TLS 1.3');
  click('certificate');
  for (const value of ['Local CA', 'CN=example.test', 'AA:07']) expect(visible()).toContain(value);
  click('back');
  click('back');
  click('about');
  expect(visible()).toContain('Example article');
});

it('leaves an HTTPS origin without Chromium evidence unverified and exposes no certificate action', () => {
  mount({ ...site, security: null });
  click('connection');
  expect(visible()).toContain('Connection status unavailable');
  expect(view.root.findAllByProps({ 'data-site-action': 'certificate' })).toHaveLength(0);
  expect(visible()).not.toContain('Connection is secure');
});

it('keeps a late secure reply from a prior tab out of the active site indicator', async () => {
  let reply!: (info: BrowserSiteInfoOverlayProps['security']) => void;
  const read = vi.fn().mockReturnValueOnce(new Promise(resolve => { reply = resolve; }))
    .mockResolvedValueOnce({ ...site.security, status: 'certificate-error' });
  const unsubscribe = vi.fn();
  vi.stubGlobal('window', { electronOverlay: {}, electronEmbeddedBrowser: { siteSecurity: { read, onChanged: () => unsubscribe } } });
  const button = (id: string) => <I18nProvider locale="en-US">
    <BrowserSiteInfoButton tabId={id} url={site.origin} onSettings={vi.fn()} />
  </I18nProvider>;
  act(() => { view = create(button('first')); });
  await act(async () => { view.update(button('second')); });
  await act(async () => { reply(site.security); });
  expect(unsubscribe).toHaveBeenCalledOnce();
  expect(view.root.findByType('button').props['data-browser-site-info']).toBe('certificate-error');
});

it('shows the origin-scoped cookie count and file permission and routes management actions to the owner', () => {
  const resolve = mount(site);
  click('cookies');
  expect(view.root.findAllByType('dd').map(row => row.children[0])).toEqual([site.origin, '3']);
  click('open-cookies');
  expect(resolve).toHaveBeenCalledWith({ type: 'open-cookies' });
  click('back');
  click('settings');
  expect(visible()).toContain('Ask when requested');
});

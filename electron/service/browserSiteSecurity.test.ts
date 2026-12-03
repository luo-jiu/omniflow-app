import { X509Certificate } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { rootCertificates } from 'node:tls';
import type { Session, WebContents } from 'electron';
import { describe, expect, it, vi } from 'vitest';
import { BrowserSiteCertificates, electronChain } from './browserSiteCertificate';
import { bindBrowserSiteSecurity } from './browserSiteSecurity';

const url = 'https://unit.example/doc';
const cert = { data: rootCertificates[0] } as Electron.Certificate;
const leaf = electronChain(cert)[0];
const details = {
  protocol: 'TLS 1.3', cipher: 'AES_128_GCM', subjectName: leaf.subject, issuer: leaf.issuer,
  validFrom: leaf.validFrom! / 1000, validTo: leaf.validTo! / 1000,
};
const tick = () => new Promise<void>(resolve => setImmediate(resolve));

function fixture(registry?: BrowserSiteCertificates, owner = {}, authorized = () => true) {
  let session = 0, page = 'about:blank';
  const sendCommand = vi.fn<(command: string, params?: unknown, session?: string) => Promise<unknown>>(async command => {
    if (command === 'Target.getTargetInfo') return { targetInfo: { targetId: 'own-browser-target' } };
    if (command === 'Target.attachToTarget') return { sessionId: 'scope-' + ++session };
    return {};
  });
  const debug = Object.assign(new EventEmitter(), { isAttached: () => true, attach: vi.fn(), detach: vi.fn(), sendCommand });
  const cookies = { get: vi.fn<(filter: { url: string }) => Promise<Array<{ name: string; value: string }>>>(
    async () => [{ name: 'private', value: 'synthetic' }]) };
  const wc = Object.assign(new EventEmitter(), { debugger: debug, isDestroyed: () => false, isDevToolsOpened: () => false,
    isLoading: () => true, getURL: () => page, session: { cookies } });
  const observer = bindBrowserSiteSecurity(wc as unknown as WebContents, vi.fn(), registry, owner, authorized);
  const message = (method: string, params: object, id = 'scope-' + session) => debug.emit('message', {}, method, params, id);
  return {
    observer, wc, debug, cookies, message, read: () => observer.read(new Map()),
    start: async (href = url) => { wc.emit('did-start-navigation', { isMainFrame: true, isSameDocument: false, url: href }); await tick(); },
    commit: (href = url) => { page = href; wc.emit('did-navigate', {}, page); },
    frame: (loaderId = 'main-loader', href = url) => message('Page.frameNavigated', { frame: { id: 'top', loaderId, url: href } }),
    response: (loaderId = 'main-loader', extra: object = {}, frameId = 'top', id?: string) => {
      message('Network.responseReceived', { frameId, loaderId, type: 'Document',
        response: { url, securityState: 'secure', securityDetails: details, ...extra } }, id);
    },
  };
}

function verifier() {
  const registry = new BrowserSiteCertificates();
  let proc: Parameters<Session['setCertificateVerifyProc']>[0];
  registry.install({ setCertificateVerifyProc: (fn: typeof proc) => { proc = fn; } } as unknown as Session);
  return { registry, verify: (hostname: string, errorCode = 0) => {
    const callback = vi.fn();
    proc!({ hostname, errorCode, certificate: cert, validatedCertificate: cert } as Electron.Request, callback);
    expect(callback.mock.calls).toEqual([[-3]]);
  } };
}

describe('native site security', () => {
  it('uses the final committed document, its loader and isolated CDP session, allowing a response before commit', async () => {
    const f = fixture();
    await f.start('http://unit.example/redirect');
    f.wc.emit('did-redirect-navigation', { isMainFrame: true, url });
    await tick();
    f.frame();
    f.response('main-loader', {}, 'top', 'foreign-capture-session');
    f.response('main-loader', {}, 'iframe');
    f.response('previous-loader'); f.response('main-loader', { fromServiceWorker: true });
    f.commit();
    expect(f.read()?.status).toBe('unknown');
    f.response(); await tick();
    expect(f.read()).toMatchObject({ status: 'secure', protocol: 'TLS 1.3', origin: 'https://unit.example' });
    expect(f.debug.attach).not.toHaveBeenCalled();
    expect(f.debug.detach).not.toHaveBeenCalled();
    expect(f.debug.sendCommand.mock.calls.filter(([method]) => method.startsWith('Network.'))
      .every(([, , scoped]) => scoped === 'scope-1')).toBe(true);
    expect(f.debug.sendCommand).toHaveBeenCalledWith('Network.disable', undefined, 'scope-1');
    await f.start(); f.frame('different-loader'); f.commit(); f.response('main-loader', {}, 'top', 'scope-1');
    expect(f.read()?.status).toBe('unknown');
    expect(f.read()?.certificates).toEqual([]);
  });

  it('never upgrades unknown or insecure transport based on a URL or an ambiguous visible-state event', async () => {
    const f = fixture();
    await f.start();
    f.message('Security.visibleSecurityStateChanged', { visibleSecurityState: { securityState: 'insecure-broken' } });
    f.response(); f.frame(); f.commit();
    expect(f.read()?.status).toBe('unknown');
    f.message('Security.visibleSecurityStateChanged', { visibleSecurityState: { securityState: 'insecure' } });
    expect(f.read()?.status).toBe('insecure');
    await f.start(); f.frame();
    f.message('Security.visibleSecurityStateChanged', { visibleSecurityState: {
      securityState: 'insecure', certificateSecurityState: { certificateNetworkError: 'net::ERR_CERT_DATE_INVALID' },
    } });
    f.response(); f.commit();
    expect(f.read()).toMatchObject({ status: 'certificate-error', error: 'ERR_CERT_DATE_INVALID' });
    f.debug.emit('detach');
    expect(f.read()?.status).toBe('unknown');
  });

  it('retains a visible chain received before commit only when the loader and document certificate agree', async () => {
    const f = fixture();
    await f.start(); f.frame();
    f.message('Security.visibleSecurityStateChanged', { visibleSecurityState: { securityState: 'secure',
      certificateSecurityState: { certificate: [new X509Certificate(cert.data).raw.toString('base64')] } } });
    f.response(); f.commit();
    expect(f.read()?.certificates[0]).toEqual(leaf);
    f.frame('restored-document');
    expect(f.read()?.status).toBe('unknown');
    expect(f.read()?.certificates).toEqual([]);
  });

  it('preserves native verification decisions and reuses only identified responses in the current account', async () => {
    const { verify, registry } = verifier();
    const owner = {};
    const f = fixture(registry, owner);
    await f.start();
    verify('third-party.invalid'); verify('unit.example', -202); verify('unit.example');
    const evidence = { remoteIPAddress: '192.0.2.1', remotePort: 443, responseTime: 1234.567 };
    f.response('main-loader', { ...evidence, connectionId: 42 }); f.frame(); f.commit();
    expect(f.read()?.certificates).toEqual([leaf]);
    f.observer.release();
    // The next live view belongs to the same workspace owner.
    const again = fixture(registry, owner);
    await again.start(); again.frame(); again.response('main-loader', { ...evidence, connectionId: 0, fromDiskCache: true }); again.commit();
    expect(again.read()?.certificates).toEqual([leaf]);
    again.observer.release();
    for (const [key, ts] of [[{}, evidence.responseTime], [owner, 4567]] as const) {
      const next = fixture(registry, key);
      await next.start(); next.frame(); next.response('main-loader', { ...evidence, connectionId: 0, responseTime: ts }); next.commit();
      expect(next.read()?.certificates[0]?.fingerprint256).toBe('');
      next.observer.release();
    }
    registry.clear(owner);
    const fresh = fixture(registry, owner);
    await fresh.start(); fresh.frame(); fresh.response('main-loader', evidence); fresh.commit();
    expect(fresh.read()?.certificates[0]?.fingerprint256).toBe('');
  });

  it('uses native main-frame certificate failures and never changes a trust decision', async () => {
    const f = fixture();
    await f.start(); const callback = vi.fn();
    f.wc.emit('certificate-error', {}, url, 'net::ERR_CERT_DATE_INVALID', cert, callback, false);
    f.wc.emit('did-fail-load', {}, -201, 'net::ERR_CERT_DATE_INVALID', url, false);
    expect(f.read()?.status).toBe('unknown');
    f.wc.emit('certificate-error', {}, url, 'net::ERR_CERT_DATE_INVALID', cert, callback, true);
    f.wc.emit('did-fail-load', {}, -201, 'net::ERR_CERT_DATE_INVALID', url, true);
    expect(callback).not.toHaveBeenCalled();
    expect(f.read()).toMatchObject({ status: 'certificate-error', error: 'ERR_CERT_DATE_INVALID', certificates: [leaf] });
    expect(await f.observer.readCookieCount()).toBeNull();
  });

  it('reports HTTP, origin permissions, and only the count of URL-applicable cookies for the current document', async () => {
    const f = fixture();
    const local = 'http://localhost/app';
    await f.start(local); f.commit(local);
    expect(f.read()).toMatchObject({ status: 'http', fileSystemPermission: 'ask' });
    expect(f.observer.read(new Map([['http://localhost', false]]))?.fileSystemPermission).toBe('block');
    expect(await f.observer.readCookieCount()).toEqual({ origin: 'http://localhost', count: 1 });
    expect(f.cookies.get).toHaveBeenCalledWith({ url: local });
    const pending = f.observer.readCookieCount();
    await f.start(local);
    expect(await pending).toBeNull();
    f.observer.release();
    await f.start(url); f.commit(url);
    expect(f.read()).toBeNull();
  });
});

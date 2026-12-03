import { createHash } from 'node:crypto';
import type { WebContents } from 'electron';
import type { BrowserSiteCertificate, BrowserSiteSecurity } from '../../src/shared/browser-site-security';
import { chromiumChain, connection, electronChain, fromDocumentResponse, matchesDocumentCertificate, securityError,
  type BrowserSiteCertificates, type CdpSecurityDetails, type Connection } from './browserSiteCertificate';

function webUrl(raw: string) {
  const url = URL.parse(raw);
  if (!url || !['http:', 'https:'].includes(url.protocol)) return null;
  url.hash = '';
  return url;
}

interface Frame { id: string; loaderId: string; url: string; parentId?: string; unreachableUrl?: string }
interface DocumentResponse { frameId: string; loaderId: string; url: string; tls: Connection; keys: string[] }

class Navigation {
  constructor(public url: string) {}
  phase: 'loading' | 'committed' | 'failed' = 'loading';
  committed = '';
  tls = connection();
  session = '';
  attaching = false;
  networkStopped = false;
  matched = false;
  root?: Frame;
  responses: DocumentResponse[] = [];
  failure?: Connection;
  chainWatch?: ReturnType<BrowserSiteCertificates['watch']>;
  unboundWarning = false;
  visible?: { frame: Frame; state: string; error: string; chain: BrowserSiteCertificate[] };
}

// Each HTTPS navigation observes just its own flattened CDP session. Network
// payloads and subresources are never sent to the workspace or written to logs.
export function bindBrowserSiteSecurity(contents: WebContents, changed: () => void, certificates?: BrowserSiteCertificates,
  owner: object = contents, authorized: () => boolean = () => true) {
  let retired = false;
  let nav = new Navigation('');
  let previous: Navigation | undefined;
  const debug = contents.debugger;
  const live = (doc: Navigation) => nav === doc && !retired && authorized() && !contents.isDestroyed();
  const detach = (id: string) => {
    if (id && !contents.isDestroyed() && debug.isAttached()) void debug.sendCommand('Target.detachFromTarget', { sessionId: id }).catch(() => {});
  };
  const retire = (doc: Navigation) => {
    const id = doc.session;
    doc.session = '';
    doc.responses = [];
    doc.chainWatch?.release(); doc.chainWatch = undefined;
    detach(id);
  };
  function stopNetwork(doc: Navigation) {
    if (doc.networkStopped || !doc.session || !live(doc)) return;
    doc.networkStopped = true;
    doc.responses = [];
    void debug.sendCommand('Network.disable', undefined, doc.session).catch(() => {});
  }

  function match(doc: Navigation) {
    const frame = doc.root, session = doc.session;
    if (doc.matched || doc.phase !== 'committed' || !frame || frame.unreachableUrl
      || webUrl(frame.url)?.href !== doc.committed) return;
    const response = doc.responses.find(r => r.frameId === frame.id && r.loaderId === frame.loaderId && r.url === doc.committed);
    if (!response) return;
    doc.matched = true;
    doc.responses = [];
    doc.tls = doc.failure ?? response.tls;
    const initial = doc.tls.certificates[0];
    if (initial) {
      const visible = doc.visible;
      const chain = visible && visible.frame.id === frame.id && visible.frame.loaderId === frame.loaderId &&
        visible.chain[0] && matchesDocumentCertificate(visible.chain[0], initial) ? visible.chain : doc.chainWatch?.find(initial);
      const verified = certificates?.documentChain(owner, response.keys, initial, chain) ?? chain;
      if (verified) doc.tls = { ...doc.tls, certificates: verified };
    }
    changed();
    const leaf = doc.tls.certificates[0];
    if (!leaf || leaf.fingerprint256) { stopNetwork(doc); return; }
    void debug.sendCommand('Network.getCertificate', { origin: new URL(response.url).origin }, session).then(result => {
      if (!live(doc) || doc.session !== session || doc.phase !== 'committed') return;
      const chain = chromiumChain(result?.tableNames);
      if (chain[0] && matchesDocumentCertificate(chain[0], leaf)) {
        certificates?.documentChain(owner, response.keys, leaf, chain);
        doc.tls = { ...doc.tls, certificates: chain };
        changed();
      }
    }).catch(() => {}).finally(() => stopNetwork(doc));
  }

  async function observe(doc: Navigation) {
    if (doc.attaching || contents.isDevToolsOpened() || !doc.url.startsWith('https:')) return;
    doc.attaching = true;
    try {
      if (!debug.isAttached()) debug.attach('1.3');
      const { targetInfo } = await debug.sendCommand('Target.getTargetInfo');
      if (!live(doc)) return;
      const { sessionId } = await debug.sendCommand('Target.attachToTarget', { targetId: targetInfo.targetId, flatten: true });
      if (!live(doc)) { detach(sessionId); return; }
      doc.session = sessionId;
      await Promise.allSettled([
        debug.sendCommand('Page.enable', undefined, sessionId), debug.sendCommand('Security.enable', undefined, sessionId),
        debug.sendCommand('Network.enable', { maxTotalBufferSize: 0, maxResourceBufferSize: 0, maxPostDataSize: 0 }, sessionId),
      ]);
      if (!live(doc) || doc.session !== sessionId) return;
      const tree = await debug.sendCommand('Page.getFrameTree', undefined, sessionId);
      if (live(doc) && doc.session === sessionId && !doc.root && tree?.frameTree?.frame) {
        doc.root = tree.frameTree.frame;
        match(doc);
      }
      if (live(doc) && doc.phase !== 'loading' && !contents.isLoading() && !doc.matched) stopNetwork(doc);
    } catch { /* DevTools or an unavailable CDP domain leaves the connection unknown. */ }
  }

  const message = (_event: Electron.Event, method: string, params: Record<string, any>, session?: string) => {
    const doc = nav;
    if (!live(doc) || !session || session !== doc.session || doc.phase === 'failed') return;
    if (method === 'Page.frameNavigated' && params.frame && !params.frame.parentId) {
      if (doc.matched && doc.root?.loaderId !== params.frame.loaderId) {
        // A BFCache restoration or process change can deliver a new root before
        // Electron reports the next commit. Never expose the previous document.
        doc.matched = false; doc.tls = connection(); changed();
      }
      doc.root = params.frame;
      match(doc);
    } else if (!doc.matched && !doc.networkStopped && method === 'Network.responseReceived' && params.type === 'Document'
      && !params.response?.fromServiceWorker) {
      const url = webUrl(params.response?.url ?? '');
      if (!url || url.protocol !== 'https:') return;
      if (doc.responses.length >= 16) doc.responses.shift();
      const { connectionId, remoteIPAddress, remotePort, responseTime } = params.response;
      const socket = Number.isSafeInteger(connectionId) && connectionId > 0 && remoteIPAddress && remotePort
        ? JSON.stringify([url.origin, connectionId, remoteIPAddress, remotePort]) : '';
      // Cached documents have no live socket ID. CDP reports the original
      // response's exact timestamp, which identifies the already matched fetch.
      const keys = socket ? [socket] : [];
      if (Number.isFinite(responseTime) && responseTime > 0 && remoteIPAddress && remotePort) {
        const digest = createHash('sha256').update(url.href).digest('hex');
        keys.push(JSON.stringify([digest, responseTime, remoteIPAddress, remotePort]));
      }
      doc.responses.push({ url: url.href, keys, frameId: params.frameId, loaderId: params.loaderId,
        tls: fromDocumentResponse(params.response.securityState, params.response.securityDetails) });
      match(doc);
    } else if (method === 'Security.visibleSecurityStateChanged') {
      const visible = params.visibleSecurityState;
      const detail: CdpSecurityDetails | undefined = visible?.certificateSecurityState;
      const error = securityError(detail?.certificateNetworkError);
      const state = visible?.securityState;
      const frame = doc.root;
      const bound = frame && !frame.unreachableUrl && webUrl(frame.url)?.href === (doc.committed || doc.url);
      if (!bound) {
        // Security events carry no loader ID. A warning received before the root
        // is identified can suppress a green indicator, but cannot implicate it.
        if (state === 'insecure' || state === 'insecure-broken' || error) doc.unboundWarning = true;
        return;
      }
      const chain = chromiumChain(detail?.certificate);
      doc.visible = { frame, state, error, chain };
      const leaf = doc.tls.certificates[0];
      if (chain[0] && leaf && matchesDocumentCertificate(chain[0], leaf)) doc.tls = { ...doc.tls, certificates: chain };
      changed();
    }
  };
  debug.on('message', message);
  debug.on('detach', () => {
    nav.session = '';
    nav.responses = []; nav.root = undefined; nav.visible = undefined; nav.matched = false;
    if (nav.phase === 'committed' && nav.committed.startsWith('https:')) {
      nav.tls = connection(); changed();
    }
  });
  contents.on('did-start-navigation', details => {
    if (retired || !authorized() || !details.isMainFrame || details.isSameDocument) return;
    if (nav.phase === 'committed') previous = nav;
    const next = new Navigation(webUrl(details.url)?.href ?? '');
    next.chainWatch = certificates?.watch(webUrl(next.url));
    retire(nav);
    nav = next;
    changed(); void observe(nav);
  });
  contents.on('did-redirect-navigation', details => {
    if (!live(nav) || !details.isMainFrame || nav.phase !== 'loading') return;
    const redirect = webUrl(details.url);
    const watch = certificates?.watch(redirect);
    nav.chainWatch?.release(); nav.chainWatch = watch;
    nav.url = redirect?.href ?? '';
    nav.failure = undefined;
    void observe(nav);
  });
  contents.on('certificate-error', (_event, raw, error, certificate, _callback, isMainFrame) => {
    // Let Chromium apply its normal certificate decision. Only observe this exact main navigation.
    if (isMainFrame && nav.phase === 'loading' && webUrl(raw)?.href === nav.url) {
      nav.failure = { ...connection('certificate-error'), error: securityError(error), certificates: electronChain(certificate) };
    }
  });
  contents.on('did-navigate', (_event, raw) => {
    if (!live(nav)) return;
    const url = webUrl(raw);
    if (nav.phase !== 'loading') { retire(nav); nav = new Navigation(url?.href ?? ''); }
    nav.phase = 'committed'; nav.url = nav.committed = url?.href ?? ''; previous = undefined;
    nav.tls = nav.failure ?? connection(url?.protocol === 'http:' ? 'http' : 'unknown');
    match(nav); changed();
  });
  contents.on('did-navigate-in-page', (_event, raw, isMainFrame) => {
    const url = webUrl(raw);
    if (isMainFrame && nav.phase === 'committed' && url && url.origin === webUrl(nav.committed)?.origin) {
      nav.url = url.href; changed();
    }
  });
  contents.on('did-fail-load', (_event, code, description, raw, isMainFrame) => {
    if (!isMainFrame || webUrl(raw)?.href !== nav.url) return;
    if (code === -3) {
      if (previous && previous.url === webUrl(contents.getURL())?.href) {
        retire(nav); nav = previous; previous = undefined; changed();
      }
      return;
    }
    nav.phase = 'failed'; previous = undefined;
    const error = securityError(description);
    nav.tls = nav.failure ?? { ...connection(error.startsWith('ERR_CERT_') || (code <= -200 && code > -220) ? 'certificate-error' : 'unknown'), error };
    retire(nav); changed();
  });
  contents.on('did-stop-loading', () => {
    const doc = nav;
    setImmediate(() => { if (live(doc) && !doc.matched && doc.phase !== 'loading') stopNetwork(doc); });
  });
  contents.on('render-process-gone', () => { retire(nav); nav = new Navigation(''); previous = undefined; changed(); });
  function release() {
    retired = true; retire(nav); nav = new Navigation(''); previous = undefined;
  }
  contents.once('destroyed', () => { release(); debug.off('message', message); });
  return {
    release,
    read(decisions: ReadonlyMap<string, boolean>): BrowserSiteSecurity | null {
      const origin = webUrl(nav.url)?.origin;
      if (!live(nav) || !origin || (nav.phase === 'committed' && webUrl(contents.getURL())?.href !== nav.url)) return null;
      const decision = decisions.get(origin);
      let { status, error } = nav.tls;
      if (nav.committed.startsWith('https:') && status !== 'certificate-error') {
        const signal = nav.visible;
        if (signal && signal.frame.id === nav.root?.id && signal.frame.loaderId === nav.root.loaderId) {
          if (signal.error) { status = 'certificate-error'; error = signal.error; }
          else if (['insecure', 'insecure-broken'].includes(signal.state)) status = 'insecure';
          else if (status === 'secure' && signal.state !== 'secure') status = 'unknown';
        } else if (status === 'secure' && (nav.unboundWarning || signal?.error ||
          signal?.state === 'insecure' || signal?.state === 'insecure-broken')) status = 'unknown';
      }
      return { origin, ...nav.tls, status, error, fileSystemPermission: decision === undefined ? 'ask' : decision ? 'allow' : 'block' };
    },
    async readCookieCount() {
      const doc = nav, url = contents.getURL();
      const parsed = webUrl(url);
      if (!live(doc) || doc.phase !== 'committed' || !parsed || parsed.href !== doc.url) return null;
      const count = (await contents.session.cookies.get({ url })).length;
      return live(doc) && doc.phase === 'committed' && contents.getURL() === url ? { origin: parsed.origin, count } : null;
    },
  };
}

import { X509Certificate } from 'node:crypto';
import type { BrowserSiteCertificate, BrowserSiteSecurity } from '../../src/shared/browser-site-security';

export type Connection = Pick<BrowserSiteSecurity, 'status' | 'protocol' | 'cipher' | 'certificates' | 'error'>;
export function connection(status: Connection['status'] = 'unknown'): Connection {
  return { status, protocol: '', cipher: '', certificates: [], error: '' };
}

export function securityError(raw: unknown) {
  return typeof raw === 'string' ? raw.match(/^(?:net::)?(ERR_[A-Z0-9_]+)$/)?.[1] ?? '' : '';
}

function parse(value: string | Buffer) {
  try {
    if (!value.length || value.length > 128 * 1024) return null;
    const cert = new X509Certificate(value);
    const millis = (text: string) => Number.isFinite(Date.parse(text)) ? Date.parse(text) : null;
    return { subject: cert.subject, issuer: cert.issuer, validFrom: millis(cert.validFrom), validTo: millis(cert.validTo),
      serialNumber: cert.serialNumber, fingerprint256: cert.fingerprint256 };
  } catch { return null; }
}

export function chromiumChain(raw: unknown): BrowserSiteCertificate[] {
  if (!Array.isArray(raw) || raw.length > 16) return [];
  const result: BrowserSiteCertificate[] = [];
  for (const base64 of raw) {
    if (typeof base64 !== 'string' || base64.length > 128 * 1024) break;
    const certificate = parse(Buffer.from(base64, 'base64'));
    if (!certificate) break;
    result.push(certificate);
  }
  return result;
}

export function electronChain(leaf: Electron.Certificate): BrowserSiteCertificate[] {
  const chain: BrowserSiteCertificate[] = [];
  const seen = new Set<string>();
  for (let cert: Electron.Certificate | undefined = leaf; cert && chain.length < 16; cert = cert.issuerCert) {
    const item = parse(cert.data);
    if (!item || seen.has(item.fingerprint256)) break;
    seen.add(item.fingerprint256);
    chain.push(item);
  }
  return chain;
}

export interface CdpSecurityDetails {
  protocol?: string; cipher?: string; subjectName?: string; issuer?: string; validFrom?: number; validTo?: number;
  certificate?: string[]; certificateNetworkError?: string;
}

export function fromDocumentResponse(state: string, details?: CdpSecurityDetails): Connection {
  const info = connection();
  if (state === 'insecure' || state === 'insecure-broken') info.status = 'insecure';
  if (!details) return info;
  const { subjectName: subject, issuer, validFrom, validTo } = details;
  info.protocol = details.protocol ?? '';
  info.cipher = details.cipher ?? '';
  if (subject && issuer && typeof validFrom === 'number' && Number.isFinite(validFrom) && typeof validTo === 'number' && Number.isFinite(validTo)) {
    info.certificates = [{ subject, issuer, validFrom: validFrom * 1000, validTo: validTo * 1000, serialNumber: '', fingerprint256: '' }];
    if (state === 'secure' && info.protocol && info.cipher) info.status = 'secure';
  }
  return info;
}

/** Network.getCertificate is origin-based. Display a chain only if its leaf
 * agrees with the identity, issuer and dates of the top-level TLS response. */
export function matchesDocumentCertificate(leaf: BrowserSiteCertificate, response: BrowserSiteCertificate) {
  const commonName = (dn: string) => dn.split('\n').find(field => field.startsWith('CN='))?.slice(3);
  return leaf.validFrom === response.validFrom && leaf.validTo === response.validTo
    && (leaf.subject === response.subject || commonName(leaf.subject) === response.subject)
    && (leaf.issuer === response.issuer || commonName(leaf.issuer) === response.issuer);
}

interface HostCertificates { watchers: number; chains: Map<string, BrowserSiteCertificate[]>; overflow: boolean }

/** The verifier reports a hostname, not a tab ID. A per-live-host collection
 * can supplement an identified Document response, never determine its status. */
export class BrowserSiteCertificates {
  private hosts = new Map<string, HostCertificates>();
  private documents = new WeakMap<object, Map<string, BrowserSiteCertificate[]>>();

  clear(owner: object) {
    this.documents.delete(owner);
  }

  // Chromium can reuse an already verified connection without invoking the
  // verifier again. Reuse a chain only for the same native connection, host,
  // and leaf identity within this workspace session.
  documentChain(owner: object, keys: string[], leaf: BrowserSiteCertificate, current?: BrowserSiteCertificate[]) {
    if (!keys.length) return current;
    let entries = this.documents.get(owner);
    if (!entries) { entries = new Map(); this.documents.set(owner, entries); }

    if (current) {
      for (const key of keys) {
        entries.delete(key);
        if (entries.size >= 64) entries.delete(entries.keys().next().value!);
        entries.set(key, current);
      }
      return current;
    }
    for (const key of keys) {
      const previous = entries.get(key);
      if (previous && matchesDocumentCertificate(previous[0], leaf)) return previous;
    }
    return undefined;
  }


  install(session: Electron.Session) {
    session.setCertificateVerifyProc((request, callback) => {
      // -3 returns Chromium's verification result, including its CT policy. Keep
      // the decision independent from whether metadata can be recorded.
      callback(-3);
      const entry = this.hosts.get(request.hostname.toLowerCase());
      if (!entry || entry.overflow || request.errorCode !== 0) return;
      const chain = electronChain(request.validatedCertificate ?? request.certificate);
      const fingerprint = chain[0]?.fingerprint256;
      if (!fingerprint) return;
      if (!entry.chains.has(fingerprint) && entry.chains.size >= 4) {
        entry.overflow = true; entry.chains.clear(); return;
      }
      entry.chains.set(fingerprint, chain);
    });
  }

  watch(url: URL | null) {
    if (!url || url.protocol !== 'https:') return undefined;
    const host = url.hostname.replace(/^\[|\]$/g, '').toLowerCase();
    let entry = this.hosts.get(host);
    if (!entry) {
      if (this.hosts.size >= 128) return undefined;
      entry = { watchers: 0, chains: new Map(), overflow: false };
      this.hosts.set(host, entry);
    }
    const observed = entry;
    observed.watchers++;
    return {
      find: (leaf: BrowserSiteCertificate) => {
        if (observed.overflow) return undefined;
        const matches = [...observed.chains.values()].filter(chain => matchesDocumentCertificate(chain[0], leaf));
        return matches.length === 1 ? matches[0] : undefined;
      },
      release: () => {
        if (--observed.watchers === 0) this.hosts.delete(host);
      },
    };
  }
}

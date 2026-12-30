import { lookup } from 'node:dns';
import { request as httpRequest, type IncomingMessage } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { BlockList, isIP } from 'node:net';
import { networkInterfaces } from 'node:os';

type Failure = 'invalidSource' | 'blockedSource' | 'notImage' | 'tooLarge' | 'unavailable' | 'cancelled';

export class PublicImageError extends Error {
  constructor(readonly code: Failure) {
    super(code);
  }
}

// Exclude special-purpose networks, including transition/translation addresses.
// Only native global unicast v6 is eligible. Never unwrap a v4-mapped literal.
const blocked = new BlockList();
for (const [address, prefix] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8],
  ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24],
  ['192.31.196.0', 24], ['192.52.193.0', 24], ['192.88.99.0', 24], ['192.168.0.0', 16],
  ['192.175.48.0', 24], ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24],
  ['224.0.0.0', 4], ['240.0.0.0', 4],
] as const) blocked.addSubnet(address, prefix);
blocked.addAddress('168.63.129.16'); // Azure platform virtual IP
for (const [address, prefix] of [
  ['2001::', 23], ['2001:db8::', 32], ['2002::', 16], ['2620:4f:8000::', 48], ['3fff::', 20],
] as const) blocked.addSubnet(address, prefix, 'ipv6');

function checkedUrl(source: string, previous?: URL): URL {
  if (!source || typeof source !== 'string' || source.length > 8192 || /[\\\p{Cc}]/u.test(source)
    || (!previous && !/^https?:\/\/[^/]/iu.test(source))) throw new PublicImageError('invalidSource');
  let url: URL;
  try { url = new URL(source, previous); } catch { throw new PublicImageError('invalidSource'); }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.port
    || (previous?.protocol === 'https:' && url.protocol !== 'https:')) throw new PublicImageError('blockedSource');
  return url;
}

function lookupAll(host: string, signal: AbortSignal): Promise<string[]> {
  // System lookup cannot be cancelled. Ignore late results and never chain a request from them.
  return new Promise((resolve, reject) => {
    const abort = () => reject(new PublicImageError('cancelled'));
    signal.addEventListener('abort', abort, { once: true });
    lookup(host, { all: true, verbatim: true }, (error, records) => {
      signal.removeEventListener('abort', abort);
      if (error) reject(error);
      else resolve(records.map(record => record.address));
    });
  });
}

// Some macOS tunnels give every name a synthetic address. An interface alone
// cannot prove where a proxy will forward a request. Trust only Google's HTTPS
// thumbnail endpoint, never an arbitrary name, an IP literal or a mixed answer.
function isProxiedThumbnail(url: URL, addresses: string[], interfaces: ReturnType<typeof networkInterfaces>) {
  const [address] = addresses;
  if (addresses.length !== 1 || isIP(address) !== 4 || !address.startsWith('198.18.')) return false;
  if (url.protocol !== 'https:' || !/^encrypted-tbn[0-3]\.gstatic\.com$/u.test(url.hostname)
    || url.pathname !== '/images') return false;
  const queries = url.searchParams.getAll('q');
  if (queries.length !== 1 || !/^tbn:[\w-]+$/u.test(queries[0])) return false;
  for (const [key, value] of url.searchParams) {
    if (key !== 'q' && (!/^[\w-]+$/u.test(key) || !/^[\w.=-]*$/u.test(value))) return false;
  }

  // Exclude every directly attached /30, including its gateway. An unrelated
  // adapter in the same pool makes the route ambiguous, so fail closed.
  const direct = new BlockList();
  let tunnel = false;
  for (const [name, entries] of Object.entries(interfaces)) {
    for (const entry of entries ?? []) {
      if (entry.family !== 'IPv4' || !entry.address.startsWith('198.18.')) continue;
      if (!/^utun\d+$/u.test(name) || entry.internal !== false || entry.netmask !== '255.255.255.252') return false;
      direct.addSubnet(entry.address, 30);
      tunnel = true;
    }
  }
  return tunnel && !direct.check(address);
}

async function resolvePublicAddress(url: URL, host: string, signal: AbortSignal) {
  const literal = isIP(host);
  if (!literal && (!host.includes('.') || /(^|\.)(localhost|local|internal|lan|home\.arpa)$/iu.test(host))) {
    throw new PublicImageError('blockedSource');
  }
  const addresses = literal ? [host] : await lookupAll(host, signal);
  signal.throwIfAborted();
  if (!addresses.length) throw new PublicImageError('unavailable');
  const interfaces = networkInterfaces();
  const local = new BlockList();
  for (const entries of Object.values(interfaces)) {
    for (const { address, family } of entries ?? []) local.addAddress(address, family === 'IPv6' ? 'ipv6' : 'ipv4');
  }
  if (isProxiedThumbnail(url, addresses, interfaces) && !local.check(addresses[0])) return addresses[0];
  // Reject the whole answer on a private/public mix, even if the first result is public.
  for (const address of addresses) {
    const family = isIP(address);
    const type = family === 6 ? 'ipv6' : 'ipv4';
    if (!family || (family === 6 && (!/^[23][\da-f]{3}:/iu.test(address) || address.includes('%')))
      || blocked.check(address, type) || local.check(address, type)) throw new PublicImageError('blockedSource');
  }
  return addresses[0];
}

async function requestImage(url: URL, signal: AbortSignal): Promise<IncomingMessage> {
  signal.throwIfAborted();
  const host = url.hostname.replace(/^\[|\]$|\.$/gu, '');
  const address = await resolvePublicAddress(url, host, signal);
  signal.throwIfAborted();
  const secure = url.protocol === 'https:';
  const peer = new BlockList();
  const family = isIP(address) === 6 ? 'ipv6' : 'ipv4';
  peer.addAddress(address, family);
  return new Promise((resolve, reject) => {
    // Connect to the validated IP directly. Preserve the authority for HTTP and TLS only.
    const request = (secure ? httpsRequest : httpRequest)({
      hostname: address, agent: false, signal, path: url.pathname + url.search,
      servername: isIP(host) ? '' : host, rejectUnauthorized: true,
      headers: { Host: url.host, Accept: 'image/png,image/jpeg,image/gif,image/webp', 'Accept-Encoding': 'identity' },
      maxHeaderSize: 16 * 1024,
    });
    request.once('error', reject);
    request.once('upgrade', (_, socket) => {
      socket.destroy();
      reject(new PublicImageError('unavailable'));
    });
    request.once('response', response => {
      response.once('error', reject);
      resolve(response);
    });
    request.once('socket', socket => {
      socket.once(secure ? 'secureConnect' : 'connect', () => {
        if (!socket.remoteAddress || !peer.check(socket.remoteAddress, family)) {
          request.destroy(new PublicImageError('blockedSource'));
          return;
        }
        request.end();
      });
    });
  });
}

export async function openPublicImage(source: string, signal: AbortSignal): Promise<IncomingMessage> {
  let url = checkedUrl(source);
  for (let hops = 0; ; hops++) {
    const response = await requestImage(url, signal);
    const { statusCode, headers } = response;
    if (statusCode === 200) return response;
    response.destroy();
    if (hops >= 4 || !headers.location || ![301, 302, 303, 307, 308].includes(statusCode ?? 0)) {
      throw new PublicImageError('unavailable');
    }
    url = checkedUrl(headers.location, url);
  }
}

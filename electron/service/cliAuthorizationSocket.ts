import { constants, chmodSync, closeSync, fstatSync, lstatSync, mkdirSync, openSync, unlinkSync } from 'node:fs';
import { createConnection, createServer, type Server, type Socket } from 'node:net';
import path from 'node:path';

export type CliAuthorizationRequest = { libraryId: number; username: string; baseUrl: string; code: string };
export type CliAuthorizationGrant = { token: string; expiresAt: string; revoke(): Promise<unknown> };
type Authorize = (input: CliAuthorizationRequest, signal: AbortSignal) => Promise<CliAuthorizationGrant>;

export class CliAuthorizationError extends Error {
  constructor(readonly code: 'invalid-request' | 'identity-mismatch' | 'unavailable' | 'busy' | 'denied' | 'cancelled' | 'expired') {
    super(code);
  }
}

function parseRequest(frame: Buffer): CliAuthorizationRequest {
  let value;
  try { value = JSON.parse(frame.toString('utf8')); } catch { /* Invalid frames have one public error. */ }
  if (!value || value.version !== 1 || !Number.isSafeInteger(value.libraryId) || value.libraryId < 1
    || typeof value.username !== 'string' || !value.username || value.username.length > 256
    || typeof value.baseUrl !== 'string' || !value.baseUrl || value.baseUrl.length > 2048
    || typeof value.code !== 'string' || !/^\d{6}$/.test(value.code)) throw new CliAuthorizationError('invalid-request');
  const { libraryId, username, baseUrl, code } = value;
  return { libraryId, username, baseUrl, code };
}

type Peer = {
  socket: Socket;
  controller: AbortController;
  libraryId?: number;
  grant?: CliAuthorizationGrant;
  timer?: NodeJS.Timeout;
  work?: Promise<void>;
  closing?: Promise<void>;
};

/** The BSD open-time lock serializes listeners and permits recovery after an unclean exit. */
async function lockEndpoint(directory: string) {
  const uid = process.getuid?.();
  mkdirSync(directory, { mode: 0o700, recursive: true });
  const parent = lstatSync(directory);
  if (!parent.isDirectory() || parent.uid !== uid || (parent.mode & 0o077)) throw new Error('private-directory-required');
  // Darwin O_EXLOCK acquires the lock before open returns. Node does not export this BSD flag.
  const flags = constants.O_CREAT | constants.O_RDWR | constants.O_NOFOLLOW | constants.O_NONBLOCK | 0x20;
  const fd = openSync(path.join(directory, 'cli-authorization.lock'), flags, 0o600);
  try {
    const lock = fstatSync(fd);
    if (!lock.isFile() || lock.uid !== uid || (lock.mode & 0o077) || lock.nlink !== 1) throw new Error('invalid-lock');
    const endpoint = path.join(directory, 'cli-authorization.sock');
    const existing = lstatSync(endpoint, { throwIfNoEntry: false });
    if (existing) {
      if (!existing.isSocket() || existing.uid !== uid) throw new Error('invalid-endpoint');
      const stale = await new Promise<boolean>(resolve => {
        const probe = createConnection(endpoint);
        probe.setTimeout(1000);
        probe.once('timeout', () => { probe.destroy(); resolve(false); });
        probe.once('connect', () => { probe.destroy(); resolve(false); });
        probe.once('error', (error: NodeJS.ErrnoException) => resolve(error.code === 'ECONNREFUSED'));
      });
      const candidate = lstatSync(endpoint, { throwIfNoEntry: false });
      if (!stale || candidate?.ino !== existing.ino || candidate?.dev !== existing.dev) throw new Error('endpoint-in-use');
      unlinkSync(endpoint);
    }
    return { fd, endpoint };
  } catch (error) {
    closeSync(fd);
    throw error;
  }
}

export function createCliAuthorizationSocket(authorize: Authorize, changed: (libraryId: number) => void) {
  const peers = new Set<Peer>();
  let server: Server | undefined;
  let startWork: Promise<boolean> | undefined;
  let lockFd: number | undefined;
  let approving = false;

  function closePeer(peer: Peer) {
    if (peer.closing) return peer.closing;
    peer.controller.abort();
    peer.socket.destroy();
    clearTimeout(peer.timer);
    const grant = peer.grant;
    peer.grant = undefined;
    if (grant && peer.libraryId) changed(peer.libraryId);
    peer.closing = Promise.allSettled([peer.work, grant?.revoke()]).then(() => { peers.delete(peer); });
    return peer.closing;
  }

  function accept(socket: Socket) {
    socket.on('error', () => socket.destroy());
    function reject(code: CliAuthorizationError['code']) {
      socket.end(JSON.stringify({ ok: false, error: code }) + '\n', () => socket.destroy());
    }
    if (peers.size >= 8) { reject('busy'); return; }
    const peer: Peer = { socket, controller: new AbortController() };
    peers.add(peer);
    const { signal } = peer.controller;
    socket.once('close', () => { void closePeer(peer); });
    socket.once('end', () => { void closePeer(peer); });
    peer.timer = setTimeout(() => { void closePeer(peer); }, 5_000);
    let frame = Buffer.alloc(0);
    let requested = false;
    socket.on('data', (chunk: Buffer) => {
      if (socket.writableEnded || socket.destroyed || requested) { void closePeer(peer); return; }
      if (frame.length + chunk.length > 4096) { reject('invalid-request'); return; }
      frame = Buffer.concat([frame, chunk]);
      const end = frame.indexOf(10);
      if (end < 0) return;
      requested = true;
      let input: CliAuthorizationRequest;
      try {
        if (end !== frame.length - 1) throw new Error('extra-data');
        input = parseRequest(frame);
      } catch { reject('invalid-request'); return; }
      if (approving || active(input.libraryId)) { reject('busy'); return; }
      approving = true;
      peer.libraryId = input.libraryId;
      clearTimeout(peer.timer);
      peer.timer = setTimeout(() => { void closePeer(peer); }, 120_000);
      peer.work = authorize(input, signal).then(async grant => {
        if (signal.aborted || socket.destroyed || socket.writableEnded) { await grant.revoke(); return; }
        peer.grant = grant;
        clearTimeout(peer.timer);
        socket.write(JSON.stringify({ ok: true, token: grant.token, expiresAt: grant.expiresAt }) + '\n');
        changed(input.libraryId);
        peer.timer = setTimeout(() => { void closePeer(peer); }, Math.max(0, Date.parse(grant.expiresAt) - Date.now()));
        peer.timer.unref();
      }).catch((error: unknown) => {
        if (!signal.aborted && !socket.destroyed) {
          const code = error instanceof CliAuthorizationError ? error.code : 'unavailable';
          reject(code);
        }
      }).finally(() => { approving = false; });
    });
  }

  async function listen(directory: string) {
    if (process.platform !== 'darwin') return false;
    try {
      const { fd, endpoint } = await lockEndpoint(directory);
      lockFd = fd;
      const listener = createServer(accept);
      server = listener;
      await new Promise<void>((resolve, reject) => {
        listener.once('error', reject);
        listener.listen(endpoint, () => { listener.removeListener('error', reject); resolve(); });
      });
      chmodSync(endpoint, 0o600);
      return true;
    } catch {
      if (server?.listening) await new Promise<void>(resolve => server!.close(() => resolve()));
      server = undefined;
      if (lockFd !== undefined) closeSync(lockFd);
      lockFd = undefined;
      return false;
    }
  }

  function disconnect(libraryId?: number) {
    return Promise.allSettled([...peers].filter(peer => libraryId === undefined || peer.libraryId === libraryId).map(closePeer));
  }

  function active(id: number) {
    return [...peers].some(peer => peer.libraryId === id && Boolean(peer.grant));
  }
  return {
    start(directory: string) {
      startWork ??= listen(directory).then(listening => {
        if (!listening) startWork = undefined;
        return listening;
      });
      return startWork;
    },
    active,
    disconnect,
    async stop() {
      await startWork;
      const stopped = server?.listening ? new Promise<void>(resolve => server!.close(() => resolve())) : undefined;
      await Promise.all([disconnect(), stopped]);
      if (lockFd !== undefined) closeSync(lockFd);
      lockFd = undefined;
      server = undefined;
      startWork = undefined;
    },
  };
}

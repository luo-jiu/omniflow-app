import { createHash, randomUUID } from 'node:crypto';
import type { BrowserWindow, IpcMainInvokeEvent } from 'electron';
import {
  COLLECTOR_IPC, CollectorFailure, type CollectorCommand, type CollectorDispatch,
  type CollectorOwner, type CollectorRejected, type CollectorReply,
} from '../../../src/shared/chrome-collector';
import { isCollectorId, parseCollectorRequest, projectCollectorReply } from './commands';
import { bindImageReader } from './image-reader';
import { isCollectorInstalled, startCollectorTransport } from './transport';

type Workspace = { win: BrowserWindow; owner: CollectorOwner };
type Connection = Workspace & { profileId: string; connectionId: string; accountScope: string };

const changed: CollectorRejected = { ok: false, error: 'sessionChanged' };

function isOwner(value: unknown): value is CollectorOwner {
  if (!value || typeof value !== 'object') return false;
  const { sessionId, accountId, username } = value as CollectorOwner;
  return isCollectorId(sessionId) && Number.isSafeInteger(accountId) && accountId > 0 &&
    typeof username === 'string' && username.length <= 256 && !!username.trim() && !/[\p{Cc}\p{Cf}]/u.test(username);
}

export function createCollectorBroker(
  backend: string, primary: () => BrowserWindow | null, onChange: () => void,
) {
  const owners = new Map<BrowserWindow, CollectorOwner>();
  const pending = new Map<string, (reply: CollectorReply) => void>();
  let connection: Connection | undefined;
  let closeTransport: (() => void) | undefined;
  let disposed = false;

  function current({ win, owner }: Workspace) {
    return !disposed && !win.isDestroyed() && win === primary() && owners.get(win) === owner;
  }

  function replaceConnection(next?: Connection) {
    connection = next;
    for (const finish of pending.values()) finish(changed);
    onChange();
  }

  const disconnect = () => replaceConnection();

  function retire(win: BrowserWindow) {
    owners.delete(win);
    if (connection?.win === win) disconnect();
  }

  function bind(win: BrowserWindow, trusted: (event: IpcMainInvokeEvent) => boolean) {
    const { webContents } = win;
    bindImageReader(win, trusted);
    webContents.ipc.handle(COLLECTOR_IPC.bind, (event, owner: unknown) => {
      if (disposed || !trusted(event) || (owner !== null && !isOwner(owner))) return false;
      retire(win);
      if (owner) owners.set(win, owner);
      return true;
    });
    webContents.ipc.handle(COLLECTOR_IPC.reply, (event, callId: string, result: CollectorReply) => {
      if (!trusted(event) || connection?.win !== win || !current(connection)) return false;
      const finish = pending.get(callId);
      if (!finish) return false;
      finish(result);
      return true;
    });
    webContents.on('did-start-navigation', details => {
      if (details.isMainFrame && !details.isSameDocument) retire(win);
    });
    webContents.on('render-process-gone', () => retire(win));
    win.once('closed', () => retire(win));
  }

  // Only an explicit connect request from the side panel starts a session.
  // Keep the handoff synchronous so navigation cannot interleave with it.
  function connect(profileId: string): CollectorReply {
    const win = primary();
    if (!win || win.isDestroyed()) return { ok: false, error: 'desktopOffline' };
    const owner = owners.get(win);
    if (!owner) return { ok: false, error: 'notSignedIn' };
    const accountScope = createHash('sha256').update(JSON.stringify([backend, owner.accountId, profileId])).digest('hex');
    const connectionId = randomUUID();
    replaceConnection({ win, owner, profileId, connectionId, accountScope });
    return { ok: true, connectionId, accountScope };
  }

  function dispatch(client: Connection, command: CollectorCommand): Promise<CollectorReply> {
    if (pending.size >= 16) return Promise.resolve({ ok: false, error: 'busy' });
    const callId = randomUUID();
    const request: CollectorDispatch = {
      callId, sessionId: client.owner.sessionId, accountScope: client.accountScope, command,
    };
    return new Promise(resolve => {
      const timeout = setTimeout(() => finish({ ok: false, error: 'timeout' }), 25_000);
      function finish(reply: CollectorReply) {
        clearTimeout(timeout);
        pending.delete(callId);
        if (connection !== client || !current(client)) return resolve(changed);
        try {
          const projected = projectCollectorReply(command, reply);
          if (command.action === 'locate' && projected.ok) {
            if (client.win.isMinimized()) client.win.restore();
            client.win.show();
          }
          resolve(projected);
        } catch { resolve({ ok: false, error: 'internalError' }); }
      }
      pending.set(callId, finish);
      try { client.win.webContents.send(COLLECTOR_IPC.dispatch, request); }
      catch { finish({ ok: false, error: 'desktopOffline' }); }
    });
  }

  async function receive(raw: unknown): Promise<CollectorReply> {
    try {
      if (disposed) return { ok: false, error: 'desktopOffline' };
      const request = parseCollectorRequest(raw);
      if (request.action === 'connect') return connect(request.profileId);
      const client = connection;
      if (!client || client.profileId !== request.profileId || client.connectionId !== request.connectionId) {
        return { ok: false, error: 'notConnected' };
      }
      if (!current(client)) { disconnect(); return changed; }
      if (request.action === 'disconnect') {
        disconnect();
        return { ok: true };
      }
      return await dispatch(client, request.command);
    } catch (error) {
      return { ok: false, error: error instanceof CollectorFailure ? error.code : 'internalError' };
    }
  }

  return {
    bind, retire, disconnect, connected: () => !!connection,
    async start() {
      if (disposed || !isCollectorInstalled()) return;
      const close = await startCollectorTransport(receive);
      if (disposed) close();
      else closeTransport = close;
    },
    dispose() {
      disposed = true;
      for (const win of owners.keys()) retire(win);
      closeTransport?.();
    },
  };
}

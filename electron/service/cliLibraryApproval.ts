import { dialog, ipcMain, type BrowserWindow, type IpcMainInvokeEvent } from 'electron';
import { homedir } from 'node:os';
import path from 'node:path';
import type { LibraryAccessRequest } from '../../src/shared/library-access-lock';
import { getTranslator, type AppLocale } from '../../src/shared/i18n';
import { MacLibraryKeyError } from '../platform/macos/library-access-key';
import { CliAuthorizationError, createCliAuthorizationSocket } from './cliAuthorizationSocket';

type Identity = Pick<LibraryAccessRequest, 'username' | 'token'>;
export type LibraryAccessResponse = {
  id?: unknown; name?: unknown; accessLocked?: unknown; unlocked?: unknown; unlockToken?: unknown;
  expiresAt?: unknown; challengeId?: unknown; challenge?: unknown;
};
export type DeviceResponse = { status: number; data?: LibraryAccessResponse };

export function validLibraryIdentity(value?: Identity | null): value is Identity {
  return Boolean(value && typeof value.username === 'string' && value.username.length > 0 && value.username.length <= 256
    && !Array.from(value.username).some(char => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127)
    && typeof value.token === 'string' && /^[!-~]{1,512}$/.test(value.token));
}

function matchesApi(raw: string, api: string) {
  try {
    const url = new URL(raw);
    return /^https?:$/.test(url.protocol) && !url.username && !url.password && !url.search && !url.hash
      && url.href.replace(/\/+$/, '') + '/api' === api;
  } catch { return false; }
}

function documentKey(raw: string | undefined) {
  if (!raw) return null;
  try { const url = new URL(raw); url.hash = ''; return url.href; } catch { return null; }
}

export function registerCliLibraryApproval(options: {
  base: string;
  appDocumentUrl?: string;
  getLocale?: (window: BrowserWindow) => AppLocale;
  getOwnerWindow: (sender: Electron.WebContents) => BrowserWindow | null;
  getWindows: () => (BrowserWindow | null)[];
  isOwner: (event: IpcMainInvokeEvent) => boolean;
  canVerify: () => boolean;
  beginVerification: () => AbortController | undefined;
  finishVerification: (operation: AbortController) => void;
  summary: (owner: LibraryAccessRequest, signal: AbortSignal) => Promise<DeviceResponse>;
  verify: (owner: LibraryAccessRequest, signal: AbortSignal, reason: string) => Promise<DeviceResponse>;
  revoke: (owner: LibraryAccessRequest, token: string) => Promise<unknown>;
}) {
  let identity: Identity | undefined;
  let boundWindows = new WeakSet<BrowserWindow>();
  const trustedDocument = documentKey(options.appDocumentUrl);
  const isTrustedWindow = (win: BrowserWindow | null): win is BrowserWindow =>
    Boolean(win && !win.isDestroyed() && !win.webContents.isDestroyed() && trustedDocument
      && documentKey(win.webContents.mainFrame.url) === trustedDocument);
  const trustedSender = (event: IpcMainInvokeEvent) =>
    options.isOwner(event) && isTrustedWindow(options.getOwnerWindow(event.sender));
  const sameIdentity = (other?: Identity) => Boolean(identity && other
    && identity.username === other.username && identity.token === other.token);

  const socket = createCliAuthorizationSocket(async (input, connection) => {
    if (!identity || input.username !== identity.username || !matchesApi(input.baseUrl, options.base))
      throw new CliAuthorizationError('identity-mismatch');
    const windows = options.getWindows().filter(isTrustedWindow).filter(win => boundWindows.has(win));
    const win = windows.find(w => w.isFocused()) ?? windows[0];
    if (!win || !options.canVerify()) throw new CliAuthorizationError('unavailable');
    const operation = options.beginVerification();
    if (!operation) throw new CliAuthorizationError('busy');
    const owner = { ...identity, libraryId: input.libraryId };
    const signal = AbortSignal.any([connection, operation.signal]);
    const current = () => !signal.aborted && isTrustedWindow(win) && boundWindows.has(win) && sameIdentity(owner) && options.canVerify();
    try {
      const summary = await options.summary(owner, signal);
      if (!current()) throw new CliAuthorizationError('cancelled');
      if (summary.status !== 200 || summary.data?.id !== input.libraryId || summary.data?.accessLocked !== true
        || typeof summary.data?.name !== 'string') throw new CliAuthorizationError('unavailable');
      const t = getTranslator(options.getLocale?.(win));
      // The owner supplied the name. Keep control characters from changing native dialog layout.
      const name = Array.from(summary.data.name).filter(char => char.charCodeAt(0) >= 32 && char.charCodeAt(0) !== 127)
        .join('').replace(/[\u2028\u2029\u202a-\u202e\u2066-\u2069]/g, '').slice(0, 160);
      if (win.isMinimized()) win.restore();
      win.show();
      const confirm = await dialog.showMessageBox(win, {
        type: 'question', message: t('shell.cliAuthorization.confirm', { name, id: String(input.libraryId) }),
        detail: t('shell.cliAuthorization.detail', { code: input.code }),
        buttons: [t('common.cancel'), t('shell.cliAuthorization.approve')], defaultId: 0, cancelId: 0, signal,
      });
      if (confirm.response !== 1) throw new CliAuthorizationError('denied');
      if (!current()) throw new CliAuthorizationError('cancelled');
      const reason = t('shell.cliAuthorization.verifyReason', { code: input.code, id: String(input.libraryId) });
      const result = await options.verify(owner, signal, reason);
      const data = result.data;
      const token = data?.unlockToken;
      if (typeof token !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(token)) throw new CliAuthorizationError('unavailable');
      const revoke = () => options.revoke(owner, token);
      const expiresAt = data?.expiresAt;
      const ttl = typeof expiresAt === 'string' ? Date.parse(expiresAt) - Date.now() : NaN;
      if (!current() || result.status !== 200 || data?.accessLocked !== true || typeof expiresAt !== 'string'
        || !(ttl > 0 && ttl <= 30 * 60_000 + 5_000)) {
        await revoke();
        throw new CliAuthorizationError('cancelled');
      }
      return { token, expiresAt, revoke };
    } catch (cause) {
      if (signal.aborted || (cause instanceof MacLibraryKeyError && cause.code === 'authentication-cancelled'))
        throw new CliAuthorizationError('cancelled');
      throw cause;
    } finally {
      options.finishVerification(operation);
    }
  }, id => {
    for (const win of options.getWindows().filter(isTrustedWindow)) {
      if (boundWindows.has(win)) win.webContents.send('library-access:cli-changed', id);
    }
  });

  function clear(keepIdentity: boolean) {
    if (!keepIdentity) {
      identity = undefined;
      boundWindows = new WeakSet();
    }
    return socket.disconnect();
  }

  ipcMain.handle('library-access:bind-cli-owner', (event, next: Identity | null) => {
    if (!trustedSender(event)) return false;
    if (next === null) { void clear(false); return true; }
    if (!validLibraryIdentity(next)) return false;
    if (identity && !sameIdentity(next)) void clear(false);
    identity = { username: next.username, token: next.token };
    boundWindows.add(options.getOwnerWindow(event.sender)!);
    return true;
  });

  function canManage(event: IpcMainInvokeEvent, owner?: LibraryAccessRequest): owner is LibraryAccessRequest {
    const win = options.getOwnerWindow(event.sender);
    return Boolean(owner && win && trustedSender(event) && sameIdentity(owner) && boundWindows.has(win)
      && Number.isSafeInteger(owner.libraryId) && owner.libraryId > 0);
  }
  const start = () => socket.start(path.join(homedir(), '.omniflow'));
  ipcMain.handle('library-access:cli-status', async (event, owner?: LibraryAccessRequest) => {
    if (!canManage(event, owner)) throw new CliAuthorizationError('identity-mismatch');
    if (!(await start())) throw new CliAuthorizationError('unavailable');
    return { active: socket.active(owner.libraryId) };
  });
  ipcMain.handle('library-access:cli-revoke', async (event, owner?: LibraryAccessRequest) => {
    if (!canManage(event, owner)) throw new CliAuthorizationError('identity-mismatch');
    await socket.disconnect(owner.libraryId);
  });

  return {
    start,
    stop: socket.stop, disconnect: socket.disconnect, clear,
    matchesOrUnbound: (owner: Identity) => !identity || sameIdentity(owner),
  };
}

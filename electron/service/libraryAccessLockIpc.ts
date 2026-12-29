import type { AppLocale } from '../../src/shared/i18n';
import { registerCliLibraryApproval, validLibraryIdentity, type LibraryAccessResponse } from './cliLibraryApproval';
import { ipcMain, net, powerMonitor, type BrowserWindow, type IpcMainInvokeEvent } from 'electron';
import type { LibraryAccessAction, LibraryAccessRequest, LibraryAccessState } from '../../src/shared/library-access-lock';
import { loadMacLibraryKey, MacLibraryKeyError, signMacLibraryChallenge } from '../platform/macos/library-access-key';

const HEADER = 'X-OmniFlow-Library-Unlock';
const GRANT = /^[A-Za-z0-9_-]{43}$/;
const MAX_GRANTS_PER_REQUEST = 16;
const HTTP_TIMEOUT = 10_000;

type Grant = { identity: LibraryAccessRequest; token: string; expiresAt: number; timer?: ReturnType<typeof setTimeout> };

function sameSession(left: LibraryAccessRequest | undefined, right: LibraryAccessRequest | undefined) {
  return Boolean(left && right && left.token === right.token && left.username === right.username);
}

export function registerLibraryAccessLockIpc(getMainWindow: (sender?: Electron.WebContents) => BrowserWindow | null, backendUrl: string, onRelock?: (ids: readonly number[]) => void, getWindows?: () => BrowserWindow[], options?: { getLocale?: (window: BrowserWindow) => AppLocale; appDocumentUrl?: string }) {
  const api = new URL(backendUrl);
  const base = api.href.replace(/\/+$/, '');
  const apiPath = `${api.pathname.replace(/\/+$/, '')}/v1/`;
  const grants = new Map<number, Grant>();
  const observed = new Map<number, { revision: number; state: LibraryAccessState }>();
  let revision = 0;
  let sessionGeneration = 0;
  const activeLibraries = new WeakMap<Electron.WebContents, number>();
  let identity: LibraryAccessRequest | undefined;
  let operation: AbortController | undefined;
  let screenLocked = false;
  let sessionInactive = false;

  function isOwner(event: IpcMainInvokeEvent) {
    const window = getMainWindow(event.sender);
    const frame = event.senderFrame;
    return Boolean(window && !window.isDestroyed() && !event.sender.isDestroyed()
      && event.sender === window.webContents && frame && frame === event.sender.mainFrame && !frame.detached && !frame.isDestroyed());
  }

  function notify(libraryIds: readonly number[]) {
    if (!libraryIds.length) return;
    onRelock?.(libraryIds);
    for (const window of getWindows?.() ?? [getMainWindow()]) {
      if (window && !window.isDestroyed() && !window.webContents.isDestroyed()) window.webContents.send('library-access:relock', libraryIds);
    }
  }

  async function request(
    owner: LibraryAccessRequest, path: string, method: string,
    options: { token?: string; body?: object; signal?: AbortSignal } = {},
  ): Promise<{ status: number; data?: LibraryAccessResponse }> {
    const timeout = AbortSignal.timeout(HTTP_TIMEOUT);
    const result = await net.fetch(`${base}/v1/libraries/${owner.libraryId}${path}`, {
      method, redirect: 'error', credentials: 'omit',
      signal: options.signal ? AbortSignal.any([timeout, options.signal]) : timeout,
      headers: {
        Authorization: `Bearer ${owner.token}`,
        username: owner.username,
        'Content-Type': 'application/json',
        ...(options.token ? { [HEADER]: options.token } : {}),
      },
      body: options.body ? JSON.stringify(options.body) : undefined,
    });
    if (!result.ok || method === 'DELETE') return { status: result.status };
    const json = await result.json() as { data?: LibraryAccessResponse };
    return { status: result.status, data: json?.data };
  }

  function revoke(grant: Grant) {
    return request(grant.identity, '/access-lock/unlock', 'DELETE', { token: grant.token }).catch(() => undefined);
  }

  async function verifyDevice(owner: LibraryAccessRequest, action: LibraryAccessAction | 'cli-session', signal: AbortSignal, current: () => boolean, reason?: string) {
    const scope = JSON.stringify([base, owner.libraryId]);
    const key = action === 'enable' ? await loadMacLibraryKey(scope) : null;
    if (!current()) throw new Error('系统验证已取消');
    const challenge = await request(owner, '/access-lock/challenge', 'POST', { body: { action, ...key }, signal });
    const data = challenge.data;
    if (challenge.status !== 200 || !data || typeof data.challengeId !== 'string' || data.challengeId.length > 128
      || typeof data.challenge !== 'string' || data.challenge.length > 2_048) throw new Error('无法发起仓库系统验证');
    const signature = await signMacLibraryChallenge(scope, Buffer.from(data.challenge, 'base64'), signal, reason);
    if (!current()) throw new Error('系统验证已取消');
    // Receive the commit response even after cancellation to revoke a newly issued grant.
    return request(owner, '/access-lock/verify', 'POST', { body: { challengeId: data.challengeId, signature } });
  }

  const cli = registerCliLibraryApproval({
    ...options, base, isOwner, getOwnerWindow: getMainWindow,
    getWindows: () => getWindows?.() ?? [getMainWindow()],
    canVerify: () => process.platform === 'darwin' && !screenLocked && !sessionInactive && powerMonitor.getSystemIdleState(1) !== 'locked',
    beginVerification: () => operation ? undefined : (operation = new AbortController()),
    finishVerification: completed => { if (operation === completed) operation = undefined; },
    summary: (owner, signal) => request(owner, '', 'GET', { signal }),
    verify: (owner, signal, reason) => verifyDevice(owner, 'cli-session', signal, () => !signal.aborted, reason),
    revoke: (owner, token) => request(owner, '/access-lock/unlock', 'DELETE', { token }).catch(() => undefined),
  });

  function forget(libraryId: number, signal = true) {
    const grant = grants.get(libraryId);
    if (!grant) return;
    grants.delete(libraryId);
    clearTimeout(grant.timer);
    if (signal) {
      observed.set(libraryId, { revision: ++revision, state: state(true, false) });
      notify([libraryId]);
    }
    return revoke(grant);
  }

  function clear(keepPolicyObservations = false, keepCliIdentity = keepPolicyObservations) {
    sessionGeneration++;
    operation?.abort();
    operation = undefined;
    const libraryIds = [...grants.keys()];
    if (keepPolicyObservations) {
      for (const id of libraryIds) observed.set(id, { revision: ++revision, state: state(true, false) });
    } else {
      identity = undefined;
      observed.clear();
    }
    const pending = libraryIds.map(libraryId => forget(libraryId, false));
    notify(libraryIds);
    return Promise.allSettled([...pending, cli.clear(keepCliIdentity)]);
  }

  function verifyOwner(event: IpcMainInvokeEvent, input: LibraryAccessRequest) {
    if (!isOwner(event) || !input || !Number.isSafeInteger(input.libraryId) || input.libraryId < 1
      || !validLibraryIdentity(input)) {
      throw new Error('无效的仓库访问请求');
    }
    if (!sameSession(identity, input) && (identity || !cli.matchesOrUnbound(input))) void clear(false, cli.matchesOrUnbound(input));
    identity = input;
    if (input.context !== 'picker-target') activeLibraries.set(event.sender, input.libraryId);
    return input;
  }

  function liveGrant(owner: LibraryAccessRequest) {
    const grant = grants.get(owner.libraryId);
    if (!grant || !sameSession(grant.identity, owner)) return undefined;
    if (grant.expiresAt > Date.now() && !screenLocked && !sessionInactive) return grant;
    void forget(owner.libraryId);
    return undefined;
  }

  function schedule(grant: Grant) {
    const libraryId = grant.identity.libraryId;
    clearTimeout(grant.timer);
    grant.timer = setTimeout(async () => {
      if (grants.get(libraryId) !== grant) return;
      if (!liveGrant(grant.identity)) return;
      try {
        const result = await request(grant.identity, '/access-lock/renew', 'POST', { token: grant.token });
        if (grants.get(libraryId) !== grant) return;
        const expiry = readGrantExpiry(result.data, grant.token);
        if (result.status !== 200 || !expiry) {
          void forget(libraryId);
          return;
        }
        grant.expiresAt = expiry;
        schedule(grant);
      } catch {
        if (grants.get(libraryId) === grant) void forget(libraryId);
      }
    }, Math.max(0, grant.expiresAt - Date.now() - 60_000));
    grant.timer.unref?.();
  }

  function readGrantExpiry(data: LibraryAccessResponse | undefined, token: string) {
    if (data?.accessLocked !== true || data.unlockToken !== token || typeof data.expiresAt !== 'string') return null;
    const expiry = Date.parse(data.expiresAt);
    return expiry > Date.now() + 60_000 && expiry <= Date.now() + 10 * 60_000 ? expiry : null;
  }

  function state(accessLocked: boolean, unlocked: boolean): LibraryAccessState {
    return { supported: process.platform === 'darwin', accessLocked, unlocked };
  }

  // The idle reading can still reflect the old screen state during wake events.
  powerMonitor.on('lock-screen', () => {
    screenLocked = true;
    void clear(true);
  });
  powerMonitor.on('unlock-screen', () => { screenLocked = false; });
  powerMonitor.on('user-did-resign-active', () => {
    sessionInactive = true;
    void clear(true);
  });
  powerMonitor.on('user-did-become-active', () => { sessionInactive = false; });
  powerMonitor.on('suspend', () => { void clear(true); });

  ipcMain.handle('library-access:status', async (event, input: LibraryAccessRequest): Promise<LibraryAccessState> => {
    const owner = verifyOwner(event, input);
    const grant = liveGrant(owner);
    const generation = sessionGeneration;
    const readRevision = ++revision;
    function acceptStatus(next: LibraryAccessState) {
      if (generation !== sessionGeneration || !isOwner(event) || !sameSession(identity, owner)) throw new Error('无法确认仓库访问状态');
      const previous = observed.get(owner.libraryId);
      // Focus checks from multiple windows can finish after a newer check or a successful unlock.
      if (previous && previous.revision > readRevision) {
        return previous.state.accessLocked && previous.state.unlocked && !liveGrant(owner) ? state(true, false) : previous.state;
      }
      if (grant && grants.get(owner.libraryId) === grant && (!next.accessLocked || !next.unlocked)) {
        void forget(owner.libraryId, false);
      }
      observed.set(owner.libraryId, { revision: readRevision, state: next });
      if (!next.unlocked && (grant || previous?.state.unlocked)) notify([owner.libraryId]);
      return next;
    }
    const result = await request(owner, '/access-lock', 'GET', { token: grant?.token });
    if (result.status === 404) {
      // A previous backend can still open its ordinary library after the ownership check.
      const legacy = await request(owner, '', 'GET');
      if (legacy.status === 200 && legacy.data?.id === owner.libraryId
        && (legacy.data.accessLocked === undefined || legacy.data.accessLocked === false)) {
        return acceptStatus({ supported: false, accessLocked: false, unlocked: true });
      }
    }
    if (result.status !== 200 || typeof result.data?.accessLocked !== 'boolean' || typeof result.data.unlocked !== 'boolean') throw new Error('无法确认仓库访问状态');
    return acceptStatus(state(result.data.accessLocked, !result.data.accessLocked || (result.data.unlocked && liveGrant(owner) === grant && Boolean(grant))));
  });

  ipcMain.handle('library-access:verify', async (event, input: LibraryAccessRequest, action: LibraryAccessAction): Promise<LibraryAccessState | null> => {
    const owner = verifyOwner(event, input);
    if (process.platform !== 'darwin' || !['enable', 'unlock', 'disable'].includes(action)) throw new Error('此设备不支持仓库系统验证');
    if (screenLocked || sessionInactive || powerMonitor.getSystemIdleState(1) === 'locked') throw new Error('请先解锁 Mac');
    if (operation) throw new Error('请完成当前系统验证后重试');
    const verification = new AbortController();
    operation = verification;
    const { signal } = verification;
    const current = () => !signal.aborted && operation === verification && isOwner(event) && sameSession(identity, owner) && !screenLocked && !sessionInactive;
    try {
      const result = await verifyDevice(owner, action, signal, current);
      const token = result.data?.unlockToken;
      const expiry = typeof token === 'string' && GRANT.test(token) ? readGrantExpiry(result.data, token) : null;
      if (!current()) {
        if (typeof token === 'string' && expiry) void revoke({ identity: owner, token, expiresAt: expiry });
        throw new Error('验证已结束，请重新确认仓库状态');
      }
      if (result.status !== 200 || result.data?.accessLocked !== (action !== 'disable')) throw new Error('仓库系统验证失败，请重试');
      if (action === 'unlock') {
        if (typeof token !== 'string' || !expiry) throw new Error('无法确认仓库解锁授权');
        void forget(owner.libraryId, false);
        const grant = { identity: owner, token, expiresAt: expiry };
        grants.set(owner.libraryId, grant);
        schedule(grant);
      } else if (action === 'enable') {
        void forget(owner.libraryId, false);
        notify([owner.libraryId]);
      } else {
        void forget(owner.libraryId, false);
        void cli.disconnect(owner.libraryId);
      }
      const next = state(action !== 'disable', action !== 'enable');
      observed.set(owner.libraryId, { revision: ++revision, state: next });
      return next;
    } catch (error) {
      if (current() && error instanceof MacLibraryKeyError && error.code === 'authentication-cancelled') return null;
      throw error;
    } finally {
      if (operation === verification) operation = undefined;
    }
  });

  ipcMain.handle('library-access:lock', async (event, input: LibraryAccessRequest) => {
    const owner = verifyOwner(event, input);
    operation?.abort();
    await Promise.all([forget(owner.libraryId), cli.disconnect(owner.libraryId)]);
  });
  ipcMain.handle('library-access:clear', async event => {
    if (isOwner(event)) await clear();
  });

  return {
    clear, startCliBroker: cli.start, stopCliBroker: cli.stop,
    proofFor(owner: LibraryAccessRequest) {
      return liveGrant(owner)?.token;
    },
    headerFor(event: IpcMainInvokeEvent, rawUrl: string, inputHeaders: Record<string, unknown> | undefined, body?: unknown) {
      if (!grants.size || !isOwner(event) || screenLocked || sessionInactive || !identity || !inputHeaders) return undefined;
      let url: URL;
      try { url = new URL(rawUrl); } catch { return undefined; }
      if (url.origin !== api.origin || !url.pathname.startsWith(apiPath)
        || url.username || url.password) return undefined;
      const headers = new Headers(Object.entries(inputHeaders).filter((pair): pair is [string, string] => typeof pair[1] === 'string'));
      if (headers.get('authorization') !== `Bearer ${identity.token}` || headers.get('username') !== identity.username) return undefined;
      const copyStatus = /\/v1\/copy-tasks\/[a-f0-9-]{36}$/.test(url.pathname) && url.searchParams.has('libraryId');
      const transfer = typeof body === 'string' && /\/v1\/nodes\/(?:\d+\/copy|move\/batch)$/.test(url.pathname);
      const createNode = url.pathname === `${apiPath}nodes`;
      if (copyStatus || transfer || createNode) {
        let ids: Set<number>;
        if (copyStatus) {
          ids = new Set([Number(url.searchParams.get('libraryId')), Number(url.searchParams.get('targetLibraryId'))]);
        } else {
          if (typeof body !== 'string') return undefined;
          let payload;
          try { payload = JSON.parse(body); } catch { return undefined; }
          // 在选择器里新建目录只需所在库的授权，跨库复制和移动才需要额外的目标库授权。
          ids = new Set([payload?.libraryId]);
          if (transfer && payload?.targetLibraryId != null) ids.add(payload.targetLibraryId);
        }
        const tokens: string[] = [];
        for (const libraryId of ids) {
          if (!Number.isSafeInteger(libraryId) || libraryId <= 0) return undefined;
          const grant = liveGrant({ ...identity, libraryId });
          if (grant) tokens.push(grant.token);
        }
        return tokens.length ? [HEADER, tokens.join(',')] as const : undefined;
      }
      // The picker reads a foreign root and its children without switching the owning workspace.
      const target = url.pathname.match(/\/v1\/nodes\/library\/(\d+)\/root$/)?.[1]
        ?? (/\/v1\/nodes\/\d+\/children$/.test(url.pathname) ? url.searchParams.get('libraryId') : null);
      if (target) {
        const grant = liveGrant({ ...identity, libraryId: Number(target) });
        return grant ? [HEADER, grant.token] as const : undefined;
      }
      const activeGrant = liveGrant({ ...identity, libraryId: activeLibraries.get(event.sender) ?? identity.libraryId });
      const tokens = [...grants.values()].filter(entry => entry !== activeGrant && entry.expiresAt > Date.now())
        .slice(-(MAX_GRANTS_PER_REQUEST - Number(Boolean(activeGrant)))).map(entry => entry.token);
      if (activeGrant) tokens.push(activeGrant.token);
      if (tokens.length > 0) return [HEADER, tokens.join(',')] as const;
      return undefined;
    },
    observeStatus(status: number, appliedGrants: string) {
      if (status !== 401) return;
      const sent = new Set(appliedGrants.split(','));
      if ([...grants.values()].some(entry => sent.has(entry.token))) void clear();
    },
  };
}

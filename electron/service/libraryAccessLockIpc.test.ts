import type { BrowserWindow, IpcMainInvokeEvent } from 'electron';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { LibraryAccessAction, LibraryAccessRequest } from '../../src/shared/library-access-lock';
import { MacLibraryKeyError } from '../platform/macos/library-access-key';
import { registerLibraryAccessLockIpc } from './libraryAccessLockIpc';

type Handler = (event: IpcMainInvokeEvent, input?: LibraryAccessRequest, action?: LibraryAccessAction) => Promise<unknown>;

const mocks = vi.hoisted(() => ({
  ipc: new Map<string, Handler>(),
  power: new Map<string, () => void>(),
  idleState: vi.fn<() => string>(),
  fetch: vi.fn<(url: string, options: RequestInit) => Promise<Response>>(),
  sign: vi.fn<(scope: string, challenge: Buffer, signal?: AbortSignal) => Promise<string>>(),
}));

vi.mock('electron', () => ({
  ipcMain: { handle: (name: string, callback: Handler) => mocks.ipc.set(name, callback) },
  net: { fetch: mocks.fetch },
  powerMonitor: { on: (name: string, callback: () => void) => mocks.power.set(name, callback), getSystemIdleState: mocks.idleState },
}));
vi.mock(import('../platform/macos/library-access-key'), async importOriginal => ({
  ...await importOriginal(), loadMacLibraryKey: vi.fn(), signMacLibraryChallenge: mocks.sign,
}));

const originalPlatform = Object.getOwnPropertyDescriptor(process, 'platform')!;
const base = 'https://api.fixture.invalid/api';
const grantHeader = 'X-OmniFlow-Library-Unlock';
const grant = 'A'.repeat(43);
const challenge = Buffer.alloc(32, 7);
const owner = { libraryId: 42, username: 'fixture', token: 'fixture-session' };
const ownerHeaders = { authorization: `Bearer ${owner.token}`, username: owner.username };

beforeEach(() => {
  mocks.idleState.mockReturnValue('active');
});

afterEach(() => {
  Object.defineProperty(process, 'platform', originalPlatform);
  mocks.ipc.clear();
  mocks.power.clear();
  vi.resetAllMocks();
});

function createWindow() {
  const frame = { detached: false, isDestroyed: () => false };
  const contents = { mainFrame: frame, isDestroyed: () => false, send: vi.fn() };
  return { contents, window: { webContents: contents, isDestroyed: () => false } as unknown as BrowserWindow };
}

it('releases retained work once when a previously open library is remotely locked, including after sleep', async () => {
  const { contents, window } = createWindow();
  const event = { sender: contents, senderFrame: contents.mainFrame } as unknown as IpcMainInvokeEvent;
  const release = vi.fn();
  const broker = registerLibraryAccessLockIpc(() => window, base, release);
  const read = () => mocks.ipc.get('library-access:status')!(event, owner);
  const status = (locked: boolean) => Response.json({ data: { accessLocked: locked, unlocked: !locked } });
  mocks.fetch.mockResolvedValueOnce(status(false));
  await read();
  mocks.power.get('suspend')!();
  let answerOld!: (response: Response) => void;
  mocks.fetch.mockImplementationOnce(() => new Promise(resolve => { answerOld = resolve; }));
  const oldRead = read();
  mocks.fetch.mockResolvedValueOnce(status(true));
  await expect(read()).resolves.toMatchObject({ accessLocked: true, unlocked: false });
  answerOld(status(false));
  await expect(oldRead).resolves.toMatchObject({ accessLocked: true, unlocked: false });
  mocks.fetch.mockResolvedValueOnce(status(true));
  await read();
  expect(release.mock.calls).toEqual([[[owner.libraryId]]]);
  expect(contents.send).toHaveBeenCalledTimes(1);
  await broker.clear();
});

it('does not relock a fresh grant when an earlier status request reports a locked library', async () => {
  Object.defineProperty(process, 'platform', { ...originalPlatform, value: 'darwin' });
  const { contents, window } = createWindow();
  const event = { sender: contents, senderFrame: contents.mainFrame } as unknown as IpcMainInvokeEvent;
  const release = vi.fn();
  const broker = registerLibraryAccessLockIpc(() => window, base, release);
  const read = () => mocks.ipc.get('library-access:status')!(event, owner);
  mocks.fetch.mockResolvedValueOnce(Response.json({ data: { accessLocked: false, unlocked: true } }));
  await read();
  let answerOld!: (response: Response) => void;
  mocks.fetch.mockImplementationOnce(() => new Promise(resolve => { answerOld = resolve; }));
  const oldRead = read();
  mocks.sign.mockResolvedValue('signature');
  mocks.fetch.mockResolvedValueOnce(Response.json({ data: { challengeId: 'c', challenge: challenge.toString('base64') } }))
    .mockResolvedValueOnce(Response.json({ data: { accessLocked: true, unlockToken: grant, expiresAt: new Date(Date.now() + 300_000).toISOString() } }));
  await mocks.ipc.get('library-access:verify')!(event, owner, 'unlock');
  answerOld(Response.json({ data: { accessLocked: true, unlocked: false } }));
  await expect(oldRead).resolves.toMatchObject({ accessLocked: true, unlocked: true });
  expect(broker.proofFor(owner)).toBe(grant);
  expect(release).not.toHaveBeenCalled();
  mocks.fetch.mockResolvedValueOnce(new Response(null, { status: 204 }));
  await broker.clear();
});

it('scopes the successful device proof, revokes the grant on screen lock and discards late signer success', async () => {
  Object.defineProperty(process, 'platform', { ...originalPlatform, value: 'darwin' });
  const { contents, window } = createWindow();
  const event = { sender: contents, senderFrame: contents.mainFrame } as unknown as IpcMainInvokeEvent;
  const peer = createWindow();
  const peerEvent = { sender: peer.contents, senderFrame: peer.contents.mainFrame } as unknown as IpcMainInvokeEvent;
  const registered = [window, peer.window];
  const broker = registerLibraryAccessLockIpc(sender => registered.find(win => win.webContents === sender) ?? null, base, undefined, () => registered);
  const verify = () => mocks.ipc.get('library-access:verify')!(event, owner, 'unlock');
  const accessPath = `${base}/v1/libraries/42/access-lock`;
  let revoked = false;

  mocks.fetch.mockImplementation(async (url, options) => {
    if (url === `${accessPath}/challenge`) {
      return Response.json({ data: { challengeId: 'synthetic-challenge', challenge: challenge.toString('base64') } });
    }
    if (url === `${accessPath}/verify`) {
      expect(JSON.parse(String(options.body))).toEqual({ challengeId: 'synthetic-challenge', signature: 'fixture-signature' });
      return Response.json({ data: { accessLocked: true, unlockToken: grant, expiresAt: new Date(Date.now() + 300_000).toISOString() } });
    }
    if (url === `${accessPath}/unlock` && options.method === 'DELETE') {
      expect(new Headers(options.headers).get(grantHeader)).toBe(grant);
      revoked = true;
      return new Response(null, { status: 204 });
    }
    if (url === accessPath && options.method === 'GET') {
      const unlocked = !revoked && new Headers(options.headers).get(grantHeader) === grant;
      return Response.json({ data: { accessLocked: true, unlocked } });
    }
    throw new Error(`Unexpected mock request: ${url}`);
  });
  mocks.sign.mockResolvedValueOnce('fixture-signature');

  try {
    await expect(verify()).resolves.toMatchObject({ accessLocked: true, unlocked: true });
    const libraryUrl = `${base}/v1/libraries/42`;
    expect(broker.headerFor(event, libraryUrl, ownerHeaders)).toEqual([grantHeader, grant]);
    expect(broker.headerFor(event, libraryUrl, { ...ownerHeaders, authorization: 'Bearer another-session' })).toBeUndefined();
    expect(broker.headerFor(event, libraryUrl, { ...ownerHeaders, username: 'someone-else' })).toBeUndefined();
    expect(broker.headerFor(event, 'https://other.fixture.invalid/api/v1/libraries/42', ownerHeaders)).toBeUndefined();
    expect(broker.headerFor(event, 'https://api.fixture.invalid/outside/v1/libraries/42', ownerHeaders)).toBeUndefined();
    expect(broker.headerFor(peerEvent, libraryUrl, ownerHeaders)).toEqual([grantHeader, grant]);
    const { contents: foreign } = createWindow();
    const foreignEvent = { sender: foreign, senderFrame: foreign.mainFrame } as unknown as IpcMainInvokeEvent;
    expect(broker.headerFor(foreignEvent, libraryUrl, ownerHeaders)).toBeUndefined();
    expect(broker.headerFor({ ...event, senderFrame: foreignEvent.senderFrame }, libraryUrl, ownerHeaders)).toBeUndefined();
    await expect(mocks.ipc.get('library-access:status')!(event, owner)).resolves.toMatchObject({ unlocked: true });

    let reportSigning!: (signal: AbortSignal | undefined) => void;
    let finishSigning!: (signature: string) => void;
    const signing = new Promise<AbortSignal | undefined>(resolve => { reportSigning = resolve; });
    mocks.sign.mockImplementationOnce((_scope, bytes, signal) => {
      expect(bytes).toEqual(challenge);
      reportSigning(signal);
      return new Promise(resolve => { finishSigning = resolve; });
    });
    const staleVerification = verify();
    const signal = await signing;
    mocks.power.get('lock-screen')!();
    expect(signal?.aborted).toBe(true);
    expect(revoked).toBe(true);
    expect(contents.send).toHaveBeenCalledWith('library-access:relock', [owner.libraryId]);
    expect(peer.contents.send).toHaveBeenCalledWith('library-access:relock', [owner.libraryId]);
    expect(broker.headerFor(peerEvent, libraryUrl, ownerHeaders)).toBeUndefined();
    expect(broker.headerFor(event, libraryUrl, ownerHeaders)).toBeUndefined();

    finishSigning('fixture-signature');
    await expect(staleVerification).rejects.toThrow('取消');
    expect(mocks.fetch.mock.calls.filter(([url]) => url === `${accessPath}/verify`)).toHaveLength(1);
    mocks.power.get('unlock-screen')!();
    await expect(mocks.ipc.get('library-access:status')!(event, owner)).resolves.toMatchObject({ unlocked: false });
    expect(broker.headerFor(event, libraryUrl, ownerHeaders)).toBeUndefined();
  } finally {
    await broker.clear();
  }
});

it('scopes picker, create and transfer requests even after the ordinary header limit is reached', async () => {
  Object.defineProperty(process, 'platform', { ...originalPlatform, value: 'darwin' });
  const { contents, window } = createWindow();
  const event = { sender: contents, senderFrame: contents.mainFrame } as unknown as IpcMainInvokeEvent;
  const broker = registerLibraryAccessLockIpc(() => window, base);
  const token = (id: number) => String(id).padStart(43, 'A');
  mocks.sign.mockResolvedValue('fixture-signature');
  mocks.fetch.mockImplementation(async url => {
    if (url.endsWith('/challenge')) return Response.json({ data: { challengeId: 'c', challenge: challenge.toString('base64') } });
    if (url.endsWith('/unlock')) return new Response(null, { status: 204 });
    const match = url.match(/libraries\/(\d+)\/access-lock\/verify$/);
    if (!match) throw new Error(`Unexpected mock request: ${url}`);
    return Response.json({ data: { accessLocked: true, unlockToken: token(Number(match[1])), expiresAt: new Date(Date.now() + 300_000).toISOString() } });
  });
  try {
    for (let id = 40; id <= 57; id++) {
      await mocks.ipc.get('library-access:verify')!(event, { ...owner, libraryId: id, ...(id > 40 && { context: 'picker-target' }) }, 'unlock');
    }
    const nodes = `${base}/v1/nodes`;
    const ordinary = broker.headerFor(event, `${nodes}/335`, ownerHeaders)?.[1].split(',');
    expect(ordinary).toContain(token(40));
    expect(ordinary).not.toContain(token(41));
    expect(broker.headerFor(event, `${base}/v1/nodes/library/41/root`, ownerHeaders)).toEqual([grantHeader, token(41)]);
    expect(broker.headerFor(event, `${base}/v1/nodes/555/children?libraryId=41`, ownerHeaders)).toEqual([grantHeader, token(41)]);
    const folder = { libraryId: 41, parentId: 555, name: 'New folder', type: 0 };
    expect(broker.headerFor(event, nodes, ownerHeaders, JSON.stringify(folder))).toEqual([grantHeader, token(41)]);
    expect(broker.headerFor(event, nodes, ownerHeaders, JSON.stringify({ ...folder, targetLibraryId: 40 })))
      .toEqual([grantHeader, token(41)]);
    for (const libraryId of [undefined, null, '41', 0, -1, 41.5, Number.MAX_SAFE_INTEGER + 1, 101]) {
      expect(broker.headerFor(event, nodes, ownerHeaders, JSON.stringify({ libraryId, targetLibraryId: 40 }))).toBeUndefined();
    }
    for (const body of [undefined, folder, '{', 'null']) {
      expect(broker.headerFor(event, nodes, ownerHeaders, body)).toBeUndefined();
    }
    expect(broker.headerFor(event, 'https://other.fixture.invalid/api/v1/nodes', ownerHeaders, JSON.stringify(folder))).toBeUndefined();
    expect(broker.headerFor(event, 'https://api.fixture.invalid/other/v1/nodes', ownerHeaders, JSON.stringify(folder))).toBeUndefined();
    expect(broker.headerFor(event, `${nodes}/335`, ownerHeaders, JSON.stringify(folder))?.[1].split(',')).toEqual(ordinary);
    for (const url of [`${base}/v1/nodes/882/copy`, `${base}/v1/nodes/move/batch`]) {
      expect(broker.headerFor(event, url, ownerHeaders, JSON.stringify({ libraryId: 40, targetLibraryId: 41 })))
        .toEqual([grantHeader, [token(40), token(41)].join(',')]);
      expect(broker.headerFor(event, url, ownerHeaders, JSON.stringify({ libraryId: 41 }))).toEqual([grantHeader, token(41)]);
    }
  } finally {
    await broker.clear();
  }
});

it.each([
  ['unlock-screen', 'user-did-become-active'],
  ['user-did-become-active', 'unlock-screen'],
])('allows fresh verification after %s and %s even if the idle reading lags', async (firstEvent, secondEvent) => {
  Object.defineProperty(process, 'platform', { ...originalPlatform, value: 'darwin' });
  const { contents, window } = createWindow();
  const event = { sender: contents, senderFrame: contents.mainFrame } as unknown as IpcMainInvokeEvent;
  const broker = registerLibraryAccessLockIpc(() => window, base);
  const verify = () => mocks.ipc.get('library-access:verify')!(event, owner, 'unlock');
  mocks.fetch.mockResolvedValueOnce(Response.json({
    data: { challengeId: 'synthetic-challenge', challenge: challenge.toString('base64') },
  }));
  mocks.sign.mockRejectedValueOnce(new MacLibraryKeyError('authentication-cancelled'));

  try {
    mocks.power.get('lock-screen')!();
    mocks.power.get('user-did-resign-active')!();
    mocks.power.get(firstEvent)!();
    await expect(verify()).rejects.toThrow('请先解锁 Mac');

    mocks.idleState.mockReturnValue('locked');
    mocks.power.get(secondEvent)!();
    await expect(verify()).rejects.toThrow('请先解锁 Mac');
    expect(mocks.fetch).not.toHaveBeenCalled();

    mocks.idleState.mockReturnValue('active');
    await expect(verify()).resolves.toBeNull();
    expect(mocks.sign).toHaveBeenCalledOnce();
  } finally {
    await broker.clear();
  }
});

it('returns a quiet cancellation without committing a challenge and still reports verification failures', async () => {
  Object.defineProperty(process, 'platform', { ...originalPlatform, value: 'darwin' });
  const { contents, window } = createWindow();
  const event = { sender: contents, senderFrame: contents.mainFrame } as unknown as IpcMainInvokeEvent;
  const broker = registerLibraryAccessLockIpc(() => window, base);
  const verify = () => mocks.ipc.get('library-access:verify')!(event, owner, 'unlock');
  const challengeUrl = `${base}/v1/libraries/42/access-lock/challenge`;
  mocks.fetch.mockImplementation(async () => Response.json({
    data: { challengeId: 'synthetic-challenge', challenge: challenge.toString('base64') },
  }));
  mocks.sign.mockRejectedValueOnce(new MacLibraryKeyError('authentication-cancelled'))
    .mockRejectedValueOnce(new MacLibraryKeyError('authentication-failed'));

  try {
    await expect(verify()).resolves.toBeNull();
    await expect(verify()).rejects.toThrow('macOS 系统验证失败');
    expect(mocks.fetch.mock.calls.map(([url]) => url)).toEqual([challengeUrl, challengeUrl]);
    expect(contents.send).not.toHaveBeenCalled();
  } finally {
    await broker.clear();
  }
});

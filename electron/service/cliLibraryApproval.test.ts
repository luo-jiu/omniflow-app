// @vitest-environment node
import { EventEmitter, once } from 'node:events';
import { mkdtempSync, chmodSync, lstatSync, mkdirSync, rmSync } from 'node:fs';
import { createConnection } from 'node:net';
import path from 'node:path';
import type { BrowserWindow, IpcMainInvokeEvent } from 'electron';
import { afterEach, expect, it, vi } from 'vitest';
import { registerLibraryAccessLockIpc } from './libraryAccessLockIpc';

const mock = vi.hoisted(() => ({
  home: '/unused',
  ipc: new Map<string, (event: IpcMainInvokeEvent, arg?: unknown) => unknown>(),
  power: new Map<string, () => void>(),
  fetch: vi.fn(), sign: vi.fn(), dialog: vi.fn(),
}));
vi.mock('node:os', async original => ({ ...await original<typeof import('node:os')>(), homedir: () => mock.home }));
vi.mock('electron', () => ({
  ipcMain: { handle: (name: string, fn: (event: IpcMainInvokeEvent, arg?: unknown) => unknown) => mock.ipc.set(name, fn) },
  dialog: { showMessageBox: mock.dialog }, net: { fetch: mock.fetch },
  powerMonitor: { on: (name: string, fn: () => void) => mock.power.set(name, fn), getSystemIdleState: () => 'active' },
}));
vi.mock('../platform/macos/library-access-key', async original => ({
  ...await original<typeof import('../platform/macos/library-access-key')>(), signMacLibraryChallenge: mock.sign,
}));

const base = 'https://test.invalid/prefix';
const credentials = { username: 'example', token: 'login' };
const library = { ...credentials, libraryId: 93 };
const hello = { libraryId: 93, username: 'example', baseUrl: base, code: '000083', version: 1 };
const token = 'B'.repeat(43);
const appDocumentUrl = 'file:///fixture/index.html';
const cleanup: Array<() => Promise<unknown>> = [];
afterEach(async () => {
  while (cleanup.length) await cleanup.pop()!();
  vi.resetAllMocks();
  mock.ipc.clear();
  mock.power.clear();
});

function fixture() {
  mock.home = mkdtempSync('/tmp/of-cli-');
  const home = mock.home;
  const frame = { url: appDocumentUrl + '#/libraries', detached: false, isDestroyed: () => false };
  const webContents = { mainFrame: frame, isDestroyed: () => false, send: vi.fn() };
  const win = { webContents, isDestroyed: () => false, isFocused: () => true, isMinimized: () => false, show: vi.fn() } as unknown as BrowserWindow;
  const event = { sender: webContents, senderFrame: frame } as unknown as IpcMainInvokeEvent;
  const api = registerLibraryAccessLockIpc(() => win, base + '/api', undefined, () => [win], { appDocumentUrl, getLocale: () => 'en-US' });
  const ipc = (name: string, value?: unknown) => mock.ipc.get('library-access:' + name)!(event, value);
  const connect = async (input = hello) => {
    const socket = createConnection(path.join(home, '.omniflow/cli-authorization.sock'));
    await once(socket, 'connect');
    const response = once(socket, 'data').then(([data]) => JSON.parse(data.toString()));
    socket.write(JSON.stringify(input) + '\n');
    return { socket, response };
  };
  cleanup.push(async () => { await api.stopCliBroker(); rmSync(home, { recursive: true, force: true }); });
  return { api, ipc, connect, frame, webContents };
}

it.runIf(process.platform === 'darwin')('requires a trusted matching login and fresh user approval, then revokes only the CLI grant on disconnect', async () => {
  const { api, ipc, connect, frame, webContents } = fixture();
  expect(await api.startCliBroker()).toBe(true);
  const mode = lstatSync(path.join(mock.home, '.omniflow/cli-authorization.sock')).mode;
  expect(mode & 0o777).toBe(0o600);
  frame.url = 'https://other.invalid/';
  expect(ipc('bind-cli-owner', credentials)).toBe(false);
  frame.url = appDocumentUrl;
  expect((await (await connect()).response).error).toBe('identity-mismatch');
  expect(ipc('bind-cli-owner', credentials)).toBe(true);
  expect((await (await connect({ ...hello, baseUrl: base + '/other' })).response).error).toBe('identity-mismatch');
  expect((await (await connect({ ...hello, username: 'other' })).response).error).toBe('identity-mismatch');
  expect(mock.fetch).not.toHaveBeenCalled();

  const access = base + '/api/v1/libraries/93';
  let revoked = 0;
  const challenge = Buffer.alloc(32, 7);
  mock.fetch.mockImplementation(async (url, options) => {
    expect(new Headers(options.headers).get('authorization')).toBe('Bearer login');
    if (url === access) return Response.json({ data: { id: 93, name: 'Fixture', accessLocked: true } });
    if (url === access + '/access-lock/challenge') {
      expect(JSON.parse(options.body)).toEqual({ action: 'cli-session' });
      return Response.json({ data: { challengeId: 'test', challenge: challenge.toString('base64') } });
    }
    if (url === access + '/access-lock/verify') {
      expect(JSON.parse(options.body)).toEqual({ challengeId: 'test', signature: 'signature' });
      return Response.json({ data: { accessLocked: true, unlockToken: token, expiresAt: new Date(Date.now() + 1_800_000).toISOString() } });
    }
    if (options.method === 'DELETE' && url === access + '/access-lock/unlock') {
      expect(new Headers(options.headers).get('X-OmniFlow-Library-Unlock')).toBe(token);
      revoked++;
      return new Response(null, { status: 204 });
    }
    throw Error('unexpected URL');
  });
  mock.dialog.mockResolvedValueOnce({ response: 0 });
  expect((await (await connect()).response).error).toBe('denied');
  expect(mock.sign).not.toHaveBeenCalled();
  mock.sign.mockResolvedValue('signature');
  mock.dialog.mockResolvedValue({ response: 1 });
  const approved = await connect();
  expect(await approved.response).toMatchObject({ ok: true, token });
  expect(mock.dialog.mock.lastCall?.[1]).toMatchObject({ defaultId: 0, cancelId: 0, message: expect.stringContaining('Fixture'), detail: expect.stringContaining('000083') });
  expect(await ipc('cli-status', library)).toEqual({ active: true });
  expect(mock.sign.mock.lastCall?.[3]).toBe('Authorize CLI session 000083 for library 93');
  expect(api.proofFor(library)).toBeUndefined();
  expect((await (await connect()).response).error).toBe('busy');
  approved.socket.destroy();
  await vi.waitFor(() => expect(revoked).toBe(1));
  expect(await ipc('cli-status', library)).toEqual({ active: false });
  expect(webContents.send.mock.calls).toEqual([['library-access:cli-changed', 93], ['library-access:cli-changed', 93]]);
  const again = await connect();
  expect(await again.response).toMatchObject({ ok: true });
  await ipc('cli-revoke', library);
  expect(revoked).toBe(2);
  const sleep = await connect();
  expect(await sleep.response).toMatchObject({ ok: true });
  mock.power.get('suspend')!();
  await vi.waitFor(() => expect(revoked).toBe(3));
});

it.runIf(process.platform === 'darwin')('revokes a late commit if the session closes while the HTTP verification is in flight', async () => {
  const { api, ipc, connect } = fixture();
  await api.startCliBroker();
  ipc('bind-cli-owner', credentials);
  const started = new EventEmitter();
  let complete!: (r: Response) => void;
  mock.fetch.mockResolvedValueOnce(Response.json({ data: { id: 93, name: 'Fixture', accessLocked: true } }))
    .mockResolvedValueOnce(Response.json({ data: { challengeId: 'fixture', challenge: Buffer.alloc(32).toString('base64') } }))
    .mockImplementationOnce(() => { started.emit('commit'); return new Promise<Response>(resolve => { complete = resolve; }); })
    .mockResolvedValueOnce(new Response(null, { status: 204 }));
  mock.dialog.mockResolvedValue({ response: 1 });
  mock.sign.mockResolvedValue('ok');
  const commit = once(started, 'commit');
  const cli = await connect();
  await commit;
  mock.power.get('lock-screen')!();
  complete(Response.json({ data: { accessLocked: true, unlockToken: token, expiresAt: new Date(Date.now() + 120_000).toISOString() } }));
  await vi.waitFor(() => expect(mock.fetch.mock.calls[3]?.[1].method).toBe('DELETE'));
  expect(await ipc('cli-status', library)).toEqual({ active: false });
  cli.socket.destroy();
});

it.runIf(process.platform === 'darwin')('leaves an existing listener intact and rejects a group-accessible directory', async () => {
  const { api } = fixture();
  const directory = path.join(mock.home, '.omniflow');
  mkdirSync(directory);
  chmodSync(directory, 0o750);
  expect(await api.startCliBroker()).toBe(false);
  await api.stopCliBroker();
  chmodSync(directory, 0o700);
  expect(await api.startCliBroker()).toBe(true);
  const { createCliAuthorizationSocket } = await import('./cliAuthorizationSocket');
  const other = createCliAuthorizationSocket(() => Promise.reject(), () => {});
  expect(await other.start(directory)).toBe(false);
  await other.stop();
  expect(lstatSync(path.join(directory, 'cli-authorization.sock')).isSocket()).toBe(true);
  await api.stopCliBroker();
  expect(await other.start(directory)).toBe(true);
  await other.stop();
});

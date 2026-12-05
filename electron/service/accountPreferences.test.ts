import { EventEmitter } from 'node:events';
import type { BrowserWindow, IpcMainInvokeEvent } from 'electron';
import { describe, expect, it, vi } from 'vitest';
import type { PreferenceSnapshot } from '../../src/shared/account-preference-bridge';
import { readRawUserLanguage } from '../../src/shared/user-preferences';
import { bindAccountPreferences, createAccountPreferenceCoordinator } from './accountPreferences';

vi.mock('electron', () => ({ net: { fetch: vi.fn() } }));

const session = { id: 3, username: 'example', token: 'fixture-account-token' };
const initial = '{"omniflowPreferencesV1":{"language":"zh-CN","futureSetting":42},"other":{"keep":true}}';
const selectionID = 'e5471a10-0646-4b7b-b60c-c5da9a064dd3';

function fixture() {
  let ext: string | null = initial;
  const writes: { ext: string; finish: (mode: 'ack' | 'no-ack' | 'reject') => void }[] = [];
  const request = vi.fn(async (_: typeof session, next?: string) => {
    if (next === undefined) return { profile: { id: session.id, ext } };
    return new Promise<{ profile?: ReturnType<typeof read>['profile'] }>((resolve, reject) => writes.push({
      ext: next,
      finish(mode) {
        if (mode !== 'reject') ext = next;
        if (mode === 'no-ack') reject(new Error('HTTP response lost'));
        else resolve(mode === 'ack' ? read() : {});
      },
    }));
  });
  function read() { return { profile: { id: session.id, ext } }; }
  const coordinator = createAccountPreferenceCoordinator(request);
  const open = () => {
    const received: PreferenceSnapshot[] = [];
    const bound = coordinator.bind(session, state => received.push(state));
    received.push(bound.snapshot);
    return { state: () => received.at(-1)!, close: bound.dispose };
  };
  return { coordinator, writes, open, read };
}

function workspace(coordinator: ReturnType<typeof createAccountPreferenceCoordinator>, history?: Parameters<typeof bindAccountPreferences>[3]) {
  const handlers = new Map<string, (event: IpcMainInvokeEvent, ...args: unknown[]) => unknown>();
  const frame = { url: 'app://workspace/#/libraries', detached: false, send: vi.fn() };
  const contents = Object.assign(new EventEmitter(), {
    ipc: { handle: (key: string, callback: (event: IpcMainInvokeEvent, ...args: unknown[]) => unknown) => handlers.set(key, callback) },
    isDestroyed: () => false, mainFrame: frame,
  });
  const window = Object.assign(new EventEmitter(), { webContents: contents });
  const event = { sender: contents, senderFrame: frame } as unknown as IpcMainInvokeEvent;
  bindAccountPreferences(window as unknown as BrowserWindow, sender => sender === event, coordinator, history);
  const bind = handlers.get('account-preferences:bind')!;
  const save = handlers.get('account-preferences:save')!;
  return { contents, window, frame, event, bind, save };
}

describe('desktop account preference owner', () => {
  it.each([
    ['ack', 'en-US', true],
    ['no-ack', 'en-US', true],
    ['reject', 'zh-CN', false],
  ] as const)('settles %s after closing the requesting workspace, including the newly opened peer', async (mode, locale, saved) => {
    const { coordinator, writes, open, read } = fixture();
    const a = open();
    const b = open();
    const action = coordinator.save(session, { language: 'en-US' }, selectionID);
    const c = open();
    expect([a.state(), b.state(), c.state()].map(snapshot => snapshot.pending?.locale)).toEqual(['en-US', 'en-US', 'en-US']);
    a.close();
    await vi.waitFor(() => expect(writes).toHaveLength(1));
    expect(readRawUserLanguage(read().profile.ext)).toBe('zh-CN');
    writes[0].finish(mode);
    await expect(action).resolves.toMatchObject({ saved });
    for (const window of [b, c]) {
      expect(window.state().pending).toBeNull();
      expect(readRawUserLanguage(window.state().confirmation?.ext)).toBe(locale);
      expect(window.state().failedSelection).toBe(saved ? undefined : selectionID);
    }
    expect(readRawUserLanguage(read().profile.ext)).toBe(locale);
  });

  it('orders subsequent selections and merges a different setting against the last committed raw object', async () => {
    const { coordinator, writes, open } = fixture();
    const window = open();
    const first = coordinator.save(session, { language: 'en-US' }, selectionID);
    await vi.waitFor(() => expect(writes).toHaveLength(1));
    const second = coordinator.save(session, { language: 'zh-CN' }, 'second');
    const theme = coordinator.save(session, { theme: 'dark' });
    writes[0].finish('ack');
    await first;
    expect(window.state().pending?.locale).toBe('zh-CN');
    await vi.waitFor(() => expect(writes).toHaveLength(2));
    writes[1].finish('reject');
    await expect(second).resolves.toMatchObject({ saved: false });
    expect(window.state().pending).toBeNull();
    expect(readRawUserLanguage(window.state().confirmation?.ext)).toBe('en-US');
    await vi.waitFor(() => expect(writes).toHaveLength(3));
    expect(JSON.parse(writes[2].ext)).toEqual({
      omniflowPreferencesV1: { language: 'en-US', futureSetting: 42, theme: 'dark' },
      other: { keep: true },
    });
    writes[2].finish('ack');
    await expect(theme).resolves.toMatchObject({ saved: true });
  });

  it('changes the history library only on navigation of the bound workspace frame', () => {
    const history = { bind: vi.fn(), release: vi.fn(), setLibrary: vi.fn() };
    const { contents, bind, event, frame } = workspace(fixture().coordinator, history);
    const library = (id: number) => 'app://workspace/#/libraries/' + id;
    bind(event, session);
    frame.url = library(602);
    contents.emit('did-navigate-in-page', {}, frame.url, true);
    contents.emit('did-navigate-in-page', {}, library(603), false);
    contents.emit('did-start-navigation', { isMainFrame: true, isSameDocument: true, url: frame.url + '?tab=history' });
    expect(history.setLibrary.mock.calls).toEqual([[contents, 602]]);

    contents.emit('did-start-navigation', { isMainFrame: true, isSameDocument: true, url: library(603) });
    expect(history.setLibrary).toHaveBeenLastCalledWith(contents, null);
    frame.url = library(603);
    contents.emit('did-navigate-in-page', {}, frame.url, true);
    expect(history.setLibrary).toHaveBeenLastCalledWith(contents, 603);
    bind(event, null);
    history.setLibrary.mockClear();
    contents.emit('did-navigate-in-page', {}, library(602), true);
    expect(history.setLibrary).not.toHaveBeenCalled();
  });

  it('limits writes to a bound and trusted workspace session and removes the listener on close', async () => {
    const { coordinator, writes, open } = fixture();
    const peer = open();
    const { bind, save, event, frame, window } = workspace(coordinator);
    const foreign = { ...event, senderFrame: null };
    expect(bind(foreign, session)).toBeNull();
    expect(save(event, session, { language: 'en-US' }, selectionID)).toEqual({ saved: false });
    expect(bind(event, session)).toMatchObject({ pending: null });
    expect(save(event, { ...session, token: 'another' }, { language: 'en-US' }, selectionID)).toEqual({ saved: false });
    expect(save(event, session, { unknownField: 'change' })).toEqual({ saved: false });
    const attempt = save(event, session, { language: 'en-US' }, selectionID);
    expect(frame.send).toHaveBeenCalledOnce();
    window.emit('closed');
    await vi.waitFor(() => expect(writes).toHaveLength(1));
    writes[0].finish('ack');
    await expect(attempt).resolves.toMatchObject({ saved: true });
    expect(frame.send).toHaveBeenCalledOnce();
    expect(peer.state().pending).toBeNull();
  });
});

import { EventEmitter } from 'node:events';
import type { BrowserWindow } from 'electron';
import { beforeEach, expect, it, vi } from 'vitest';
import { registerFirstPartyViewer } from './first-party-viewer';

const { handlers, instances } = vi.hoisted(() => ({
  handlers: new Map<string, (...args: any[]) => any>(),
  instances: new Map<unknown, { stop: ReturnType<typeof vi.fn>; setTheme: ReturnType<typeof vi.fn>; setActive: ReturnType<typeof vi.fn>; setBounds: ReturnType<typeof vi.fn> }>(),
}));
vi.mock('electron', () => ({ app: {}, ipcMain: { handle: (channel: string, callback: (...args: any[]) => any) => handlers.set(channel, callback) } }));
vi.mock('./library-resource', () => ({ openLibraryResource: async () => ({ revision: '1' }) }));
vi.mock('./library-directory', () => ({ openLibraryDirectory: vi.fn() }));
vi.mock('./isolated-view', () => ({
  PluginDevelopmentHost: class {
    constructor(readonly parent: BrowserWindow) {}
    async load() {
      const instance = { stop: vi.fn(), setActive: vi.fn(), setBounds: vi.fn(), setTheme: vi.fn() };
      instances.set(this.parent, instance);
      return instance;
    }
  },
}));

function mockWindow(id: number) {
  const contents = Object.assign(new EventEmitter(), { id, mainFrame: { url: 'file:///app#/libraries/' + (id + 2) }, getURL: () => 'file:///app#/libraries/' + (id + 2), isDestroyed: () => false, getZoomFactor: () => 1, send: vi.fn() });
  return Object.assign(new EventEmitter(), { webContents: contents, isDestroyed: () => false, getContentSize: () => [500, 300] }) as unknown as BrowserWindow;
}

beforeEach(() => { handlers.clear(); instances.clear(); });

it('keeps native plugin viewers, layout targets and close/release calls in their opening workspace', async () => {
  const first = mockWindow(1), second = mockWindow(2), child = mockWindow(3);
  const bySender = new Map([first, second].map(window => [window.webContents, window]));
  const getLayoutWindow = vi.fn((parent: BrowserWindow, id: string, libraryId: number) => parent === second && id === 'child' && libraryId === 4 ? child : null);
  registerFirstPartyViewer(sender => bySender.get(sender) ?? null, {
    apiBaseUrl: 'http://localhost', storageOrigins: [], packageDirectory: '/plugins/csv', preloadPath: '/preload', getLayoutWindow,
  });
  const call = (window: BrowserWindow, name: string, ...args: unknown[]) => handlers.get('plugin-viewer:' + name)!({
    sender: window.webContents, senderFrame: window.webContents.mainFrame,
  }, ...args);
  const input = { viewerId: 'example.csv.table', nodeId: 3, theme: {}, libraryId: 3, clientId: 'one' };
  await expect(call(first, 'open', input)).resolves.toEqual({ ok: true });
  await expect(call(second, 'open', { ...input, libraryId: 4, clientId: 'two' })).resolves.toEqual({ ok: true });
  await expect(call(first, 'open', { ...input, clientId: 'wrong', libraryId: 4 })).resolves.toEqual({ ok: false, code: 'FORBIDDEN' });
  const bounds = { x: 1, y: 2, width: 100, height: 30 };
  call(first, 'layout', 'two', bounds, 'child');
  call(first, 'theme', 'two', {});
  call(first, 'close', 'two');
  expect(getLayoutWindow).not.toHaveBeenCalled();
  expect(instances.get(second)?.setTheme).not.toHaveBeenCalled();
  expect(instances.get(second)?.stop).not.toHaveBeenCalled();
  call(second, 'layout', 'two', bounds, 'child');
  expect(instances.get(second)?.setBounds).toHaveBeenLastCalledWith(bounds, child);
  call(first, 'release');
  expect(instances.get(first)?.stop).toHaveBeenCalledOnce();
  expect(instances.get(second)?.stop).not.toHaveBeenCalled();
  second.emit('closed');
  expect(instances.get(second)?.stop).toHaveBeenCalledOnce();
});

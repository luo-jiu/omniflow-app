import { EventEmitter } from 'node:events';
import type { BrowserWindow } from 'electron';
import { expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  open: vi.fn(), update: vi.fn(), cancel: vi.fn(), destroy: vi.fn(), replyPicker: vi.fn(),
}));
vi.mock('electron', () => ({}));
vi.mock('./overlayWindowController', () => ({
  createOverlayWindowController: () => ({ getWindow: () => null, syncBoundsFromMain() {}, restoreActive() {}, destroy: mocks.destroy }),
}));
vi.mock('./overlayWindowIpc', () => ({ registerOverlayWindowIpcHandlers: () => mocks }));
vi.mock('./appearanceIpc', () => ({ registerAppearanceIpc: () => ({}) }));
vi.mock('./systemVideoWindowController', () => ({ createSystemVideoWindowController: () => ({ destroy() {} }) }));
vi.mock('./systemVideoWindowIpc', () => ({ registerSystemVideoWindowIpcHandlers() {} }));

import { createWorkspaceWindowServices } from './workspaceWindowServices';

it.each([
  ['workspace-bookmark-saved', 'browser-bookmark-saved', { folders: [] }],
  ['workspace-downloads', 'browser-downloads', { items: [] }],
  ['workspace-site-info', 'browser-site-info', { host: 'example.test' }],
  ['workspace-library-picker', 'browser-library-picker', { libraryId: 3, mode: 'capture' }],
] as const)('admits only the registered child in the sender frame and library for %s', (channel, type, props) => {
  vi.clearAllMocks();
  const frame = { detached: false, url: 'file:///app/index.html#/libraries/3' };
  const handlers = new Map<string, (...args: any[]) => any>();
  const sender = { mainFrame: frame, ipc: { handle: (name: string, fn: (...args: any[]) => any) => handlers.set(name, fn) } };
  const win = Object.assign(new EventEmitter(), { webContents: sender, isDestroyed: () => false }) as unknown as BrowserWindow;
  const child = Object.assign(new EventEmitter(), { isDestroyed: () => false }) as unknown as BrowserWindow;
  const existing = { windowId: 'child-a', libraryId: 3 };
  createWorkspaceWindowServices(win, { preloadPath: '', rendererDist: '' }, id => id === existing.windowId ? child : null);
  const open = handlers.get(channel + ':open')!;
  const event = { sender, senderFrame: frame };
  const args = ['id', props] as const;
  expect(open({ ...event, senderFrame: { ...frame } }, existing, ...args)).toEqual({ type: 'cancel' });
  expect(open(event, { ...existing, libraryId: 7 }, ...args)).toEqual({ type: 'cancel' });
  expect(open(event, { ...existing, windowId: 'child-b' }, ...args)).toEqual({ type: 'cancel' });
  expect(mocks.open).not.toHaveBeenCalled();
  open(event, existing, ...args);
  expect(mocks.open).toHaveBeenCalledOnce();
  expect(mocks.open).toHaveBeenCalledWith(event, { requestId: 'id', type, props });
  if (type === 'browser-library-picker') {
    expect(open(event, existing, 'other', { ...props, libraryId: 7 })).toEqual({ type: 'cancel' });
    const reply = handlers.get(channel + ':reply')!;
    const response = { requestId: 'id', attemptId: 'attempt', result: { type: 'ack' } };
    expect(reply(event, { ...existing, windowId: 'child-b' }, response)).toBe(false);
    expect(reply({ ...event, senderFrame: { ...frame } }, existing, response)).toBe(false);
    expect(mocks.replyPicker).not.toHaveBeenCalled();
    reply(event, existing, response);
    expect(mocks.replyPicker).toHaveBeenCalledOnce();
    expect(mocks.replyPicker).toHaveBeenCalledWith(event, response);
  }
  child.emit('closed');
  expect(mocks.destroy).toHaveBeenCalledOnce();
  expect(handlers.get(channel + ':cancel')!(event, existing, 'id')).toBe(false);
});

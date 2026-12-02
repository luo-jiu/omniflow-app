import { EventEmitter } from 'node:events';
import type { BrowserWindow, IpcMainInvokeEvent } from 'electron';
import { expect, it, vi } from 'vitest';
import { bindWorkspaceLanguage } from './workspaceLanguage';

function fakeWindow(url: string) {
  const handlers = new Map<string, (event: IpcMainInvokeEvent, locale?: unknown) => unknown>();
  const frame = { url, detached: false };
  const contents = {
    ipc: { handle: (name: string, handler: (event: IpcMainInvokeEvent, locale?: unknown) => unknown) => handlers.set(name, handler) },
    mainFrame: frame,
    send: vi.fn(),
  };
  const window = Object.assign(new EventEmitter(), { webContents: contents, isDestroyed: () => false });
  const event = { sender: contents, senderFrame: frame } as unknown as IpcMainInvokeEvent;
  return { win: window as unknown as BrowserWindow, contents, event, handlers };
}

const paths = { rendererDist: '/app/dist' };

it('projects a revisioned locale to open and newly created hosts while keeping the other workspace untouched', () => {
  const main = fakeWindow('file:///app/dist/index.html#/libraries/3');
  const overlay = fakeWindow('file:///app/dist/overlay.html');
  const video = fakeWindow('file:///app/dist/system-video.html');
  const peer = fakeWindow('file:///app/dist/index.html#/libraries/3');
  const language = bindWorkspaceLanguage(main.win, paths);
  const peerLanguage = bindWorkspaceLanguage(peer.win, paths);
  language.bindHost(overlay.win, 'overlay.html');

  const publish = main.handlers.get('language:publish')!;
  const overlayGet = overlay.handlers.get('language:get')!;
  expect(overlayGet(overlay.event)).toEqual({ locale: 'zh-CN', revision: 0 });
  expect(publish(main.event, 'en-US')).toBe(true);
  expect(publish(main.event, 'en-US')).toBe(true);
  expect(overlay.contents.send.mock.calls).toEqual([['language:changed', { locale: 'en-US', revision: 1 }]]);
  expect(peerLanguage.getLocale()).toBe('zh-CN');
  expect(language.getLocale()).toBe('en-US');

  language.bindHost(video.win, 'system-video.html');
  const videoGet = video.handlers.get('language:get')!;
  expect(videoGet(video.event)).toEqual({ locale: 'en-US', revision: 1 });
  overlay.win.emit('closed');
  expect(publish(main.event, 'zh-CN')).toBe(true);
  expect(overlay.contents.send).toHaveBeenCalledOnce();
  expect(video.contents.send.mock.calls).toEqual([['language:changed', { locale: 'zh-CN', revision: 2 }]]);
});

it('rejects unsupported languages, foreign or detached frames, and untrusted workspace or child documents', () => {
  const main = fakeWindow('http://127.0.0.1:8849/#/libraries/3');
  const overlay = fakeWindow('http://127.0.0.1:8849/overlay.html');
  const language = bindWorkspaceLanguage(main.win, { ...paths, devServerUrl: 'http://127.0.0.1:8849/' });
  language.bindHost(overlay.win, 'overlay.html');
  const publish = main.handlers.get('language:publish')!;
  const read = overlay.handlers.get('language:get')!;

  expect(publish(main.event, 'fr-FR')).toBe(false);
  expect(publish(overlay.event, 'en-US')).toBe(false);
  expect(read(main.event)).toBeNull();
  expect(read({ ...overlay.event, senderFrame: null })).toBeNull();
  expect(overlay.handlers.has('language:publish')).toBe(false);

  main.contents.mainFrame.detached = true;
  expect(publish(main.event, 'en-US')).toBe(false);
  main.contents.mainFrame.detached = false;
  main.contents.mainFrame.url = 'http://127.0.0.1:8849/untrusted';
  expect(publish(main.event, 'en-US')).toBe(false);
  main.contents.mainFrame.url = 'http://127.0.0.1:8849/#/settings';
  overlay.contents.mainFrame.url = 'https://example.invalid/overlay.html';
  expect(read(overlay.event)).toBeNull();
  expect(publish(main.event, 'en-US')).toBe(true);
  expect(overlay.contents.send).not.toHaveBeenCalled();
});

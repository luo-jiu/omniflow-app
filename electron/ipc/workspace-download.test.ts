import { EventEmitter } from 'node:events';
import type { BrowserWindow, IpcMainInvokeEvent } from 'electron';
import { beforeEach, expect, it, vi } from 'vitest';
import { LibraryDownloadQueue } from '../../src/shared/library-download-concurrency';
import { downloadToDesktopPath } from '../service/desktop-download';
import { bindWorkspaceLanguage } from '../service/workspaceLanguage';
import { registerWorkspaceDownloadIpc } from './file';

vi.mock('electron', () => ({ app: {}, dialog: {} }));
vi.mock('../service/desktop-download', () => ({ downloadToDesktopPath: vi.fn() }));

function workspace(queue: LibraryDownloadQueue) {
  const frame = { url: 'https://app.test/#/libraries/3', detached: false };
  const handlers = new Map<string, (event: IpcMainInvokeEvent, ...args: unknown[]) => unknown>();
  const contents = { isDestroyed: vi.fn(() => false), mainFrame: frame, ipc: { handle: handlers.set.bind(handlers) } };
  const owner = Object.assign(new EventEmitter(), { webContents: contents }) as unknown as BrowserWindow;
  const { trusted } = bindWorkspaceLanguage(owner, { rendererDist: '', devServerUrl: 'https://app.test/' });
  registerWorkspaceDownloadIpc(owner.webContents, trusted, queue);
  const event = { sender: contents, senderFrame: frame } as unknown as IpcMainInvokeEvent;
  return {
    event, contents, frame,
    setLimit: (limit: unknown, source = event) => handlers.get('fs:set-download-concurrency')!(source, limit),
    download: (url: string, source = event) => handlers.get('fs:download-url-to-path')!(
      source, url, '/downloads', 'page.png', { 'x-fixture': 'image' },
    ) as Promise<string>,
  };
}

beforeEach(() => { vi.mocked(downloadToDesktopPath).mockReset(); });

it('shares the default three slots and applies changes from either window without stopping active files', async () => {
  const queue = new LibraryDownloadQueue();
  const a = workspace(queue);
  const b = workspace(queue);
  const finish = new Map<string, (path: string) => void>();
  vi.mocked(downloadToDesktopPath).mockImplementation(url => new Promise(resolve => finish.set(url, resolve)));
  const transfer = [a.download('A'), b.download('B'), a.download('C'), b.download('D'), a.download('E')];
  await Promise.resolve();
  expect([...finish.keys()]).toEqual(['A', 'B', 'C']);
  expect(downloadToDesktopPath).toHaveBeenNthCalledWith(2, 'B', '/downloads', 'page.png', { 'x-fixture': 'image' });
  expect(await a.setLimit(4)).toBe(true);
  expect([...finish.keys()]).toEqual(['A', 'B', 'C', 'D']);

  expect(await b.setLimit(1)).toBe(true);
  for (const url of ['A', 'B', 'C']) finish.get(url)!('/downloads/' + url);
  await Promise.all(transfer.slice(0, 3));
  expect(finish.has('E')).toBe(false);
  finish.get('D')!('/downloads/D');
  await expect(transfer[3]).resolves.toBe('/downloads/D');
  finish.get('E')!('/downloads/page (1).png');
  expect(await transfer[4]).toBe('/downloads/page (1).png');
});

it('accepts only integer limits from 1 through 10 and a registered live workspace document', async () => {
  const queue = new LibraryDownloadQueue();
  const setLimit = vi.spyOn(queue, 'setLimit');
  const a = workspace(queue);
  const b = workspace(queue);
  for (const limit of [null, undefined, '3', false, {}, [2], 0, 11, 2.5, NaN, Infinity]) {
    expect(await a.setLimit(limit)).toBe(false);
  }
  expect(await a.setLimit(1, b.event)).toBe(false);
  expect(await a.setLimit(1, { ...a.event, senderFrame: null })).toBe(false);
  expect(await a.setLimit(1, { ...a.event, senderFrame: b.event.senderFrame })).toBe(false);
  a.frame.detached = true;
  expect(await a.setLimit(1)).toBe(false);
  a.frame.detached = false;
  a.frame.url = 'https://app.test/overlay.html#/libraries/3';
  expect(await a.setLimit(1)).toBe(false);
  await expect(a.download('foreign')).rejects.toThrow('Invalid download workspace');
  expect(downloadToDesktopPath).not.toHaveBeenCalled();
  expect(setLimit).not.toHaveBeenCalled();

  a.frame.url = 'https://app.test/#/settings';
  expect(await a.setLimit(1)).toBe(true);
  expect(await b.setLimit(10)).toBe(true);
  a.contents.isDestroyed.mockReturnValue(true);
  expect(await a.setLimit(2)).toBe(false);
  expect(setLimit.mock.calls).toEqual([[1], [10]]);
});

it('skips queued downloads from closed or replaced windows and releases their slots', async () => {
  const queue = new LibraryDownloadQueue();
  const owner = workspace(queue);
  const closed = workspace(queue);
  const replaced = workspace(queue);
  await owner.setLimit(1);
  let release!: (result: string) => void;
  vi.mocked(downloadToDesktopPath)
    .mockImplementationOnce(() => new Promise(resolve => { release = resolve; }))
    .mockResolvedValue('/downloads/next');
  const first = owner.download('first');
  const closedRequest = expect(closed.download('closed')).rejects.toThrow('Invalid download workspace');
  const replacedRequest = expect(replaced.download('replaced')).rejects.toThrow('Invalid download workspace');
  const next = owner.download('next');
  await Promise.resolve();
  closed.contents.isDestroyed.mockReturnValue(true);
  replaced.contents.mainFrame = { ...replaced.frame };
  release('/downloads/first');
  await Promise.all([first, closedRequest, replacedRequest]);
  expect(await next).toBe('/downloads/next');
  expect(vi.mocked(downloadToDesktopPath).mock.calls.map(([url]) => url)).toEqual(['first', 'next']);
});

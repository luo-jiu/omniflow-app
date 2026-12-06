import { EventEmitter } from 'node:events';
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { BrowserWindow, IpcMainInvokeEvent } from 'electron';
import { expect, it, onTestFinished, vi } from 'vitest';
import { COLLECT_DROPPED_UPLOAD_FILES, type DesktopUploadFileEntry } from '../../src/shared/desktop-upload';
import { bindWorkspaceLanguage } from '../service/workspaceLanguage';
import { registerDroppedUploadFilesIpc } from './file';

vi.mock('electron', () => ({ app: {}, dialog: {} }));

function workspace() {
  const frame = { url: 'https://app.test/#/libraries/3', detached: false };
  const handlers = new Map<string, (event: IpcMainInvokeEvent, sources: unknown) => Promise<DesktopUploadFileEntry[]>>();
  const contents = { mainFrame: frame, ipc: { handle: handlers.set.bind(handlers) } };
  const owner = Object.assign(new EventEmitter(), { webContents: contents }) as unknown as BrowserWindow;
  const { trusted } = bindWorkspaceLanguage(owner, { rendererDist: '', devServerUrl: 'https://app.test/' });
  registerDroppedUploadFilesIpc(owner.webContents, trusted);
  const event = { sender: contents, senderFrame: frame } as unknown as IpcMainInvokeEvent;
  return { frame, event, collect: handlers.get(COLLECT_DROPPED_UPLOAD_FILES)! };
}

it('enumerates mixed roots using disk sizes, retains nested names and dotfiles, and skips links, empty and system entries', async () => {
  const temp = await mkdtemp(path.join(os.tmpdir(), 'omniflow-drop-'));
  onTestFinished(() => rm(temp, { recursive: true, force: true }));
  const root = path.join(temp, 'Album');
  const notes = path.join(temp, 'notes.txt');
  const rootLink = path.join(temp, 'alias');
  await mkdir(path.join(root, 'art'), { recursive: true });
  await mkdir(path.join(root, 'empty'));
  for (const name of ['art/cover.jpg', '.notes', '.DS_Store', '._sample', 'Thumbs.db']) {
    await writeFile(path.join(root, name), 'abc');
  }
  await writeFile(notes, '');
  await symlink(root, rootLink, 'junction');
  await symlink(temp, path.join(root, 'loop'), 'junction');
  const { collect, event } = workspace();
  const entries = await collect(event, [
    { localPath: root, type: '', relativePath: '' },
    { localPath: notes, type: 'text/plain', relativePath: path.join(path.basename(temp), 'notes.txt') },
    { localPath: rootLink, type: '', relativePath: '' },
  ]);
  expect(entries).toEqual([
    { name: '.notes', localPath: path.join(root, '.notes'), size: 3, relativePath: 'Album/.notes' },
    { name: 'cover.jpg', localPath: path.join(root, 'art', 'cover.jpg'), size: 3, relativePath: 'Album/art/cover.jpg' },
    { name: 'notes.txt', localPath: notes, size: 0, type: 'text/plain', relativePath: path.basename(temp) + '/notes.txt' },
  ]);
  await expect(collect(event, [{ localPath: path.join(root, 'empty'), type: '', relativePath: '' }])).resolves.toEqual([]);
});

it('requires the library workspace document and native path metadata', async () => {
  const { collect, event, frame } = workspace();
  await expect(collect(event, ['relative-path'])).rejects.toThrow('Invalid dropped files');
  await expect(collect(event, [{ localPath: '.', type: '', relativePath: '' }])).rejects.toThrow('Invalid dropped files');
  await expect(collect({ ...event, senderFrame: null }, [])).rejects.toThrow('Invalid upload workspace');
  frame.detached = true;
  await expect(collect(event, [])).rejects.toThrow('Invalid upload workspace');
  frame.detached = false;
  for (const url of ['https://app.test/#/settings', 'https://app.test/overlay.html#/libraries/3', 'https://other.test/#/libraries/3']) {
    frame.url = url;
    await expect(collect(event, [])).rejects.toThrow('Invalid upload workspace');
  }
});

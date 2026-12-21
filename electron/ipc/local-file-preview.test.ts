import { EventEmitter } from 'node:events';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { BrowserWindow, IpcMainInvokeEvent } from 'electron';
import { expect, it, onTestFinished, vi } from 'vitest';
import type { LocalFilePreviewSource } from '../../src/shared/local-file-preview';
import { handleLocalFilePreview } from '../service/local-file-preview';
import { bindWorkspaceLanguage } from '../service/workspaceLanguage';
import { registerLocalFilePreviewIpc } from './file';

const { picker, savePicker } = vi.hoisted(() => ({ picker: vi.fn(), savePicker: vi.fn() }));
vi.mock('electron', () => ({ app: {}, dialog: { showOpenDialog: picker, showSaveDialog: savePicker } }));

function workspace() {
  const frame = { url: 'https://app.test/#/libraries', detached: false };
  type Handler = (event: IpcMainInvokeEvent, ...input: unknown[]) => Promise<unknown>;
  const handlers = new Map<string, Handler>();
  const contents = Object.assign(new EventEmitter(), {
    mainFrame: frame, isDestroyed: () => false, ipc: { handle: handlers.set.bind(handlers) },
  });
  const owner = Object.assign(new EventEmitter(), { webContents: contents, isDestroyed: () => false }) as unknown as BrowserWindow;
  const child = { isDestroyed: () => false } as BrowserWindow;
  const { trusted } = bindWorkspaceLanguage(owner, { rendererDist: '', devServerUrl: 'https://app.test/' });
  registerLocalFilePreviewIpc(owner, trusted, id => id === 'child' ? child : null);
  const event = { sender: contents, senderFrame: frame } as unknown as IpcMainInvokeEvent;
  onTestFinished(() => { contents.emit('destroyed'); picker.mockReset(); savePicker.mockReset(); });
  return {
    contents, frame, owner, child,
    pick: (id?: string) => handlers.get('file:pick-local')!(event, id),
    open: (file: string, sender = event, selected = false) => handlers.get('file:preview-local')!(sender, file, selected) as Promise<LocalFilePreviewSource>,
    save: (url: string, sender = event) => handlers.get('file:save-local-text')!(sender, url, 'hello', 'saved text'),
    copy: (url: string, sender = event) => handlers.get('file:copy-local-text')!(sender, url, 'text copy'),
    release: (url: string) => handlers.get('file:release-local')!(event, url),
  };
}

async function sample() {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'of-preview-ipc-'));
  const file = path.join(dir, 'sample.md');
  await writeFile(file, 'hello');
  onTestFinished(() => rm(dir, { recursive: true, force: true }));
  return file;
}

it('uses the requested window for multi-file selection and discards cancelled or stale picks', async () => {
  const { frame, owner, child, pick } = workspace();
  const files = ['/one.pdf', '/two.txt'];
  const options = { properties: ['openFile', 'multiSelections', 'dontAddToRecent'] };
  picker.mockResolvedValue({ canceled: false, filePaths: files });
  expect(await pick()).toEqual(files);
  expect(picker).toHaveBeenLastCalledWith(owner, options);
  frame.url += '/2';
  expect(await pick('child')).toEqual(files);
  expect(picker).toHaveBeenLastCalledWith(child, options);
  expect(await pick('missing')).toEqual([]);
  expect(picker).toHaveBeenCalledTimes(2);
  picker.mockResolvedValueOnce({ canceled: true, filePaths: files });
  expect(await pick()).toEqual([]);
  const pending = pick();
  frame.url += '?changed';
  expect(await pending).toEqual([]);
});

it('rejects unauthorised frames, unrelated pages and non-files without returning disk paths', async () => {
  const { frame, contents, open, pick } = workspace();
  const file = await sample();
  await expect(open(file, { sender: contents, senderFrame: { ...frame } } as unknown as IpcMainInvokeEvent)).rejects.toThrow('workspace');
  await expect(open(file + '-missing.txt')).rejects.toThrow(/^Local preview unavailable$/);
  frame.detached = true;
  await expect(open(file)).rejects.toThrow('workspace');
  frame.detached = false;
  for (const url of ['https://app.test/#/settings', 'https://app.test/overlay.html#/libraries/2', 'https://other.test/#/libraries']) {
    frame.url = url;
    await expect(pick()).rejects.toThrow('workspace');
    await expect(open(file)).rejects.toThrow('workspace');
  }
  expect(picker).not.toHaveBeenCalled();
});

it('binds writes to selected text in the trusted frame and takes copy destinations from the system dialog', async () => {
  const { frame, contents, owner, open, save, copy, release } = workspace();
  const file = await sample();
  const invalid = { sender: contents, senderFrame: { ...frame } } as unknown as IpcMainInvokeEvent;
  const passive = await open(file);
  const { url, editable } = await open(file, undefined, true);
  expect(editable).toBe(true);
  expect(await save(passive.url)).toBe('readonly');
  expect(await copy(passive.url)).toBe('readonly');
  expect(await save(url, invalid)).toBe('readonly');
  expect(await copy(url, invalid)).toBe('readonly');
  expect(savePicker).not.toHaveBeenCalled();
  const target = file + '.copy';
  savePicker.mockResolvedValueOnce({ canceled: true, filePath: target });
  expect(await copy(url)).toBe('cancelled');
  await expect(readFile(target)).rejects.toMatchObject({ code: 'ENOENT' });
  savePicker.mockResolvedValueOnce({ canceled: false, filePath: file });
  expect(await copy(url)).toBe('conflict');
  savePicker.mockResolvedValueOnce({ canceled: false, filePath: target });
  expect(await copy(url)).toBe('saved');
  expect(savePicker).toHaveBeenCalledWith(owner, expect.objectContaining({ defaultPath: 'sample (2).md' }));
  expect(await readFile(target, 'utf8')).toBe('text copy');
  expect(await readFile(file, 'utf8')).toBe('hello');
  expect(await save(url)).toBe('saved');
  expect(await readFile(file, 'utf8')).toBe('saved text');
  await release(url);
  expect(await save(url)).toBe('readonly');
});

it('revokes a pending native save dialog if the document goes away', async () => {
  const { contents, open, copy } = workspace();
  const file = await sample();
  const { url } = await open(file, undefined, true);
  const target = file + '.copy';
  savePicker.mockImplementationOnce(async () => {
    contents.emit('render-process-gone');
    return { canceled: false, filePath: target };
  });
  expect(await copy(url)).toBe('readonly');
  await expect(readFile(target)).rejects.toMatchObject({ code: 'ENOENT' });
});

it('binds previews to the document, revoking in-flight opens and active streams on reload, crash or destruction', async () => {
  const { contents, frame, open, release } = workspace();
  const file = await sample();
  const probe = async (url: string) => (await handleLocalFilePreview(
    Object.assign(new Request(url, { method: 'HEAD' }), { initiatorOrigin: 'https://app.test' }),
  )).status;
  const { url } = await open(file);
  frame.url += '/2';
  contents.emit('did-start-navigation', { isMainFrame: true, isSameDocument: true });
  expect(await probe(url)).toBe(200);
  await workspace().release(url);
  expect(await probe(url)).toBe(200);
  await release(url);
  expect(await probe(url)).toBe(404);
  for (const name of ['did-start-navigation', 'render-process-gone', 'destroyed']) {
    const active = await open(file);
    const pending = open(file);
    contents.emit(name, { isMainFrame: true, isSameDocument: false });
    expect(await probe(active.url)).toBe(404);
    await expect(pending).rejects.toThrow('expired');
  }
});

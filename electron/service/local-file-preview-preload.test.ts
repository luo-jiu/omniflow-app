import { expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ expose: vi.fn(), invoke: vi.fn(), getPathForFile: vi.fn() }));
vi.mock('electron', () => ({
  contextBridge: { exposeInMainWorld: mocks.expose },
  ipcRenderer: { invoke: mocks.invoke },
  webUtils: { getPathForFile: mocks.getPathForFile },
}));
import '../preload';

it('grants edits only for native selections and editor drops in this document', async () => {
  const exposed = Object.fromEntries(mocks.expose.mock.calls);
  const api = exposed.electronAPI as Window['electronAPI'];
  const native = new File(['a'], 'a.md');
  const path = '/test/a.md';
  mocks.getPathForFile.mockImplementation(file => file === native ? path : '');
  expect(() => exposed.ipcRenderer.invoke('file:preview-local', path, true)).toThrow();
  expect(() => exposed.ipcRenderer.invoke('file:save-local-text', path, '', '')).toThrow();
  expect(() => exposed.ipcRenderer.invoke('file:copy-local-text', path, '')).toThrow();
  expect(api.getDroppedFilePath(native)).toBe(path);
  expect(api.getLocalEditorPath(new File(['a'], 'a.md'))).toBe('');
  await api.readLocalPreview(path);
  expect(mocks.invoke).toHaveBeenLastCalledWith('file:preview-local', path, false);
  expect(api.getLocalEditorPath(native)).toBe(path);
  await api.readLocalPreview(path);
  expect(mocks.invoke).toHaveBeenLastCalledWith('file:preview-local', path, true);
  mocks.invoke.mockResolvedValueOnce(['/test/b.txt']);
  expect(await api.pickLocalFiles()).toEqual(['/test/b.txt']);
  await api.readLocalPreview('/test/b.txt');
  expect(mocks.invoke).toHaveBeenLastCalledWith('file:preview-local', '/test/b.txt', true);
  await api.readLocalPreview('/test/c.txt');
  expect(mocks.invoke).toHaveBeenLastCalledWith('file:preview-local', '/test/c.txt', false);
});

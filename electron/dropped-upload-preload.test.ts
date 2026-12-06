import { expect, it, vi } from 'vitest';
import { COLLECT_DROPPED_UPLOAD_FILES } from '../src/shared/desktop-upload';

const mocks = vi.hoisted(() => ({ expose: vi.fn(), invoke: vi.fn(), getPathForFile: vi.fn() }));
vi.mock('electron', () => ({
  contextBridge: { exposeInMainWorld: mocks.expose },
  ipcRenderer: { invoke: mocks.invoke },
  webUtils: { getPathForFile: mocks.getPathForFile },
}));
import './preload';

it('only forwards paths obtained from native files through the private drop channel', async () => {
  const api = mocks.expose.mock.calls.find(([key]) => key === 'electronAPI')![1];
  const generic = mocks.expose.mock.calls.find(([key]) => key === 'ipcRenderer')![1];
  const file = new File(['hello'], 'hello.txt', { type: 'text/plain' });
  Object.defineProperty(file, 'webkitRelativePath', { value: '' });
  mocks.getPathForFile.mockImplementation(value => {
    if (!(value instanceof File)) throw new TypeError('Expected File');
    return value === file ? '/test/hello.txt' : '';
  });
  await expect(api.collectDroppedUploadFiles(['/unselected'])).rejects.toThrow();
  await expect(api.collectDroppedUploadFiles([{ path: '/unselected' }])).rejects.toThrow();
  await expect(api.collectDroppedUploadFiles([new File([], 'synthetic')])).rejects.toThrow();
  expect(() => generic.invoke(COLLECT_DROPPED_UPLOAD_FILES, [])).toThrow();
  expect(mocks.invoke).not.toHaveBeenCalled();
  await api.collectDroppedUploadFiles([file]);
  expect(mocks.invoke).toHaveBeenCalledWith(COLLECT_DROPPED_UPLOAD_FILES, [
    { localPath: '/test/hello.txt', relativePath: '', type: 'text/plain' },
  ]);
  generic.invoke('sys:get-static-data');
  expect(mocks.invoke).toHaveBeenLastCalledWith('sys:get-static-data');
});

import TestRenderer, { act } from 'react-test-renderer';
import { afterEach, expect, it, vi } from 'vitest';
import { I18nProvider } from '@/shared/i18n/react';
import { useResourceImportToLibrary } from './useResourceImportToLibrary';
import { beginLibraryDisposing } from '@/features/workspace-resource-release/dispose-markers';

const { createBatch } = vi.hoisted(() => ({ createBatch: vi.fn() }));
vi.mock('@/utils/uploadManager', () => ({ uploadManager: { createBatch } }));
vi.mock('@/features/embedded-browser/browser-window-feedback', () => ({
  useBrowserWindowFeedback: () => ({ toast: {} }),
}));

afterEach(() => { vi.unstubAllGlobals(); vi.clearAllMocks(); });

it('keeps the original library, folder and bucket through a view switch, and rejects an obsolete upload on retry', async () => {
  const path = '/stage/job/movie.mp4';
  let token = 'user-a';
  vi.stubGlobal('localStorage', { getItem: () => JSON.stringify(token) });
  vi.stubGlobal('window', { setTimeout, electronAPI: {
    getTempImportFileInfo: async () => ({ filePath: path, name: 'movie.mp4', size: 4 }),
  } });
  // Hold the batch at admission to exercise the callbacks used by the actual upload queue.
  createBatch.mockImplementation(() => { throw new Error('end admission'); });
  let hook!: ReturnType<typeof useResourceImportToLibrary>;
  function Harness() {
    hook = useResourceImportToLibrary({ libraryId: 17, isCurrentScope: () => true });
    return null;
  }
  let renderer!: TestRenderer.ReactTestRenderer;
  act(() => { renderer = TestRenderer.create(<I18nProvider locale="en-US"><Harness /></I18nProvider>); });
  await act(async () => {
    await expect(hook.importOutputToLibrary(path, { id: 42, pathLabel: '/Exports', storageProvider: 'original' }, '/stage/job'))
      .rejects.toThrow('end admission');
  });
  const [[upload]] = createBatch.mock.calls[0];
  expect(upload).toMatchObject({ libraryId: 17, parentId: 42, storageProvider: 'original' });
  const releaseOther = beginLibraryDisposing(22);
  expect(upload.beforeStart).not.toThrow();
  await expect(upload.beforeCommit()).resolves.toBeUndefined();
  token = 'user-b';
  expect(upload.beforeStart).toThrow('Import canceled');
  token = 'user-a';
  const releaseOwner = beginLibraryDisposing(17);
  await expect(upload.beforeCommit()).rejects.toThrow('Import canceled');
  releaseOther();
  releaseOwner();
  act(() => renderer.unmount());
});

it.each([
  { failure: 'stat', storageProvider: undefined },
  { failure: 'queue', storageProvider: 'local-minio' },
  { failure: 'queue', storageProvider: undefined },
])('keeps the completed file when $failure fails before queuing with provider $storageProvider', async ({ failure, storageProvider }) => {
  const directory = '/stage/job-one';
  const filePath = directory + '/complete.mp4';
  const getTempImportFileInfo = vi.fn().mockResolvedValue({ name: 'complete.mp4', filePath, size: 12 });
  if (failure === 'stat') getTempImportFileInfo.mockRejectedValue(new Error('IPC unavailable'));
  createBatch.mockImplementation(() => { throw new Error('Queue unavailable'); });
  const revealStagedMediaOutput = vi.fn().mockResolvedValue(true);
  const cleanupTempImportPath = vi.fn();
  const onRetained = vi.fn().mockResolvedValue(true);
  vi.stubGlobal('window', { electronAPI: { getTempImportFileInfo, revealStagedMediaOutput, cleanupTempImportPath } });
  let hook!: ReturnType<typeof useResourceImportToLibrary>;
  function Harness() {
    hook = useResourceImportToLibrary({ libraryId: 3 });
    return null;
  }
  let renderer!: TestRenderer.ReactTestRenderer;
  await act(async () => {
    renderer = TestRenderer.create(<I18nProvider locale="en-US"><Harness /></I18nProvider>);
  });
  await act(async () => {
    await expect(hook.importOutputToLibrary(filePath, { id: 5, pathLabel: 'Test', storageProvider }, directory, {
      isCurrent: () => true, onSettled: vi.fn(), onRetained,
    }))
      .rejects.toThrow(filePath);
  });
  if (failure === 'queue') expect(createBatch).toHaveBeenCalledWith([
    expect.objectContaining({ libraryId: 3, parentId: 5, strictParent: true, storageProvider, conflictPolicy: 'auto_rename' }),
  ]);
  expect(revealStagedMediaOutput).toHaveBeenCalledWith(filePath);
  expect(onRetained).toHaveBeenCalledTimes(1);
  expect(cleanupTempImportPath).not.toHaveBeenCalled();
  expect(hook.importingOutputPath).toBeNull();
  act(() => renderer.unmount());
});

it('releases an unqueued export when the account changes while checking its file', async () => {
  let current = true;
  const filePath = '/stage/job-one/complete.mp4';
  const cleanupTempImportPath = vi.fn().mockResolvedValue(true);
  const revealStagedMediaOutput = vi.fn();
  const onSettled = vi.fn();
  vi.stubGlobal('window', { electronAPI: {
    getTempImportFileInfo: async () => { current = false; return { name: 'complete.mp4', filePath, size: 12 }; },
    cleanupTempImportPath, revealStagedMediaOutput,
  } });
  let hook!: ReturnType<typeof useResourceImportToLibrary>;
  function Harness() {
    hook = useResourceImportToLibrary({ libraryId: 3 });
    return null;
  }
  let renderer!: TestRenderer.ReactTestRenderer;
  act(() => { renderer = TestRenderer.create(<I18nProvider locale="en-US"><Harness /></I18nProvider>); });
  await act(async () => {
    await expect(hook.importOutputToLibrary(filePath, { id: 5, pathLabel: '/Test' }, '/stage/job-one', {
      isCurrent: () => current, onSettled,
    })).rejects.toThrow('Import canceled');
  });
  expect(createBatch).not.toHaveBeenCalled();
  expect(onSettled).toHaveBeenCalledWith(false);
  expect(cleanupTempImportPath).toHaveBeenCalledWith('/stage/job-one');
  expect(revealStagedMediaOutput).not.toHaveBeenCalled();
  act(() => renderer.unmount());
});

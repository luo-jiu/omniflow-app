import TestRenderer, { act } from 'react-test-renderer';
import { afterEach, expect, it, vi } from 'vitest';
import { I18nProvider } from '@/shared/i18n/react';
import { useResourceImportToLibrary } from './useResourceImportToLibrary';

const { createBatch } = vi.hoisted(() => ({ createBatch: vi.fn() }));
vi.mock('@/utils/uploadManager', () => ({ uploadManager: { createBatch } }));
vi.mock('@/features/embedded-browser/browser-window-feedback', () => ({
  useBrowserWindowFeedback: () => ({ toast: {} }),
}));

afterEach(() => { vi.unstubAllGlobals(); vi.clearAllMocks(); });

it.each(['stat', 'queue'])('keeps the completed file when %s fails before an upload exists', async failure => {
  const directory = '/stage/job-one';
  const filePath = directory + '/complete.mp4';
  const getTempImportFileInfo = vi.fn().mockResolvedValue({ name: 'complete.mp4', filePath, size: 12 });
  if (failure === 'stat') getTempImportFileInfo.mockRejectedValue(new Error('IPC unavailable'));
  createBatch.mockImplementation(() => { throw new Error('Queue unavailable'); });
  const revealStagedMediaOutput = vi.fn().mockResolvedValue(true);
  const cleanupTempImportPath = vi.fn();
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
    await expect(hook.importOutputToLibrary(filePath, { id: 5, pathLabel: 'Test', storageProvider: 'local-minio' }, directory))
      .rejects.toThrow(filePath);
  });
  if (failure === 'queue') expect(createBatch).toHaveBeenCalledWith([
    expect.objectContaining({ libraryId: 3, parentId: 5, storageProvider: 'local-minio', conflictPolicy: 'auto_rename' }),
  ]);
  expect(revealStagedMediaOutput).toHaveBeenCalledWith(filePath);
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

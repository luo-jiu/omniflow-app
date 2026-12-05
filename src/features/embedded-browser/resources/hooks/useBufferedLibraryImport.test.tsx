import TestRenderer, { act } from 'react-test-renderer';
import { afterEach, expect, it, vi } from 'vitest';
import { I18nProvider } from '@/shared/i18n/react';
import { useBufferedLibraryImport } from './useBufferedLibraryImport';
import type { LibraryNodePickerSelection } from '@/features/file-explorer/components/library-node-picker-modal';

const state = vi.hoisted(() => ({
  token: 'first', stage: vi.fn(), finish: vi.fn(), importFile: vi.fn(),
}));
vi.mock('@/utils/auth', () => ({ auth: { getToken: () => state.token } }));
vi.mock('@/features/embedded-browser/components/BrowserLibraryPicker', () => ({ default: () => null }));
vi.mock('../services/embedded-browser-resource.api', () => ({ stageBufferedLibraryExport: state.stage, finishBufferedLibraryExport: state.finish }));
vi.mock('./useResourceImportToLibrary', () => ({ useResourceImportToLibrary: () => ({ importOutputToLibrary: state.importFile }) }));

let renderer: TestRenderer.ReactTestRenderer;
const folder = { node: { type: 'dir', libraryId: 3, id: 8 }, pathLabel: '/art' } as LibraryNodePickerSelection;

function openPicker() {
  const refresh = vi.fn();
  let hook!: ReturnType<typeof useBufferedLibraryImport>;
  function Harness({ tabId, libraryId }: { tabId: string; libraryId: number }) {
    hook = useBufferedLibraryImport({ tabId, libraryId, onRefreshDirectory: refresh });
    return hook.picker;
  }
  const node = (id: string, libraryId: number) => <I18nProvider locale="en-US"><Harness tabId={id} libraryId={libraryId} /></I18nProvider>;
  act(() => { renderer = TestRenderer.create(node('own', 3)); });
  act(() => hook.open('video', 'audio'));
  expect(hook.picker).toBeTruthy();
  return { current: () => hook, refresh, node, props: hook.picker!.props };
}

afterEach(() => {
  act(() => renderer.unmount());
  state.token = 'first';
  vi.resetAllMocks();
});

it.each(['cancel', 'tab', 'library', 'account'] as const)('does not export a stale folder selection after %s', async change => {
  const { node, props, current } = openPicker();
  if (change === 'cancel') act(() => props.onCancel());
  if (change === 'tab') act(() => renderer.update(node('other', 3)));
  if (change === 'library') act(() => renderer.update(node('own', 4)));
  if (change === 'account') state.token = 'next';
  await act(async () => props.onConfirm(folder, 'local-minio'));
  expect(state.stage).not.toHaveBeenCalled();
  expect(current().picker).toBeNull();
  if (change === 'account') expect(current().notice?.error).toBe(true);
});

it('stages and queues the confirmed folder and bucket exactly once', async () => {
  const { props, current, refresh } = openPicker();
  state.stage.mockResolvedValue({ ok: true, stagingDirectory: '/stage', outputPath: '/stage/movie.mp4', receiptId: 'receipt' });
  state.finish.mockResolvedValue(undefined);
  let finishUpload!: () => void;
  state.importFile.mockImplementation((_path, _target, _stage, delivery) => {
    delivery.onQueued();
    return new Promise<void>(resolve => { finishUpload = () => { delivery.onSettled(true); resolve(); }; });
  });
  let completed!: Promise<void>;
  await act(async () => {
    completed = props.onConfirm(folder, 'local-minio');
    await props.onConfirm(folder, 'local-minio');
  });
  expect(state.stage).toHaveBeenCalledTimes(1);
  expect(state.importFile).toHaveBeenCalledTimes(1);
  expect(state.importFile).toHaveBeenCalledWith('/stage/movie.mp4', { id: 8, pathLabel: '/art', storageProvider: 'local-minio' }, '/stage', expect.anything());
  expect(current().notice?.message).toContain('Uploading to local-minio');
  expect(current().busy).toBe(true);
  expect(state.finish).not.toHaveBeenCalled();
  await act(async () => { finishUpload(); await completed; });
  expect(current().busy).toBe(false);
  expect(current().notice?.message).toContain('Saved in /art');
  expect(state.finish).toHaveBeenCalledWith('own', 'receipt', true);
  expect(refresh).toHaveBeenCalledWith(8);
});

it('shows export failures in the sidebar before any upload exists', async () => {
  const { props, current } = openPicker();
  state.stage.mockResolvedValue({ ok: false, error: 'MSE_CAPTURE_EXPIRED' });
  await act(async () => props.onConfirm(folder, 'local-minio'));
  expect(current().notice?.message).toContain('no longer available');
  expect(current().notice?.error).toBe(true);
  expect(state.importFile).not.toHaveBeenCalled();
});

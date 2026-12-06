import TestRenderer, { act } from 'react-test-renderer';
import { afterEach, expect, it, vi } from 'vitest';
import BrowserLibraryPicker from './BrowserLibraryPicker';
import type { BrowserLibraryPickerOwnerAction, BrowserLibraryPickerReply, BrowserLibraryPickerResult } from '@/shared/browser-library-picker';

const api = vi.hoisted(() => ({
  account: 'test-token', open: vi.fn(), readRoot: vi.fn(), children: vi.fn(), verify: vi.fn(),
}));
vi.mock('@/utils/auth', () => ({ auth: { getToken: () => api.account } }));
vi.mock('@/service/overlay/overlay.api', () => ({ openBrowserLibraryPicker: api.open }));
vi.mock('@/features/resource-monitor/services/storage-provider-health', () => ({ ensureStorageProviderAvailable: api.verify }));
vi.mock('../resources/hooks/useBrowserPickerStorage', () => ({
  useBrowserPickerStorage: () => ({ storage: { state: 'ready', preferred: 'local', options: [{ value: 'local', label: 'Local' }] } }),
}));
vi.mock('@/features/file-explorer/services/file.api', () => ({
  getLibraryRootNodeId: api.readRoot, getChildrenByNodeId: api.children, fetchNodeDetailById: vi.fn(),
}));

const root = { id: 10, libraryId: 3, name: 'root', parentId: 0, type: 'dir' as const };
const folder = { ...root, id: 11, parentId: 10, name: 'Videos' };
const confirmation = { type: 'confirm' as const, selection: { node: folder, pathLabel: '/untrusted', breadcrumb: [] }, storageProvider: 'local' };
let renderer: TestRenderer.ReactTestRenderer;
function openPicker(mode: 'capture' | 'capture-save' = 'capture', localDirectory?: string) {
  let settle!: (result: BrowserLibraryPickerResult) => void;
  const cancel = vi.fn(async () => true);
  api.open.mockReturnValue({ result: new Promise(done => { settle = done; }), updateProps: vi.fn(async () => true), cancel });
  api.readRoot.mockResolvedValue(root.id);
  api.children.mockResolvedValue([folder]);
  const confirm = vi.fn(), confirmLocal = vi.fn(), error = vi.fn();
  act(() => {
    renderer = TestRenderer.create(<BrowserLibraryPicker libraryId={3} mode={mode} localDirectory={localDirectory} onConfirmLocal={confirmLocal} onConfirm={confirm} onCancel={vi.fn()} onError={error} />);
  });
  const handle = api.open.mock.calls[0][2] as (action: BrowserLibraryPickerOwnerAction) => Promise<BrowserLibraryPickerReply>;
  return { handle, confirm, confirmLocal, error, settle, cancel };
}
afterEach(() => {
  act(() => renderer.unmount());
  api.account = 'test-token';
  vi.resetAllMocks();
});

it('keeps a verified directory and provider scoped to the opened picker and uses the workspace path', async () => {
  const { handle, confirm, settle } = openPicker();
  expect(await handle({ type: 'branch', folderId: 999 })).toEqual({ type: 'failed' });
  await handle({ type: 'root' });
  await handle({ type: 'branch', folderId: 10 });
  expect(await handle({ type: 'verify-provider', alias: 'absent' })).toEqual({ type: 'failed' });
  expect(api.verify).not.toHaveBeenCalled();
  api.verify.mockResolvedValueOnce({ available: false, status: 'error' }).mockResolvedValueOnce({ available: true, status: 'ok' });
  expect(await handle({ type: 'verify-provider', alias: 'local' })).toMatchObject({ available: false, reason: 'error' });
  expect(await handle({ type: 'verify-provider', alias: 'local' })).toMatchObject({ available: true });
  await act(async () => settle(confirmation));
  expect(confirm).toHaveBeenCalledWith(expect.objectContaining({ pathLabel: '/Videos' }), 'local');
});

it('returns captured-video save folders to the overlay in directory tree order', async () => {
  const { handle } = openPicker('capture-save');
  const photos = { ...folder, id: 12, name: 'Albums' };
  const file = { ...folder, id: 13, name: 'clip', ext: 'mp4', type: 'file' };
  api.children.mockResolvedValue([folder, file, photos]);
  await handle({ type: 'root' });
  const reply = await handle({ type: 'branch', folderId: root.id });
  expect(reply).toMatchObject({ type: 'branch', branch: { state: 'ready', nodes: [folder, photos] } });
  expect(api.children).toHaveBeenCalledWith(root.id, root.libraryId);
});

it('ignores a late confirmation and storage check after the picker is unmounted', async () => {
  const { handle, confirm, settle, cancel } = openPicker();
  await handle({ type: 'root' });
  let finish!: () => void;
  api.verify.mockReturnValue(new Promise(done => { finish = () => done({ available: true, status: 'ok' }); }));
  const checking = handle({ type: 'verify-provider', alias: 'local' });
  act(() => renderer.unmount());
  finish();
  expect(await checking).toEqual({ type: 'failed' });
  await act(async () => settle(confirmation));
  expect(cancel).toHaveBeenCalledOnce();
  expect(confirm).not.toHaveBeenCalled();
});

it('refuses a confirmation when the workspace account changes', async () => {
  const { handle, confirm, settle, error } = openPicker();
  await handle({ type: 'root' });
  await handle({ type: 'branch', folderId: 10 });
  api.verify.mockResolvedValue({ available: true, status: 'ok' });
  await handle({ type: 'verify-provider', alias: 'local' });
  api.account = 'next-account';
  await act(async () => settle(confirmation));
  expect(confirm).not.toHaveBeenCalled();
  expect(error).toHaveBeenCalledOnce();
});

it('holds the host selected native directory, retains it on cancellation and saves it only on confirmation', async () => {
  const { handle, confirmLocal, settle } = openPicker('capture-save', '/old');
  expect(await handle({ type: 'local-directory' })).toEqual({ type: 'local-directory', directoryPath: '/old' });
  expect(await handle({ type: 'pick-local-directory', directoryPath: '/new' })).toEqual({ type: 'local-directory', directoryPath: '/new' });
  expect(await handle({ type: 'pick-local-directory', directoryPath: null })).toEqual({ type: 'local-directory', directoryPath: '/new' });
  expect(confirmLocal).not.toHaveBeenCalled();
  await act(async () => settle({ type: 'local' }));
  expect(confirmLocal).toHaveBeenCalledWith('/new');
});

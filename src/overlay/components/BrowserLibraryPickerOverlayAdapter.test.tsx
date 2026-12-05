import type { ComponentProps } from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { I18nProvider } from '@/shared/i18n/react';
import ToolWorkspaceSaveTarget from '@/features/tool-workspace/ToolWorkspaceSaveTarget';
import { CompactSelect } from '@/components/ui/compact-select';
import type { CompactModal } from '@/components/ui/compact-modal';
import type { BrowserLibraryPickerProps, BrowserLibraryPickerReply } from '@/shared/browser-library-picker';
import { requestBrowserLibraryPicker } from '@/service/overlay/overlay.api';
import { BrowserLibraryPickerOverlayAdapter } from './BrowserLibraryPickerOverlayAdapter';

vi.mock('@/service/overlay/overlay.api', () => ({ requestBrowserLibraryPicker: vi.fn() }));
vi.mock('@/components/ui/compact-modal', () => ({
  CompactModal: ({ children, footer, okText, okButtonProps, onCancel, onOk }: ComponentProps<typeof CompactModal>) => (
    <section>{children}
      {footer ?? <><button id="confirm" disabled={okButtonProps?.disabled} onClick={onOk}>{okText ?? 'confirm'}</button>
      <button id="cancel" onClick={onCancel}>cancel</button></>}
    </section>
  ),
}));
vi.mock('@/components/ui/compact-select', () => ({
  CompactSelect: (props: ComponentProps<'select'>) => <select {...props} />,
}));
vi.mock('@douyinfe/semi-icons', () => ({ IconChevronRightStroked: () => null }));
vi.mock('@douyinfe/semi-ui', () => ({ Spin: () => null }));

const root = { id: 30, name: 'root', type: 'dir', libraryId: 3, parentId: 0 } as const;
const folder = { ...root, id: 31, parentId: 30, name: '视频' };
const storage = { state: 'ready', preferred: 'mac', options: [
  { value: 'mac', label: 'Mac' }, { value: 'local', label: 'Local' },
] } as const;
const request = vi.mocked(requestBrowserLibraryPicker);
const resolve = vi.fn();
const cancel = vi.fn();
let renderer: ReactTestRenderer;

async function render(mode: BrowserLibraryPickerProps['mode'], preferred: string = storage.preferred) {
  const props = { libraryId: 3, mode, storage: { ...storage, options: [...storage.options], preferred } };
  const element = <BrowserLibraryPickerOverlayAdapter props={props} requestId="picker-a" onResolve={resolve} onCancel={cancel} />;
  await act(async () => { if (renderer) renderer.update(element); else renderer = create(element); });
}
const button = (id: string) => renderer.root.findByProps({ id });
const row = () => renderer.root.findByProps({ role: 'treeitem', 'aria-label': '视频' });

beforeEach(() => {
  vi.clearAllMocks();
  request.mockImplementation(async (_id, action) => {
    switch (action.type) {
      case 'root': return { type: 'root', node: root };
      case 'branch': return { type: 'branch', branch: { state: 'ready', nodes: [folder] } };
      default: return { type: 'failed' };
    }
  });
});
afterEach(() => {
  act(() => renderer?.unmount());
  renderer = undefined!;
});

it('preserves the folder and manual provider across updates and lets a failed check be retried in place', async () => {
  await render('capture');
  await act(async () => row().props.onClick());
  act(() => renderer.root.findByType(CompactSelect).props.onChange('local'));
  await render('capture', 'mac');
  expect(row().props['aria-selected']).toBe(true);
  expect(renderer.root.findByType('select').props.value).toBe('local');
  expect(request.mock.calls).toEqual([['picker-a', { type: 'root' }], ['picker-a', { type: 'branch', folderId: 30 }]]);
  request.mockResolvedValueOnce({ type: 'verified', available: false, reason: 'error' });
  await act(async () => button('confirm').props.onClick());
  expect(renderer.root.findByProps({ role: 'alert' }).children.join('')).toContain('local');
  expect(resolve).not.toHaveBeenCalled();

  request.mockResolvedValueOnce({ type: 'verified', available: true });
  await act(async () => button('confirm').props.onClick());
  expect(request).toHaveBeenLastCalledWith('picker-a', { type: 'verify-provider', alias: 'local' });
  expect(resolve).toHaveBeenCalledWith({ type: 'confirm', storageProvider: 'local',
    selection: expect.objectContaining({ node: expect.objectContaining({ id: 31 }), pathLabel: '/视频' }) });
});

it('allows immediate cancellation during a pending check and drops its late success', async () => {
  await render('capture');
  let finish!: (result: BrowserLibraryPickerReply) => void;
  request.mockImplementationOnce(() => new Promise(done => { finish = done; }));
  act(() => { button('confirm').props.onClick(); button('confirm').props.onClick(); });
  expect(request.mock.calls.filter(([, action]) => action.type === 'verify-provider')).toHaveLength(1);
  expect(button('confirm').props.disabled).toBe(true);
  act(() => button('cancel').props.onClick());
  expect(cancel).toHaveBeenCalledOnce();
  await act(async () => finish({ type: 'verified', available: true }));
  expect(resolve).not.toHaveBeenCalled();
});

it('chooses a download directory directly without requesting a storage check', async () => {
  await render('download');
  expect(renderer.root.findAllByType('select')).toHaveLength(0);
  await act(async () => button('confirm').props.onClick());
  expect(request.mock.calls).toHaveLength(2);
  expect(resolve).toHaveBeenCalledWith({ type: 'confirm', selection: expect.objectContaining({ pathLabel: '/' }) });
});

async function renderDestination(kind: 'local' | 'library', provider?: string, initialNodeId: number | null = folder.id) {
  const props: BrowserLibraryPickerProps = {
    mode: 'capture-save', libraryId: 3, initialNodeId, initialDestination: { kind, provider },
    storage: { ...storage, options: [...storage.options],
      providers: storage.options.map(({ value: alias }) => ({ alias, type: 'minio', endpoint: 'store', bucket: alias, label: alias, useSSL: false })),
      defaultProvider: 'mac' },
  };
  await act(async () => {
    renderer = create(<I18nProvider locale="en-US"><BrowserLibraryPickerOverlayAdapter props={props} requestId="picker-a" onResolve={resolve} onCancel={cancel} /></I18nProvider>);
  });
}
const saveButton = () => renderer.root.find(node => node.type === 'button' && node.children.includes('Save'));
const destination = () => renderer.root.findByType(ToolWorkspaceSaveTarget);
const bucketField = () => renderer.root.findByType(CompactSelect);

it('shows the local destination in a save dialog and waits for confirmation after picking a directory', async () => {
  request.mockImplementation(async (_id, action) => action.type === 'local-directory'
    ? { type: 'local-directory', directoryPath: '/Downloads' }
    : { type: 'local-directory', directoryPath: '/Movies' });
  await renderDestination('local');
  expect(destination().props.savePathDisplay).toBe('/Downloads');
  expect(renderer.root.findAllByType(CompactSelect)).toHaveLength(0);
  await act(async () => destination().props.onPickSavePath());
  expect(destination().props.savePathDisplay).toBe('/Movies');
  expect(request.mock.calls.filter(([, action]) => action.type === 'pick-local-directory')).toHaveLength(1);
  expect(resolve).not.toHaveBeenCalled();
  await act(async () => saveButton().props.onClick());
  expect(resolve).toHaveBeenCalledWith({ type: 'local' });
});

it('restores the exact library folder, requires a replacement for a missing bucket and verifies the selected one', async () => {
  request.mockImplementation(async (_id, action) => {
    switch (action.type) {
      case 'root': return { type: 'root', node: root };
      case 'start-path': return { type: 'start-path', nodes: [root, folder] };
      case 'verify-provider': return { type: 'verified', available: true };
      default: return { type: 'local-directory', directoryPath: '/Downloads' };
    }
  });
  await renderDestination('library', 'removed');
  expect(destination().props.savePathDisplay).toBe('/视频');
  expect(bucketField().props.value).toBe('');
  expect(destination().findAllByType(CompactSelect)).toHaveLength(0);
  expect(saveButton().props.disabled).toBe(true);
  act(() => bucketField().props.onSelect('local'));
  expect(destination().props.savePathDisplay).toBe('/视频');
  expect(saveButton().props.disabled).toBe(false);
  request.mockResolvedValueOnce({ type: 'verified', available: false, reason: 'error' });
  await act(async () => saveButton().props.onClick());
  expect(resolve).not.toHaveBeenCalled();
  expect(renderer.root.find(node => node.type === 'span' && node.props.role === 'alert').children.join('')).toContain('local');
  await act(async () => saveButton().props.onClick());
  expect(request).toHaveBeenLastCalledWith('picker-a', { type: 'verify-provider', alias: 'local' });
  expect(resolve).toHaveBeenCalledWith({ type: 'confirm', storageProvider: 'local',
    selection: expect.objectContaining({ pathLabel: '/视频', node: expect.objectContaining({ id: folder.id }) }) });
});

it('requires a folder selection when a saved directory was removed', async () => {
  request.mockImplementation(async (_id, action) => {
    if (action.type === 'root') return { type: 'root', node: root };
    if (action.type === 'start-path') return { type: 'start-path', nodes: [root] };
    return { type: 'failed' };
  });
  await renderDestination('library', 'local', 99);
  expect(saveButton().props.disabled).toBe(true);
  expect(destination().props.savePathDisplay).toBe('');
});

it('changes the bucket independently of the folder and keeps the folder picker focused on directories', async () => {
  await renderDestination('library', 'mac', null);
  const labelId = bucketField().props['aria-labelledby'];
  expect(renderer.root.find(node => node.type === 'span' && node.props.id === labelId).children).toEqual(['Bucket']);
  act(() => bucketField().props.onSelect('local'));
  await act(async () => destination().props.onPickSavePath());
  expect(renderer.root.findAllByType(CompactSelect)).toHaveLength(0);
  await act(async () => row().props.onClick());
  await act(async () => button('confirm').props.onClick());
  expect(destination().props.savePathDisplay).toBe('/视频');
  expect(bucketField().props.value).toBe('local');
  expect(resolve).not.toHaveBeenCalled();

  act(() => destination().props.onToggleSaveTargetType());
  expect(renderer.root.findAllByType(CompactSelect)).toHaveLength(0);
  act(() => destination().props.onToggleSaveTargetType());
  expect(destination().props.savePathDisplay).toBe('/视频');
  expect(bucketField().props.value).toBe('local');
  expect(saveButton().props.disabled).toBe(false);
});

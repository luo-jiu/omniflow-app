import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { I18nProvider } from '@/shared/i18n/react';
import BrowserLibraryPicker from '@/features/embedded-browser/components/BrowserLibraryPicker';
import EmbeddedBrowserResourceBulkBar from './EmbeddedBrowserResourceBulkBar';
import { useCapturedResourceSaveDialog } from '../hooks/useCapturedResourceSaveDialog';

vi.mock('@/features/embedded-browser/components/BrowserLibraryPicker', () => ({ default: () => null }));
vi.mock('@douyinfe/semi-ui', () => ({ Toast: {} }));

const base = {
  selectedCount: 2, matchingCount: 3, resourceCountLabel: '3 resources', hasPagedSection: false,
  onSelectAll: vi.fn(), canSave: true, canProcess: true, disabled: false,
  onClearSelection: vi.fn(), onCopySelected: vi.fn(), onInvertSelection: vi.fn(), onProcessSelected: vi.fn(),
  host: { windowId: 'aux', libraryId: 12 }, libraryId: 12, preferenceKey: 'user-3-lib-12',
};
const stored = new Map<string, string>();
let view: ReactTestRenderer;
function Harness({ onSave, preferenceKey }: { onSave: () => Promise<void>; preferenceKey: string }) {
  const picker = useCapturedResourceSaveDialog(preferenceKey, base.libraryId, preferenceKey, base.host);
  return <><EmbeddedBrowserResourceBulkBar {...base} canSave={!picker.busy} onSave={() => picker.open(onSave)} />{picker.dialog}</>;
}
const bar = (onSave: () => Promise<void>, preferenceKey = base.preferenceKey) =>
  <I18nProvider locale="en-US"><Harness preferenceKey={preferenceKey} onSave={onSave} /></I18nProvider>;
const button = (label: string) => view.root.find(n => n.type === 'button' && n.children.includes(label));
beforeEach(() => {
  stored.clear();
  vi.clearAllMocks();
  vi.stubGlobal('window', { localStorage: { getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => stored.set(key, value) } });
});
afterEach(() => { act(() => view?.unmount()); vi.unstubAllGlobals(); });

const folder = { node: { id: 22, type: 'dir', libraryId: 12, name: 'Videos' }, pathLabel: '/Videos' };
function open() {
  act(() => button('Save').props.onClick());
  return view.root.findByType(BrowserLibraryPicker);
}

it('confirms the selection from the initial click and reopens the form on every save', async () => {
  const original = vi.fn(async () => {}), updated = vi.fn(async () => {});
  act(() => { view = create(bar(original)); });
  const first = open();
  expect(first.props).toMatchObject({ mode: 'capture-save', host: base.host, initialDestination: { kind: 'local' } });
  act(() => view.update(bar(updated)));
  expect(original).not.toHaveBeenCalled();
  await act(async () => first.props.onConfirmLocal('/tmp/first'));
  expect(original).toHaveBeenCalledWith({ kind: 'local', directoryPath: '/tmp/first' });
  expect(updated).not.toHaveBeenCalled();
  const second = open();
  expect(second.props.localDirectory).toBe('/tmp/first');
  expect(updated).not.toHaveBeenCalled();
  await act(async () => second.props.onConfirm(folder, 'local-store'));
  expect(updated).toHaveBeenCalledTimes(1);
  expect(updated).toHaveBeenCalledWith({ kind: 'library', libraryId: 12, id: 22, pathLabel: '/Videos', name: 'Videos', storageProvider: 'local-store' });

  act(() => view.unmount());
  act(() => { view = create(bar(original)); });
  expect(open().props).toMatchObject({ initialDestination: { kind: 'library', provider: 'local-store' }, initialNodeId: 22, localDirectory: '/tmp/first' });
  expect(original).toHaveBeenCalledTimes(1);
});

it('closes on cancellation without changing a remembered destination, including older preferences', () => {
  stored.set(base.preferenceKey + ':capture-save', JSON.stringify({ kind: 'library', libraryId: 12, id: 22, storageProvider: 'old-provider' }));
  const save = vi.fn(async () => {});
  const previous = Array.from(stored);
  act(() => { view = create(bar(save)); });
  const picker = open();
  expect(picker.props).toMatchObject({ initialNodeId: 22, initialDestination: { kind: 'library', provider: 'old-provider' } });
  act(() => picker.props.onCancel());
  expect(view.root.findAllByType(BrowserLibraryPicker)).toHaveLength(0);
  expect(save).not.toHaveBeenCalled();
  expect(Array.from(stored)).toEqual(previous);
});

it('ignores a late confirmation after the workspace scope changes', async () => {
  const save = vi.fn(async () => {});
  stored.set(base.preferenceKey + ':capture-save', JSON.stringify({ kind: 'local', directoryPath: '/old' }));
  act(() => { view = create(bar(save)); });
  const first = open();
  expect(first.props.localDirectory).toBe('/old');
  const lateConfirm = first.props.onConfirmLocal;
  act(() => view.update(bar(save, 'new-library')));
  await act(async () => lateConfirm('/old'));
  expect(save).not.toHaveBeenCalled();
  expect(open().props.localDirectory).toBeUndefined();
});

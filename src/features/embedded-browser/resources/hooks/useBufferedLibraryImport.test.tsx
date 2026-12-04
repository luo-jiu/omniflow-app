import TestRenderer, { act } from 'react-test-renderer';
import { afterEach, expect, it, vi } from 'vitest';
import { I18nProvider } from '@/shared/i18n/react';
import { useBufferedLibraryImport } from './useBufferedLibraryImport';
import type { LibraryNodePickerSelection } from '@/features/file-explorer/components/library-node-picker-modal';

const state = vi.hoisted(() => ({ token: 'first', stage: vi.fn() }));
vi.mock('@/utils/auth', () => ({ auth: { getToken: () => state.token } }));
vi.mock('@/features/file-explorer/components/library-node-picker-modal', () => ({ default: () => null }));
vi.mock('../services/embedded-browser-resource.api', () => ({ stageBufferedLibraryExport: state.stage }));
vi.mock('./useResourceImportToLibrary', () => ({ useResourceImportToLibrary: () => ({ importOutputToLibrary: vi.fn() }) }));
vi.mock('@/features/embedded-browser/browser-window-feedback', () => ({ useBrowserWindowFeedback: () => ({ toast: {} }) }));

let renderer: TestRenderer.ReactTestRenderer | undefined;
afterEach(() => {
  act(() => renderer?.unmount());
  state.token = 'first';
  state.stage.mockReset();
});

it.each(['cancel', 'tab', 'library', 'account'] as const)('does not export a stale folder selection after %s', async change => {
  const visible = vi.fn();
  const refresh = vi.fn();
  let hook!: ReturnType<typeof useBufferedLibraryImport>;
  function Harness({ tabId, libraryId }: { tabId: string; libraryId: number }) {
    hook = useBufferedLibraryImport({ tabId, libraryId, onPickerChange: visible, onRefreshDirectory: refresh });
    return hook.picker;
  }
  const node = (id: string, libraryId: number) => <I18nProvider locale="en-US"><Harness tabId={id} libraryId={libraryId} /></I18nProvider>;
  act(() => { renderer = TestRenderer.create(node('own', 3)); });
  act(() => hook.open('video', 'audio'));
  expect(visible).toHaveBeenLastCalledWith(true);
  const props = hook.picker!.props;
  if (change === 'cancel') act(() => props.onCancel());
  if (change === 'tab') act(() => renderer!.update(node('other', 3)));
  if (change === 'library') act(() => renderer!.update(node('own', 4)));
  if (change === 'account') state.token = 'next';
  await act(async () => props.onConfirm({ node: { type: 'dir', libraryId: 3, id: 8 }, pathLabel: '/art' } as LibraryNodePickerSelection));
  expect(state.stage).not.toHaveBeenCalled();
  expect(visible).toHaveBeenLastCalledWith(false);
});

import TestRenderer, { act } from 'react-test-renderer';
import { afterEach, expect, it, vi } from 'vitest';
import { I18nProvider } from '@/shared/i18n/react';
import { useBrowserPickerStorage } from './useBrowserPickerStorage';

const { fetchProviders, start } = vi.hoisted(() => ({ fetchProviders: vi.fn(), start: vi.fn() }));
vi.mock('@/features/storage-config/services/storage-config.api', () => ({ fetchProviders }));
vi.mock('@/features/resource-monitor/services/resource-monitor-runtime', () => {
  const snapshot = { probes: [{ kind: 'object_storage', provider: 'mac', status: 'ok' }] };
  return { resourceMonitorProbeRuntime: { getState: () => ({ snapshot }), subscribe: () => () => {}, start } };
});
const bucket = (alias: string) => ({ alias, type: 'minio', label: alias, endpoint: 'server', bucket: 'media', useSSL: false });
const list = { defaultProvider: 'win', providers: [bucket('win'), bucket('mac')] };
let renderer: TestRenderer.ReactTestRenderer;
let hook: ReturnType<typeof useBrowserPickerStorage>;
function Harness({ open }: { open: boolean }) {
  hook = useBrowserPickerStorage(open);
  return null;
}
async function render(open: boolean, initial = false) {
  const element = <I18nProvider locale="en-US"><Harness open={open} /></I18nProvider>;
  await act(async () => { if (initial) renderer = TestRenderer.create(element); else renderer.update(element); });
}
afterEach(() => { act(() => renderer.unmount()); vi.resetAllMocks(); });

it('lists labeled destinations with a healthy default only for capture saves', async () => {
  fetchProviders.mockResolvedValue(list);
  await render(false, true);
  expect(fetchProviders).not.toHaveBeenCalled();
  await render(true);
  expect(hook.storage).toMatchObject({ state: 'ready', preferred: 'mac', options: [{ value: 'win' }, { value: 'mac' }] });
  expect(hook.storage?.options[1].label).toContain('media');
});

it('supports retry after failed or empty discovery', async () => {
  fetchProviders.mockRejectedValueOnce(new Error('network')).mockResolvedValueOnce({ providers: [], defaultProvider: '' }).mockResolvedValue(list);
  await render(true, true);
  expect(hook.storage?.state).toBe('failed');
  await act(async () => hook.retry());
  expect(hook.storage).toEqual({ state: 'ready', preferred: '', options: [] });
  await act(async () => hook.retry());
  expect(hook.storage?.preferred).toBe('mac');
});

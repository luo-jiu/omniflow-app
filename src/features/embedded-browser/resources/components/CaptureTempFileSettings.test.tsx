import TestRenderer, { act } from 'react-test-renderer';
import { afterEach, expect, it, vi } from 'vitest';
import { I18nProvider } from '@/shared/i18n/react';
import CaptureTempFileSettings from './CaptureTempFileSettings';

let view: TestRenderer.ReactTestRenderer;
const empty = { count: 0, bytes: 0, legacyCount: 0, legacyBytes: 0, legacyWorkCount: 0, legacyWorkBytes: 0 };
const occupied = { ...empty, count: 2, bytes: 4096, legacyCount: 3, legacyBytes: 2048, legacyWorkCount: 1, legacyWorkBytes: 1024 };

function start() {
  const bridge = {
    inspectCaptureTempFiles: vi.fn().mockResolvedValue(occupied),
    clearCaptureTempFiles: vi.fn(),
    openLegacyCaptureTempFolder: vi.fn().mockResolvedValue(true),
    openLegacyCaptureWorkFolder: vi.fn().mockResolvedValue(true),
  };
  vi.stubGlobal('window', { electronEmbeddedBrowser: bridge });
  return bridge;
}
async function render(locale: 'en-US' | 'zh-CN' = 'en-US') {
  await act(async () => { view = TestRenderer.create(<I18nProvider locale={locale}><CaptureTempFileSettings onBack={vi.fn()} /></I18nProvider>); });
}
function button(label: string) {
  return view.root.findAllByType('button').find(node => node.children.includes(label))!;
}
function text() { return JSON.stringify(view.toJSON()); }

afterEach(() => {
  act(() => view?.unmount());
  vi.unstubAllGlobals();
});

it('reports the three inventories separately and opens each legacy location without deleting anything', async () => {
  const bridge = start();
  await render();
  expect(text()).toContain('2 temporary folders · 4 KB');
  expect(text()).toContain('3 temporary folders · 2 KB');
  expect(text()).toContain('1 temporary folder · 1 KB');
  await act(async () => button('Open folder').props.onClick());
  await act(async () => button('Show a legacy folder').props.onClick());
  expect(bridge.openLegacyCaptureTempFolder.mock.calls).toEqual([[]]);
  expect(bridge.openLegacyCaptureWorkFolder.mock.calls).toEqual([[]]);
  expect(bridge.clearCaptureTempFiles).not.toHaveBeenCalled();
});

it('prevents double cleanup, reports partial failure, and rescans actual disk usage after each attempt', async () => {
  const bridge = start();
  await render();
  let resolve!: (value: { removedCount: number; removedBytes: number; failedCount: number }) => void;
  bridge.clearCaptureTempFiles.mockReturnValueOnce(new Promise(done => { resolve = done; }));
  const click = button('Clear unused files').props.onClick;
  act(() => { click(); click(); });
  expect(bridge.clearCaptureTempFiles.mock.calls).toEqual([[]]);
  expect(button('Clear unused files').props.disabled).toBe(true);
  bridge.inspectCaptureTempFiles.mockResolvedValueOnce({ ...occupied, count: 1, bytes: 1024 });
  await act(async () => { resolve({ removedCount: 1, removedBytes: 3072, failedCount: 1 }); });
  expect(text()).toContain('freeing 3 KB');
  expect(text()).toContain('Couldn’t clear 1 temporary folder');
  expect(button('Clear unused files').props.disabled).toBe(false);

  bridge.clearCaptureTempFiles.mockResolvedValueOnce({ removedCount: 1, removedBytes: 1024, failedCount: 0 });
  bridge.inspectCaptureTempFiles.mockResolvedValueOnce({ ...occupied, count: 0, bytes: 0 });
  await act(async () => button('Clear unused files').props.onClick());
  expect(text()).toContain('No unused capture files');
  expect(text()).toContain('3 temporary folders · 2 KB');
  expect(button('Clear unused files').props.disabled).toBe(true);
  expect(view.root.findAllByProps({ role: 'alert' })).toHaveLength(0);
});

it('distinguishes an incomplete scan from an empty one', async () => {
  const bridge = start();
  bridge.inspectCaptureTempFiles.mockResolvedValueOnce({ ...empty, sizesIncomplete: true });
  await render('zh-CN');
  expect(text()).toContain('部分目录无法读取');
  expect(text()).not.toContain('没有可清理的');
  expect(button('清理闲置文件').props.disabled).toBe(true);
});

it('offers a rescan for failed reads and does not turn an error into zero disk usage', async () => {
  const bridge = start();
  bridge.inspectCaptureTempFiles.mockRejectedValueOnce(new Error('disk'));
  await render('zh-CN');
  expect(text()).toContain('扫描失败');
  expect(text()).not.toContain('没有可清理的');
  expect(button('清理闲置文件').props.disabled).toBe(true);
  await act(async () => button('重新扫描').props.onClick());
  bridge.clearCaptureTempFiles.mockRejectedValueOnce(new Error('disk'));
  await act(async () => button('清理闲置文件').props.onClick());
  expect(text()).toContain('清理未完成');
  await act(async () => button('重新扫描').props.onClick());
  bridge.openLegacyCaptureTempFolder.mockResolvedValueOnce(false);
  await act(async () => button('打开文件夹').props.onClick());
  expect(text()).toContain('无法打开暂存文件夹');
});

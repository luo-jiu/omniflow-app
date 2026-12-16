import { Toast } from '@douyinfe/semi-ui';
import { renderToStaticMarkup } from 'react-dom/server';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { I18nProvider } from '@/shared/i18n/react';
import { FileMemorySaverSetting } from './MemorySaverSelect';
import { BrowserTransferBufferSetting } from '@/features/embedded-browser/components/BrowserTransferBufferSetting';
import { useSyncBrowserTransferBuffer } from '@/features/embedded-browser/use-browser-memory-saver';
import { useBrowserMemorySaver, useFileMemorySaver, useHlsSaveMode } from './preferences';

const auth = vi.hoisted(() => ({ user: { id: 701 } as { id: number } | null }));
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => auth }));
vi.mock('@douyinfe/semi-ui', () => ({ Toast: { error: vi.fn() } }));
vi.mock('@/components/ui/compact-select', () => ({ CompactSelect: 'select' }));

const values = new Map<string, string>();
const browserKey = 'omniflow:memory-saver:v1:browser:user:701';
const transferKey = 'omniflow:memory-saver:v1:browser-transfer:user:701';
let root: ReactTestRenderer;
let files: ReturnType<typeof useFileMemorySaver>;
let browser: ReturnType<typeof useBrowserMemorySaver>;
let hls: ReturnType<typeof useHlsSaveMode>;
function Probe() {
  hls = useHlsSaveMode();
  files = useFileMemorySaver();
  browser = useBrowserMemorySaver();
  return null;
}

function TransferProbe({ locale }: { locale: 'zh-CN' | 'en-US' }) {
  useSyncBrowserTransferBuffer();
  return <I18nProvider locale={locale}><BrowserTransferBufferSetting /></I18nProvider>;
}
function notify(key: string | null) {
  act(() => { window.dispatchEvent(Object.assign(new Event('storage'), { key })); });
}

beforeEach(() => {
  auth.user = { id: 701 };
  values.clear();
  vi.stubGlobal('window', new EventTarget());
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
  });
  act(() => { root = create(<Probe />); });
});

afterEach(() => {
  act(() => root.unmount());
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

it('keeps HLS import policy per account and refreshes it across windows', () => {
  const key = 'omniflow:memory-saver:v1:browser-hls:user:701';
  expect(hls.mode).toBe('auto');
  act(() => { expect(hls.setMode('stream')).toBe(true); });
  expect(values.get(key)).toBe('stream');
  values.set(key, 'compatible');
  notify(key);
  expect(hls.mode).toBe('compatible');
  auth.user = { id: 702 };
  act(() => root.update(<Probe />));
  expect(hls.mode).toBe('auto');
  expect(values.get(transferKey)).toBeUndefined();
});

it.each([
  ['en-US', 'Auto', 'Custom', 'Couldn’t save the library transfer buffer limit'],
  ['zh-CN', '自动', '自定义', '无法保存入库缓冲上限'],
] as const)('keeps library transfer limits consistent across local windows, account switches and storage errors in %s',
  async (locale, auto, custom, error) => {
    const setTransferBufferMiB = vi.fn().mockResolvedValue(undefined);
    Object.assign(window, { electronEmbeddedBrowser: {
      getRecommendedTransferBufferMiB: vi.fn().mockResolvedValue(256), setTransferBufferMiB,
    } });
    await act(async () => root.update(<TransferProbe locale={locale} />));
    const [automaticButton, customButton] = root.root.findAllByType('button');
    const slider = () => root.root.findByType('input');
    expect(automaticButton.children).toEqual([auto]);
    expect(customButton.children).toEqual([custom]);
    expect(automaticButton.props['aria-pressed']).toBe(true);
    expect(setTransferBufferMiB).toHaveBeenCalledWith(null);
    act(() => customButton.props.onClick());
    expect(slider().props).toMatchObject({ value: 256, min: 64, max: 512, step: 16, 'aria-valuetext': '256 MiB' });
    act(() => slider().props.onChange({ currentTarget: { valueAsNumber: 320 } }));
    expect(values.get(transferKey)).toBe('320');
    expect(values.has(browserKey)).toBe(false);
    expect(setTransferBufferMiB).toHaveBeenLastCalledWith(320);
    values.set(transferKey, '192');
    notify(transferKey);
    expect(slider().props.value).toBe(192);
    expect(setTransferBufferMiB).toHaveBeenLastCalledWith(192);
    auth.user = { id: 702 };
    act(() => root.update(<TransferProbe locale={locale} />));
    expect(root.root.findAllByType('input')).toHaveLength(0);
    expect(setTransferBufferMiB).toHaveBeenLastCalledWith(null);
    auth.user = { id: 701 };
    act(() => root.update(<TransferProbe locale={locale} />));
    expect(slider().props.value).toBe(192);
    act(() => automaticButton.props.onClick());
    expect(values.get(transferKey)).toBe('auto');
    expect(setTransferBufferMiB).toHaveBeenLastCalledWith(null);
    values.set(transferKey, '999');
    notify(transferKey);
    expect(automaticButton.props['aria-pressed']).toBe(true);
    localStorage.setItem = () => { throw new Error('quota'); };
    act(() => customButton.props.onClick());
    expect(Toast.error).toHaveBeenCalledWith(error);
    expect(setTransferBufferMiB).toHaveBeenLastCalledWith(null);
  });

it('reapplies a missed buffer update when the workspace host regains focus', async () => {
  const setTransferBufferMiB = vi.fn().mockRejectedValueOnce(new Error('detached')).mockResolvedValue(undefined);
  Object.assign(window, { electronEmbeddedBrowser: { setTransferBufferMiB } });
  values.set(transferKey, '144');
  await act(async () => root.update(<TransferProbe locale="en-US" />));
  expect(setTransferBufferMiB).toHaveBeenCalledWith(144);
  window.dispatchEvent(new Event('focus'));
  window.dispatchEvent(new Event('focus'));
  expect(setTransferBufferMiB).toHaveBeenCalledTimes(2);
  act(() => root.update(<Probe />));
  values.set(transferKey, '240');
  window.dispatchEvent(new Event('focus'));
  notify(transferKey);
  expect(setTransferBufferMiB).toHaveBeenCalledTimes(2);
});

it('isolates file and browser settings by account and rejects anonymous writes', () => {
  expect(files.mode).toBe('balanced');
  expect(browser.settings.mode).toBe('balanced');
  act(() => { expect(files.setMode('maximum')).toBe(true); });
  expect(browser.settings.mode).toBe('balanced');
  act(() => { expect(browser.update(() => ({ mode: 'off', keepActiveSites: ['example.org'] }))).toBe(true); });
  expect(files.mode).toBe('maximum');
  expect(browser.settings.mode).toBe('off');

  auth.user = { id: 702 };
  act(() => root.update(<Probe />));
  expect(files.mode).toBe('balanced');
  expect(browser.settings).toEqual({ mode: 'balanced', keepActiveSites: [] });
  auth.user = null;
  act(() => root.update(<Probe />));
  expect(files.setMode('off')).toBe(false);
  expect(browser.update(current => current)).toBe(false);
  auth.user = { id: 701 };
  act(() => root.update(<Probe />));
  expect(files.mode).toBe('maximum');
  expect(browser.settings.keepActiveSites).toEqual(['example.org']);
});

it('observes other windows and merges edits against the latest site list', () => {
  values.set(browserKey, JSON.stringify({ mode: 'moderate', keepActiveSites: [] }));
  notify(browserKey);
  expect(browser.settings.mode).toBe('moderate');
  values.set(browserKey, JSON.stringify({ mode: 'moderate', keepActiveSites: ['example.net'] }));
  act(() => { browser.update(current => ({ ...current, mode: 'maximum' })); });
  expect(browser.settings).toEqual({ mode: 'maximum', keepActiveSites: ['example.net'] });
  values.clear();
  notify(null);
  expect(browser.settings.mode).toBe('balanced');
});

it('suspends discard for damaged exclusions and reports storage failures without a false UI change', () => {
  values.set(browserKey, JSON.stringify({ mode: 'maximum', keepActiveSites: ['https://bad/path'] }));
  notify(browserKey);
  expect(browser.settings.mode).toBe('off');
  localStorage.setItem = () => { throw new Error('quota'); };
  expect(files.setMode('maximum')).toBe(false);
  expect(browser.update(current => ({ ...current, mode: 'balanced' }))).toBe(false);
  expect(files.mode).toBe('balanced');
  expect(browser.settings.mode).toBe('off');
});

it.each([
  ['zh-CN', '均衡', '均衡（推荐）', '兼顾切换速度和内存占用。'],
  ['en-US', 'Balanced', 'Balanced (recommended)', 'Balance quick switching with memory use.'],
] as const)('explains the memory trade-off only in the open menu, without fixed times in %s', (locale, label, recommended, hint) => {
  act(() => root.update(<I18nProvider locale={locale}><FileMemorySaverSetting /></I18nProvider>));
  const { optionList, renderSelectedItem } = root.root.findByType('select').props;
  expect(renderSelectedItem()).toBe(label);
  const options = renderToStaticMarkup(<>{optionList.map(({ label: item, value }: { label: React.ReactNode; value: string }) =>
    <div key={value}>{item}</div>)}</>);
  expect(options).toContain(recommended);
  expect(options).toContain(hint);
  expect(options).not.toMatch(/分钟|\bmin(?:utes?)?\b|\{minutes\}/i);
});

it.each([
  ['zh-CN', '无法保存省内存设置'],
  ['en-US', 'Couldn’t save Memory Saver settings'],
] as const)('reports a file mode write failure in %s and keeps the saved selection', (locale, message) => {
  act(() => { files.setMode('off'); });
  act(() => root.update(<I18nProvider locale={locale}><FileMemorySaverSetting /></I18nProvider>));
  localStorage.setItem = () => { throw new Error('quota'); };
  const menu = root.root.findByType('select');
  act(() => menu.props.onChange('maximum'));
  expect(Toast.error).toHaveBeenCalledWith(message);
  // Semi's static error method calls this.create().
  expect(vi.mocked(Toast.error).mock.contexts[0]).toBe(Toast);
  expect(menu.props.value).toBe('off');
});

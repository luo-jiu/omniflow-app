import { Toast } from '@douyinfe/semi-ui';
import { renderToStaticMarkup } from 'react-dom/server';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { I18nProvider } from '@/shared/i18n/react';
import { FileMemorySaverSetting } from './MemorySaverSelect';
import { useBrowserMemorySaver, useFileMemorySaver } from './preferences';

const auth = vi.hoisted(() => ({ user: { id: 701 } as { id: number } | null }));
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => auth }));
vi.mock('@douyinfe/semi-ui', () => ({ Toast: { error: vi.fn() } }));
vi.mock('@/components/ui/compact-select', () => ({ CompactSelect: 'select' }));

const values = new Map<string, string>();
const browserKey = 'omniflow:memory-saver:v1:browser:user:701';
let root: ReactTestRenderer;
let files: ReturnType<typeof useFileMemorySaver>;
let browser: ReturnType<typeof useBrowserMemorySaver>;
function Probe() {
  files = useFileMemorySaver();
  browser = useBrowserMemorySaver();
  return null;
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

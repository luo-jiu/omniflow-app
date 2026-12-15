import type { ReactNode } from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { I18nProvider } from '@/shared/i18n/react';
import BrowserTabRail from './BrowserTabRail';
import type { BrowserTab } from './workspace-state';

const portal = vi.hoisted(() => vi.fn<(child: ReactNode, owner: unknown) => ReactNode>(child => child));
vi.mock('react-dom', async importOriginal => ({ ...await importOriginal<typeof import('react-dom')>(), createPortal: portal }));
vi.mock('./bookmark-visuals', () => ({ BrowserTabVisual: () => null }));

const read = vi.fn<() => Promise<number | null>>();
const onSelect = vi.fn();
const page: BrowserTab = { id: 'article', url: 'https://example.test/article', title: 'Article' };
const settings: BrowserTab = { id: 'settings', kind: 'settings', title: '', url: '' };
const ownerDocument = { body: {}, defaultView: new EventTarget(), documentElement: { clientWidth: 820 } };
const anchor = {
  ownerDocument,
  getBoundingClientRect: () => ({ left: 80, right: 220, bottom: 35 }),
  closest: () => ({ getBoundingClientRect: () => ({ bottom: 38 }) }),
};
let renderer: ReactTestRenderer;
const rail = (tab = page, locale: 'en-US' | 'zh-CN' = 'en-US') =>
  <I18nProvider locale={locale}>
    <BrowserTabRail tabs={[tab, settings]} activeId={null} onSelect={onSelect} cacheOwnerKey="sample"
      onStart={vi.fn()} onAdd={vi.fn()} onClose={vi.fn()} />
  </I18nProvider>;
const button = (id = page.id) => renderer.root.findByProps({ 'data-workspace-tab-id': id });
const tooltip = () => renderer.root.findAll(node => node.type === 'div' && node.props.role === 'tooltip')[0];
const tick = async (ms = 400) => { await act(async () => { vi.advanceTimersByTime(ms); }); };
function enter(id = page.id, close = false) {
  act(() => button(id).props.onPointerEnter({
    pointerType: 'mouse', currentTarget: anchor, target: { closest: () => close }, buttons: 0,
  }));
}

beforeEach(() => {
  vi.useFakeTimers();
  read.mockReset().mockResolvedValue(71.5 * 1024 ** 2);
  vi.stubGlobal('window', { electronEmbeddedBrowser: { getPagePrivateBytes: read } });
  act(() => { renderer = create(rail(), { createNodeMock: () => ({ ownerDocument }) }); });
});
afterEach(() => {
  act(() => renderer.unmount());
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

it('samples the guest after a pause and anchors the localized hint in the owning toolbar', async () => {
  enter();
  await tick(399);
  expect(read).not.toHaveBeenCalled();
  await tick(1);
  expect(read).toHaveBeenCalledWith(page.id);
  expect(tooltip().props.style).toMatchObject({ left: 80, top: 44 });
  expect(tooltip().findByType('span').children).toEqual(['Article']);
  expect(tooltip().findAllByType('div').at(-1)?.children).toEqual(['Page process private memory 71.5 MiB']);
  expect(button().props['aria-describedby']).toBe(tooltip().props.id);
  expect(portal.mock.calls.at(-1)?.[1]).toBe(ownerDocument.body);
  act(() => renderer.update(rail(page, 'zh-CN')));
  expect(tooltip().findAllByType('div').at(-1)?.children).toEqual(['网页进程私有内存 71.5 MiB']);
  expect(read).toHaveBeenCalledOnce();
  expect(onSelect).not.toHaveBeenCalled();
});

it('never measures or opens sleeping pages, internal tabs or the close control', async () => {
  enter(settings.id);
  await tick();
  enter(page.id, true);
  await tick();
  expect(tooltip()).toBeUndefined();
  act(() => renderer.update(rail({ ...page, isDiscarded: true })));
  enter();
  await tick();
  expect(tooltip().findAllByType('div').at(-1)?.children).toEqual(['Inactive. Reloads when selected.']);
  expect(read).not.toHaveBeenCalled();
  expect(onSelect).not.toHaveBeenCalled();
  act(() => renderer.update(rail({ ...page, isLoading: true })));
  expect(read).not.toHaveBeenCalled();
  await act(async () => renderer.update(rail()));
  expect(read).toHaveBeenCalledOnce();
});

it('ignores a late sample from an old URL and falls back when the new guest is unavailable', async () => {
  let finish!: (value: number) => void;
  read.mockReturnValueOnce(new Promise(resolve => { finish = resolve; })).mockRejectedValueOnce(new Error('gone'));
  enter();
  await tick();
  await act(async () => renderer.update(rail({ ...page, url: 'https://example.test/other' })));
  await act(async () => finish(256 * 1024 ** 2));
  expect(tooltip().findAllByType('div').at(-1)?.children).toEqual(['Renderer memory unavailable']);
  act(() => button().props.onPointerLeave());
  expect(tooltip()).toBeUndefined();
  expect(read).toHaveBeenCalledTimes(2);
});

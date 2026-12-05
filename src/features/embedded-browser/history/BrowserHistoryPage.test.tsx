import type { ReactNode } from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { afterEach, expect, it, vi } from 'vitest';
import type { BrowserHistoryBridge, BrowserHistoryChange, BrowserHistoryPage as Page, BrowserHistoryRow } from '@/shared/browser-history';
import { I18nProvider } from '@/shared/i18n/react';
import BrowserHistoryPage from './BrowserHistoryPage';
import { disposeAuthSessionRuntimes } from '@/service/auth-session-release';
import { BrowserFeedbackContext } from '../browser-window-feedback';

vi.mock('@douyinfe/semi-icons', () => ({ IconCrossStroked: () => null }));
vi.mock('@douyinfe/semi-ui', () => ({
  Input: 'input', Button: 'button', Toast: {},
  Modal: ({ children, ...props }: { children: ReactNode }) => <div {...props}>{children}</div>,
}));
const feedback = {
  writeText: vi.fn(async () => {}),
  toast: { info: vi.fn(), success: vi.fn(), warning: vi.fn(), error: vi.fn() },
};
const original: BrowserHistoryRow = {
  id: 5, title: 'The lake', url: 'https://fixture.test/lake?id=5', domain: 'fixture.test',
  visitedAt: Date.now(), iconUrl: 'https://fixture.test/remote.png',
};
const other = { ...original, id: 2, title: '', url: 'https://fixture.test/%E9%B1%BC' };
const page = { rows: [original], nextCursor: { id: 5, visitedAt: original.visitedAt } };
const onOpen = vi.fn(), onNew = vi.fn();
let view: ReactTestRenderer;
function render(active = true, locale: 'zh-CN' | 'en-US' = 'en-US', libraryId = 602) {
  return <I18nProvider locale={locale}><BrowserFeedbackContext.Provider value={feedback}>
    <BrowserHistoryPage key={libraryId} libraryId={libraryId} tabId="history" active={active} onOpenUrl={onOpen} onNewTab={onNew} />
  </BrowserFeedbackContext.Provider></I18nProvider>;
}
function fixture() {
  const listeners = new Set<(reason: BrowserHistoryChange) => void>();
  const bridge = {
    suggest: vi.fn().mockResolvedValue([]),
    removeSuggestion: vi.fn(async () => 1),
    list: vi.fn<BrowserHistoryBridge['list']>().mockResolvedValue(page),
    onChanged: (fn: (reason: BrowserHistoryChange) => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; },
    onOpen: () => () => {},
    remove: vi.fn(async () => 1),
    clear: vi.fn(async () => 2),
    previewClear: vi.fn<BrowserHistoryBridge['previewClear']>().mockResolvedValue({ count: 3, token: 'hour-snapshot' }),
  } satisfies BrowserHistoryBridge;
  vi.stubGlobal('window', { location: new URL('file:///fixture/index.html#/libraries/602'), electronEmbeddedBrowser: { history: bridge } });
  return { ...bridge, emit: (reason: BrowserHistoryChange) => listeners.forEach(fn => fn(reason)) };
}
afterEach(() => {
  act(() => view?.unmount());
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});
const button = (text: string) => view.root.findAllByType('button').find(node => node.children.includes(text))!;
const open = () => view.root.findAllByType('button').find(node => node.props.className === 'history-open');
const search = () => view.root.findByType('input');

it('opens and copies the original URL, pages by cursor, and keeps the query and current page on return', async () => {
  const bridge = fixture();
  vi.useFakeTimers();
  await act(async () => { view = create(render()); });
  expect(view.root.findAllByType('img')).toHaveLength(0);
  await act(async () => search().props.onChange(' lake '));
  expect(open()).toBeUndefined();
  await act(async () => { await vi.advanceTimersByTimeAsync(151); });
  expect(bridge.list).toHaveBeenLastCalledWith({ query: 'lake', cursor: null });
  act(() => open()!.props.onClick());
  expect(onOpen).toHaveBeenCalledWith(original.url);
  await act(async () => view.root.findByProps({ title: 'Copy link to “The lake”' }).props.onClick());
  expect(feedback.writeText).toHaveBeenCalledWith(original.url);
  bridge.list.mockResolvedValue({ rows: [other], nextCursor: null });
  await act(async () => button('Next page').props.onClick());
  expect(bridge.list).toHaveBeenLastCalledWith({ query: 'lake', cursor: page.nextCursor });
  expect(open()!.findByProps({ className: 'history-title' }).children[0]).toBe('https://fixture.test/鱼');
  await act(async () => view.update(render(false)));
  await act(async () => view.update(render(true, 'zh-CN')));
  expect(bridge.list).toHaveBeenLastCalledWith({ query: 'lake', cursor: page.nextCursor });
  expect(search().props.value).toBe(' lake ');
  expect(button('上一页')).toBeTruthy();
  await act(async () => open()!.props.onKeyDown({ key: 'Delete', nativeEvent: {}, preventDefault() {} }));
  expect(bridge.remove).toHaveBeenCalledWith(other.id);
});

it.each(['peer switch', 'local logout'])('discards a late result after %s and renders empty, no-match, or retry actions', async reason => {
  const bridge = fixture();
  vi.useFakeTimers();
  let finish!: (value: Page) => void;
  bridge.list.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  await act(async () => { view = create(render()); });
  bridge.list.mockResolvedValue({ rows: [], nextCursor: null });
  await act(async () => {
    if (reason === 'local logout') disposeAuthSessionRuntimes();
    else bridge.emit('session');
    finish(page);
  });
  expect(open()).toBeUndefined();
  act(() => button('New browser tab').props.onClick());
  expect(onNew).toHaveBeenCalledOnce();
  await act(async () => search().props.onChange('missing'));
  await act(async () => { await vi.advanceTimersByTimeAsync(151); });
  expect(button('Clear search')).toBeTruthy();
  bridge.list.mockRejectedValueOnce(new Error('fixture'));
  await act(async () => button('Clear search').props.onClick());
  expect(button('Retry')).toBeTruthy();
  bridge.list.mockResolvedValue(page);
  await act(async () => button('Retry').props.onClick());
  expect(open()).toBeTruthy();
});

it('confirms the displayed range snapshot, rejects late estimates, and closes the dialog on account switches', async () => {
  const bridge = fixture();
  await act(async () => { view = create(render()); });
  let complete!: (value: { token: string; count: number }) => void;
  bridge.previewClear.mockImplementationOnce(() => new Promise(resolve => { complete = resolve; }));
  await act(async () => button('Clear browsing history').props.onClick());
  bridge.previewClear.mockResolvedValueOnce({ count: 7, token: 'all-snapshot' });
  await act(async () => view.root.findByProps({ value: 'all', type: 'radio' }).props.onChange());
  await act(async () => { complete({ token: 'late-hour', count: 99 }); });
  const dialog = () => view.root.findByProps({ visible: true, title: 'Clear browsing history' });
  expect(dialog().findByProps({ role: 'status' }).children).toEqual(['Clear 7 visits from this library’s history for “All time”?']);
  await act(async () => dialog().props.onOk());
  expect(bridge.clear).toHaveBeenCalledWith('all-snapshot');
  expect(feedback.toast.success).toHaveBeenCalledWith('Removed 2 visits');
  await act(async () => button('Clear browsing history').props.onClick());
  await act(async () => { bridge.emit('session'); });
  expect(view.root.findAllByProps({ visible: true })).toHaveLength(0);
});

it('releases the old history page when native scope changes before the new library route commits', async () => {
  const bridge = fixture();
  await act(async () => { view = create(render()); });
  await act(async () => button('Clear browsing history').props.onClick());
  bridge.list.mockResolvedValue({ rows: [other], nextCursor: null });
  await act(async () => {
    window.location.hash = '#/libraries/603';
    bridge.emit('session');
  });
  expect(bridge.list).toHaveBeenCalledTimes(1);
  expect(open()).toBeUndefined();
  expect(view.root.findAllByProps({ visible: true })).toHaveLength(0);
  await act(async () => view.update(render(true, 'en-US', 603)));
  expect(open()!.props.title).toBe(other.url);
  expect(search().props.value).toBe('');
  await act(async () => {
    window.location.hash = '#/libraries/602?restored=1';
    bridge.list.mockResolvedValue(page);
    bridge.emit('session');
  });
  expect(bridge.list).toHaveBeenCalledTimes(2);
  await act(async () => view.update(render()));
  expect(open()!.props.title).toBe(original.url);
});

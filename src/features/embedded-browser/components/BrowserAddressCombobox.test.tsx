import { useState } from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { BrowserAddressSuggestion, BrowserHistoryBridge, BrowserHistoryChange } from '@/shared/browser-history';
import { I18nProvider } from '@/shared/i18n/react';
import BrowserAddressCombobox from './BrowserAddressCombobox';

const removalError = vi.hoisted(() => vi.fn());
vi.mock('@douyinfe/semi-ui', () => ({ Toast: { error: removalError } }));

const current = 'https://current.test/article';
const matches: BrowserAddressSuggestion[] = ['autumn', 'summer'].map(name => ({
  url: 'https://fixture.test/' + name, title: name, iconUrl: 'https://fixture.test/private.png', removeToken: name,
}));
let changed: ((reason: BrowserHistoryChange) => void) | undefined;
const suggest = vi.fn<BrowserHistoryBridge['suggest']>();
const removeSuggestion = vi.fn<BrowserHistoryBridge['removeSuggestion']>();
const submit = vi.fn();
const select = vi.fn();
let view: ReactTestRenderer;
function Field({ kind = 'toolbar', tabId = 'A', url = kind === 'toolbar' ? current : '' }: {
  kind?: 'toolbar' | 'new-tab'; tabId?: string; url?: string;
}) {
  const [input, setInput] = useState(url);
  return <I18nProvider locale="en-US">
    <BrowserAddressCombobox key={tabId} input={input} onInput={setInput} onSubmit={submit} kind={kind} tabId={tabId}
      currentUrl={url} siteInfo={<span data-test-site-info />} formClassName="form" inputClassName="input" placeholder="Address" />
  </I18nProvider>;
}
beforeEach(() => {
  vi.useFakeTimers();
  suggest.mockReset().mockResolvedValue(matches);
  removeSuggestion.mockReset().mockResolvedValue(1);
  vi.stubGlobal('window', { electronEmbeddedBrowser: { history: {
    suggest, removeSuggestion, onChanged: (fn: NonNullable<typeof changed>) => { changed = fn; return () => { changed = undefined; }; },
  } } });
});
afterEach(() => {
  act(() => view?.unmount());
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});
function props() { return view.root.findByType('input').props; }
function focus() { props().onFocus({ currentTarget: { select } }); }
function type(value: string) { props().onChange({ target: { value } }); }
function key(key: string, modifiers: Record<string, boolean> = {}) {
  const preventDefault = vi.fn();
  props().onKeyDown({ key, preventDefault, stopPropagation: vi.fn(), nativeEvent: {}, ...modifiers });
  return preventDefault;
}
function send() { view.root.findByType('form').props.onSubmit({ preventDefault() {} }); }
const options = () => view.root.findAll(node => node.type === 'button' && node.props.role === 'option');
async function debounce() { await vi.advanceTimersByTimeAsync(110); }

it.each(['toolbar', 'new-tab'] as const)('supports recent suggestions, selection, Tab fill and original form submission in %s', async kind => {
  act(() => { view = create(<Field kind={kind} />); });
  expect(suggest).not.toHaveBeenCalled();
  await act(async () => focus());
  expect(select).toHaveBeenCalledOnce();
  expect(suggest.mock.calls).toEqual([['']]);
  expect(props()['aria-expanded']).toBe(true);
  expect(props()['aria-description']).toContain('Tab');
  expect(view.root.findAllByType('kbd')).toHaveLength(0);
  const surface = kind === 'toolbar' ? 'accessibility' : 'document';
  const list = view.root.findByProps({ 'data-address-surface': surface, role: 'listbox' });
  expect(list.props.id).toBe(props()['aria-controls']);
  expect(!!list.props['data-inline']).toBe(kind === 'new-tab');
  expect(view.root.findAllByProps({ type: 'submit' })).toHaveLength(kind === 'new-tab' ? 1 : 0);
  expect(props()['aria-activedescendant']).toBeUndefined();
  expect(view.root.findAllByType('img')).toHaveLength(0);
  act(() => { key('ArrowDown'); });
  act(() => { key('ArrowDown'); });
  act(() => { key('ArrowUp'); });
  act(() => { key('ArrowDown'); });
  expect(props()['aria-activedescendant']).toBe(options()[1].props.id);
  act(() => expect(key('Tab', { shiftKey: true })).not.toHaveBeenCalled());
  act(() => expect(key('Tab')).toHaveBeenCalledOnce());
  expect(props().value).toBe(matches[1].url);
  expect(props()['aria-expanded']).toBe(false);
  expect(submit).not.toHaveBeenCalled();
  act(send);
  expect(submit).toHaveBeenLastCalledWith(matches[1].url);
});

it('waits for SQLite to choose an older domain prefix over a recent title match on immediate Tab', async () => {
  const recent = { ...matches[0], title: 'A localhost reference' };
  const domain = { ...matches[1], url: 'https://localhost.test/guide' };
  suggest.mockResolvedValueOnce([recent]).mockResolvedValueOnce([domain, recent]);
  act(() => { view = create(<Field />); });
  await act(async () => focus());
  act(() => type('localh'));
  expect(options()).toHaveLength(0);
  act(() => expect(key('Tab')).toHaveBeenCalledOnce());
  expect(props().value).toBe('localh');
  await act(debounce);
  expect(props().value).toBe(domain.url);
  expect(props()['aria-expanded']).toBe(false);
  await act(async () => focus());
  act(() => type('unrelated draft'));
  act(() => expect(key('Tab')).not.toHaveBeenCalled());
  expect(submit).not.toHaveBeenCalled();
});

it('removes only the explicitly selected suggestion on Shift+Delete and keeps the draft and adjacent selection', async () => {
  act(() => { view = create(<Field kind="new-tab" />); });
  await act(async () => focus());
  act(() => type('fixture'));
  await act(debounce);
  act(() => expect(key('Delete', { shiftKey: true })).not.toHaveBeenCalled());
  act(() => { key('ArrowDown'); });
  act(() => {
    expect(key('Delete')).not.toHaveBeenCalled();
    expect(key('Backspace', { shiftKey: true })).not.toHaveBeenCalled();
    expect(key('Delete', { shiftKey: true, repeat: true })).toHaveBeenCalledOnce();
  });
  expect(removeSuggestion).not.toHaveBeenCalled();
  suggest.mockResolvedValue([matches[1]]);
  await act(async () => {
    expect(key('Delete', { shiftKey: true })).toHaveBeenCalledOnce();
    key('Delete', { shiftKey: true });
  });
  expect(removeSuggestion.mock.calls).toEqual([[matches[0].removeToken]]);
  await act(async () => changed!('visits'));
  expect(suggest).toHaveBeenLastCalledWith('fixture');
  expect(options()).toHaveLength(1);
  expect(props()['aria-activedescendant']).toBe(options()[0].props.id);
  expect(props().value).toBe('fixture');
  expect(submit).not.toHaveBeenCalled();
});

it('keeps a failed removal available to retry and ignores its late response after a session change', async () => {
  act(() => { view = create(<Field kind="new-tab" />); });
  await act(async () => focus());
  act(() => { key('ArrowDown'); });
  removeSuggestion.mockRejectedValueOnce(new Error('unavailable'));
  await act(async () => { key('Delete', { shiftKey: true }); });
  expect(removalError).toHaveBeenCalledOnce();
  expect(options()).toHaveLength(2);
  let reject!: (error: Error) => void;
  removeSuggestion.mockImplementationOnce(() => new Promise((_resolve, fail) => { reject = fail; }));
  act(() => { key('Delete', { shiftKey: true }); changed!('session'); });
  await act(async () => reject(new Error('expired')));
  expect(removalError).toHaveBeenCalledOnce();
  expect(options()).toHaveLength(0);
  expect(submit).not.toHaveBeenCalled();
});

it.each(['edit', 'blur', 'session', 'visits', 'tab'])('cancels a pending Tab on %s before its read returns', async reason => {
  act(() => { view = create(<Field />); });
  await act(async () => focus());
  let done!: (rows: BrowserAddressSuggestion[]) => void;
  suggest.mockImplementationOnce(() => new Promise(resolve => { done = resolve; }));
  act(() => type('summ'));
  act(() => expect(key('Tab')).toHaveBeenCalledOnce());
  await act(debounce);
  act(() => {
    if (reason === 'edit') type('new draft');
    else if (reason === 'blur') props().onBlur();
    else if (reason === 'tab') view.update(<Field tabId="other" />);
    else changed!(reason as 'visits' | 'session');
  });
  await act(async () => { done(matches); await debounce(); });
  expect(props().value).toBe(reason === 'edit' ? 'new draft' : 'summ');
  expect(submit).not.toHaveBeenCalled();
});

it('submits the new-tab draft when the return button takes focus after a highlighted visit', async () => {
  act(() => { view = create(<Field kind="new-tab" />); });
  await act(async () => focus());
  act(() => type('fixture'));
  await act(debounce);
  act(() => { key('ArrowDown'); });
  act(() => props().onBlur());
  act(send);
  expect(submit).toHaveBeenCalledWith('fixture');
});

it('preserves the draft on Escape and sends either the selected visit, pointer choice or the unmodified search', async () => {
  act(() => { view = create(<Field />); });
  await act(async () => focus());
  act(() => { key('ArrowDown'); });
  act(send);
  expect(submit).toHaveBeenLastCalledWith(matches[0].url);
  await act(async () => focus());
  act(() => options()[1].props.onClick());
  expect(submit).toHaveBeenLastCalledWith(matches[1].url);
  act(() => type('half a title'));
  await act(debounce);
  expect(suggest).toHaveBeenLastCalledWith('half a title');
  act(() => { key('Escape'); });
  expect(props().value).toBe('half a title');
  expect(options()).toHaveLength(0);
  act(send);
  expect(submit).toHaveBeenLastCalledWith('half a title');
});

it('holds list height while editing, ignores superseded reads/deletions and never handles IME navigation keys', async () => {
  act(() => { view = create(<Field />); });
  await act(async () => focus());
  let finish!: (rows: BrowserAddressSuggestion[]) => void;
  suggest.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  act(() => type('waiting'));
  expect(options()).toHaveLength(0);
  expect(view.root.findAllByProps({ role: 'listbox', 'aria-busy': true }).length).toBeGreaterThan(0);
  await act(debounce);
  suggest.mockResolvedValue([]);
  act(() => changed!('visits'));
  await act(async () => { finish(matches); await debounce(); });
  expect(props()['aria-expanded']).toBe(false);
  act(() => expect(key('Tab')).not.toHaveBeenCalled());
  act(() => props().onCompositionStart());
  act(() => { type('拼'); expect(key('ArrowDown')).not.toHaveBeenCalled(); expect(key('Enter')).not.toHaveBeenCalled(); });
  act(send);
  expect(submit).not.toHaveBeenCalled();
  act(() => props().onCompositionEnd({ currentTarget: { value: '拼音' } }));
  await act(debounce);
  expect(suggest).toHaveBeenLastCalledWith('拼音');
});

it.each(['session', 'blur', 'tab'])('discards a late result after %s invalidation', async reason => {
  act(() => { view = create(<Field />); });
  let done!: (rows: BrowserAddressSuggestion[]) => void;
  suggest.mockImplementationOnce(() => new Promise(resolve => { done = resolve; }));
  await act(async () => focus());
  act(() => {
    if (reason === 'session') changed!('session');
    else if (reason === 'blur') props().onBlur();
    else view.update(<Field tabId="B" />);
  });
  await act(async () => done(matches));
  expect(options()).toHaveLength(0);
  expect(props()['aria-expanded']).toBe(false);
  expect(submit).not.toHaveBeenCalled();
});


it('revokes blank-page choices and pending completion when another action attaches a native page to the same tab', async () => {
  act(() => { view = create(<Field url="" />); });
  await act(async () => focus());
  act(() => type('summ'));
  act(() => expect(key('Tab')).toHaveBeenCalledOnce());
  act(() => view.update(<Field url={current} />));
  await act(debounce);
  expect(props().value).toBe('summ');
  expect(props()['aria-expanded']).toBe(false);
  expect(options()).toHaveLength(0);
});

it('closes a native lookup if its page is unavailable and leaves Tab free for focus traversal', async () => {
  const owner = { addEventListener: vi.fn(), removeEventListener: vi.fn() };
  const field = { ownerDocument: { defaultView: owner }, closest: () => null };
  act(() => {
    view = create(<Field />, { createNodeMock: element => element.type === 'input' ? field : null });
  });
  await act(async () => focus());
  expect(props()['aria-expanded']).toBe(false);
  expect(options()).toHaveLength(0);
  act(() => expect(key('Tab')).not.toHaveBeenCalled());
});

it('selects the complete visible address on first click and restores its prefix at the second click caret', async () => {
  const url = 'https://www.example.com/guide?a=1#part';
  act(() => { view = create(<Field url={url} />); });
  const compact = 'example.com/guide?a=1#part';
  expect(props().value).toBe(compact);
  expect(view.root.findByProps({ className: 'browser-address-host' }).findByType('bdi').children).toEqual(['example.com']);
  const element = { select: vi.fn(), setSelectionRange: vi.fn(), value: compact, selectionStart: 0,
    selectionEnd: compact.length, selectionDirection: 'none' };
  const mouse = { button: 0, clientX: 140, clientY: 22, currentTarget: element };
  act(() => props().onPointerDown(mouse));
  await act(async () => { props().onFocus(mouse); });
  act(() => props().onClick(mouse));
  expect(element.select).toHaveBeenCalledOnce();
  expect(props().value).toBe(compact);
  const setData = vi.fn(), preventDefault = vi.fn();
  act(() => props().onCopy({ currentTarget: element, clipboardData: { setData }, preventDefault }));
  expect(setData).toHaveBeenCalledWith('text/plain', url);
  expect(preventDefault).toHaveBeenCalledOnce();
  element.selectionStart = element.selectionEnd = 4;
  act(() => props().onPointerDown(mouse));
  act(() => props().onClick(mouse));
  expect(props().value).toBe(url);
  expect(element.setSelectionRange).toHaveBeenCalledWith(16, 16, 'none');
  act(() => props().onBlur());
  expect(props().value).toBe(compact);
});

it('preserves a first-click drag range and only expands the selected characters after restoring the prefix', async () => {
  act(() => { view = create(<Field />); });
  const element = { select: vi.fn(), setSelectionRange: vi.fn(), value: props().value, selectionStart: 3,
    selectionEnd: 9, selectionDirection: 'backward' };
  const start = { button: 0, clientX: 80, clientY: 20, currentTarget: element };
  act(() => props().onPointerDown(start));
  await act(async () => { props().onFocus(start); });
  act(() => props().onClick({ ...start, clientX: 40 }));
  expect(element.select).not.toHaveBeenCalled();
  expect(element.setSelectionRange).toHaveBeenCalledWith(11, 17, 'backward');
  expect(props().value).toBe(current);
  const preventDefault = vi.fn();
  act(() => props().onCopy({ currentTarget: element, preventDefault }));
  expect(preventDefault).not.toHaveBeenCalled();
});

it('only shows the site control for the committed address and hides it for edits or Tab-completed drafts', async () => {
  act(() => { view = create(<Field />); });
  const siteInfo = () => view.root.findAllByProps({ 'data-test-site-info': true });
  expect(siteInfo()).toHaveLength(1);
  await act(async () => focus());
  act(() => type('fixture'));
  expect(siteInfo()).toHaveLength(0);
  expect(view.root.findByType('form').props['data-has-site-info']).toBeUndefined();
  await act(debounce);
  act(() => { key('Tab'); });
  expect(siteInfo()).toHaveLength(0);
  act(() => type(current));
  expect(siteInfo()).toHaveLength(1);
  act(() => { view.update(<Field kind="new-tab" tabId="B" />); });
  expect(siteInfo()).toHaveLength(0);
});

it('keeps the compact selection stable when the native page redirects during focus', async () => {
  act(() => { view = create(<Field />); });
  await act(async () => focus());
  const initial = props().value;
  act(() => { view.update(<Field url="https://redirected.example/" />); });
  expect(props().value).toBe(initial);
  expect(view.root.findAllByProps({ 'data-test-site-info': true })).toHaveLength(0);
});

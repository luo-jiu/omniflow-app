import { afterEach, expect, it, vi } from 'vitest';
import { subscribeBrowserPageTabs, subscribeWebUrlRequests } from './embedded-browser-navigation';

afterEach(() => vi.unstubAllGlobals());

it('validates shell requests and releases the bridge subscription when the workspace leaves', () => {
  let receive!: (payload: { url: string }) => void;
  const unsubscribe = vi.fn();
  const onOpenWebUrl = vi.fn(listener => { receive = listener; return unsubscribe; });
  vi.stubGlobal('window', { electronEmbeddedBrowser: { onOpenWebUrl } });
  const open = vi.fn();
  const dispose = subscribeWebUrlRequests(open);
  receive({ url: 'http://localhost:8849/path' });
  receive({ url: 'javascript:alert(1)' });
  receive({ url: '/app-route' });
  expect(open).toHaveBeenCalledOnce();
  expect(open).toHaveBeenCalledWith('http://localhost:8849/path');
  dispose();
  expect(unsubscribe).toHaveBeenCalledOnce();
});

it('dispatches native page tabs separately from shell document links and unsubscribes', () => {
  let receive!: (payload: unknown) => void;
  const unsubscribe = vi.fn();
  vi.stubGlobal('window', { electronEmbeddedBrowser: { onPageTab(listener: typeof receive) { receive = listener; return unsubscribe; } } });
  const listener = vi.fn();
  const dispose = subscribeBrowserPageTabs(listener);
  const open = { type: 'open', tabId: 'new', sourceTabId: 'original', url: 'https://example.test', background: true };
  const blank = { ...open, tabId: 'blank', url: 'about:blank', background: false };
  const close = { type: 'close', tabId: 'blank' };
  receive(open);
  receive(blank);
  receive(close);
  receive({ ...open, url: 'file:///tmp/fixture' });
  receive({ ...open, url: 'javascript:void(0)' });
  receive({ ...open, sourceTabId: '' });
  receive({ ...open, sourceTabId: open.tabId });
  receive({ ...open, background: null });
  receive({ ...close, tabId: '' });
  receive(null);
  expect(listener.mock.calls).toEqual([[{ ...open, url: 'https://example.test/' }], [blank], [close]]);
  dispose();
  expect(unsubscribe).toHaveBeenCalledOnce();
});

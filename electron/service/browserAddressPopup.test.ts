import { EventEmitter } from 'node:events';
import type { BrowserWindow, HandlerDetails, WebContents } from 'electron';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { installBrowserAddressPopup } from './browserAddressPopup';
import { ADDRESS_POPUP_PREPARE, ADDRESS_POPUP_PLACE, ADDRESS_POPUP_CLOSE, ADDRESS_POPUP_CLOSED } from '../../src/shared/browser-address-popup';

const doc = 'file:///fixture/omniflow/index.html';
const validTab = 'synthetic-article';
function windowFixture() {
  let visible = false, destroyed = false, zoom = 1;
  const contents = Object.assign(new EventEmitter(), {
    ipc: new EventEmitter(), mainFrame: { url: doc + '#/libraries/2', detached: false, send: vi.fn() },
    getZoomFactor: () => zoom, setZoomFactor: (next: number) => { zoom = next; },
    isDestroyed: () => destroyed, setWindowOpenHandler: vi.fn(),
  });
  const window = Object.assign(new EventEmitter(), {
    webContents: contents, isDestroyed: () => destroyed, isVisible: () => visible,
    isMinimized: () => false, isFocused: vi.fn(() => true), showInactive: vi.fn(() => { visible = true; }),
    destroy: vi.fn(() => { if (destroyed) return; destroyed = true; visible = false; window.emit('closed'); }),
    setBounds: vi.fn(), getContentBounds: vi.fn(() => ({ x: 100, y: 400, width: 600, height: 500 })),
  });
  return window;
}

function fixture() {
  const owner = windowFixture(), host = windowFixture(), page = windowFixture().webContents;
  const child = windowFixture();
  host.showInactive(); owner.showInactive();
  const target = { parent: host as unknown as BrowserWindow, page: page as unknown as WebContents };
  const resolve = vi.fn((id: string) => id === validTab ? target : null);
  const service = installBrowserAddressPopup(owner as unknown as BrowserWindow, doc, resolve);
  const contents = owner.webContents;
  const from = { sender: contents, senderFrame: contents.mainFrame };
  function prepare(event: object = from, id = validTab) {
    const results: unknown[] = [];
    const message = Object.defineProperty({ ...event }, 'returnValue', { set(value) { results.push(value); } });
    contents.ipc.emit(ADDRESS_POPUP_PREPARE, message, id);
    expect(results).toHaveLength(1); // Electron sendSync replies at the first setter call.
    return results[0] as string | null;
  }
  const request = (name: string, extra = {}) => service.handlePopup({ frameName: name, url: 'about:blank', features: '', ...extra } as HandlerDetails);
  const open = () => {
    const ticket = prepare()!;
    const result = request(ticket)!;
    expect(result.action).toBe('allow');
    contents.emit('did-create-window', child, { frameName: ticket });
    return { ticket, result };
  };
  return { owner, host, child, page, service, from, contents, resolve, prepare, request, open };
}

afterEach(() => vi.useRealTimers());
describe('address suggestion surface', () => {
  it('binds a single-use blank opener to the real page host, clips CSS bounds and shows without keyboard focus', () => {
    const { host, child, open, request, contents, from } = fixture();
    host.webContents.setZoomFactor(1.25);
    const { ticket, result } = open();
    expect(result.overrideBrowserWindowOptions).toMatchObject({
      parent: host, frame: false, focusable: false, transparent: true, show: false, backgroundColor: '#00000000',
      hasShadow: false, webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false },
    });
    expect(request(ticket)).toEqual({ action: 'deny' });
    expect(child.isVisible()).toBe(false);
    const rect = { x: 10, y: 20, width: 500, height: 100 };
    contents.ipc.emit(ADDRESS_POPUP_PLACE, from, ticket, rect);
    expect(child.setBounds).toHaveBeenLastCalledWith({ x: 112, y: 425, width: 588, height: 125 }, false);
    expect(child.webContents.getZoomFactor()).toBe(1.25);
    expect(child.showInactive).toHaveBeenCalledTimes(1);
    host.getContentBounds.mockReturnValue({ x: 20, y: 100, width: 500, height: 400 });
    host.emit('move');
    expect(child.setBounds).toHaveBeenLastCalledWith({ x: 32, y: 125, width: 488, height: 125 }, false);
    const navigation = { preventDefault: vi.fn() };
    child.webContents.emit('will-navigate', navigation);
    expect(navigation.preventDefault).toHaveBeenCalledOnce();
    expect(child.webContents.setWindowOpenHandler.mock.calls[0][0]()).toEqual({ action: 'deny' });
    contents.ipc.emit(ADDRESS_POPUP_CLOSE, from, ticket);
    expect(child.destroy).toHaveBeenCalledOnce();
    expect(contents.mainFrame.send).toHaveBeenCalledWith(ADDRESS_POPUP_CLOSED, ticket);
    expect(host.listenerCount('move')).toBe(0);
  });

  it('rejects foreign contents, subframes, non-library documents and unattached or background tabs', () => {
    const { host, contents, from, prepare, request } = fixture();
    expect(prepare({ ...from, sender: host.webContents })).toBeNull();
    expect(prepare({ ...from, senderFrame: {} })).toBeNull();
    expect(prepare(from, 'other')).toBeNull();
    contents.mainFrame.url = 'https://third-party.test/#/libraries/2';
    expect(prepare()).toBeNull();
    contents.mainFrame.url = doc + '#/libraries/2';
    host.isFocused.mockReturnValue(false);
    expect(prepare()).toBeNull();
    expect(request('omniflow-address-forged')).toEqual({ action: 'deny' });
    expect(request('ordinary-popup')).toBeNull();
  });

  it('applies a short expiry at admission and invalidates exchanged or replaced tickets', () => {
    vi.useFakeTimers();
    const { contents, from, prepare, request, service } = fixture();
    const first = prepare()!;
    expect(request(first, { url: 'https://external.test' })).toEqual({ action: 'deny' });
    expect(request(first, { features: 'width=100' })).toEqual({ action: 'deny' });
    expect(request(first, { postBody: {} })).toEqual({ action: 'deny' });
    const second = prepare()!;
    expect(request(first)).toEqual({ action: 'deny' });
    contents.ipc.emit(ADDRESS_POPUP_CLOSE, from, first);
    vi.setSystemTime(Date.now() + 4000);
    expect(request(second)).toEqual({ action: 'deny' });
    service.dismiss();
  });

  it.each(['blur', 'hide', 'minimize', 'page-focus', 'page-gone', 'account', 'library', 'moved-tab'])('destroys just the current surface on %s', reason => {
    const { host, child, page, contents, resolve, from, service, open } = fixture();
    const { ticket } = open();
    if (reason === 'page-focus') page.emit('focus');
    else if (reason === 'page-gone') page.emit('destroyed');
    else if (reason === 'account') service.dismiss();
    else if (reason === 'library') contents.emit('did-start-navigation', { isMainFrame: true, isSameDocument: true, url: doc + '#/libraries/3' });
    else if (reason === 'moved-tab') {
      resolve.mockReturnValue(null);
      contents.ipc.emit(ADDRESS_POPUP_PLACE, from, ticket, { x: 0, y: 0, width: 80, height: 30 });
    } else host.emit(reason);
    expect(child.isDestroyed()).toBe(true);
    expect(contents.mainFrame.send).toHaveBeenCalledWith(ADDRESS_POPUP_CLOSED, ticket);
    expect(page.listenerCount('focus')).toBe(0);
  });
});

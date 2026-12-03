import { randomUUID } from 'node:crypto';
import type { BrowserWindow, HandlerDetails, IpcMainEvent, Rectangle, WebContents, WebFrameMain, WindowOpenHandlerResponse } from 'electron';
import {
  ADDRESS_POPUP_CLOSE, ADDRESS_POPUP_CLOSED, ADDRESS_POPUP_PLACE, ADDRESS_POPUP_PREPARE, type BrowserAddressPopupRect,
} from '../../src/shared/browser-address-popup';
import { workspaceLibraryId } from './workspaceLibraryRoute';

interface Target { parent: BrowserWindow; page: WebContents }

interface Popup extends Target {
  name: string;
  tabId: string;
  frame: WebFrameMain;
  libraryId: number;
  expiresAt: number;
  admitted: boolean;
  child?: BrowserWindow;
  rect?: BrowserAddressPopupRect;
  release: () => void;
}

function scope(raw: string, document: string) {
  try {
    const url = new URL(raw);
    url.hash = '';
    return url.href === document ? workspaceLibraryId(raw) : null;
  } catch { return null; }
}

function bounds(parent: BrowserWindow, rect: BrowserAddressPopupRect): Rectangle | null {
  if (!rect || ![rect.x, rect.y, rect.width, rect.height].every(Number.isFinite)
    || rect.width <= 0 || rect.height <= 0 || rect.height > 340) return null;
  const zoom = parent.webContents.getZoomFactor();
  const content = parent.getContentBounds();
  const left = Math.max(0, Math.floor(rect.x * zoom));
  const top = Math.max(0, Math.floor(rect.y * zoom));
  const width = Math.min(content.width, Math.ceil((rect.x + rect.width) * zoom)) - left;
  const height = Math.min(content.height, Math.ceil((rect.y + rect.height) * zoom)) - top;
  return width > 0 && height > 0 ? { x: content.x + left, y: content.y + top, width, height } : null;
}

/** Only the registered workspace opener can issue, place or close a popup. The
 * blank child receives no business data over IPC. React projects the list via its opener. */
export function installBrowserAddressPopup(owner: BrowserWindow, documentUrl: string, resolve: (tabId: string) => Target | null) {
  const contents = owner.webContents;
  const trustedDocument = new URL(documentUrl).href;
  let active: Popup | undefined;

  const trusted = (event: IpcMainEvent) => !contents.isDestroyed() && event.sender === contents && event.senderFrame != null
    && event.senderFrame === contents.mainFrame && !event.senderFrame.detached && scope(event.senderFrame.url, trustedDocument) !== null;

  function dismiss(tabId?: string) {
    const popup = active;
    if (!popup || (tabId !== undefined && popup.tabId !== tabId)) return;
    active = undefined;
    popup.release();
    if (popup.child && !popup.child.isDestroyed()) popup.child.destroy();
    if (!contents.isDestroyed() && !popup.frame.detached && contents.mainFrame === popup.frame) {
      try { popup.frame.send(ADDRESS_POPUP_CLOSED, popup.name); } catch { /* Workspace exited. */ }
    }
  }

  function current(popup: Popup) {
    if (active !== popup || contents.isDestroyed() || popup.frame.detached || contents.mainFrame !== popup.frame
      || scope(popup.frame.url, trustedDocument) !== popup.libraryId || popup.parent.isDestroyed() || popup.page.isDestroyed()) return false;
    const target = resolve(popup.tabId);
    return target?.page === popup.page && target.parent === popup.parent
      && popup.parent.isVisible() && !popup.parent.isMinimized() && popup.parent.isFocused();
  }

  function placeChild(popup: Popup) {
    if (!current(popup)) { dismiss(); return; }
    if (!popup.child || !popup.rect) return;
    const placement = bounds(popup.parent, popup.rect);
    if (!placement) { dismiss(); return; }
    const child = popup.child;
    const zoom = popup.parent.webContents.getZoomFactor();
    if (child.webContents.getZoomFactor() !== zoom) child.webContents.setZoomFactor(zoom);
    child.setBounds(placement, false);
    if (!child.isVisible()) child.showInactive();
  }

  function prepare(event: IpcMainEvent, tabId: unknown) {
    const target = trusted(event) && typeof tabId === 'string' ? resolve(tabId) : null;
    if (typeof tabId !== 'string' || !target || target.parent.isDestroyed() || !target.parent.isVisible() || target.parent.isMinimized() || !target.parent.isFocused()) {
      event.returnValue = null;
      return;
    }
    dismiss();
    const frame = contents.mainFrame;
    const popup: Popup = {
      ...target, tabId, frame, name: 'omniflow-address-' + randomUUID(), libraryId: workspaceLibraryId(frame.url)!,
      expiresAt: Date.now() + 3000, admitted: false, release: () => undefined,
    };
    active = popup;
    const close = () => { if (active === popup) dismiss(); };
    const place = () => { if (active === popup) placeChild(popup); };
    const timer = setTimeout(() => { if (!popup.child) close(); }, 3000);
    for (const event of ['hide', 'minimize', 'closed', 'blur'] as const) popup.parent.on(event as 'blur', close);
    for (const event of ['move', 'resize'] as const) popup.parent.on(event as 'move', place);
    popup.parent.webContents.on('zoom-changed', place);
    popup.page.on('focus', close);
    popup.page.once('destroyed', close);
    popup.release = () => {
      clearTimeout(timer);
      for (const event of ['hide', 'minimize', 'closed', 'blur'] as const) popup.parent.off(event as 'blur', close);
      for (const event of ['move', 'resize'] as const) popup.parent.off(event as 'move', place);
      if (!popup.parent.isDestroyed()) popup.parent.webContents.off('zoom-changed', place);
      popup.page.off('focus', close);
      popup.page.off('destroyed', close);
    };
    event.returnValue = popup.name;
  }

  function handlePopup(request: HandlerDetails): WindowOpenHandlerResponse | null {
    if (!request.frameName.startsWith('omniflow-address-')) return null;
    const popup = active;
    if (!popup || popup.name !== request.frameName || popup.admitted || popup.expiresAt <= Date.now() || !current(popup)
      || request.url !== 'about:blank' || request.features || request.postBody) return { action: 'deny' };
    popup.admitted = true;
    return { action: 'allow', overrideBrowserWindowOptions: {
      parent: popup.parent, frame: false, transparent: true, backgroundColor: '#00000000', hasShadow: false,
      roundedCorners: false, focusable: false, acceptFirstMouse: true, skipTaskbar: true, autoHideMenuBar: true,
      show: false, resizable: false, fullscreenable: false, minimizable: false, maximizable: false, movable: false,
      width: 1, height: 1, title: 'OmniFlow',
      webPreferences: { contextIsolation: true, sandbox: true, nodeIntegration: false, navigateOnDragDrop: false },
    } };
  }

  function opened(child: BrowserWindow, details: { frameName: string }) {
    if (!details.frameName.startsWith('omniflow-address-')) return;
    const popup = active;
    if (!popup || !popup.admitted || popup.child || popup.name !== details.frameName || !current(popup)) { child.destroy(); return; }
    popup.child = child;
    const close = () => { if (active === popup) dismiss(); };
    child.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    child.webContents.on('will-navigate', event => event.preventDefault());
    child.webContents.on('will-redirect', event => event.preventDefault());
    child.webContents.once('render-process-gone', close);
    child.once('closed', close);
    placeChild(popup);
  }

  function place(event: IpcMainEvent, name: unknown, rect: BrowserAddressPopupRect) {
    if (!trusted(event) || !active || active.name !== name) return;
    active.rect = rect;
    placeChild(active);
  }
  function close(event: IpcMainEvent, name: unknown) {
    if (trusted(event) && active?.name === name) dismiss();
  }
  function navigation(event: Electron.WebContentsDidStartNavigationEventParams) {
    if (active && event.isMainFrame && (!event.isSameDocument || scope(event.url, trustedDocument) !== active.libraryId)) dismiss();
  }

  contents.ipc.on(ADDRESS_POPUP_PREPARE, prepare);
  contents.ipc.on(ADDRESS_POPUP_PLACE, place);
  contents.ipc.on(ADDRESS_POPUP_CLOSE, close);
  contents.on('did-create-window', opened);
  contents.on('did-start-navigation', navigation);
  contents.on('render-process-gone', () => dismiss());
  owner.once('closed', () => dismiss());
  return { dismiss, handlePopup };
}

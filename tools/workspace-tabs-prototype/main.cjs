const { app, BrowserWindow, ipcMain, Menu, nativeTheme, screen } = require('electron');
const { mkdtempSync, rmSync } = require('node:fs');
const { tmpdir, release } = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { createModel, MAIN_ID } = require('./model.cjs');
const { createWorkspaceTabMotion } = require('../../electron/service/workspaceTabMotion.ts');

const profile = mkdtempSync(path.join(tmpdir(), 'omniflow-tab-prototype-'));
app.setName('OmniFlow 页签原型');
app.setPath('userData', profile);
app.setPath('sessionData', profile);
const page = path.join(__dirname, 'index.html');
const allowedURL = pathToFileURL(page).href;

const model = createModel();
const windows = new Map();
let order = 0;
let sequence = 0;
let drag = null;
let quitting = false;

function pointValid(point) {
  return Number.isFinite(point?.x) && Number.isFinite(point.y);
}

function rectValid(rect) {
  return pointValid(rect) && Number.isFinite(rect.width) && rect.width >= 0 &&
    Number.isFinite(rect.height) && rect.height >= 0;
}

function contains(rect, point) {
  return point.x >= rect.x && point.y >= rect.y &&
    point.x < rect.x + rect.width && point.y < rect.y + rect.height;
}

function send(entry, channel, value) {
  if (entry?.ready && !entry.win.isDestroyed()) entry.win.webContents.send(channel, value);
}

function sendState(entry) {
  if (entry?.ready && !entry.win.isDestroyed()) send(entry, 'tabs:state', model.snapshot(entry.id));
}

function stripPosition(entry, point) {
  if (!entry.geometry) return null;
  const bounds = entry.win.getContentBounds();
  const zoom = entry.win.webContents.getZoomFactor();
  const { strip, tabs } = entry.geometry;
  const x = (point.x - bounds.x) / zoom;
  if (x < strip.x || x >= strip.x + strip.width) return null;
  const y = (point.y - bounds.y) / zoom;
  const centerY = strip.y + strip.height / 2;
  const before = tabs.find(tab => tab.id !== drag.tabId && x < tab.x + tab.width / 2);
  return { x, atCenter: Math.abs(y - centerY) <= strip.height * 0.2, beforeId: before?.id ?? null };
}

function dockingTarget(point) {
  const candidates = [...windows.values()].filter(entry =>
    entry !== drag.carrier && !entry.parked && entry.win.isVisible() &&
    !entry.win.isMinimized() && contains(entry.win.getBounds(), point));
  candidates.sort((left, right) => right.order - left.order);
  const target = candidates[0];
  const position = target && stripPosition(target, point);
  if (!position?.atCenter) return null;
  return { target, position };
}

function moveTab(target, beforeId) {
  const source = drag.owner;
  if (source === target && drag.beforeId === beforeId) return true;
  if (!drag.previousActive.has(target)) {
    drag.previousActive.set(target, model.snapshot(target.id).activeId);
  }
  if (!model.move(source.id, drag.tabId, target.id, beforeId)) return false;
  drag.owner = target;
  drag.beforeId = beforeId;
  if (source !== target) {
    const previous = drag.previousActive.get(source);
    if (previous && previous !== drag.tabId) model.act(source.id, { type: 'activate', tabId: previous });
    sendState(source);
  }
  sendState(target);
  return true;
}

function clearHover(entry) {
  send(entry, 'tabs:hint', null);
}

function unpark(entry) {
  if (!entry?.parked || entry.win.isDestroyed()) return;
  entry.parked = false;
  entry.win.setOpacity(1);
}

function cancelDrag(restoreFocus = false) {
  if (!drag) return;
  const session = drag;
  const { input, owner, carrier, tabId } = session;
  drag = null;
  carrier?.motion.cancel();
  clearHover(owner);
  if (windows.has(input.id)) {
    const originalTabs = model.snapshot(input.id).tabs;
    const next = originalTabs.some(tab => tab.id === session.originalNextId)
      ? session.originalNextId : null;
    model.move(owner.id, tabId, input.id, next);
  }
  for (const [entry, activeId] of session.previousActive) {
    if (activeId && windows.has(entry.id)) model.act(entry.id, { type: 'activate', tabId: activeId });
    sendState(entry);
  }
  if (session.usedInputAsCarrier && !input.win.isDestroyed()) {
    unpark(input);
    input.motion.move(session.initialBounds.x, session.initialBounds.y);
    input.motion.finish();
  }
  if (carrier && carrier !== input && !carrier.win.isDestroyed() && windows.has(carrier.id) &&
      model.snapshot(carrier.id).tabs.length === 0) carrier.win.destroy();
  if (restoreFocus && !quitting && !input.win.isDestroyed()) {
    input.win.show();
    input.win.focus();
  }
}

function makeWindow(id, bounds) {
  const win = new BrowserWindow({
    ...bounds, minWidth: 470, minHeight: 320, show: false,
    title: 'OmniFlow 页签原型', backgroundColor: '#f8f7f6',
    ...(process.platform === 'darwin'
      ? {
        titleBarStyle: 'hiddenInset', enableLargerThanScreen: id !== MAIN_ID,
        trafficLightPosition: { x: 14, y: parseInt(release(), 10) >= 25 ? 12 : 11 },
      }
      : { titleBarStyle: 'hidden', titleBarOverlay: true }),
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true, sandbox: true, nodeIntegration: false },
  });
  if (process.platform === 'darwin') {
    const publishFullscreen = () => win.webContents.send('tabs:fullscreen', win.isFullScreen());
    win.on('enter-full-screen', publishFullscreen);
    win.on('leave-full-screen', publishFullscreen);
    win.webContents.on('did-finish-load', publishFullscreen);
  } else {
    const updateCaption = () => win.setTitleBarOverlay({
      height: 38, color: '#00000000', symbolColor: nativeTheme.shouldUseDarkColors ? '#efedef' : '#252426',
    });
    updateCaption();
    nativeTheme.on('updated', updateCaption);
    win.once('closed', () => nativeTheme.off('updated', updateCaption));
  }
  const motion = id === MAIN_ID ? null : createWorkspaceTabMotion(win, screen);
  const entry = { id, win, motion, parked: false, ready: false, order: ++order, geometry: null };
  windows.set(id, entry);
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', event => event.preventDefault());
  win.on('focus', () => { entry.order = ++order; });
  win.on('close', event => {
    if (drag && (drag.input === entry || drag.owner === entry)) cancelDrag();
    if (id === MAIN_ID && process.platform === 'darwin' && !quitting) {
      event.preventDefault();
      win.hide();
    }
  });
  win.on('closed', () => {
    motion?.dispose();
    if (drag && (drag.input === entry || drag.owner === entry)) cancelDrag();
    windows.delete(id);
    drag?.previousActive.delete(entry);
    if (drag?.carrier === entry) drag.carrier = null;
    if (id === MAIN_ID) app.quit();
    else model.removeWindow(id);
  });
  win.webContents.on('render-process-gone', () => {
    if (drag && (drag.input === entry || drag.owner === entry)) cancelDrag();
  });
  win.webContents.on('before-input-event', (_event, input) => {
    if (input.type === 'keyDown' && input.key === 'Escape') cancelDrag(true);
  });
  void win.loadFile(page).catch(error => {
    if (!win.isDestroyed()) {
      console.error('页签原型加载失败', error.message);
      win.destroy();
    }
  });
  return entry;
}

// Electron's native integer conversion rejects negative zero at a display seam.
function nativePoint(x, y) {
  return { x: Math.round(x) || 0, y: Math.round(y) || 0 };
}

function floatPosition(point) {
  return nativePoint(point.x - drag.floatOffset.x, point.y - drag.floatOffset.y);
}

function detach(point) {
  const dock = drag.owner;
  const bounds = dock.win.getBounds();
  const area = screen.getDisplayNearestPoint(nativePoint(point.x, point.y)).workArea;
  const width = Math.min(drag.initialBounds.width, 740, area.width);
  const height = Math.min(drag.initialBounds.height, 520, area.height);
  const canReuseInput = dock === drag.input && dock.id !== MAIN_ID && model.snapshot(dock.id).tabs.length === 1;
  clearHover(dock);
  drag.blockDock = stripPosition(dock, point)?.atCenter ? dock : null;
  if (canReuseInput) {
    drag.usedInputAsCarrier = true;
    drag.carrier = dock;
    drag.floatOffset = { x: drag.anchor.x - bounds.x, y: drag.anchor.y - bounds.y };
  } else {
    const tab = dock.geometry?.tabs.find(item => item.id === drag.tabId);
    const zoom = dock.win.webContents.getZoomFactor();
    // The detached window has no sidebar. Align its first tab with the grab point.
    const widthUnderPointer = (tab?.width ?? drag.tabWidth) * drag.grabFraction * zoom;
    drag.floatOffset = { x: Math.min(width / 2, drag.stripInset + widthUnderPointer), y: drag.anchor.y - bounds.y };
    if (drag.input.parked) {
      drag.carrier = drag.input;
    } else if (!drag.carrier) {
      const id = 'window-' + ++sequence;
      model.createWindow(id);
      drag.carrier = makeWindow(id, { width, height, ...floatPosition(point) });
    }
    // A new native window follows the pointer; the pressed mouse still belongs to input.
    if (drag.carrier !== drag.input) drag.carrier.win.setIgnoreMouseEvents(true);
    moveTab(drag.carrier, null);
  }
  drag.floating = true;
  const location = floatPosition(point);
  drag.carrier.motion.move(location.x, location.y);
  unpark(drag.carrier);
  if (drag.carrier.ready) drag.carrier.win.showInactive();
}

function dockAt(hit, point) {
  const { target, position } = hit;
  const carrier = drag.carrier;
  if (!moveTab(target, position.beforeId)) return;
  carrier?.motion.cancel();
  drag.floating = false;
  drag.anchor = point;
  const tabHeight = target.geometry.tabs[0]?.height ?? drag.tabHeight;
  drag.threshold = Math.max(1, tabHeight * target.win.webContents.getZoomFactor());
  if (drag.input !== target && drag.input.id !== MAIN_ID && model.snapshot(drag.input.id).tabs.length === 0) {
    // Keep this native input window until mouse-up so its original renderer
    // can keep reporting the same captured pointer after the visible handoff.
    drag.usedInputAsCarrier = true;
    drag.input.parked = true;
    drag.input.win.setOpacity(0);
  }
  if (carrier && carrier !== drag.input) carrier.win.hide();
  target.win.moveTop();
  send(target, 'tabs:hint', { tabId: drag.tabId, pointerX: position.x, grabFraction: drag.grabFraction });
}

function moveDrag(point) {
  if (!pointValid(point)) return;
  drag.lastPoint = point;
  if (!drag.floating && Math.abs(point.y - drag.anchor.y) >= drag.threshold) detach(point);
  if (drag.floating) {
    const location = floatPosition(point);
    drag.carrier.motion.move(location.x, location.y);
    const hit = dockingTarget(point);
    // A press near the edge can cross the tear-off threshold while still
    // inside the origin's docking band. Require leaving that band once.
    if (drag.blockDock && drag.blockDock !== hit?.target) drag.blockDock = null;
    if (hit && hit.target !== drag.blockDock) dockAt(hit, point);
    return;
  }
  const position = stripPosition(drag.owner, point);
  if (position) {
    moveTab(drag.owner, position.beforeId);
    send(drag.owner, 'tabs:hint', { tabId: drag.tabId, pointerX: position.x, grabFraction: drag.grabFraction });
  } else {
    const hit = dockingTarget(point);
    if (hit && hit.target !== drag.owner) dockAt(hit, point);
  }
}

function endDrag(point) {
  if (!pointValid(point)) return cancelDrag();
  if (point.x !== drag.lastPoint?.x || point.y !== drag.lastPoint?.y) moveDrag(point);
  if (!drag.owner.ready) {
    drag.released = true;
    return;
  }
  const { input, owner, carrier, floating } = drag;
  drag = null;
  if (carrier === owner) carrier.motion.finish(floating ? point : undefined);
  clearHover(owner);
  if (carrier && carrier !== input && !carrier.win.isDestroyed()) {
    if (carrier === owner) carrier.win.setIgnoreMouseEvents(false);
    else carrier.win.destroy();
  }
  if (input !== owner && input.id !== MAIN_ID && model.snapshot(input.id).tabs.length === 0) {
    input.win.destroy();
  }
  owner.win.show();
  owner.win.focus();
}

function on(channel, listener) {
  ipcMain.on(channel, (event, data) => {
    if (event.sender.isDestroyed() || !event.senderFrame || event.senderFrame !== event.sender.mainFrame ||
        event.senderFrame.url !== allowedURL) return;
    const entry = [...windows.values()].find(item => !item.win.isDestroyed() && item.win.webContents === event.sender);
    if (entry) listener(entry, data);
  });
}

on('tabs:ready', entry => {
  entry.ready = true;
  sendState(entry);
  if (drag?.floating && drag.owner === entry) {
    entry.win.showInactive();
    if (drag.released) endDrag(drag.lastPoint);
  } else if (!entry.parked && entry !== drag?.carrier) {
    entry.win.show();
  }
});
on('tabs:refresh', sendState);
on('tabs:geometry', (entry, data) => {
  if (rectValid(data?.strip) && Array.isArray(data.tabs) &&
      data.tabs.every(tab => rectValid(tab) && typeof tab.id === 'string')) entry.geometry = data;
});
on('tabs:act', (entry, action) => {
  if (!action || typeof action.type !== 'string' || entry.parked) return;
  if (drag && !['edit', 'page', 'focus'].includes(action.type)) cancelDrag();
  const activeWindowId = model.act(entry.id, action);
  if (activeWindowId && activeWindowId !== entry.id) {
    const owner = windows.get(activeWindowId);
    owner?.win.show();
    owner?.win.focus();
  }
  for (const other of windows.values()) {
    if (other.id !== MAIN_ID && !other.parked && other !== drag?.input && other !== drag?.carrier && other !== drag?.owner && model.snapshot(other.id).tabs.length === 0) other.win.close();
    else sendState(other);
  }
});
on('tabs:drag-start', (entry, data) => {
  if (drag || !pointValid(data) || !Number.isFinite(data.originY) || !Number.isFinite(data.originX)) return;
  const tab = entry.geometry?.tabs.find(tab => tab.id === data.tabId);
  const snapshot = model.snapshot(entry.id);
  const index = snapshot.tabs.findIndex(item => item.id === data.tabId);
  if (!tab || index < 0 || tab.width <= 0) return;
  const content = entry.win.getContentBounds();
  const zoom = entry.win.webContents.getZoomFactor();
  const nextId = snapshot.tabs[index + 1]?.id ?? null;
  const grabFraction = (data.originX - content.x - tab.x * zoom) / (tab.width * zoom);
  drag = {
    input: entry, owner: entry, tabId: tab.id, initialBounds: entry.win.getBounds(),
    originalNextId: nextId, beforeId: nextId, previousActive: new Map([[entry, snapshot.activeId]]),
    anchor: { x: data.originX, y: data.originY }, threshold: Math.max(1, tab.height * zoom),
    tabHeight: tab.height, tabWidth: tab.width, grabFraction: Math.max(0, Math.min(1, grabFraction)),
    stripInset: Math.max(0, entry.geometry.tabs[0].x - entry.geometry.strip.x) * zoom,
    carrier: null, floating: false, released: false,
  };
  if (snapshot.activeId !== tab.id) {
    model.act(entry.id, { type: 'activate', tabId: tab.id });
    sendState(entry);
  }
  moveDrag(data);
});
on('tabs:drag-move', (entry, point) => {
  if (drag?.input === entry && !drag.released) moveDrag(point);
});
on('tabs:drag-end', (entry, point) => {
  if (drag?.input === entry && !drag.released) endDrag(point);
});
on('tabs:drag-cancel', (entry, reason) => {
  if (drag?.input === entry && !drag.released) cancelDrag(reason === 'escape');
});

app.on('before-quit', () => { quitting = true; cancelDrag(); });
app.on('window-all-closed', () => app.quit());
app.on('activate', () => windows.get(MAIN_ID)?.win.show());
app.on('quit', () => {
  // Chromium may finish a cache write while its temporary profile is being removed.
  try {
    rmSync(profile, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 });
  } catch (error) {
    console.warn('页签原型临时配置清理失败', error.message);
  }
});
app.whenReady().then(() => {
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { label: app.name, submenu: [{ role: 'about' }, { type: 'separator' }, { role: 'quit', label: '退出页签原型' }] },
    { role: 'editMenu' }, { role: 'windowMenu' },
  ]));
  makeWindow(MAIN_ID, { width: 920, height: 610 });
});

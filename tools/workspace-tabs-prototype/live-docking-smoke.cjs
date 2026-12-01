const assert = require('node:assert/strict');
const { setTimeout: delay } = require('node:timers/promises');
const { app, BrowserWindow, screen } = require('electron');

// Launch the same isolated sample workspace as the interactive prototype.
require('./main.cjs');

async function until(description, check) {
  const deadline = Date.now() + 5000;
  while (Date.now() < deadline) {
    const result = await check();
    if (result) return result;
    await delay(25);
  }
  throw new Error('Timed out waiting for ' + description);
}

function visibleWindows() {
  return BrowserWindow.getAllWindows().filter(win => win.isVisible() && win.getOpacity() > 0.01);
}

function readStrip(win) {
  return win.webContents.executeJavaScript(`(() => {
    const tabs = Array.from(document.querySelectorAll('[role=tab]'));
    const strip = document.querySelector('[role=tablist]')?.getBoundingClientRect();
    if (!strip) return null;
    return {
      tabs: tabs.map(tab => {
        const rect = tab.getBoundingClientRect();
        return { id: tab.dataset.tabId, label: tab.getAttribute('aria-label'),
          x: rect.x + rect.width / 3, y: rect.y + rect.height / 2, h: rect.height };
      }),
      active: tabs.find(tab => tab.getAttribute('aria-selected') === 'true')?.dataset.tabId,
      right: strip.right - 10, mid: strip.y + strip.height / 2, nearEdge: strip.bottom - 2,
      editor: document.querySelector('textarea')?.value
    };
  })()`);
}

function screenPoint(win, x, y) {
  const bounds = win.getContentBounds();
  return { x: bounds.x + x, y: bounds.y + y };
}

// CDP dispatches to the renderer that received pointerdown. The native window
// may have moved beneath the pointer or parked itself on a live merge.
async function mouse(owner, type, position) {
  const wc = owner.webContents;
  if (!wc.debugger.isAttached()) wc.debugger.attach();
  const bounds = owner.getContentBounds();
  const pressed = type !== 'mouseReleased';
  const command = wc.debugger.sendCommand('Input.dispatchMouseEvent', {
    type, x: position.x - bounds.x, y: position.y - bounds.y,
    button: 'left', buttons: pressed ? 1 : 0, clickCount: type === 'mouseMoved' ? 0 : 1,
  });
  if (type === 'mouseReleased') {
    // Successful release may synchronously destroy the empty capture window.
    await Promise.race([command.catch(error => { if (!owner.isDestroyed()) throw error; }), delay(300)]);
  } else {
    await command;
  }
}

async function pressTab(win, id) {
  const tab = (await readStrip(win)).tabs.find(item => item.id === id);
  assert.ok(tab);
  const start = screenPoint(win, tab.x, tab.y);
  if (!win.webContents.debugger.isAttached()) win.webContents.debugger.attach();
  await win.webContents.debugger.sendCommand('Input.dispatchMouseEvent', {
    type: 'mouseMoved', x: tab.x, y: tab.y, button: 'none', buttons: 0,
  });
  await mouse(win, 'mousePressed', start);
  return start;
}

async function tearOff(win, start) {
  const point = { x: start.x + 10, y: start.y + 90 };
  await mouse(win, 'mouseMoved', point);
  return point;
}

async function assertDocked(main, noteId, slot, draft) {
  await until('dragged tab and its content active in requested slot while button is held', async () => {
    const strip = await readStrip(main);
    return strip.tabs.at(slot)?.id === noteId && strip.active === noteId && strip.editor === draft;
  });
  await until('only the destination visible after live docking', () => visibleWindows().length === 1);
  assert.equal(main.getOpacity(), 1);
  for (const other of BrowserWindow.getAllWindows().filter(win => win !== main && win.isVisible())) {
    assert.equal(other.getOpacity(), 0, 'a parked capture window must have no visible pixels');
  }
}

async function run() {
  await app.whenReady();
  const main = await until('main window', () => visibleWindows()[0]);
  // Keep the isolated fixture away from the physical cursor so that native
  // mouse-enter/leave events cannot interrupt a CDP-only pressed sequence.
  const cursor = screen.getCursorScreenPoint();
  const area = screen.getDisplayNearestPoint(cursor).workArea;
  const width = Math.min(570, area.width);
  const height = Math.min(370, area.height);
  const x = cursor.x > area.x + area.width / 2 ? area.x : area.x + area.width - width;
  const y = cursor.y > area.y + area.height / 2 ? area.y : area.y + area.height - height;
  main.setBounds({ x, y, width, height });
  const initial = await until('three initial tabs', async () => {
    const strip = await readStrip(main);
    return strip?.tabs.length === 3 && strip;
  });
  const [comic, note] = initial.tabs;
  await mouse(main, 'mouseReleased', await pressTab(main, note.id));
  await until('editor', async () => (await readStrip(main)).editor !== undefined);
  const draft = '拖动前的笔记';
  await main.webContents.executeJavaScript("document.querySelector('textarea').focus()");
  await main.webContents.debugger.sendCommand('Input.insertText', { text: draft });
  await mouse(main, 'mouseReleased', await pressTab(main, comic.id));
  await until('comic activated before dragging the inactive note', async () => (await readStrip(main)).active === comic.id);

  let start = await pressTab(main, note.id);
  // Diagonal sorting tolerates a full tab height minus one pixel.
  await mouse(main, 'mouseMoved', { x: start.x + 25, y: start.y + note.h - 1 });
  await delay(80);
  assert.equal(BrowserWindow.getAllWindows().length, 1);
  let floatingPoint = { x: start.x + 25, y: start.y + note.h };
  await mouse(main, 'mouseMoved', floatingPoint);
  const floating = await until('separate window before mouseup', () => visibleWindows().find(win => win !== main));
  const beforeFirst = screenPoint(main, comic.x - 12, initial.mid);
  const afterLast = screenPoint(main, initial.right, initial.mid);
  // Entering the outer part of the strip must not immediately eat the window.
  await mouse(main, 'mouseMoved', screenPoint(main, comic.x - 12, initial.nearEdge));
  await delay(80);
  assert.ok(!floating.isDestroyed() && floating.isVisible());
  assert.equal(floating.getOpacity(), 1, 'approaching the strip keeps the floating window opaque');
  for (let cycle = 1; cycle <= 3; cycle++) {
    await mouse(main, 'mouseMoved', beforeFirst);
    await assertDocked(main, note.id, 0, draft);
    await mouse(main, 'mouseMoved', afterLast);
    await assertDocked(main, note.id, -1, draft);
    await mouse(main, 'mouseMoved', { x: afterLast.x, y: afterLast.y + note.h - 1 });
    await delay(50);
    assert.equal(visibleWindows().length, 1);
    floatingPoint = { x: afterLast.x, y: afterLast.y + note.h };
    await mouse(main, 'mouseMoved', floatingPoint);
    const carrier = await until('re-detach from destination in same press', () => visibleWindows().find(win => win !== main));
    assert.equal(carrier.getOpacity(), 1);
  }
  await mouse(main, 'mouseReleased', floatingPoint);
  const aux = await until('one-tab auxiliary after release', async () => {
    const win = visibleWindows().find(other => other !== main);
    return win && (await readStrip(win))?.active === note.id && win;
  });
  const remaining = await until('source strip released', async () => {
    const strip = await readStrip(main);
    return strip.tabs.length === 2 && strip;
  });

  // Now the single-tab auxiliary owns the actual pointer sequence.
  const auxBounds = aux.getBounds();
  for (const cancel of [true, false]) {
    start = await pressTab(aux, note.id);
    await tearOff(aux, start);
    await mouse(aux, 'mouseMoved', beforeFirst);
    await assertDocked(main, note.id, 0, draft);
    if (cancel) {
      await aux.webContents.debugger.sendCommand('Input.dispatchKeyEvent', {
        type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27,
      });
      await aux.webContents.debugger.sendCommand('Input.dispatchKeyEvent', {
        type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27,
      });
      await mouse(aux, 'mouseReleased', beforeFirst);
      await until('original auxiliary visible again after Escape', () => visibleWindows().includes(aux));
      assert.deepEqual(aux.getBounds(), auxBounds);
      const restored = await readStrip(main);
      assert.deepEqual(restored.tabs.map(tab => tab.id), remaining.tabs.map(tab => tab.id));
      assert.equal(restored.active, remaining.active);
      assert.equal((await readStrip(aux)).editor, draft);
    } else {
      await tearOff(aux, beforeFirst);
      await until('capture window can tear away again', () => visibleWindows().some(win => win !== main));
      await mouse(aux, 'mouseMoved', afterLast);
      await assertDocked(main, note.id, -1, draft);
      await mouse(aux, 'mouseReleased', afterLast);
      await until('empty auxiliary destroyed', () => aux.isDestroyed());
    }
  }
  assert.equal((await readStrip(main)).tabs.length, 3);
  console.log('PASS live docking before mouseup, aligned reorder, re-detach, auxiliary capture, Escape and final placement');
}

const watchdog = setTimeout(() => { console.error('Desktop smoke exceeded its time limit'); app.exit(1); }, 30000);
run().then(() => {
  clearTimeout(watchdog);
  app.quit();
}, error => {
  clearTimeout(watchdog);
  console.error(error);
  app.exit(1);
});

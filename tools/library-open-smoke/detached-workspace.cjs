'use strict';
const assert = require('node:assert/strict');
const { BrowserWindow } = require('electron');

// Run the same measurement in each document, including the layer that paints over the scroller.
function measureSettings() {
  const toolbar = document.querySelector('.primary-content-toolbar');
  const rail = document.querySelector('.file-tabs-bar');
  const tab = rail?.querySelector('[data-workspace-tab-id="system:settings"]');
  const scroll = document.querySelector('.settings-content-scroll');
  if (!scroll?.clientHeight || !toolbar || !tab || !rail.nextElementSibling || !innerWidth || !innerHeight) return null;
  const fade = getComputedStyle(rail.nextElementSibling, '::after');
  const rect = tab.getBoundingClientRect();
  return {
    surface: getComputedStyle(toolbar.parentElement).backgroundColor,
    toolbar: getComputedStyle(toolbar).backgroundColor,
    headerBottom: rail.getBoundingClientRect().bottom,
    fadeHeight: fade.height, fade: fade.backgroundImage, pointerEvents: fade.pointerEvents,
    scrollTop: scroll.scrollTop, scrollPadding: getComputedStyle(scroll).scrollPaddingTop,
    navigationTop: document.querySelector('.settings-navigation').getBoundingClientRect().top,
    tabHit: tab.contains(document.elementFromPoint(rect.x + 16, rect.y + rect.height / 2)),
  };
}

module.exports = async function detachedWorkspace({ wc, js, waitFor, ready, click }) {
  const measure = '(' + measureSettings.toString() + ')()';
  await click('.footer-btn[title="设置"], .footer-btn[title="Settings"]', 1);
  await waitFor(() => js(measure), 'main settings scroll area');
  await js("document.querySelector('.settings-content-scroll').scrollTop = 160");
  const { x, y } = await ready('[data-workspace-tab-id="system:settings"]', 3);
  const before = await js(measure);
  assert.equal(before.scrollTop, 160);
  assert.equal(before.fadeHeight, before.headerBottom + 'px');
  assert.equal(before.scrollPadding, before.fadeHeight);
  assert.match(before.fade, /^linear-gradient/);
  assert.equal(before.pointerEvents, 'none');
  assert.ok(before.tabHit);

  const known = new Set(BrowserWindow.getAllWindows());
  wc.debugger.attach();
  try {
    const send = (type, dy) => wc.debugger.sendCommand('Input.dispatchMouseEvent', {
      type, x, y: y + dy, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1,
    });
    await send('mousePressed', 0);
    await send('mouseMoved', 85);
    const child = await waitFor(() => BrowserWindow.getAllWindows().find(win =>
      !known.has(win) && win.isVisible() && win.webContents.getURL() === 'about:blank'), 'detached window');
    await send('mouseReleased', 85);
    const after = await waitFor(async () => {
      const result = await child.webContents.executeJavaScript(measure);
      return result?.scrollTop === before.scrollTop && result;
    }, 'detached settings position');
    assert.deepEqual(after, before);
    return { surface: after.surface, fadeHeight: after.fadeHeight, scrollTop: after.scrollTop };
  } finally {
    wc.debugger.detach();
  }
};

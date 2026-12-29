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
  const recording = scroll.querySelector('[data-settings-section="personalization"] .setting-item:first-of-type input[role="switch"]:enabled');
  return {
    surface: fade.backgroundColor,
    toolbar: getComputedStyle(toolbar).backgroundColor,
    inset: parseFloat(getComputedStyle(toolbar).paddingTop),
    headerBottom: rail.getBoundingClientRect().bottom,
    fadeHeight: fade.height, fade: fade.maskImage, pointerEvents: fade.pointerEvents,
    scrollTop: scroll.scrollTop, scrollPadding: getComputedStyle(scroll).scrollPaddingTop,
    navigationTop: document.querySelector('.settings-navigation').getBoundingClientRect().top,
    recording: recording?.checked,
    tabHit: tab.contains(document.elementFromPoint(rect.x + 16, rect.y + rect.height / 2)),
  };
}

// Only an immersive main window adds a 6px inset. Check both scrollports
// against their own toolbar, and compare the actual paint over the scroller.
function checkLayout(view, detached) {
  assert.ok(detached ? view.inset === 0 : [0, 6].includes(view.inset));
  assert.equal(view.headerBottom, 75 + view.inset);
  assert.equal(view.fadeHeight, view.headerBottom + 'px');
  assert.equal(view.scrollPadding, view.fadeHeight);
  assert.match(view.fade, /^linear-gradient/);
  assert.equal(view.pointerEvents, 'none');
  assert.ok([20, 24].includes(view.navigationTop - view.headerBottom));
  assert.ok(view.tabHit);
}

module.exports = async function detachedWorkspace({ wc, js, waitFor, ready, click }) {
  const measure = '(' + measureSettings.toString() + ')()';
  const checkRecording = process.env.OMNIFLOW_LIBRARY_SMOKE_MARKS === '1';
  await click('.footer-btn[title="设置"], .footer-btn[title="Settings"]', 1);
  await waitFor(async () => {
    const view = await js(measure);
    return view && (!checkRecording || view.recording === true);
  }, 'main settings scroll area');
  await js("document.querySelector('.settings-content-scroll').scrollTop = 160");
  const { x, y } = await ready('[data-workspace-tab-id="system:settings"]', 3);
  const before = await js(measure);
  assert.equal(before.scrollTop, 160);
  checkLayout(before, false);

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
      return result?.scrollTop === before.scrollTop && (!checkRecording || result.recording === true) && result;
    }, 'detached settings position');
    checkLayout(after, true);
    assert.equal(after.toolbar, before.toolbar);
    assert.equal(after.surface, before.surface);
    return { surface: after.surface, fadeHeight: after.fadeHeight, scrollTop: after.scrollTop };
  } finally {
    wc.debugger.detach();
  }
};

'use strict';
const { BrowserWindow } = require('electron');

// Only the delayed hover needs an uninterrupted pointer. Other steps use the
// fixture's normal focus and input paths. Never move the desktop cursor.
module.exports = async function withFixtureHover(wc, check) {
  const win = BrowserWindow.fromWebContents(wc);
  const throttled = wc.getBackgroundThrottling();
  wc.debugger.attach();
  try {
    wc.setBackgroundThrottling(false);
    win.setIgnoreMouseEvents(true);
    await wc.debugger.sendCommand('Emulation.setFocusEmulationEnabled', { enabled: true });
    const move = (x, y) => wc.debugger.sendCommand('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
    await check(move);
  } finally {
    if (!win.isDestroyed()) win.setIgnoreMouseEvents(false);
    if (!wc.isDestroyed()) {
      wc.setBackgroundThrottling(throttled);
      wc.debugger.detach();
    }
  }
};

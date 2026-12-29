'use strict';
const assert = require('node:assert/strict');
const { writeFileSync } = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { setTimeout: delay } = require('node:timers/promises');

assert.ok(process.versions.electron && process.type === 'browser' && process.env.OMNIFLOW_GUI_FIXTURE_DEPTH === '1',
  'Start this fixture through its Node supervisor');
const { app, BrowserWindow, protocol, session } = require('electron');
const appRoot = process.env.OMNIFLOW_LIBRARY_SMOKE_APP;
const samplePath = process.env.OMNIFLOW_LIBRARY_SMOKE_SAMPLE;
const origin = process.env.OMNIFLOW_LIBRARY_SMOKE_ORIGIN;
assert.ok(path.isAbsolute(appRoot) && path.isAbsolute(samplePath));
assert.ok(path.basename(path.dirname(samplePath)).startsWith('omniflow-library-open-'));
assert.match(origin, /^http:\/\/127\.0\.0\.1:\d+$/);

async function waitFor(check, label) {
  const deadline = Date.now() + 10_000;
  while (Date.now() < deadline) {
    const result = await check();
    if (result) return result;
    await delay(15);
  }
  throw new Error('Timed out waiting for ' + label);
}

// Installed only in the isolated workspace document. Both the event and the
// first actionable tree frame use the same renderer clock, without IPC polling.
function installObserver() {
  const now = () => performance.timeOrigin + performance.now();
  function hitPoint(selector) {
    const element = document.querySelector(selector);
    if (!element) return null;
    const rect = element.getBoundingClientRect();
    const x = Math.round(rect.x + Math.min(32, rect.width / 2));
    const y = Math.round(rect.y + rect.height / 2);
    return rect.height > 0 && element.contains(document.elementFromPoint(x, y)) ? { x, y } : null;
  }
  async function ready(selector, stableFrames = 0) {
    const deadline = now() + 8000;
    let previous;
    let consecutive = 0;
    while (now() < deadline) {
      await new Promise(requestAnimationFrame);
      const point = hitPoint(selector);
      consecutive = point && point.x === previous?.x && point.y === previous?.y ? consecutive + 1 : 0;
      if (point && consecutive >= stableFrames) return point;
      previous = point;
    }
    throw new Error('No clickable row for ' + selector);
  }
  window.libraryOpenSmoke = {
    ready,
    observe(card, rootRow, restoredLeaf) {
      this.measurement = new Promise((resolve, reject) => {
        document.querySelector(card).addEventListener('dblclick', async event => {
          try {
            const doubleClick = now();
            if (!event.isTrusted) throw new Error('Expected Chromium pointer input');
            await ready(rootRow);
            resolve({ doubleClick, treeReady: now(), restored: Boolean(document.querySelector(restoredLeaf)) });
          } catch (error) { reject(error); }
        }, { once: true, capture: true });
      });
    },
  };
}

async function measure() {
  app.setPath('appData', path.dirname(samplePath));
  app.setAppPath(appRoot);
  delete process.env.VITE_DEV_SERVER_URL;
  await app.whenReady();
  await session.defaultSession.setProxy({
    mode: 'fixed_servers', proxyRules: new URL(origin).host, proxyBypassRules: '<-loopback>',
  });
  const probe = await session.defaultSession.fetch('http://fixture.invalid/api/v1/user/me');
  assert.equal((await probe.json()).data.username, 'library-benchmark');

  // The watchdog sends its entry after ready. Preview/plugin schemes are not
  // used here and Electron only allows their registration before ready.
  const register = protocol.registerSchemesAsPrivileged;
  protocol.registerSchemesAsPrivileged = schemes =>
    assert.ok(schemes.every(({ scheme }) => ['omniflow-extension', 'omniflow-preview', 'omniflow-local-file'].includes(scheme)));
  try {
    await import(pathToFileURL(path.join(appRoot, 'dist-electron/main.js')).href);
  } finally { protocol.registerSchemesAsPrivileged = register; }
  const main = await waitFor(() => BrowserWindow.getAllWindows().find(w => w.webContents.getURL().startsWith('file:')), 'production shell');
  const wc = main.webContents;
  const js = script => wc.executeJavaScript(script, true);
  await waitFor(() => js('document.readyState === "complete"'), 'workspace document');
  const reloaded = new Promise(resolve => wc.once('did-finish-load', resolve));
  await js(`localStorage.setItem('AUTH_TOKEN', JSON.stringify(crypto.randomUUID()));
    localStorage.setItem('AUTH_USERNAME', JSON.stringify('library-benchmark'));
    localStorage.setItem('USER_INFO', JSON.stringify({id:701, username:'library-benchmark'}));
    setTimeout(() => location.reload(), 0);`);
  await reloaded;
  await js("location.hash = '/libraries'");
  const card = '[title="Win"][tabindex]';
  await waitFor(() => js('Boolean(document.querySelector(' + JSON.stringify(card) + '))'), 'second library card');
  main.focus();
  await js('(' + installObserver.toString() + ')()');
  const ready = (selector, frames = 0) =>
    js('window.libraryOpenSmoke.ready(' + JSON.stringify(selector) + ',' + frames + ')');
  async function click(selector, count, stableFrames = 0) {
    const point = await ready(selector, stableFrames);
    wc.sendInputEvent({ type: 'mouseMove', ...point });
    for (let clickCount = 1; clickCount <= count; clickCount++) {
      wc.sendInputEvent({ type: 'mouseDown', button: 'left', ...point, clickCount });
      wc.sendInputEvent({ type: 'mouseUp', button: 'left', ...point, clickCount });
    }
  }
  const row = (parent, id) => '[data-node-key="' + parent + ':' + id + '"]';
  async function open({ folder, child, leaf, expectRestored }) {
    await ready(card);
    const args = [card, row(802, 900), row(1000, 3000)];
    await js('window.libraryOpenSmoke.observe(...' + JSON.stringify(args) + ')');
    await click(card, 2);
    const sample = await js('window.libraryOpenSmoke.measurement');
    assert.equal(sample.restored, expectRestored, 'Restored expansion in the first tree frame');
    // Semi animates new rows, so wait for their hit areas to settle before input.
    await click(row(802, folder), 2, 4);
    await click(row(folder, child), 2, 4);
    await ready(row(child, leaf));
    return { ...sample, nestedReady: Date.now() };
  }
  const cold = await open({ folder: 900, child: 1000, leaf: 3000, expectRestored: false });
  await click('[title="返回库列表"],[title="Back to libraries"]', 1);
  const warm = await open({ folder: 901, child: 1100, leaf: 3010, expectRestored: true });
  const sample = { electron: process.versions.electron, platform: process.platform, cold, warm };
  if (process.env.OMNIFLOW_LIBRARY_SMOKE_MARKS === '1') {
    sample.marks = await require('./activity-marks.cjs')({ wc, js, waitFor, ready, click, row });
  }
  if (process.env.OMNIFLOW_LIBRARY_SMOKE_MEMORY_SAVER === '1') {
    await js(`document.querySelector('${row(1100, 3013)}').scrollIntoView({ block: 'center', behavior: 'instant' })`);
    sample.memorySaver = await require('./memory-saver.cjs')({ wc, js, waitFor, ready, click, row, origin });
  }
  if (process.env.OMNIFLOW_LIBRARY_SMOKE_DETACH === '1') {
    sample.detachedWorkspace = await require('./detached-workspace.cjs')({ wc, js, waitFor, ready, click });
  }
  writeFileSync(samplePath, JSON.stringify(sample, null, 2));
}

measure().then(() => app.quit()).catch(error => {
  console.error(error);
  app.exit(1);
});

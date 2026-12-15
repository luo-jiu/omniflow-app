'use strict';
const assert = require('node:assert/strict');
const { BrowserWindow } = require('electron');
const withFixtureHover = require('../computer-use/fixture-hover.cjs');

module.exports = async function memorySaver({ wc, origin, guestAt, navigate, click, until, js, mark, metrics, switchLibrary }) {
  const loaded = path => until('loaded ' + path, () => {
    const guest = guestAt(path);
    return guest && !guest.isLoading() && guest;
  });
  const go = async (path, newTab = false) => {
    if (newTab) await click(wc, '.browser-tabs-add');
    await navigate(wc, origin + path);
    const page = await loaded(path);
    // The native guest can finish before the address bar sees its first commit.
    const title = await js(page, 'document.title');
    await until('active tab committed ' + path, () => js(wc,
      'document.querySelector(".browser-tab-btn[aria-current=page] .browser-tab-title")?.textContent === ' + JSON.stringify(title)));
    return page;
  };
  const tabCount = () => js(wc, "document.querySelectorAll('.browser-tab-btn').length");
  await go('/reading');
  const reader = await go('/address-current');
  const originalId = reader.id;
  const tabId = await js(wc, "document.querySelector('.browser-tab-btn[aria-current=page]').dataset.workspaceTabId");
  const selector = '.browser-tab-btn[data-workspace-tab-id=' + JSON.stringify(tabId) + ']';
  const discarded = () => js(wc, 'document.querySelector(' + JSON.stringify(selector) + ')?.dataset.discarded === "true"');
  async function hoverReader(sleeping) {
    await withFixtureHover(wc, async move => {
      // A covered fixture window may never receive an animation frame.
      let last;
      const point = await until('stable tab under pointer', async () => {
        const hit = await js(wc, `(() => {
          const tab = document.querySelector(${JSON.stringify(selector)});
          if (!tab) return null;
          const r = tab.getBoundingClientRect();
          const x = r.left + r.width/3, y = r.top + r.height/2;
          return tab.contains(document.elementFromPoint(x, y)) && { x, y };
        })()`);
        if (hit && last?.x === hit.x && last.y === hit.y) return hit;
        last = hit;
      });
      await move(point.x + 2, point.y);
      await move(point.x, point.y);
      await until(sleeping ? 'inactive tab hint' : 'page private memory', async () => {
        const text = await js(wc, 'document.getElementById(document.querySelector(' + JSON.stringify(selector)
          + ')?.getAttribute("aria-describedby"))?.innerText');
        return sleeping ? /已休眠|Inactive/.test(text) : /MiB|GiB/.test(text);
      });
      await move(8, point.y);
      await until('tab hint closed', () => js(wc, '!document.querySelector("[role=tooltip]")'));
    });
  }
  reader.setZoomFactor(1.1);
  await js(reader, 'window.scrollTo(0, 526); true');
  const before = await js(reader, 'window.scrollY');
  assert.ok(before > 500);
  const editor = await go('/editing', true);
  await js(editor, `document.body.innerHTML='<input>'; document.querySelector('input').focus(); true`);
  editor.focus();
  await editor.insertText('unsaved change');
  const draft = await go('/draft', true);
  await js(draft, `document.body.innerHTML='<textarea></textarea>'; document.querySelector('textarea').value='restored draft'; true`);
  const selected = await go('/selected', true);
  assert.equal(await tabCount(), 4);
  mark('reading position, real text input, script-restored draft and an active tab');

  async function visitOtherLibrary() {
    await switchLibrary(wc, 603);
    assert.equal(await js(wc, "document.querySelectorAll('.browser-tab-btn[data-discarded]').length"), 0);
    await switchLibrary(wc, 602);
    await until('original tabs', async () => await tabCount() === 4);
    await until('original native page attached', () => BrowserWindow.fromWebContents(wc).contentView.children
      .some(view => view.webContents === selected && view.getVisible()));
  }
  // The background reader must remain eligible after its history recorder expires on a route change.
  await visitOtherLibrary();
  mark('active guest reattached after switching libraries');
  await hoverReader(false);
  mark('live reader reports process memory on hover');

  // Advance only the isolated main process clock. The normal 30s review timer,
  // guest preload, native close and reactivation paths all run unmodified.
  const descriptor = Object.getOwnPropertyDescriptor(performance, 'now');
  const now = performance.now.bind(performance);
  Object.defineProperty(performance, 'now', { configurable: true, value: () => now() + 46 * 60_000 });
  try {
    await until('background page discarded', () => reader.isDestroyed(), 36_000);
    await until('sleeping tab indicator', discarded);
  } finally {
    if (descriptor) Object.defineProperty(performance, 'now', descriptor);
    else delete performance.now;
  }
  assert.equal(await tabCount(), 4);
  assert.equal(selected.isDestroyed(), false);
  assert.equal(editor.isDestroyed(), false);
  assert.equal(await js(editor, 'document.querySelector("input").value'), 'unsaved change');
  assert.equal(draft.isDestroyed(), false);
  assert.equal(await js(draft, 'document.querySelector("textarea").value'), 'restored draft');
  mark('only the idle reader was released, tab identity and unsaved input retained');

  await visitOtherLibrary();
  await until('sleeping tab still marked after a library switch', discarded);
  await hoverReader(true);
  assert.ok(!guestAt('/address-current'));
  mark('sleep state remains scoped to the original library without waking the reader');

  await click(wc, selector);
  const restored = await loaded('/address-current');
  assert.notEqual(restored.id, originalId);
  await until('restored scroll', async () => Math.abs(await js(restored, 'window.scrollY') - before) < 2);
  await until('awake', async () => !await discarded());
  metrics.position = { before, after: await js(restored, 'window.scrollY'), zoom: restored.getZoomFactor() };
  assert.equal(metrics.position.zoom, 1.1);
  assert.equal(await tabCount(), 4);
  assert.ok(restored.navigationHistory.canGoBack());
  restored.navigationHistory.goBack();
  await loaded('/reading');
  restored.navigationHistory.goForward();
  await loaded('/address-current');
  mark('fresh native page restored zoom, scroll position, back and forward history');
};

'use strict';

const assert = require('node:assert/strict');
const path = require('node:path');
const { Menu, session } = require('electron');

async function run({ main, renderer, directory, js, nativeClick, key, until, fill, mark, metrics }) {
  const wc = main.webContents;
  const urlBookmark = '.bookmark-bar-list button[title="Root fixture"]';
  const dialog = '.semi-modal';
  const edit = dialog + ':has(form input)';
  const picker = dialog + ':has([data-bookmark-entry="910"])';
  const name = edit + ' input[id$="title"]';
  const location = edit + ' button[aria-haspopup=dialog]';
  const q = selector => 'document.querySelector(' + JSON.stringify(selector) + ')';
  const open = selector => js(wc, q(selector) + '?.getBoundingClientRect().width > 0');
  const readTree = async () => (await (await session.defaultSession.fetch('http://fixture.invalid/api/v1/browser-bookmarks/tree')).json()).data;
  const native = require(path.join(directory, 'window-click.node'));
  async function clickControl(selector) {
    const center = await until('clickable bookmark control ' + selector, () => js(wc, `(async () => {
      const el = ${q(selector)};
      if (!el || el.disabled) return false;
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      const rect = el.getBoundingClientRect();
      const x = rect.left + rect.width / 2, y = rect.top + rect.height / 2;
      return rect.width && el.contains(document.elementFromPoint(x,y)) && {x, y};
    })()`));
    if (!wc.debugger.isAttached()) wc.debugger.attach();
    await wc.debugger.sendCommand('Input.dispatchMouseEvent', {type:'mousePressed', ...center, button:'left', buttons:1, clickCount:1});
    await wc.debugger.sendCommand('Input.dispatchMouseEvent', {type:'mouseReleased', ...center, button:'left', buttons:0, clickCount:1});
  }
  let menuClosed = false;
  let opened = 0;
  const original = Menu.prototype.popup;
  await js(wc, `window.__bookmarkFixtureDialogs = [];
    new MutationObserver(() => {
      const sample = [...document.querySelectorAll('.semi-modal')].map(el => el.querySelector('.semi-modal-title')?.textContent ?? '');
      const output = JSON.stringify(sample);
      if (window.__bookmarkFixtureDialogs.at(-1) !== output) window.__bookmarkFixtureDialogs.push(output);
    }).observe(document.body, {subtree:true,childList:true,attributes:true}); true;`);
  try {
    const dev = await js(renderer, `Boolean(document.querySelector('script[src="/@vite/client"]'))`);
    assert.equal(dev, Boolean(process.env.OMNIFLOW_FIXTURE_RENDERER_URL));
    await until('root bookmark visible on fresh empty tab', () => open(urlBookmark));
    assert.ok(await js(wc, q('[data-browser-address-field="toolbar"]') + '.value === ""'));
    main.focus();
    Menu.prototype.popup = function(options) {
      assert.equal(options.window, main);
      assert.ok(this.items.some(item => item.enabled && item.label === 'Edit'));
      opened++;
      this.once('menu-will-close', () => { menuClosed = true; });
      native.chooseMenu('Edit');
      return original.call(this, options);
    };
    await nativeClick(main, urlBookmark, true, true);
    await until('first native context menu closed', () => menuClosed);
    await until('first context menu opens the edit form', () => open(name));
    assert.equal(opened, 1);
    assert.equal(await js(wc, q(name) + '.value'), 'Root fixture');
    mark('first system context menu on the root bookmarks bar opened the editor');
    await fill(wc, name, 'Moved fixture');
    await clickControl(location);
    await until('folder grid appears from the edit form', () => open(picker));
    await clickControl(picker + ' [data-bookmark-entry="910"]');
    await clickControl(picker + ' .semi-modal-footer button:not(.semi-button-primary)');
    await until('cancel restored the original path and pending title', async () =>
      await js(wc, '!' + q(picker) + ' && ' + q(name) + '?.value === "Moved fixture" && ' + q(location) + '?.textContent.includes("Bookmarks bar")'));
    assert.ok((await readTree()).some(entry => entry.id === 904 && entry.title === 'Root fixture'));
    mark('position picker canceled with edit draft retained and original bookmark untouched');
    await clickControl(location);
    await until('location picker opened for Escape', () => open(picker));
    await key(wc, 'Escape');
    await until('Escape closed only the location picker', () => js(wc,
      '!' + q(picker) + ' && ' + q(name) + '?.value === "Moved fixture" && ' + q(location) + '?.textContent.includes("Bookmarks bar")'));
    mark('Escape returned to the editor with its pending title');
    await clickControl(location);
    await clickControl(picker + ' [data-bookmark-entry="910"]');
    await clickControl(picker + ' .semi-modal-footer .semi-button-primary');
    await until('edit path reflects selected folder', () => js(wc, q(location) + '?.textContent.includes("Fixture folder")'));
    await clickControl(edit + ' .semi-modal-footer .semi-button-primary');
    await until('edited bookmark persisted in its selected directory', async () => {
      const tree = await readTree();
      return tree[0]?.children?.some(item => item.id === 904 && item.parentId === 910 && item.title === 'Moved fixture');
    });
    await until('editor closed on successful save', async () => !await open(edit));
    mark('editor saved the title and selected location to the synthetic service');
  } finally {
    Menu.prototype.popup = original;
    if (wc.debugger.isAttached()) wc.debugger.detach();
    metrics.bookmarkEditMenus = opened;
    metrics.bookmarkDialogs = await js(wc, 'window.__bookmarkFixtureDialogs');
    metrics.devRenderer = await js(renderer, `Boolean(document.querySelector('script[src="/@vite/client"]'))`);
  }
}
module.exports = { run };

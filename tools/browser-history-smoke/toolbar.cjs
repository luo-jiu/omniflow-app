'use strict';
const assert = require('node:assert/strict');
const { existsSync } = require('node:fs');
const path = require('node:path');
const { setTimeout: delay } = require('node:timers/promises');
const { app, BrowserWindow, Menu } = require('electron');

const moreButton = 'button[data-browser-toolbar-more][aria-haspopup=menu]';

// Inspect the real menu built by the IPC service and use the OS menu on macOS.
// Linux retains the existing history suite by invoking the item's callback
// from the actual popup; AppKit-specific input and screenshots run on macOS.
function toolbarActions({ js, key, click, nativeClick, until, directory }) {
  return async function selectToolbarAction(wc, action, keyboard = false) {
    const owner = BrowserWindow.fromWebContents(wc);
    // A capture panel or guest may still be returning keyboard focus.
    if (process.platform === 'darwin') app.focus({ steal:true });
    await until('originating workspace focused', () => {
      owner.focus();
      wc.focus();
      return owner.isFocused();
    });
    const trigger = await until('More button', () => js(wc,
      'document.querySelector(' + JSON.stringify(moreButton) + ')?.getAttribute("aria-label")'));
    const english = trigger === 'More';
    assert.ok(english || trigger === '更多');
    const labels = english ? ['History', 'Browser settings'] : ['历史记录', '浏览器设置'];
    const native = existsSync(path.join(directory, 'window-click.node')) ? require(path.join(directory, 'window-click.node')) : null;
    const originalPopup = Menu.prototype.popup;
    let closed = false;
    let opened = false;
    let iconBitmaps;
    Menu.prototype.popup = function (options) {
      assert.equal(options.window, owner, 'menu belongs to initiating window');
      assert.deepEqual(this.items.map(item => item.label), labels);
      assert.equal(this.items[0].accelerator, process.platform === 'darwin' ? 'Cmd+Y' : 'Ctrl+H');
      iconBitmaps = this.items.map(({ icon }) => icon && !icon.isEmpty() ? icon.toBitmap() : undefined);
      const item = this.items[action === 'history' ? 0 : 1];
      assert.ok(item.enabled);
      opened = true;
      this.once('menu-will-close', () => { closed = true; });
      if (native) native.chooseMenu(item.label);
      else this.once('menu-will-show', () => setImmediate(() => {
        item.click(item, owner);
        this.closePopup(owner);
      }));
      return originalPopup.call(this, options);
    };
    try {
      if (keyboard) {
        await js(wc, `(() => { const trigger = document.querySelector(${JSON.stringify(moreButton)});
          const buttons = [...trigger.closest('.browser-url-toolbar').querySelectorAll('button:not(:disabled)')];
          buttons[buttons.indexOf(trigger) - 1].focus(); })()`);
        await key(wc, 'Tab');
        assert.ok(await js(wc, 'document.activeElement.matches(' + JSON.stringify(moreButton + ':focus-visible') + ')'));
        await key(wc, 'Down');
      } else if (native) await nativeClick(owner, moreButton, true);
      else await click(wc, moreButton);
      await until('native browser menu selected ' + action, () => opened && closed);
      for (const [index, bitmap] of iconBitmaps.entries()) {
        assert.ok(bitmap?.some((value, offset) => offset % 4 === 3 && value > 0), labels[index] + ' has a visible menu icon');
      }
      assert.ok(!iconBitmaps[0].equals(iconBitmaps[1]), 'History and Browser settings have distinct menu icons');
      await until('selected ' + action + ' in initiating window', () => js(wc,
        'document.querySelector(".browser-tab-btn.active")?.dataset.workspaceTabId?.startsWith(' + JSON.stringify('browser-internal:' + action + ':') + ')'));
      // AppKit finishes tracking after it dispatches the selected command.
      await delay(120);
    } finally { Menu.prototype.popup = originalPopup; }
  };
}
async function checkBookmarkChrome({ owner, wc, js, key, nativeClick, until, screenshot, phase, selectToolbarAction, metrics }) {
  const english = phase.endsWith('-en');
  const theme = process.env.OMNIFLOW_HISTORY_SMOKE_ICON_THEME || 'material';
  const folder = '.bookmark-bar-list button[aria-haspopup=menu]';
  const overflow = 'button.bookmark-more-btn';
  const menu = '.bookmark-folder-context-menu[role=menu]';
  const inspect = expression => js(wc, expression);
  const query = selector => 'document.querySelector(' + JSON.stringify(selector) + ')';
  const active = selector => inspect(query(selector) + ' === document.activeElement');
  const box = selector => inspect(`(() => {
    const r=${query(selector)}.getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,height:r.height};
  })()`);
  const imageSource = selector => inspect(query(selector + ' img') + '?.currentSrc');
  const checkEndIcon = async src => {
    const observed = await inspect(`(() => {
      const el = ${query(overflow + ' .bookmark-folder-icon')}; if (!el) return null;
      const css = getComputedStyle(el);
      return { image:el.currentSrc, mask:css.maskImage, tint:css.backgroundColor, mode:document.body.getAttribute('theme-mode') };
    })()`);
    assert.ok(observed);
    if (theme === 'minimal') {
      assert.equal(observed.mask, 'url("' + src + '")', 'same folder shape as the selected minimal directory theme');
      assert.equal(observed.tint, observed.mode === 'dark' ? 'rgb(249, 168, 37)' : 'rgb(181, 137, 50)');
    } else {
      assert.equal(observed.image, src, 'same natural folder artwork in root and overflow');
      const svg = src.includes(';base64,')
        ? Buffer.from(src.split(',')[1], 'base64').toString() : decodeURIComponent(src);
      assert.match(svg, theme === 'outline' ? /#b58932/i : /#f9a825/i);
    }
  };
  async function menuVisible(visible) {
    await until('bookmark menu visible=' + visible,
      () => inspect('Boolean(' + query(menu) + '?.getClientRects().length)===' + visible));
    if (!visible) return;
    const shape = await inspect(`(() => {
      const button = document.querySelector('.bookmark-bar-list [aria-expanded=true], .bookmark-more-btn[aria-expanded=true]');
      const panel = getComputedStyle(${query(menu)});
      const css = getComputedStyle(button);
      return { pill: parseFloat(css.borderTopLeftRadius) >= button.offsetHeight / 2,
        fill:css.backgroundColor, radius:panel.borderRadius, medium:panel.getPropertyValue('--app-radius-medium').trim() };
    })()`);
    assert.ok(shape.pill);
    assert.notEqual(shape.fill, 'rgba(0, 0, 0, 0)');
    assert.equal(shape.radius,shape.medium);
  }

  const closedFolder = await until('root bookmark folder', () => imageSource(folder));
  await checkEndIcon(closedFolder);
  const layout = await inspect(`(() => {
    const url = document.querySelector('.browser-url-toolbar'), bar = document.querySelector('.bookmark-bar-list').parentElement;
    const before = getComputedStyle(url), after = getComputedStyle(bar);
    const navigation = [...url.querySelectorAll('.toolbar-left button svg')].map(svg => {
      const slot = svg.getBoundingClientRect();
      return {size:slot.width, width:svg.getBBox().width * slot.width / svg.viewBox.baseVal.width,
        stroke:parseFloat(getComputedStyle(svg.querySelector('path')).strokeWidth)};
    });
    return {navigation,width:innerWidth,theme:document.body.getAttribute('theme-mode'),join:bar.getBoundingClientRect().top-url.getBoundingClientRect().bottom,
      toolbarBottom:before.borderBottomWidth, bookmarksTop:after.borderTopWidth,
      toolbarFill:before.backgroundColor, bookmarksFill:after.backgroundColor,
      more:url.querySelector('[data-browser-toolbar-more]').getAttribute('aria-label')};
  })()`);
  assert.deepEqual([layout.toolbarBottom, layout.bookmarksTop], ['0px', '0px']);
  assert.equal(layout.toolbarFill,layout.bookmarksFill);
  assert.ok(Math.abs(layout.join) < 1, 'adjoining URL and bookmarks toolbars');
  assert.equal(layout.more, english ? 'More' : '更多');
  assert.equal(layout.navigation.length, 3);
  for (const icon of layout.navigation) {
    assert.equal(icon.size, 16);
    assert.equal(icon.stroke, 1.25);
    assert.ok(Math.abs(icon.width - 12) < 0.5, 'back, forward and reload have matching visual widths');
  }
  const bar = await box('.browser-url-toolbar');
  const end = await box(overflow);
  await screenshot(phase + '-toolbar.png', { x:bar.x, y:bar.y, width:bar.width, height:end.y+end.height-bar.y });

  await nativeClick(owner, folder, true);
  await menuVisible(true);
  const opened = await imageSource(folder);
  assert.ok(opened && opened !== closedFolder);
  const subfolder = menu + ' [role=menuitem][aria-haspopup=menu]';
  assert.equal(await imageSource(subfolder), closedFolder);
  const trigger = await box(subfolder);
  const ownSession = !wc.debugger.isAttached();
  if (ownSession) wc.debugger.attach('1.3');
  try {
    await wc.debugger.sendCommand('Input.dispatchMouseEvent', {
      type:'mouseMoved', button:'none', buttons:0, x:trigger.x+trigger.width/2, y:trigger.y+trigger.height/2,
    });
    const submenu = '.anchored-submenu ' + menu;
    await until('nested bookmark menu opens', () => inspect(query(submenu) + '?.getClientRects().length'));
    const layers = await inspect(`(() => {
      const inner = ${query(submenu)};
      const frame = getComputedStyle(inner.closest('.anchored-submenu'));
      const panel = getComputedStyle(inner);
      return {outer:[frame.backgroundColor,frame.boxShadow,frame.borderTopWidth],
        inner:[panel.borderTopWidth,panel.borderTopLeftRadius], medium:panel.getPropertyValue('--app-radius-medium').trim()};
    })()`);
    assert.deepEqual(layers.outer,['rgba(0, 0, 0, 0)','none','0px']);
    assert.deepEqual(layers.inner,['1px',layers.medium]);
    const child = await box(submenu);
    assert.ok(child.y >= end.y+end.height, 'submenu stays below the bookmarks bar');
    await screenshot(phase + '-submenu.png', child);
  } finally {
    if (ownSession) wc.debugger.detach();
  }
  await key(wc, 'Escape');
  await menuVisible(false);
  assert.equal(await active(folder), true);
  assert.equal(await imageSource(folder), closedFolder);

  await inspect(query(overflow) + '.focus()');
  await key(wc, 'Return');
  await menuVisible(true);
  await checkEndIcon(opened);
  assert.ok(await inspect(query(menu) + '.innerText.trim().length > 0'));
  const list = await box(menu);
  await screenshot(phase + '-overflow.png', { x:Math.max(bar.x,list.x-10), y:bar.y,
    width:bar.x+bar.width-Math.max(bar.x,list.x-10), height:Math.min(220,list.y+list.height-bar.y) });
  await key(wc, 'Escape');
  await menuVisible(false);
  assert.ok(await active(overflow));
  await checkEndIcon(closedFolder);

  // Both commands are exercised in this document, including the detached portal.
  const pageId = await inspect(query('.browser-tab-btn.active') + '.dataset.workspaceTabId');
  await selectToolbarAction(wc, 'history', true);
  // The oldest tab can be clipped in a narrow rail. Refocus the original
  // page by keyboard, which also scrolls it back into view.
  await inspect(`document.querySelector('[data-workspace-tab-id="' + CSS.escape(${JSON.stringify(pageId)}) + '"]').focus()`);
  await key(wc, 'Return');
  await until('original web tab active', () => inspect(query('.browser-tab-btn.active') + '.dataset.workspaceTabId === ' + JSON.stringify(pageId)));
  await selectToolbarAction(wc, 'settings');
  metrics.toolbar = { ...layout, iconTheme: theme };
}
module.exports = { moreButton, toolbarActions, checkBookmarkChrome };

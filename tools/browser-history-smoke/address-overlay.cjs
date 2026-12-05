'use strict';

const assert = require('node:assert/strict');
const { existsSync, readFileSync, writeFileSync } = require('node:fs');
const path = require('node:path');
const { BrowserWindow, nativeImage } = require('electron');

const menu = '.browser-address-suggestions[role=listbox]:not([data-address-surface=accessibility])';
const options = menu + ' [role=option]';
const windowNumber = win => Number(win.getMediaSourceId().split(':')[1]);

function addressOverlay({ owner, directory, js, until, sendNativeClick }) {
  const wc = owner.webContents;
  const child = () => BrowserWindow.getAllWindows().find(win => win !== owner && win.getParentWindow() === owner &&
    win.isVisible() && !win.isFocusable() && win.webContents.getURL() === 'about:blank');
  const surface = () => child() ?? owner;
  const inspect = expr => js(surface().webContents, expr);
  const values = () => inspect('Array.from(document.querySelectorAll(' + JSON.stringify(options + ' .address-suggestion-url') + '), e=>e.textContent)')
    .catch(() => []);
  const closed = () => until('address panel removed and native window hidden', async () =>
    !child() && !await js(wc, 'document.querySelector(' + JSON.stringify(menu) + ')?.getClientRects().length'));

  async function rect(selector) {
    const target = surface();
    const box = await js(target.webContents, '(() => {const r=document.querySelector(' + JSON.stringify(selector) +
      ')?.getBoundingClientRect(); return r && {x:r.x,y:r.y,width:r.width,height:r.height}})()');
    assert.ok(box, 'missing painted element ' + selector);
    const offset = target.getContentBounds(), parent = owner.getContentBounds();
    return { ...box, x: box.x + offset.x - parent.x, y: box.y + offset.y - parent.y };
  }

  async function layout(guest) {
    const shell = await js(wc, `(() => {
      const box = el => {
        if (!el?.getClientRects().length) return null;
        const { x,y,width,height } = el.getBoundingClientRect();
        return { x,y,width,height };
      };
      const first = selector => [...document.querySelectorAll(selector)].find(el => el.getClientRects().length);
      return {
        toolbar:box(first('.browser-url-toolbar')),
        bookmarks:box(first('.bookmark-bar-list')?.parentElement),
        bookmarkButtons:[...document.querySelectorAll('.bookmark-bar-list button')].map(box).filter(Boolean),
        host:box(first('.embedded-browser-host')), home:box(first('[data-browser-address-field=new-tab]')),
        heading:box(first('.embedded-browser-empty-header')),
      };
    })()`);
    if (!guest) return shell;
    const view = owner.contentView.children.find(view => view.webContents === guest);
    assert.ok(view, 'live guest is still attached');
    return {
      ...shell, native:view.getBounds(),
      page:await js(guest, '({width:innerWidth,height:innerHeight,x:scrollX,y:scrollY,resizeEvents:window.fixtureResizeEvents})'),
    };
  }

  async function assertShape(field, expectedKind) {
    const target = surface();
    const style = await inspect(`(() => {
      const menu=document.querySelector(${JSON.stringify(menu)}), css=getComputedStyle(menu);
      return {mode: menu.dataset.addressSurface, keys:menu.querySelectorAll('kbd').length,
        radii:['TopLeft','TopRight','BottomRight','BottomLeft'].map(corner=>parseFloat(css['border'+corner+'Radius'])),
        borders:['Top','Right','Bottom','Left'].map(edge=>[parseFloat(css['border'+edge+'Width']),css['border'+edge+'Style']])};
    })()`);
    assert.equal(style.mode, expectedKind);
    assert.equal(style.keys, 0);
    assert.equal(new Set(style.radii).size, 1);
    assert.ok(style.radii[0] >= 4 && style.radii[0] <= 16, 'four equal medium corners');
    assert.ok(style.borders.every(([width,kind])=> width >= 1 && kind !== 'none'), 'all four borders are visible');
    const anchor = await js(wc, `(() => {
      const el=document.querySelector(${JSON.stringify(field)}), r=el.getBoundingClientRect(), css=getComputedStyle(el);
      return {y:r.y,height:r.height, radius:parseFloat(css.borderTopLeftRadius)};
    })()`);
    assert.ok(anchor.radius >= anchor.height / 2 - 1, 'input has capsule rounding');
    const bounds = await rect(menu);
    const gap = bounds.y - anchor.y - anchor.height;
    assert.ok(gap >= 2 && gap <= 20, 'panel has a visible gap to input, actual ' + gap);
    // A transparent WebContents plus a transparent native window must preserve
    // the owner's actual pixels around all four of the rounded corners.
    if (target !== owner) {
      const image = nativeImage.createFromBuffer((await target.webContents.capturePage()).toPNG());
      const bitmap = image.toBitmap(), size = image.getSize();
      const painted = await inspect(`(() => {
        const r=document.querySelector(${JSON.stringify(menu)}).getBoundingClientRect();
        return {x:r.x,y:r.y,width:r.width,height:r.height,windowWidth:innerWidth,windowHeight:innerHeight};
      })()`);
      const sx = size.width / painted.windowWidth, sy = size.height / painted.windowHeight;
      const xs = [painted.x, painted.x + painted.width - 1 / sx];
      const ys = [painted.y, painted.y + painted.height - 1 / sy];
      const alpha = (x, y) => bitmap[(Math.round(y*sy)*size.width + Math.round(x*sx))*4+3];
      const corners = xs.flatMap(x => ys.map(y => alpha(x,y)));
      assert.ok(corners.every(a => a < 120), 'native corner alpha ' + corners.join(','));
    }
    return { width:bounds.width, radius:style.radii[0], gap, inputRadius:anchor.radius };
  }

  async function screenshot(filename, detail) {
    const destination = path.join(directory,filename);
    const popup = child();
    require(path.join(directory,'window-click.node')).capture(windowNumber(owner), popup ? windowNumber(popup) : 0, destination);
    await until('Window Server screenshot', () => {
      if (existsSync(destination+'.error')) throw Error(readFileSync(destination+'.error','utf8'));
      return existsSync(destination);
    });
    const captured = nativeImage.createFromPath(destination);
    if (!filename.endsWith('-before.png')) {
      const list = detail ?? await rect(menu), size = captured.getSize();
      const frame = owner.getBounds(), content = owner.getContentBounds();
      const x = Math.max(0,content.x-frame.x+list.x-(detail ? 12 : 48));
      const y = Math.max(0,content.y-frame.y+list.y-(detail ? 8 : 50));
      const right = Math.min(frame.width,content.x-frame.x+list.x+list.width+(detail ? 12 : 48));
      const bottom = Math.min(frame.height,content.y-frame.y+list.y+list.height+(detail ? 8 : 28));
      const px = size.width/frame.width, py = size.height/frame.height;
      const crop = captured.crop({x:Math.floor(x*px),y:Math.floor(y*py),
        width:Math.floor((right-x)*px),height:Math.floor((bottom-y)*py)});
      writeFileSync(destination.replace('.png','-detail.png'),crop.toPNG());
    }
    return captured;
  }

  async function compareWebCorners(before, after) {
    const bounds = await rect(menu);
    const size = before.getSize();
    assert.deepEqual(after.getSize(),size);
    const frame = owner.getBounds(), content = owner.getContentBounds();
    const original = before.toBitmap(), shown = after.toBitmap();
    const delta = (x,y) => {
      const px = Math.floor((content.x-frame.x+x)*size.width/frame.width);
      const py = Math.floor((content.y-frame.y+y)*size.height/frame.height);
      const offset = (py*size.width+px)*4;
      return Math.max(...[0,1,2].map(channel => Math.abs(original[offset+channel]-shown[offset+channel])));
    };
    const left=bounds.x, right=left+bounds.width, bottom=bounds.y+bounds.height;
    const inside = delta(left+8,bottom-14);
    const corners = [delta(left+1,bottom-1),delta(right-1,bottom-1)];
    assert.ok(inside>55, 'opaque panel interior must cover the contrasting live page, delta='+inside);
    assert.ok(corners.every(change=>change<inside*.7), 'the rounded bottom corners must show the original page: '+corners.join(','));
    return { inside, corners };
  }

  // Locate each row in owner coordinates. The native addon asks Window Server
  // for the frontmost target at this point before posting the AppKit event.
  async function clickRow(index, covered) {
    const target = surface();
    const row = await rect(menu + ' .address-suggestion-row:nth-child(' + (index+1) + ') [role=option]');
    const underneath = covered.find(box => box && Math.min(box.x+box.width,row.x+row.width)-Math.max(box.x,row.x)>4 &&
      Math.min(box.y+box.height,row.y+row.height)-Math.max(box.y,row.y)>4);
    assert.ok(underneath, 'the specified row overlaps the underlying control/page');
    const x = (Math.max(row.x,underneath.x) + Math.min(row.x+row.width,underneath.x+underneath.width))/2;
    const y = (Math.max(row.y,underneath.y) + Math.min(row.y+row.height,underneath.y+underneath.height))/2;
    assert.equal(sendNativeClick(owner, x, y), windowNumber(target));
  }
  return { inspect, values, closed, rect, layout, assertShape, screenshot, compareWebCorners, clickRow, surface };
}
module.exports = { addressOverlay, menu, options };

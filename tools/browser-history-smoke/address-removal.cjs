'use strict';

const assert = require('node:assert/strict');
const { menu, options } = require('./address-overlay.cjs');

async function hoverAndRemove({ rowIndex, url, english, overlay, nativeClick, until, phase, kind }) {
  const row = menu + ' .address-suggestion-row:nth-child(' + (rowIndex + 1) + ')';
  const button = row + ' .address-suggestion-remove';
  const visibleButtons = () => overlay.inspect(`[...document.querySelectorAll(${JSON.stringify(menu + ' .address-suggestion-remove')})]
    .filter(el => { const css=getComputedStyle(el); return el.getClientRects().length && css.visibility==='visible' && Number(css.opacity)>0; }).length`);

  assert.equal(await visibleButtons(), 0);
  const surface = overlay.surface();
  // Send real pointer events into the painted surface without taking keyboard
  // focus from the address field, including when this surface is a child window.
  const pointer = surface.webContents.debugger;
  const ownSession = !pointer.isAttached();
  async function hover(selector) {
    const point = await overlay.inspect(`(() => {
      const rect=document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect();
      return {x:Math.round(rect.x+rect.width/2), y:Math.round(rect.y+rect.height/2)};
    })()`);
    await pointer.sendCommand('Input.dispatchMouseEvent', {type:'mouseMoved',button:'none',buttons:0,...point});
  }
  const buttonStyle = () => overlay.inspect(`(() => {
    const css=getComputedStyle(document.querySelector(${JSON.stringify(button)}));
    return {visibility:css.visibility, fill:css.backgroundColor,
      corners:[css.borderTopLeftRadius, css.borderTopRightRadius, css.borderBottomRightRadius, css.borderBottomLeftRadius]};
  })()`);
  if (ownSession) pointer.attach();
  try {
    await hover(row);
    await until('hover reveals only the delete button for the hit row', async () =>
      await visibleButtons() === 1 && (await buttonStyle()).visibility === 'visible');
    const label = await overlay.inspect('document.querySelector(' + JSON.stringify(button) + ').getAttribute("aria-label")');
    assert.equal(label, english ? 'Remove all visits to ' + url + ' from this library’s history' : '从当前资料库的历史记录中删除 ' + url + ' 的所有访问记录');
    const rowBounds = await overlay.rect(row), deleteBounds = await overlay.rect(button);
    assert.ok(deleteBounds.x > rowBounds.x + rowBounds.width / 2 && deleteBounds.x + deleteBounds.width <= rowBounds.x + rowBounds.width);

    const resting = await buttonStyle();
    await hover(button);
    const hovered = await until('pointer over the delete button paints its own background', async () => {
      const style = await buttonStyle();
      return style.fill !== resting.fill && style;
    });
    assert.deepEqual(hovered.corners, ['10px', '10px', '10px', '10px']);
  } finally {
    if (ownSession) pointer.detach();
  }
  await overlay.screenshot(phase + '-remove-' + kind + '.png');
  const hit = await nativeClick(surface, button, true);
  assert.equal(hit, Number(surface.getMediaSourceId().split(':')[1]));
}

async function checkBlankRemoval({ wc, shell, origin, phase, js, key, historyList, overlay, focusInput, type, focused, value,
  activeTab, tabCount, waitFor, nativeClick, until }) {
  const query = 'Volume entry 731';
  const tab = await activeTab(), count = await tabCount();
  await focusInput();
  await type(query);
  const rows = await waitFor('search on blank tab', urls => urls.length > 1 && urls.every(url => url.startsWith(origin + '/volume/731')));
  const target = rows[1];
  await hoverAndRemove({ rowIndex:rows.indexOf(target), url:target, english:phase.endsWith('-en'),
    overlay, nativeClick, until, phase, kind:'document' });
  await waitFor('blank-tab suggestions refreshed', urls => urls.length > 0 && urls.every(url => url !== target));
  const history = await historyList(shell, target);
  assert.ok(history.rows.every(visit => visit.url !== target));
  assert.ok(await focused() && wc.isFocused());
  assert.equal(await value(), query);
  assert.equal(await activeTab(), tab);
  assert.equal(await tabCount(), count);
  assert.equal(await js(wc, 'document.querySelector(".browser-tab-btn.active .browser-tab-title").textContent'),
    phase.endsWith('-en') ? 'New tab' : '新标签页');
  await key(wc, 'Escape');
  await overlay.closed();
}

async function checkAddressRemoval({ wc, guest, shell, origin, phase, js, key, historyList, overlay,
  focusInput, type, focused, value, activeTab, tabCount, waitFor, nativeClick, until }) {
  const english = phase.endsWith('-en');
  const query = english ? 'Coastal' : '海岸';
  const route = '/guides/coastal-walk';
  const urls = ['friday', 'saturday', 'sunday'].map(day => origin + route + '?day=' + day);
  const days = english ? ['Friday', 'Saturday', 'Sunday'] : ['周五', '周六', '周日'];
  const titles = days.map(day => (english ? 'Coastal walk' : '海岸徒步') + ' · ' + day);
  const history = async () => (await historyList(shell, route)).rows;
  const ids = visits => visits.map(visit => visit.id);
  async function visit(index, total) {
    await js(guest, 'history.pushState({}, "", ' + JSON.stringify(urls[index]) + ')');
    await until('committed visit ' + total, async () => {
      const rows = await history();
      return rows.length === total && rows[0].url === urls[index];
    });
    await js(guest, 'document.title=' + JSON.stringify(titles[index]));
    await until('correct title for this visit', async () => (await history())[0].title === titles[index]);
  }
  const page = guest.getURL();
  const pageTitle = await js(guest, 'document.title');
  async function restorePage() {
    await js(guest, 'history.pushState({}, "", ' + JSON.stringify(page) + ')');
    await until('original page restored', () => guest.getURL() === page);
    await js(guest, 'document.title=' + JSON.stringify(pageTitle));
  }
  const tab = await activeTab(), count = await tabCount();
  await visit(0, 1);
  await visit(1, 2);
  await visit(0, 3);
  await visit(2, 4);
  await restorePage();
  const original = await history();

  await focusInput();
  await type(query);
  await waitFor('three distinct suggestions for four visits', rows => rows.length === 3 && urls.every(url => rows.includes(url)));
  const rowIndex = (await overlay.values()).indexOf(urls[0]);
  await key(wc, 'Delete', ['shift']);
  assert.deepEqual(ids(await history()), ids(original), 'without an explicit selection the history is unchanged');
  await hoverAndRemove({ rowIndex, url:urls[0], english, overlay, nativeClick, until, phase, kind:'native' });
  const remaining = original.filter(visit => visit.url !== urls[0]);
  await until('mouse removal deleted both visits to the exact URL', async () => (await history()).length === 2);
  assert.deepEqual(ids(await history()), ids(remaining));
  await waitFor('neighbouring URLs remain selectable', rows => rows.length === 2 && rows.includes(urls[1]) && rows.includes(urls[2]));
  async function unchanged() {
    assert.ok(await focused() && wc.isFocused(), 'address input keeps renderer and DOM focus');
    assert.equal(await value(), query);
    assert.equal(guest.getURL(), page);
    assert.equal(await activeTab(), tab);
    assert.equal(await tabCount(), count);
  }
  await unchanged();

  await key(wc, 'Down');
  await key(wc, 'Backspace', ['shift']);
  await until('Shift+Backspace edits the draft', async () => await value() === query.slice(0, -1));
  assert.deepEqual(ids(await history()), ids(remaining));
  await type(query);
  await waitFor('restore the search before keyboard removal', rows => rows.length === 2 && rows.every(url => url !== urls[0]));
  await key(wc, 'Down');
  const selected = await until('keyboard selects a suggestion', () => overlay.inspect(
    'document.querySelector(' + JSON.stringify(options + '[aria-selected=true] .address-suggestion-url') + ')?.textContent'));
  await key(wc, 'Delete', ['shift']);
  await until('Shift+Delete removes only the selected exact URL', async () => (await history()).length === 1);
  assert.deepEqual(ids(await history()), ids(remaining.filter(visit => visit.url !== selected)));
  await waitFor('remaining suggestion after keyboard delete', rows => rows.length === 1 && rows[0] !== selected);
  await unchanged();
  await key(wc, 'Escape');
  await overlay.closed();

  // A later navigation to that same URL is one fresh visit, with neither
  // previously deleted visit reconstructed by a title or suggestion refresh.
  await visit(0, 2);
  const seenAgain = (await history()).filter(visit => visit.url === urls[0]);
  assert.equal(seenAgain.length, 1);
  assert.ok(!original.some(visit => visit.id === seenAgain[0].id));
  await restorePage();
  await focusInput();
  await type(query);
  await waitFor('revisited URL is suggested again', rows => rows.includes(urls[0]) && !rows.includes(selected));
  await key(wc, 'Escape');
  await overlay.closed();
}

module.exports = { checkAddressRemoval, checkBlankRemoval };

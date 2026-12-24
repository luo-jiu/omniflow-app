'use strict';
const assert = require('node:assert/strict');
const { readFileSync, readdirSync, rmdirSync, writeFileSync } = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { setTimeout: delay } = require('node:timers/promises');
if (!process.versions.electron || process.type !== 'browser' || process.env.OMNIFLOW_GUI_FIXTURE_DEPTH !== '1') {
  throw new Error('Run the fixture through the Node supervisor');
}
const { app, BrowserWindow, nativeTheme, protocol, session, webContents } = require('electron');
const directory = process.env.OMNIFLOW_HISTORY_SMOKE_DIR;
const phase = process.env.OMNIFLOW_HISTORY_SMOKE_PHASE;
const origin = process.env.OMNIFLOW_HISTORY_SMOKE_ORIGIN;
const dark = phase === 'restart' || phase.endsWith('-en');
assert.ok(path.isAbsolute(directory) && path.basename(directory).startsWith('omniflow-history-smoke-'));
if (phase.startsWith('site-')) require(path.join(directory, 'window-click.node')).privateClipboard('fixture-private-clipboard');
assert.match(origin, /^http:\/\/127\.0\.0\.1:\d+$/);
const checked = [];
const metrics = {};
const report = detail => writeFileSync(path.join(directory, phase + '.json'), JSON.stringify({ checked, metrics, ...detail }, null, 2));
const mark = label => { checked.push(label); report({ passed: false }); };

async function until(label, check, timeout = 5000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    const result = await check();
    if (result) return result;
    await delay(30);
  }
  throw new Error('Timed out: ' + label);
}
const js = (wc, script) => wc.executeJavaScript(script, true);
const q = selector => 'document.querySelector(' + JSON.stringify(selector) + ')';
async function click(wc, selector) {
  await until('visible ' + selector, () => js(wc, `(() => { const el = ${q(selector)}; if (!el?.getClientRects().length || el.disabled) return false; el.click(); return true })()`));
}
async function nativeClick(win, selector, exactWindow = false, rightClick = false) {
  return until('native hit for ' + selector, async () => {
    const point = await js(win.webContents, `(async () => {
      const target = ${q(selector)};
      const rect = target?.getBoundingClientRect();
      if (!rect?.width || !rect.height) return null;
      if (${exactWindow}) {
        await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        const next = target.getBoundingClientRect();
        if (!target.isConnected || next.x !== rect.x || next.y !== rect.y || next.width !== rect.width || next.height !== rect.height) return null;
      }
      const x = rect.x + rect.width / 2, y = rect.y + rect.height / 2;
      if (${exactWindow} && !target.contains(document.elementFromPoint(x, y))) return null;
      return {x, y};
    })()`);
    if (!point) return false;
    try {
      return sendNativeClick(win, point.x, point.y, exactWindow, rightClick);
    } catch (error) {
      // AppKit can still hit the parent as the popup appears (or its child as it hides).
      // The helper raises this code before sending either mouse event.
      if (exactWindow && error.code === 'FIXTURE_WINDOW_OCCLUDED') return false;
      throw error;
    }
  });
}
function sendNativeClick(win, x, y, exactWindow = false, rightClick = false) {
  const number = Number(win.getMediaSourceId().split(':')[1]);
  const zoom = win.webContents.getZoomFactor();
  return require(path.join(directory, 'window-click.node')).click(number, x * zoom, y * zoom, rightClick, exactWindow);
}
async function fill(wc, selector, value) {
  await until('input ' + selector, () => js(wc, `(() => { const el = ${q(selector)}; if (!el?.getClientRects().length) return false;
    el.focus(); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, ${JSON.stringify(value)});
    el.dispatchEvent(new Event('input',{bubbles:true})); return el.value === ${JSON.stringify(value)}; })()`));
}
async function key(wc, code, modifiers = []) {
  wc.sendInputEvent({ type: 'keyDown', keyCode: code, modifiers });
  if (code === 'Return') wc.sendInputEvent({ type: 'char', keyCode: '\r', modifiers });
  wc.sendInputEvent({ type: 'keyUp', keyCode: code, modifiers });
  await delay(30);
}
async function setAccount(wc, account, libraryId = 602) {
  const id = account === 'fixture-a' ? 701 : 702;
  await js(wc, `(() => {
    localStorage.setItem('omniflow:appearance:v1:user:${id}',JSON.stringify(${JSON.stringify({ mode: dark ? 'dark' : 'light', colorThemeId: 'omniflow.default', iconThemeId: 'omniflow.' + (process.env.OMNIFLOW_HISTORY_SMOKE_ICON_THEME || 'material') })}));
    localStorage.setItem('AUTH_TOKEN',JSON.stringify(${JSON.stringify('token-' + account)}));
    localStorage.setItem('AUTH_USERNAME',JSON.stringify(${JSON.stringify(account)}));
    localStorage.setItem('USER_INFO',JSON.stringify(${JSON.stringify({ id, username: account })}));
    setTimeout(() => location.reload(), 0);
  })()`);
  await delay(350);
  await js(wc, `location.hash='/libraries/${libraryId}'`);
  const open = 'button[title="打开内置浏览器"],button[title="Open browser"]';
  await until('browser workspace entry', () => js(wc, `Boolean(${q(open)} || ${q('.browser-tabs-list')})`));
  if (!await js(wc, q('.browser-tabs-list') + ' !== null')) await click(wc, open);
  await until('browser rail', () => js(wc, q('.browser-tabs-list') + ' !== null'));
}
async function navigate(wc, url) {
  await fill(wc, '[data-browser-address-field="toolbar"]', url);
  await js(wc, "document.querySelector('.toolbar-browser-form').requestSubmit()");
}
const guestAt = suffix => webContents.getAllWebContents().find(wc => wc.getURL().includes(suffix) && !wc.isDestroyed());
const { moreButton, toolbarActions } = require('./toolbar.cjs');
const selectToolbarAction = toolbarActions({ js, key, click, nativeClick, until, directory });
const openHistory = wc => selectToolbarAction(wc, 'history', true);
const historyTab = '[data-workspace-tab-id^="browser-internal:history:"]';
const historyList = (wc, query = '') => js(wc, 'window.electronEmbeddedBrowser.history.list(' + JSON.stringify({ query }) + ')');

async function openApp() {
  // The supervisor has already set an isolated Chromium sessionData directory.
  // userData holds the feature SQLite file and is retained between the two runs.
  nativeTheme.themeSource = dark ? 'dark' : 'light';
  app.setPath('appData', directory);
  app.setAppPath(path.resolve(__dirname, '../..'));
  const devRenderer = process.env.OMNIFLOW_FIXTURE_RENDERER_URL;
  if (devRenderer) {
    assert.match(devRenderer, /^http:\/\/127\.0\.0\.1:\d+\/$/);
    process.env.VITE_DEV_SERVER_URL = devRenderer;
  } else delete process.env.VITE_DEV_SERVER_URL;
  await app.whenReady();
  // Route even loopback API requests to the synthetic server. Refuse HTTPS
  // tunneling there, and cancel unrelated requests coming from the real shell.
  await session.defaultSession.setProxy({ mode: 'fixed_servers', proxyRules: new URL(origin).host, proxyBypassRules: devRenderer ? '<-loopback>;' + new URL(devRenderer).host : '<-loopback>' });
  const probe = await session.defaultSession.fetch('http://fixture.invalid/api/v1/user/me');
  assert.equal((await probe.json()).data.username, 'fixture-a');
  // The supervisor dispatches after Electron ready. Only these unrelated
  // preview/plugin schemes normally require registration before that point.
  const register = protocol.registerSchemesAsPrivileged;
  protocol.registerSchemesAsPrivileged = schemes => {
    assert.ok(schemes.every(value => ['omniflow-extension','omniflow-local-file','omniflow-preview'].includes(value.scheme)));
  };
  try {
    await import(pathToFileURL(path.resolve(__dirname, '../../dist-electron/main.js')).href);
  } finally { protocol.registerSchemesAsPrivileged = register; }
  const main = await until('main window', () => BrowserWindow.getAllWindows().find(win => win.webContents.getURL().startsWith(devRenderer || 'file:')), devRenderer ? 28000 : 11000);
  const wc = main.webContents;
  await until('renderer document', () => js(wc, 'Boolean(document.querySelector("input") || location.hash.includes("libraries"))'), devRenderer ? 20000 : 5000);
  await setAccount(wc, 'fixture-a');
  mark('isolated profile, synthetic second library and browser entry');
  return main;
}
async function visible(wc, selector) {
  return js(wc, `Array.from(document.querySelectorAll(${JSON.stringify(selector)})).some(el => el.getClientRects().length > 0)`);
}
async function buttonText(wc, text) {
  return until(text.join('/'), () => js(wc, `(() => {
    const el = [...document.querySelectorAll('button')].find(x => x.getClientRects().length && ${JSON.stringify(text)}.includes(x.innerText.trim()) && !x.disabled);
    if (!el) return false; el.click(); return true;
  })()`));
}
async function rows(wc, count, query = '') {
  return until('history rows ' + count + ' ' + query, async () => {
    const list = (await historyList(wc, query)).rows;
    return list.length === count && list;
  });
}
async function shortcut(wc) {
  wc.focus();
  await key(wc, process.platform === 'darwin' ? 'Y' : 'H', [process.platform === 'darwin' ? 'meta' : 'control']);
}
async function detach(wc, id) {
  const measure = target => js(target, `(() => {
    const r = document.querySelector('[data-workspace-tab-id="'+CSS.escape(${JSON.stringify(id)})+'"]')?.getBoundingClientRect();
    return r && {x:r.x+r.width/3,y:r.y+r.height/2,left:r.left,top:r.top};
  })()`);
  const rect = await measure(wc);
  const source = BrowserWindow.fromWebContents(wc).getContentBounds();
  if (!wc.debugger.isAttached()) wc.debugger.attach();
  const dispatch = (type, offset) => wc.debugger.sendCommand('Input.dispatchMouseEvent', {
    type, x: rect.x, y: rect.y + offset, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1,
  });
  await dispatch('mousePressed', 0);
  await dispatch('mouseMoved', 85);
  const win = await until('detached tab', () => BrowserWindow.getAllWindows().find(win => win.webContents !== wc && win.webContents.getURL() === 'about:blank'));
  // Compare the pressed point before release, when the OS has not clamped the window to a display.
  const tab = await until('visible detached tab', () => win.isVisible() && measure(win.webContents));
  const target = win.getContentBounds();
  assert.ok(Math.abs(target.x+tab.left-source.x-rect.left)<=1, 'tab stays under the pointer horizontally');
  assert.ok(Math.abs(target.y+tab.top-source.y-rect.top-85)<=1, 'tab follows the vertical drag');
  await dispatch('mouseReleased', 85);
  await until('auxiliary chrome', () => visible(win.webContents, '.browser-tabs-list'));
  return win;
}
async function clickPageTab(wc) {
  await click(wc, '.browser-tab-btn:not([data-workspace-tab-id^="browser-internal:"])');
}
async function beforeNavigation(wc) {
  assert.ok(await js(wc, `(() => {const b=${q(moreButton)}; return b.tabIndex===0 && b.title===b.getAttribute('aria-label') && b.getAttribute('aria-expanded')==='false'})()`));
  wc.debugger.attach();
  try {
    const { root } = await wc.debugger.sendCommand('DOM.getDocument');
    const { nodeId } = await wc.debugger.sendCommand('DOM.querySelector', { nodeId: root.nodeId, selector: moreButton });
    const { nodes } = await wc.debugger.sendCommand('Accessibility.getPartialAXTree', { nodeId, fetchRelatives: false });
    assert.equal(nodes[0].role.value, 'button');
    assert.equal(nodes[0].name.value, '更多');
  } finally { wc.debugger.detach(); }
  await selectToolbarAction(wc, 'history', true);
  await until('empty list action', () => visible(wc, '.history-list .site-empty button'));
  assert.equal((await historyList(wc)).rows.length, 0);
  assert.equal(await js(wc, 'document.activeElement?.type'), 'search');
  await clickPageTab(wc);
  await selectToolbarAction(wc, 'settings');
  await until('settings internal page', () => visible(wc, '.browser-settings-home'));
  await js(wc, "document.querySelector('.browser-settings-card').focus()");
  await shortcut(wc);
  await until('history shortcut from another internal tab', () => visible(wc, '[data-history-tab]'));
  assert.equal(await js(wc, 'document.querySelectorAll('+JSON.stringify(historyTab)+').length'), 1);
  await clickPageTab(wc);
  mark('accessible toolbar, initial empty action and search focus');
}
async function checkNavigation(main, guest) {
  const wc = main.webContents;
  await rows(wc, 1);
  const [visit] = await rows(wc, 1, 'edition=7');
  assert.ok(visit.url.startsWith(origin.replace('127.0.0.1','localhost')));
  await until('local decoded favicon', async () => (await historyList(wc)).rows[0]?.iconUrl.startsWith('data:image/png;base64,'));
  const id = await js(wc, 'document.querySelector(".browser-tab-btn.active").dataset.workspaceTabId');
  await js(guest, "document.cookie='session_fixture=still-signed-in; path=/'; history.pushState({},'', '#paragraph')");
  const frame = guest.mainFrame.frames.find(child => child.url.endsWith('/frame'));
  assert.ok(frame);
  await frame.executeJavaScript("history.pushState({}, '', '/frame/more')");
  await js(guest, "history.pushState({}, '', '/article?edition=8'); document.title='Second edition'");
  await rows(wc, 2);
  await click(wc, '.browser-url-toolbar button[aria-label="后退"]');
  await rows(wc, 3);
  await click(wc, '.browser-url-toolbar button[aria-label="前进"]');
  await rows(wc, 4);
  await click(wc, '.browser-url-toolbar button[aria-label="刷新网页"]');
  await until('reloaded article', () => js(guest, 'document.readyState === "complete" && !!document.querySelector("iframe")'));
  await click(wc, 'button[title="展开资源捕获面板"]');
  await buttonText(wc, ['开启捕获']);
  await until('capture active', () => js(wc, `[...document.querySelectorAll('button')].some(x=>x.innerText.trim()==='停止捕获')`));
  await rows(wc, 4);
  await click(wc, 'button[title="折叠资源捕获面板"]');
  mark('commit/SPA, iframe, fragment, back/forward and capture reload');
  await openHistory(wc);
  await js(guest, "document.title='Background lighthouse'");
  await until('background title delivered to history', () => js(wc, 'document.querySelector(".history-list")?.innerText.includes("Background lighthouse")'));
  await clickPageTab(wc);
  await js(guest, "history.pushState({},'', '/oauth/callback?code=fixture&state=abc'); history.pushState({},'', '/download?X-Amz-Signature=fixture')");
  await delay(120);
  await rows(wc, 4);
  await js(guest, "location.href='/download'");
  await delay(200);
  await rows(wc, 4);
  await js(guest, "location.href='/uncommitted'");
  await delay(200);
  await rows(wc, 4);
  const mappedFile = [id, origin + '/mapped', origin + '/source', 'fixture.txt'];
  await js(wc, 'window.electronEmbeddedBrowser.openMappedFile(...' + JSON.stringify(mappedFile) + ')');
  await until('mapped viewer commit', () => guestAt('/mapped'));
  await js(guest, "history.pushState({}, '', '/mapped/subpage')");
  await rows(wc, 4);
  const local = path.join(directory, 'local-page.html');
  writeFileSync(local, '<!doctype html><title>Local fixture</title>');
  await guest.loadURL(pathToFileURL(local).href);
  await rows(wc, 4);
  await guest.loadURL(origin.replace('://', '://fixture:dummy@') + '/credentials');
  await rows(wc, 4);
  await js(guest, 'location.assign(' + JSON.stringify(origin + '/detached') + ')');
  await until('detachable article', () => guestAt('/detached') && !guest.isLoading());
  await rows(wc, 5);
  const auxiliary = await detach(wc, id);
  const aux = auxiliary.webContents;
  await click(wc, historyTab);
  await rows(wc, 5);
  await shortcut(guest);
  await until('native shortcut opened local auxiliary history page', () => visible(aux, '[data-history-tab]'));
  const auxId = await js(aux, 'document.querySelector(".browser-tab-btn.active").dataset.workspaceTabId');
  await shortcut(aux);
  assert.equal(await js(aux, 'document.querySelector(".browser-tab-btn.active").dataset.workspaceTabId'), auxId);
  await clickPageTab(aux);
  await js(guest, "history.pushState({},'', '/detached-article');document.title='Detach and revisit'");
  await until('live change arrived in main window', () => js(wc, "document.querySelector('.history-list')?.innerText.includes('Detach and revisit')"));
  await shortcut(guest);
  await until('select existing auxiliary history', () => visible(aux, '[data-history-tab]'));
  assert.equal(await js(aux, 'document.querySelectorAll("[data-workspace-tab-id^=\'browser-internal:history:\']").length'), 1);
  await fill(aux, '[data-history-tab] input[type=search]', 'Detach and revisit');
  await until('one filtered result', () => js(aux, 'document.querySelectorAll(".history-open").length===1'));
  // Sink this one copy in the synthetic renderer so the OS clipboard stays intact.
  await js(aux, "Object.defineProperty(navigator.clipboard,'writeText',{configurable:true,value:async text=>{window.__copiedFixture=text}})");
  await click(aux, '.history-actions .site-link');
  assert.ok((await js(aux, 'window.__copiedFixture')).endsWith('/detached-article'));
  await js(aux, "document.querySelector('.history-open').focus()");
  await key(aux, 'F', [process.platform === 'darwin' ? 'meta' : 'control']);
  assert.equal(await js(aux, "document.activeElement.type"), 'search');
  await click(aux, '.history-open');
  await until('opened a new page tab in auxiliary window', () => js(aux, 'document.querySelectorAll(".browser-tab-btn").length===3 && !document.querySelector(".browser-tab-btn.active").dataset.workspaceTabId.startsWith("browser-internal:")'));
  await rows(wc, 2, 'detached-article');
  await click(aux, historyTab);
  assert.equal(await js(aux, 'document.querySelector("[data-history-tab] input").value'), 'Detach and revisit');
  await fill(aux, '[data-history-tab] input[type=search]', 'this-does-not-exist');
  await until('no results with recovery action', () => visible(aux, '.history-list .site-empty button'));
  await click(aux, '.history-list .site-empty button');
  await until('history restored', () => visible(aux, '.history-open'));
  await js(aux, 'document.querySelector(".history-open").focus()');
  await key(aux, 'Backspace');
  await rows(wc, 1, 'detached-article');
  mark('two windows, native and internal shortcut, per-window singleton, background title, search, reopen and keyboard deletion');
  assert.equal(await js(guest, 'document.cookie.includes("session_fixture")'), false); // other loopback host
  await click(wc, '.site-clear');
  await until('Chinese scope and count', () => js(wc, "document.querySelector('[role=dialog] p[role=status]')?.innerText.includes('「最近一小时」范围内的 6 条浏览记录')"));
  await buttonText(wc, ['取消']);
  const snapshot = await js(wc, 'window.electronEmbeddedBrowser.history.previewClear("all")');
  await fill(wc, '[data-history-tab] input[type=search]', '');
  await until('history in light mode', () => visible(wc, '.history-open'));
  assert.equal(await js(wc, "document.body.getAttribute('theme-mode')"), 'light');
  writeFileSync(path.join(directory, 'zh-history.png'), (await main.capturePage()).toPNG());
  metrics.lightBackground = await js(wc, "getComputedStyle(document.querySelector('[data-history-tab]')).backgroundColor");
  const row = await js(wc, "document.querySelector('.history-open').title");
  await switchAccount(wc, 'fixture-b');
  await openHistory(wc);
  await rows(wc, 0);
  assert.deepEqual(await js(wc, "window.electronEmbeddedBrowser.history.suggest('')"), []);
  assert.equal(await js(wc, 'window.electronEmbeddedBrowser.history.clear('+JSON.stringify(snapshot.token)+').then(()=>true,()=>false)'), false);
  await clickPageTab(wc);
  await navigate(wc, origin+'/account-b');
  await rows(wc, 1, 'account-b');
  const lastPage = await until('second account page', () => guestAt('/account-b'));
  // Quit immediately after the browser commits this SPA transition. The next
  // launch must see it even when metadata and the queued write were in flight.
  await js(lastPage, "history.pushState({}, '', '/quit-boundary')");
  assert.ok(row && guest.isDestroyed());
  mark('filtered OAuth/signature/download/failed navigation, copied link, logout disposal, stale confirmation rejected and second account isolated');
}
async function switchAccount(wc, username) {
  await js(wc, "location.hash='/profile'");
  await click(wc, '.bottom-logout button');
  await until('real sign-out', () => js(wc, "location.hash.includes('/login') && localStorage.getItem('AUTH_TOKEN')===null"));
  await fill(wc, '.auth-form input[type=text]', username);
  await fill(wc, '.auth-form input[type=password]', 'fixture-password');
  await click(wc, '.auth-form button[type=submit]');
  await until('signed in through login form', () => js(wc, "location.hash==='#/libraries'"));
  await js(wc, "location.hash='/libraries/602'");
  if (!await visible(wc,'.browser-tabs-list')) await click(wc, 'button[title="Open browser"],button[title="打开内置浏览器"]');
  if (!await visible(wc,moreButton)) await click(wc, '.browser-tabs-add');
}

async function listAll(wc, query) {
  return js(wc, `(async () => {
    const found=[]; let cursor=null; let pages=0;
    do {
      const page=await window.electronEmbeddedBrowser.history.list({query:${JSON.stringify(query)},cursor});
      found.push(...page.rows.map(row=>row.id)); cursor=page.nextCursor;
      if (++pages>110) throw new Error('Pagination did not terminate');
    } while (cursor);
    return {found,pages};
  })()`);
}
async function clearRange(wc, range, afterPreview) {
  await click(wc, '.site-clear');
  await click(wc, 'input[type="radio"][value="'+range+'"]');
  const prompt = await until('localized preview count ' + range, async () => {
    const text = await js(wc, "document.querySelector('[role=dialog] p[role=status]')?.innerText || ''");
    return /[\d,]+ (visits?|条)/.test(text) && text;
  });
  if (range !== 'all') {
    const since = range === 'hour' ? Date.now() - 3_600_000 : new Date().setHours(0, 0, 0, 0);
    const { rows: firstPage } = await historyList(wc);
    const count = firstPage.filter(row => row.visitedAt >= since).length;
    assert.ok(count < firstPage.length, 'recent fixture visits must fit on page one');
    assert.ok(prompt.startsWith('Clear ' + count + ' visit'), 'confirmation count must match committed visits');
  }
  if (afterPreview) await afterPreview(prompt);
  await buttonText(wc, ['Clear', '清除']);
  await until('confirmation closed', async () => !await visible(wc, 'input[type="radio"]'));
  return prompt;
}
async function enterBrowser(wc) {
  if (!await visible(wc, '.browser-tabs-list')) await click(wc, 'button[title="Open browser"],button[title="打开内置浏览器"]');
  await until('browser tabs in this library', () => visible(wc, '.browser-tabs-list'));
}
async function switchLibrary(wc, id) {
  assert.ok(id === 602 || id === 603);
  const name = id === 602 ? 'Fixture Win' : 'Fixture Other';
  await js(wc, 'location.hash="/libraries"');
  const card = '[title="' + name + '"][tabindex]';
  await until('library card ' + name, () => visible(wc, card));
  await js(wc, 'document.querySelector(' + JSON.stringify(card) + ').dispatchEvent(new MouseEvent("dblclick",{bubbles:true}))');
  await until('selected library route', () => js(wc, 'location.hash===' + JSON.stringify('#/libraries/' + id)));
  await enterBrowser(wc);
}
async function thirdLibraryWindow(main) {
  await js(main.webContents, 'window.electronWindow.newWorkspace(603)');
  const peer = await until('third library in another workspace', () => BrowserWindow.getAllWindows().find(win =>
    win !== main && win.webContents.getURL().includes('/libraries/603')));
  await enterBrowser(peer.webContents);
  return peer.webContents;
}
async function afterRestart(main) {
  const wc = main.webContents;
  // No new native guest exists in this profile during the history-only work.
  const countSiteRequests = async () => (await (await fetch(origin + '/counts')).json()).data;
  const beforeRequests = await countSiteRequests();
  await openHistory(wc);
  await until('english history', () => js(wc, `document.querySelector('[data-history-tab] h1')?.innerText === 'History'`));
  assert.ok((await historyList(wc, 'detached-article')).rows.length);
  assert.equal((await historyList(wc, 'Expired marker')).rows.length, 0);
  const start = performance.now();
  const bulk = await listAll(wc, 'Volume entry');
  assert.equal(bulk.found.length, 10000);
  assert.equal(new Set(bulk.found).size, 10000);
  assert.equal(bulk.pages, 100);
  metrics.pagingMilliseconds = Math.round(performance.now()-start);
  // Use a real renderer input. Include its intentional debounce and DOM commit.
  const search = '[data-history-tab] input[type=search]';
  const started = performance.now();
  await fill(wc, search, 'Volume entry 9876');
  await until('needle in 10k visits', () => js(wc, "document.querySelectorAll('.history-open').length===1 && document.querySelector('.history-title')?.textContent==='Volume entry 9876'"));
  metrics.searchMilliseconds = Math.round(performance.now()-started);
  await fill(wc, search, 'Volume entry');
  await until('bounded page', () => js(wc, "document.querySelectorAll('.history-open').length===100"));
  await click(wc, '.history-pager button:last-child');
  await until('next cursor in UI', () => js(wc, "document.querySelector('.history-pager span')?.innerText==='Page 2' && document.querySelectorAll('.history-open').length===100"));
  await js(wc, "document.querySelector('.history-list').scrollTop=650");
  const scroll = await js(wc, "document.querySelector('.history-list').scrollTop");
  assert.ok(scroll > 500);
  assert.deepEqual(await countSiteRequests(), beforeRequests);
  metrics.historyOnlySiteRequests = 0;
  const visibleVisit = await js(wc, `(() => {const root=document.querySelector('.history-list').getBoundingClientRect();
    const row=[...document.querySelectorAll('.history-open')].find(el=>el.getBoundingClientRect().top>root.top+15);
    row.focus({preventScroll:true});return row.title;})()`);
  main.focus();
  wc.focus();
  await key(wc, 'Return');
  await until('keyboard open result', () => guestAt(visibleVisit));
  await click(wc, historyTab);
  await until('page restored', () => visible(wc, '.history-open'));
  assert.equal(await js(wc, "document.querySelector('.history-list').scrollTop"),scroll);
  assert.equal(await js(wc, q(search)+'.value'),'Volume entry');
  metrics.restoredScroll = scroll;
  const guest = guestAt(visibleVisit);
  await js(guest, "document.cookie='history_scope=retained; path=/'; location.href='/download'");
  const staged = path.join(directory, 'omniflow-app-history-smoke', 'embedded-browser-downloads');
  const download = await until('real staged download', () => {
    try { return readdirSync(staged).find(name=>name.endsWith('-fixture.txt') && readFileSync(path.join(staged,name),'utf8')==='synthetic download'); }
    catch { return false; }
  });
  // Bring the actual viewport below the site's responsive breakpoint.
  main.setMinimumSize(400,300);
  main.setSize(620,570);
  await until('narrow layout', () => js(wc, "getComputedStyle(document.querySelector('.history-domain')).display==='none'"));
  assert.ok(await js(wc, `(() => {const row=document.querySelector('.history-open');
    return row.querySelector('time').getBoundingClientRect().width>25 && row.querySelector('.history-title').getBoundingClientRect().width>32;})()`));
  await fill(wc, search, '');
  await until('full history search cleared', () => js(wc, "document.querySelector('.history-list').innerText.includes('Today')"));
  assert.equal(await js(wc, "document.body.getAttribute('theme-mode')"), 'dark');
  metrics.darkBackground = await js(wc, "getComputedStyle(document.querySelector('[data-history-tab]')).backgroundColor");
  writeFileSync(path.join(directory, 'narrow-en.png'), (await main.capturePage()).toPNG());
  mark('restart, 90-day expiry, all 100 pages of 10,000 unique visits, real search/keyboard open, restored cursor/scroll and narrow layout');
  const oldCount = (await historyList(wc, 'Volume entry')).rows.length;
  const hourPrompt = await clearRange(wc, 'hour', async prompt => {
    assert.ok(prompt.includes('Last hour'));
    await js(guest, "history.pushState({}, '', '/after-snapshot'); document.title='After snapshot'");
    await rows(wc, 1, 'after-snapshot');
  });
  assert.equal((await historyList(wc,'Volume entry')).rows.length, oldCount);
  await rows(wc, 1, 'after-snapshot');
  await js(guest, "document.title='Late new visit'");
  assert.ok(await js(guest, "document.cookie.includes('history_scope=retained')"));
  const liveId = await js(wc, `[...document.querySelectorAll('.browser-tab-btn')].filter(tab => !tab.dataset.workspaceTabId.startsWith('browser-internal:')).at(-1).dataset.workspaceTabId`);
  const liveTabSelector = '[data-workspace-tab-id="'+liveId+'"]';
  await click(wc,liveTabSelector);
  await click(wc, 'button[title="Add bookmark"]');
  await until('bookmark created', () => visible(wc,'button[title="Remove bookmark"][aria-pressed=true]'));
  await click(wc,historyTab);
  const todayPrompt = await clearRange(wc, 'today');
  assert.ok(todayPrompt.includes('Today'));
  await rows(wc, 0, 'after-snapshot');
  await js(guest, "document.title='After clear must stay deleted'");
  await rows(wc, 0, 'after-snapshot');
  await fill(wc, search,'Day marker');
  await until('yesterday date group', () => js(wc, "document.querySelector('.history-list h2')?.innerText==='Yesterday'"));
  await fill(wc, search,'');
  mark('hour and local-day cutoffs, confirmed preview survives new visits, later title after clear, live page and cookie');
  const peerWc = await thirdLibraryWindow(main);
  await openHistory(peerWc);
  await until('third library starts with empty history', () => visible(peerWc, '.history-list .site-empty button'));
  assert.equal((await historyList(peerWc)).rows.length, 0);
  await click(peerWc,'.browser-tabs-add');
  await navigate(peerWc, origin + '/marker');
  await rows(peerWc, 1, '/marker');
  await openHistory(peerWc);
  const allPrompt = await clearRange(wc, 'all');
  assert.match(allPrompt,/10,001 visits/);
  await rows(peerWc, 1, '/marker');
  assert.equal(await js(peerWc, 'document.querySelector(".history-open").title'), origin + '/marker');
  await rows(wc, 0);
  await js(guest, "document.title='Late after clear all'; document.querySelector('link[rel=icon]').href='/favicon.svg?after-clear'");
  await delay(250);
  await rows(wc, 0);
  assert.ok(await js(guest, "document.cookie.includes('history_scope=retained')"));
  await click(wc,liveTabSelector);
  await until('same bookmarked URL still active', () => visible(wc,'button[title="Remove bookmark"][aria-pressed=true]'));
  assert.ok((await js(guest,'location.href')).endsWith('/after-snapshot'));
  assert.equal(readFileSync(path.join(staged, download), 'utf8'), 'synthetic download');
  await click(wc, '.browser-tabs-add');
  await click(wc, '.bookmark-bar-list .bookmark-item');
  await rows(wc, 1, 'after-snapshot');
  await switchAccount(wc, 'fixture-b');
  await openHistory(wc);
  await rows(wc, 1, 'account-b');
  await rows(wc, 1, 'quit-boundary');
  await rows(wc, 0, 'Volume entry');
  const accountSuggestions = await js(wc, "window.electronEmbeddedBrowser.history.suggest('')");
  assert.deepEqual(accountSuggestions.map(item => new URL(item.url).pathname).sort(), ['/account-b', '/quit-boundary']);
  metrics.confirmations = [hourPrompt, todayPrompt, allPrompt];
  mark('localized frozen all-time count, same URL retained by the other library after clear');
}
async function run() {
  const main = await openApp();
  const wc = main.webContents;
  if (phase === 'memory-saver') {
    return require('./memory-saver.cjs')({ wc, origin, guestAt, navigate, click, until, js, mark, metrics, switchLibrary });
  }
  if (phase === 'recovery') {
    await openHistory(wc);
    await until('read failure action', () => visible(wc,'.history-list [role=alert] button'));
    rmdirSync(path.join(directory, 'omniflow-app-history-smoke', 'browser-history.sqlite3'));
    await click(wc,'.history-list [role=alert] button');
    await until('retry reads repaired storage', () => visible(wc,'.history-list .site-empty button'));
    mark('read failure and retry');
    return;
  }
  if (phase.startsWith('bookmark-edit-')) {
    const owner = phase.includes('-detached-') ? await detach(wc, await js(wc, "document.querySelector('.browser-tab-btn.active').dataset.workspaceTabId")) : main;
    return require('./bookmark-edit.cjs').run({ main: owner, renderer: wc, directory, js, nativeClick, key, until, fill, mark, metrics });
  }
  if (phase.startsWith('bookmark-location-')) {
    const url = origin + '/bookmark-location';
    await navigate(wc, url);
    const guest = await until('fixture guest', () => guestAt('/bookmark-location'));
    await until('guest page loaded', () => js(guest, "document.title==='Fixture bookmark-location'"));
    for (const detached of [false, true]) {
      const owner = detached ? await detach(wc, await js(wc, "document.querySelector('.browser-tab-btn.active').dataset.workspaceTabId")) : main;
      if (detached) owner.setSize(455, 610);
      owner.focus();
      const toolbar = owner.webContents;
      const add = 'button[aria-pressed=false][title="'+(dark ? 'Add bookmark' : '加入书签栏')+'"]';
      const remove = 'button[aria-pressed=true][title="'+(dark ? 'Remove bookmark' : '取消收藏')+'"]';
      const child = () => BrowserWindow.getAllWindows().find(win => win.isVisible() && win.getParentWindow() === owner && win.webContents.getURL().includes('/overlay.html'));
      await until('committed page in focused bookmark toolbar', async () => owner.isFocused() &&
        await js(toolbar, `document.querySelector('[data-browser-address-field="toolbar"]')?.value === ${JSON.stringify(url)}
          && document.querySelector(${JSON.stringify(add)})?.disabled === false
          && document.querySelector('.browser-tab-btn.active')?.textContent.includes('Fixture bookmark-location')`));
      await nativeClick(owner, add, true);
      const receipt = await until('bookmark receipt above native guest', async () => {
        const popup = child();
        return popup && await visible(popup.webContents, '[data-browser-bookmark-saved]') && popup;
      });
      const geometry = await js(receipt.webContents, `(() => {
        const rect = document.querySelector('[data-browser-bookmark-saved]').getBoundingClientRect();
        return { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom, width: innerWidth, height: innerHeight };
      })()`);
      const star = await js(toolbar, `(() => {
        const rect = document.querySelector(${JSON.stringify(remove)}).getBoundingClientRect();
        return { right: rect.right / innerWidth, bottom: rect.bottom / innerHeight };
      })()`);
      assert.ok(geometry.left >= 0 && geometry.right <= geometry.width && geometry.bottom <= geometry.height);
      assert.ok(Math.abs(geometry.right - star.right * geometry.width) < 3);
      assert.ok(Math.abs(geometry.top - star.bottom * geometry.height - 6) < 3);
      await nativeClick(receipt, '[data-browser-bookmark-saved] button', true);
      await nativeClick(receipt, '[data-bookmark-entry="910"]', true);
      await until('folder selected', () => visible(receipt.webContents, '[data-bookmark-entry="910"][aria-pressed=true]'));
      await nativeClick(receipt, '.semi-modal-footer .semi-button-primary', true);
      await until('picker closed', () => !child());
      await until('move persisted', () => session.defaultSession.fetch('http://fixture.invalid/api/v1/browser-bookmarks/tree').then(response => response.json())
        .then(body => body.data[0]?.children?.[0]?.id === 904 && body.data[0].children[0].parentId === 910));
      owner.focus();
      await until('focused toolbar after picker', () => owner.isFocused());
      await nativeClick(owner, remove, true);
      await until('remove persisted', () => visible(toolbar, add));
      assert.equal(child(), undefined);
      assert.equal(await js(guest, 'location.href'), url);
      mark('saved star, native receipt, folder picker, stored parent and unbookmark in ' + (detached ? 'detached' : 'main') + ' window');
    }
    return;
  }
  if (phase.startsWith('toolbar-')) {
    let owner = main;
    if (dark) {
      const id = await js(wc, 'document.querySelector(".browser-tab-btn.active").dataset.workspaceTabId');
      owner = await detach(wc, id);
      owner.setSize(450, 610);
      owner.focus();
      await until('narrow detached toolbar', () => js(owner.webContents, 'innerWidth < 500'));
    }
    const { screenshot } = require('./address-overlay.cjs').addressOverlay({ owner, directory, js, until, sendNativeClick });
    await require('./toolbar.cjs').checkBookmarkChrome({ owner, wc:owner.webContents, js, key, nativeClick,
      until, screenshot, phase, selectToolbarAction, metrics });
    mark('window-scoped More menu, bookmark folder shapes and adjoining toolbars');
    return;
  }
  if (phase.startsWith('address-')) {
    return require('./address-suggestions.cjs').run({
      main, origin, phase, directory, js, key, until, nativeClick, sendNativeClick, navigate,
      detach, guestAt, historyList, selectToolbarAction, mark, metrics,
    });
  }
  if (phase.startsWith('site-')) return require('./site-info.cjs').run({
    main, origin, phase, directory, js, key, until, nativeClick, sendNativeClick, navigate, detach, guestAt, mark, metrics,
  });
  if (phase.startsWith('scope-')) return require('./library-scope.cjs').run({
    main, phase, origin, switchLibrary, thirdLibraryWindow, js, click, visible, fill, until, key, navigate,
    historyList, openHistory, clearRange, mark,
  });
  if (phase === 'restart') return afterRestart(main);
  assert.equal(phase, 'navigation');
  await beforeNavigation(wc);
  await navigate(wc, origin + '/redirect');
  const guest = await until('cross-origin redirect committed', () => guestAt('/article?edition=7'));
  assert.equal(await js(guest, 'typeof window.electronEmbeddedBrowser'), 'undefined');
  await until('article ready', () => js(guest, 'document.title === "Synthetic lighthouse"'));
  mark('real address field, redirect, sandboxed guest');
  await checkNavigation(main, guest);
}

run().then(() => {
  app.once('will-quit', () => report({ passed: true }));
  app.quit();
}, async error => {
  const shell = BrowserWindow.getAllWindows().find(win => win.webContents.getURL().startsWith('file:') && !win.webContents.getURL().includes('overlay.html'));
  const screen = shell && await js(shell.webContents, '({hash:location.hash, text:document.body.innerText.slice(0,400)})').catch(() => null);
  report({ passed: false, error: String(error), stack: String(error.stack), screen, surfaces: webContents.getAllWebContents().map(wc => wc.getType()) });
  app.exit(1);
});

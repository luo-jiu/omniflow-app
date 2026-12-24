'use strict';
const assert = require('node:assert/strict');
const { app } = require('electron');
const { addressOverlay, menu: panel, options } = require('./address-overlay.cjs');
const { setTimeout: delay } = require('node:timers/promises');

const toolbar = '[data-browser-address-field="toolbar"]';
const home = '[data-browser-address-field="new-tab"]';

async function run({ main, origin, phase, directory, js, key, until, nativeClick, sendNativeClick,
  detach, guestAt, historyList, selectToolbarAction, mark, metrics }) {
  let win = main;
  let wc = main.webContents;
  let field = toolbar;
  const inspect = expr => js(wc, expr);
  const input = () => 'document.querySelector(' + JSON.stringify(field) + ')';
  const focused = () => inspect(input() + '===document.activeElement');
  const focusState = async () => JSON.stringify({
    owner:win.isFocused(), renderer:wc.isFocused(),
    element:await inspect('document.activeElement?.outerHTML.slice(0, 180)'),
  });
  const value = () => inspect(input() + '.value');
  const entireDraftSelected = () => inspect(`(() => {
    const field = ${input()};
    return field.selectionStart === 0 && field.selectionEnd === field.value.length;
  })()`);
  const createOverlay = () => addressOverlay({ owner:win, directory, js, until, sendNativeClick });
  let overlay = createOverlay();
  const values = () => overlay.values();
  const tabCount = () => inspect('document.querySelectorAll(".browser-tab-btn").length');
  const activeTab = () => inspect('document.querySelector(".browser-tab-btn.active").dataset.workspaceTabId');
  const closed = () => overlay.closed();
  const waitFor = (label, predicate) => until(label, async () => {
    const rows = await values();
    return predicate(rows) && rows;
  });

  async function focusInput() {
    // Multiple supervised phases open and close windows in quick succession.
    // Bring this fixture's window to the front before Window Server hit testing.
    if (!win.isFocused()) {
      app.focus({steal:true});
      win.focus();
    }
    win.moveTop();
    await until('address window owns focus', () => win.isFocused());
    // Escape retains focus. Wait for the new click to place the caret before selecting the draft.
    await inspect(`(() => {
      const el = ${input()};
      el.dataset.awaitingClick = 'true';
      el.addEventListener('click', () => { delete el.dataset.awaitingClick; }, { once:true });
    })()`);
    await nativeClick(win, field);
    await until('input received the click and owns keyboard focus', async () =>
      wc.isFocused() && await focused() && await inspect('!' + input() + '.dataset.awaitingClick'));
  }
  async function checkHome(layout) {
    assert.equal(overlay.surface(), win);
    assert.deepEqual(await overlay.layout(), layout);
    const shape = await inspect(`(() => {
      const input = ${input()}, shell = input.closest('.embedded-browser-empty-search');
      const list = document.getElementById(input.getAttribute('aria-controls'));
      const submit = input.form.querySelector('[type=submit]');
      const box = shell.getBoundingClientRect(), row = input.getBoundingClientRect();
      const history = list.getBoundingClientRect(), button = submit.getBoundingClientRect();
      const home = shell.closest('.embedded-browser-empty');
      const host = home.parentElement.querySelector('.embedded-browser-host');
      return {
        homeLayers:[home.parentElement,host,home].map(el=>getComputedStyle(el).backgroundColor),
        immersive:document.body.dataset.shell==='omniflow.immersive',
        width:box.width, height:row.height, bottom:box.bottom,
        visibleRows:history.height / list.querySelector('[role=option]').getBoundingClientRect().height,
        integrated:shell.contains(list) && getComputedStyle(list).position === 'static' &&
          Math.abs(history.top - row.bottom) < 1 && history.bottom <= box.bottom,
        buttonInside:button.right < row.right && button.top > row.top && button.bottom < row.bottom &&
          !!submit.querySelector('svg') && !submit.textContent.trim(),
        name:submit.getAttribute('aria-label'), title:submit.title,
      };
    })()`);
    if (shape.immersive) assert.deepEqual(shape.homeLayers, Array(3).fill('rgba(0, 0, 0, 0)'));
    assert.ok(shape.integrated && shape.buttonInside, JSON.stringify(shape));
    assert.ok(Number.isInteger(shape.visibleRows) && shape.visibleRows > 0, JSON.stringify(shape));
    assert.equal(shape.name, phase === 'address-en' ? 'Search or open URL' : '搜索或打开网址');
    assert.equal(shape.title, shape.name);
    assert.ok(Math.abs(shape.width - Math.min(720, layout.host.width - 32)) < 1);
    if (layout.host.height >= 400) {
      const center = layout.home.y + layout.home.height / 2 - layout.host.y;
      assert.ok(center < layout.host.height * 0.40, 'new-tab field leaves room for history below');
    }
    assert.ok(shape.bottom <= layout.host.y + layout.host.height);
    await key(wc, 'Up');
    await until('last inline suggestion visible in its own scroll area', () => inspect(`(() => {
      const list = document.getElementById(${input()}.getAttribute('aria-controls'));
      const last = list.querySelector('[role=option][aria-selected=true]');
      return last && last === list.querySelectorAll('[role=option]')[7] &&
        last.getBoundingClientRect().bottom <= list.getBoundingClientRect().bottom + 1;
    })()`));
    assert.deepEqual(await overlay.layout(),layout);
    await key(wc,'Escape');
    await closed();
    assert.deepEqual(await overlay.layout(),layout);
    await focusInput();
    await waitFor('reopen inline history after Escape',rows => rows.length === 8);
    return shape;
  }
  async function type(text) {
    if (!await focused()) assert.fail('Address field lost focus before text entry: ' + await focusState());
    wc.selectAll();
    await until('whole draft selected', entireDraftSelected);
    await wc.insertText(text);
    assert.equal(await value(), text);
  }
  async function firstChoice(query, expected) {
    await type(query);
    await waitFor('completion ' + query, rows => rows[0] === expected);
    assert.equal(await inspect(input() + '.hasAttribute("aria-activedescendant")'), false);
  }
  async function highlightFirst() {
    await key(wc, 'Down');
    const id = await until('keyboard highlight', () => inspect(input() + '.getAttribute("aria-activedescendant")'));
    assert.equal(await inspect(`document.getElementById(${JSON.stringify(id)}).getAttribute('role')`), 'option');
  }
  async function clickGuest(guest, edge = 'below') {
    const child = await until('attached native view', () => win.contentView.children.find(view => view.webContents === guest));
    await js(guest, "document.addEventListener('click',()=>{document.body.dataset.addressClicked='yes'},{once:true}); delete document.body.dataset.addressClicked");
    const rect = child.getBounds();
    assert.ok(rect.height > 4 && rect.width > 4);
    let x = rect.x + rect.width/2;
    let y = rect.y + rect.height-12;
    if (edge !== 'below') {
      const popup = overlay.surface().getContentBounds(), parent = win.getContentBounds();
      const left = popup.x-parent.x, right = left+popup.width;
      const space = edge === 'left' ? left-rect.x : rect.x+rect.width-right;
      assert.ok(space>8,'fixture has uncovered '+edge+' edge');
      x = edge === 'left' ? left-space/2 : right+space/2;
      y = Math.max(rect.y+10,popup.y-parent.y+20);
    }
    const hit = sendNativeClick(win, x, y);
    assert.equal(hit, Number(win.getMediaSourceId().split(':')[1]));
    await until('native web page consumed outside click', () => js(guest, 'document.body.dataset.addressClicked==="yes"'));
    await closed();
  }

  const shell = main.webContents;
  const history = (await historyList(shell)).rows;
  // The source includes repeated articles, plus older synthetic visits on disk.
  const recent = [...new Set(history.map(row => row.url))].slice(0, 8);
  assert.equal(recent.length, 8);

  const countSiteRequests = async () => (await (await fetch(origin + '/counts')).json()).data;
  field = home;
  await until('visible fixture bookmarks', () => inspect('document.querySelectorAll(".bookmark-bar-list button").length>0'));
  // Wait for the bookmark bar's independent icon hydration to finish before
  // measuring whether opening address suggestions makes a network request.
  let bookmarkCounts = '';
  let lastBookmarkRequest = Date.now();
  await until('bookmark fixture icon requests settled', async () => {
    const current = JSON.stringify(await countSiteRequests());
    if (current !== bookmarkCounts) { bookmarkCounts=current; lastBookmarkRequest=Date.now(); }
    return Date.now()-lastBookmarkRequest >= 350;
  });
  const requestsBeforeFocus = await countSiteRequests();
  const blankBefore = await overlay.layout();
  await focusInput();
  await waitFor('empty-page recent suggestions', rows => rows.length === 8);
  assert.deepEqual(await values(), recent);
  metrics.homeShape = await checkHome(blankBefore);
  await overlay.screenshot(phase+'-home.png');
  assert.deepEqual(await countSiteRequests(), requestsBeforeFocus);
  assert.equal(await overlay.inspect(`[...document.querySelectorAll(${JSON.stringify(panel+' img')})].every(img=>img.src.startsWith('data:image/png;base64,'))`), true);
  metrics.focusSiteRequests = 0;
  await key(wc, 'Tab');
  await closed();
  assert.equal(await value(), recent[0]);
  assert.equal(await focused(), true);
  assert.equal(await inspect('document.querySelector(".browser-tab-btn.active .browser-tab-title").innerText'), phase === 'address-en' ? 'New tab' : '新标签页');
  mark('blank-page input, eight unique recent URLs, Tab fills without navigating');

  const checkBlankRemoval = async target => {
    field = target;
    await require('./address-removal.cjs').checkBlankRemoval({ wc, shell, origin,
      phase:target === home ? 'home-' + phase : phase, js, key, historyList, overlay,
      focusInput, type, focused, value, activeTab, tabCount, waitFor, nativeClick, until });
  };
  await checkBlankRemoval(home);
  if (phase === 'address-zh') await checkBlankRemoval(toolbar);
  const currentUrl = origin + '/address-current';
  field = home;
  await focusInput();
  await type(currentUrl);
  await nativeClick(win, '.embedded-browser-empty-submit');
  field = toolbar;
  const guest = await until('current web page', () => guestAt('/address-current'));
  mark('inline new-tab history, last row, Escape, reopen and SVG submit');
  await until('current guest is ready', () => js(guest, 'document.readyState==="complete"'));
  await js(guest, "document.title='A more recent localhost reference'");
  await until('recent title committed', async () => (await historyList(shell, 'localhost reference')).rows.length === 1);

  if (phase === 'address-en') {
    const id = await activeTab();
    win = await detach(wc, id);
    wc = win.webContents;
    win.setSize(450, 610);
    win.focus();
    await until('detached viewport resized', () => inspect('innerWidth<500'));
    overlay = createOverlay();
  }
  await delay(200);
  await js(guest, 'window.fixtureResizeEvents=0; addEventListener("resize",()=>window.fixtureResizeEvents++); scrollTo(0,360)');
  await until('nonzero native page scroll',()=>js(guest,'scrollY===360'));
  const pageBefore = await overlay.layout(guest);
  assert.ok(pageBefore.host && pageBefore.native.height>100);
  const pageImage = await overlay.screenshot(phase+'-before.png');
  const originalTab = await activeTab();
  const originalCount = await tabCount();
  await focusInput();
  assert.equal(await entireDraftSelected(), true);
  await waitFor('full recent suggestions above native page', rows => rows.length === 8);
  assert.equal((await values())[0], currentUrl);
  assert.equal(await inspect(input() + '.getAttribute("aria-expanded")'), 'true');
  assert.ok(await focused());
  await delay(60);
  assert.deepEqual(await overlay.layout(guest),pageBefore);
  metrics.webShape = await overlay.assertShape(field,'native');
  const withPanel = await overlay.screenshot(phase+'.png');
  metrics.cornerDeltas = await overlay.compareWebCorners(pageImage,withPanel);
  if (phase === 'address-en') assert.ok(metrics.webShape.width >= 400);
  metrics.steadyPage = pageBefore;

  await type('localh');
  await key(wc, 'Tab');
  await until('immediate Tab prefers the older matching domain over a newer matching title', async () =>
    (await value()).startsWith('http://localhost:'));
  await closed();
  assert.equal(guest.getURL(), currentUrl);
  await type('localh');
  const byHost = await waitFor('domain prefix followed by later partial title', rows =>
    rows.some(url => url.includes('localhost:')) && rows.includes(currentUrl));
  assert.ok(byHost[0].includes('localhost:'), 'URL-prefix match comes before a newer title-only match');
  assert.equal(new Set(byHost).size, byHost.length);
  await key(wc, 'Up');
  assert.equal(await overlay.inspect(`document.querySelector(${JSON.stringify(options+'[aria-selected=true] .address-suggestion-url')})?.textContent`), byHost.at(-1));
  const chosen = origin + '/volume/9876';
  const started = performance.now();
  await firstChoice('Volume entry 9876', chosen);
  metrics.suggestionMilliseconds = Math.round(performance.now() - started);
  await type('Volume entry 999');
  const prefixRows = await waitFor('rows before rapidly narrowing the draft', rows =>
    rows.length === 8 && rows.every(url => url.includes('/volume/999')) && rows.includes(origin + '/volume/9996'));
  await wc.insertText('6');
  await key(wc, 'Tab');
  await closed();
  assert.equal(await value(), prefixRows.find(url => url.endsWith('/9996')));
  assert.equal(guest.getURL(), currentUrl);
  await firstChoice('/volume/9876', chosen);
  await js(guest, "history.pushState({}, '', '/updated-in-background'); document.title='Changed while editing'");
  await until('new guest navigation committed', async () => (await historyList(shell,'updated-in-background')).rows.length === 1);
  assert.equal(await value(), '/volume/9876');
  assert.deepEqual(await overlay.layout(guest), pageBefore);
  await key(wc, 'Escape');
  await closed();
  assert.deepEqual(await overlay.layout(guest), pageBefore);
  assert.equal(await value(), '/volume/9876');
  assert.equal(await focused(), true);
  await type('fixture-no-matching-entry-anywhere');
  await delay(250);
  await closed();
  await key(wc, 'Tab');
  await until('Tab retains normal navigation with no candidates', async () => !await focused());
  await focusInput();
  mark('partial title/domain/URL, ranking and deduplication, no matches, late guest state leaves the draft intact');

  // A Chromium composition uses the real focused renderer input. During it,
  // the address bar must leave the keys with the composing input.
  if (!wc.debugger.isAttached()) wc.debugger.attach();
  wc.selectAll();
  await until('IME replacement selected', entireDraftSelected);
  await wc.debugger.sendCommand('Input.imeSetComposition', { text: 'Volume entry 9876', selectionStart: 17, selectionEnd: 17 });
  await delay(250);
  await closed();
  assert.equal(guest.getURL(), origin + '/updated-in-background');
  await wc.debugger.sendCommand('Input.insertText', { text: 'Volume entry 9876' });
  await waitFor('committed IME search', rows => rows[0] === chosen);
  await highlightFirst();
  await key(wc, 'Tab');
  await closed();
  assert.equal(await value(), chosen);
  assert.ok(await focused());
  assert.equal(guest.getURL(), origin + '/updated-in-background');
  await key(wc, 'Return');
  await until('completed address opens on Enter', () => guest.getURL() === chosen);
  await focusInput();
  await firstChoice('Volume entry 8765', origin + '/volume/8765');
  await highlightFirst();
  await key(wc, 'Return');
  await until('arrow + Enter opens active option', () => guest.getURL() === origin + '/volume/8765');
  assert.equal(await activeTab(), originalTab);
  assert.equal(await tabCount(), originalCount);
  mark('composition, explicit keyboard selection, Tab completion, Enter navigates in the original tab');

  await focusInput();
  await type('Volume entry 987');
  const matches = await waitFor('clickable matching results', rows => rows.length === 8 && rows.every(url=>url.includes('/volume/987')));
  const visibleGuest = await overlay.layout(guest);
  await overlay.clickRow(1,[visibleGuest.native]);
  await until('second row receives actual window-coordinate click', () => guest.getURL() === matches[1] && !guest.isLoading());
  await closed();
  await focusInput();
  const typedUrl = origin + '/volume/567';
  await type(typedUrl);
  await waitFor('more specific URLs match the raw address', rows => rows.length > 1 && rows[0] !== typedUrl);
  await key(wc, 'Return');
  await until('unselected Enter preserves typed URL', () => guest.getURL() === typedUrl);
  await focusInput();
  await waitFor('reopened for outside click', rows => rows.length === 8);
  await delay(100);
  await clickGuest(guest);
  if (phase === 'address-zh') for (const edge of ['left','right']) {
    await focusInput();
    await waitFor('reopened above webpage for '+edge+' edge click',rows=>rows.length===8);
    await clickGuest(guest,edge);
  }
  await require('./address-removal.cjs').checkAddressRemoval({ wc, guest, shell, origin, phase, js, key, historyList, overlay,
    focusInput, type, focused, value, activeTab, tabCount, waitFor, nativeClick, until });
  mark('hover and keyboard delete exact visits without navigating, keep focus and draft, and allow a fresh revisit');
  await focusInput();
  await firstChoice('Volume entry 9753', origin + '/volume/9753');
  const {rows: [deleting]} = await historyList(shell, 'Volume entry 9753');
  await js(shell, 'window.electronEmbeddedBrowser.history.remove(' + deleting.id + ')');
  await closed();
  await delay(180);
  await closed();
  assert.ok(await focused());
  if (win !== main) {
    await type('Volume entry');
    await waitFor('visible before window blur', rows => rows.length === 8);
    main.focus();
    await until('main window gains focus',()=>main.isFocused());
    await closed();
    win.focus();
    await until('detached window regains native focus',()=>win.isFocused());
    await delay(100);
    await focusInput();
  }

  await type('no-such-volume-entry-in-this-profile');
  await closed();
  const broadQueryStart = performance.now();
  await type('Volume entry');
  await waitFor('list before tab change', rows => rows.length === 8 && rows.every(url => url.includes('/volume/')));
  metrics.broadSuggestionMilliseconds = Math.round(performance.now() - broadQueryStart);
  await nativeClick(win, '.browser-tabs-add');
  await until('new tab selected', async () => await activeTab() !== originalTab);
  await closed();
  await delay(200);
  assert.equal(await inspect('document.querySelector(' + JSON.stringify(toolbar) + ').value'), '');
  assert.equal(await tabCount(), originalCount + 1);
  const blankLayout = await until('bookmark buttons on new blank tab',async () => {
    const layout = await overlay.layout(); return layout.bookmarkButtons.length && layout;
  });
  if (win !== main) {
    field = home;
    await focusInput();
    await waitFor('centered input in a narrow detached blank tab', rows=>rows.length===8);
    metrics.detachedHomeShape = await checkHome(blankLayout);
    await overlay.screenshot(phase+'-detached-home.png');
    await key(wc,'Escape');
    await closed();
    await checkBlankRemoval(toolbar);
  }
  await focusInput();
  await waitFor('toolbar offers recent visits over the bookmark bar',rows=>rows.length===8);
  assert.deepEqual(await overlay.layout(),blankLayout);
  metrics.blankToolbarShape=await overlay.assertShape(field,'document');
  await firstChoice('Volume entry 4567',origin+'/volume/4567');
  assert.deepEqual(await overlay.layout(),blankLayout);
  await overlay.screenshot(phase+'-bookmarks.png');
  await overlay.clickRow(0,blankLayout.bookmarkButtons);
  await until('candidate captures click over an actual bookmark',()=>!!guestAt('/volume/4567'));
  assert.ok(!guestAt('/bookmarked-'));
  assert.equal(await tabCount(),originalCount+1);
  const titles = phase === 'address-zh' ? ['阅读笔记','参考资料'] : ['Reading notes','Reference'];
  const addedGuest = guestAt('/volume/4567');
  await js(guest,'document.title='+JSON.stringify(titles[0]));
  await js(addedGuest,'document.title='+JSON.stringify(titles[1]));
  await until('both synthetic page titles reach the rail',async () => {
    const labels=await inspect('Array.from(document.querySelectorAll(".browser-tab-title"),el=>el.textContent)');
    return titles.every(title => labels.includes(title));
  });
  const previousSelector = '[data-workspace-tab-id=' + JSON.stringify(originalTab) + ']';
  win.focus();
  wc.focus();
  await until('workspace owns keyboard focus for tab rail', () => win.isFocused() && wc.isFocused());
  async function keyboardFocusOn(selector) {
    if (!await inspect('document.activeElement.matches('+JSON.stringify(selector+':focus-visible')+')')) {
      assert.fail('Expected keyboard focus at '+selector+': '+await focusState());
    }
    const ring=await inspect('(()=>{const css=getComputedStyle(document.activeElement);return [css.outlineWidth,css.outlineStyle,css.outlineOffset]})()');
    assert.deepEqual(ring,['2px','solid','-2px']);
  }
  await inspect('document.querySelector(' + JSON.stringify(previousSelector+' .browser-tab-close') + ').focus()');
  await key(wc,'Tab',['shift']);
  await keyboardFocusOn(previousSelector);
  await key(wc,'Return');
  await until('keyboard reselects original page tab', async () => await activeTab() === originalTab);
  const rail = await inspect(`(() => {
    const tab=document.querySelector('.browser-tab-btn.active');
    const other=document.querySelector('.browser-tab-btn:not(.active)');
    const add=document.querySelector('.browser-tabs-add');
    const navigation=document.querySelector('[data-shell-part="browser-navigation"]');
    const address=navigation.querySelector('.toolbar-browser-input');
    const rect=el=>{const r=el.getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,height:r.height}};
    const describe=el=>{const css=getComputedStyle(el);return {...rect(el),topLeft:css.borderTopLeftRadius,
      topRight:css.borderTopRightRadius,bottomRight:css.borderBottomRightRadius,bottomLeft:css.borderBottomLeftRadius,
      border:css.borderColor,borderWidth:css.borderTopWidth,fill:css.backgroundColor}};
    return {tab:describe(tab),inactive:describe(other),add:describe(add),addName:add.getAttribute('aria-label'),
      rail:rect(tab.parentElement),track:tab.parentElement.offsetHeight-tab.parentElement.clientHeight,
      shell:document.body.dataset.shell,navigation:describe(navigation),address:describe(address),
      hintWeight:Number(getComputedStyle(address,'::placeholder').fontWeight),
      inputWeight:Number(getComputedStyle(address).fontWeight),
      curves:['::before','::after'].map(side=>getComputedStyle(tab,side).backgroundImage!=='none')};
  })()`);
  assert.notEqual(rail.tab.fill,rail.inactive.fill);
  assert.notEqual(rail.address.fill,rail.navigation.fill);
  assert.deepEqual([rail.address.height,rail.inactive.height],[32,28]);
  assert.ok(rail.hintWeight>=600 && rail.hintWeight>rail.inputWeight,'only the URL hint is bold');
  assert.ok(Math.abs(rail.tab.width-rail.inactive.width)<1,'tab widths are independent of titles');
  const immersive = rail.shell === 'omniflow.immersive';
  const radius = immersive ? '8px' : '10px';
  assert.equal(rail.tab.fill,rail.navigation.fill);
  assert.equal(rail.tab.height + rail.track,34);
  assert.ok(Math.abs(rail.tab.y+rail.tab.height-rail.navigation.y)<1,'active tab joins navigation');
  assert.deepEqual(rail.curves,[true,true]);
  assert.deepEqual([rail.add.width,rail.add.height,rail.add.borderWidth],[26,26,'0px']);
  assert.equal(rail.addName,phase==='address-zh' ? '新建浏览器标签' : 'New browser tab');
  for (const corner of ['topLeft','topRight','bottomRight','bottomLeft']) {
    assert.equal(rail.add[corner],'50%');
    assert.equal(rail.tab[corner],corner.startsWith('top') ? radius : '0px');
    assert.equal(rail.inactive[corner],radius);
    assert.equal(rail.navigation[corner],immersive ? '14px' : '0px');
  }
  await overlay.screenshot(phase+'-tabs.png', {
    x:rail.rail.x,y:rail.rail.y,width:Math.min(rail.rail.width,rail.add.x+rail.add.width-rail.rail.x),height:rail.rail.height,
  });
  metrics.tabRail = rail;
  await inspect('Array.from(document.querySelectorAll(".browser-tab-close")).at(-1).focus()');
  await key(wc,'Tab');
  await keyboardFocusOn('.browser-tabs-add');
  await key(wc,'Return');
  await until('keyboard creates a new active tab',async () => await tabCount()===originalCount+2 && await activeTab()!==originalTab);
  mark('tab strip shape, active and inactive styles, native add click and keyboard add/reselection');
  mark('four equal panel corners, capsule field, transparent native backdrop and no displacement of bookmarks, host, live viewport or page scroll');
  mark('native candidate click, native guest outside click, tab change clears prior draft and results');
  await require('./toolbar.cjs').checkBookmarkChrome({ owner:win, wc, js, key, nativeClick, until,
    screenshot:overlay.screenshot, phase, selectToolbarAction, metrics });
  mark('window-scoped browser menu, adjoining toolbars and bookmark folders with expanded and collapsed artwork');

  if (win !== main) {
    // At 450px the same strip should fit ten icons without scrolling, then overflow at 16.
    const overflowCount = 16;
    for (let count=await tabCount(); count<overflowCount; ++count) {
      await inspect('document.querySelector(".browser-tabs-add").click()');
      await until('compact tab added',async () => await tabCount()===count+1);
      if (count+1===10) {
        assert.ok(await inspect(`(() => {
          const list=document.querySelector('.browser-tabs-list');
          const width=list.querySelector('.browser-tab-btn').offsetWidth;
          return list.scrollWidth===list.clientWidth && width<36 && width>20;
        })()`),'tabs keep shrinking after titles disappear');
      }
    }
    await until('last compact tab clear of the add button', () => inspect(`(() => {
      const list=document.querySelector('.browser-tabs-list');
      const current=list.querySelector('.browser-tab-btn.active');
      return list.scrollWidth>list.clientWidth && current.getBoundingClientRect().right<=list.querySelector('.browser-tabs-add').getBoundingClientRect().left;
    })()`));
    // Web pages use a custom hover card, so only internal tabs have a native title.
    assert.ok(await inspect(`Array.from(document.querySelectorAll('.browser-tab-btn')).every(tab=>{
      const title=tab.querySelector('.browser-tab-title');
      return tab.offsetWidth===20 && title.textContent && tab.getAttribute('aria-label')===title.textContent &&
        !title.getClientRects().length && tab.querySelector('.browser-tab-favicon').offsetWidth>0;
    })`),'icon-only tabs retain their full accessible names');
    const last = await activeTab();
    await inspect('document.querySelector(".browser-tab-btn.active").focus()');
    await key(wc,'Tab');
    await keyboardFocusOn('.browser-tab-btn.active .browser-tab-close');
    assert.ok(await inspect(`(() => {
      const close=document.activeElement;
      const icon=close.parentElement.querySelector('.browser-tab-favicon');
      const a=close.getBoundingClientRect(), b=icon.getBoundingClientRect();
      return getComputedStyle(close).opacity==='1' && getComputedStyle(icon).visibility==='hidden' &&
        Math.abs(a.x+a.width/2-b.x-b.width/2)<1 && Math.abs(a.y+a.height/2-b.y-b.height/2)<1;
    })()`),'the close action replaces the favicon in place');
    await key(wc,'Return');
    await until('compact tab closes by keyboard',async () => await tabCount()===overflowCount-1 && await activeTab()!==last);
    mark('equal icon-only tabs, accessible names, sticky add clearance and keyboard close');
  }
}
module.exports = { run };

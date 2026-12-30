/* eslint-env node */
/* eslint-disable @typescript-eslint/no-var-requires */
'use strict';
const assert = require('node:assert/strict');
const { appendFileSync, writeFileSync } = require('node:fs');
const path = require('node:path');
const { app, BrowserWindow, session } = require('electron');

assert.equal(process.env.OMNIFLOW_GUI_FIXTURE_DEPTH, '1');
const output = process.env.ACTIVITY_OUTPUT;
assert.ok(path.isAbsolute(output) && path.basename(path.dirname(output)) === 'omniflow-app' && path.basename(output) === 'archive-personal-reopen');
const log = message => appendFileSync(path.join(output, 'run.log'), message + '\n');
writeFileSync(path.join(output, 'run.log'), '');
app.whenReady().then(async () => {
  session.defaultSession.webRequest.onBeforeRequest({ urls: ['https://*/*', 'http://*/*'] }, (_details, respond) => respond({ cancel: true }));
  const win = new BrowserWindow({ width: 1210, height: 918, useContentSize: true, show: false, webPreferences: { backgroundThrottling: false } });
  const wc = win.webContents;
  wc.on('console-message', details => { if (details.level === 'error') log(details.message); });
  const js = script => wc.executeJavaScript(script);
  const capture = async name => writeFileSync(path.join(output, name + '.png'), (await wc.capturePage()).resize({ width: win.getContentSize()[0] }).toPNG());
  const report = { runtime: process.versions.electron, chrome: process.versions.chrome, samples: [] };
  const layoutsOnly = process.env.LAYOUTS_ONLY === '1';
  if (layoutsOnly) {
    await win.loadFile(path.join(output, 'after.html'));
    await js('measure()');
  }
  for (const revision of (layoutsOnly ? [] : ['before', 'after', 'after', 'before', 'before', 'after'])) {
    await win.loadFile(path.join(output, revision + '.html'));
    const first = await js('measure()');
    assert.equal(first.requests.details, 1);
    await capture(revision);
    report.samples.push({ revision, first, scroll: await js('scrollTest()') });
  }
  const save = () => writeFileSync(path.join(output, layoutsOnly ? 'layouts.json' : 'report.json'), JSON.stringify(report, null, 2));
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
  const layout = async (viewer, mode, width, locale = 'zh-CN', minimum = false, theme = 'dark') => {
    const options = { viewer, mode, locale, minimum, theme };
    win.setContentSize(width, 860);
    await wait(40);
    return js('layout(' + JSON.stringify(options) + ')');
  };
  const press = keyCode => {
    for (const type of ['keyDown', 'keyUp']) wc.sendInputEvent({ type, keyCode });
  };
  const click = async (selector, button = 'left', label) => {
    const point = await js(`(() => {
      const node = [...document.querySelectorAll(${JSON.stringify(selector)})].find(el =>
        (!${JSON.stringify(label)} || el.innerText.trim() === ${JSON.stringify(label)}) && el.offsetWidth);
      if (!node) return;
      const r = node.getBoundingClientRect();
      return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2) };
    })()`);
    assert.ok(point, 'Missing ' + (label || selector) + ': ' + await js('document.body.innerText.slice(-230)'));
    wc.sendInputEvent({ type: 'mouseMove', ...point });
    for (const type of ['mouseDown', 'mouseUp']) wc.sendInputEvent({ type, button, clickCount: 1, ...point });
    await wait(265);
  };
  const card = id => '[data-file-label-node-id="' + id + '"]';
  const open = async id => {
    await js(`window.opened = null; document.querySelector('${card(id)}').focus()`);
    press('Enter');
    await wait(150);
    return js('window.opened');
  };
  const snapshot = async (key, ...args) => {
    log('Layout ' + key);
    const first = await layout(...args);
    await capture(key);
    const limit = key === 'comic-mixed' || key.startsWith('video') ? 8 : key.startsWith('comic') ? 7 : 6;
    report.layouts[key] = { ...first, rows: await js('inspectCards(' + limit + ')') };
    if (['comic-minimum', 'comic-minimum-zh', 'gallery-minimum', 'gallery-narrow'].includes(key)) {
      const nested = key.startsWith('comic') ? 18006 : 38002;
      await js(`document.querySelector('${card(nested)}').scrollIntoView({ block: 'center' })`);
      await wait(120);
      await capture(key + '-nested');
    }
    save();
  };
  report.layouts = {};
  await snapshot('comic', 'comic', 1, 1210);
  await snapshot('comic-mixed', 'comic', 1, 1054);
  report.defaultChapter = await open(18001);
  report.newCollection = await open(18005);
  await click(card(18001), 'right');
  await click('[role=menuitem]', 'left', '浏览章节');
  report.collection = await js('window.opened');
  await js('window.collection = window.opened');
  await js(`document.querySelector('${card(18006)}').scrollIntoView({ block: 'center' })`);
  await wait(140);
  await click(card(18006), 'right');
  await capture('comic-nested-menu');
  await click('[role=menuitem]', 'left', '继续阅读上次章节');
  report.nestedChapter = await js('window.opened');
  await snapshot('chapters', 'chapters', 1, 1210);
  report.chapter = await open(48003);
  for (const viewer of ['comic', 'chapters', 'audio', 'video', 'gallery']) {
    const gallery = viewer === 'gallery';
    if (!['comic', 'chapters'].includes(viewer)) await snapshot(viewer, viewer, 1, 1210);
    await snapshot(viewer + '-en', viewer, 1, 1210, 'en-US', false, 'light');
    await snapshot(viewer + '-narrow', viewer, 1, 320);
    if (gallery) {
      await snapshot('gallery-minimum', viewer, 1, 320, 'en-US', true);
      report.galleryPaging = await js('nextGalleryPage()');
      await capture('gallery-next');
      win.setContentSize(1210, 860);
      report.galleryGrids = {};
      for (const [name, locale] of [['gallery-grid', 'zh-CN'], ['gallery-grid-en', 'en-US']]) {
        log('Layout ' + name);
        await js(`showGalleryGrid('${locale}')`);
        wc.sendInputEvent({ type: 'mouseMove', x: 85, y: 90 });
        await wait(140);
        await capture(name);
        report.galleryGrids[name] = await js('galleryGridState()');
        save();
      }
      continue;
    }
    await snapshot(viewer + '-compact', viewer, 0, 802);
    await snapshot(viewer + '-minimum', viewer, 0, 320, 'en-US', true);
    await snapshot(viewer + '-minimum-zh', viewer, 0, 320, 'zh-CN', true);
    await snapshot(viewer + '-list', viewer, 2, 1000);
    await snapshot(viewer + '-list-en', viewer, 2, 1000, 'en-US');
    await snapshot(viewer + '-list-narrow', viewer, 2, 320, 'en-US');
    await snapshot(viewer + '-list-narrow-zh', viewer, 2, 320);
  }
  wc.setZoomFactor(1.25);
  await snapshot('comic-125', 'comic', 1, 1210, 'en-US');
  wc.setZoomFactor(1);
  await layout('audio', 2, 1000);
  report.selection = await open(8000);
  await capture('selection');
  win.setContentSize(1210, 918);
  await js('showSearch()');
  await wc.insertText('雨夜');
  await new Promise(resolve => setTimeout(resolve, 500));
  await capture('search');
  const searchRows = () => js(`[...document.querySelectorAll('[role=option]')].map(row => {
    const position = row.querySelector('.position');
    return { text: position.textContent, dots: !!row.querySelector('[data-file-label-dots]'),
      below: position.getBoundingClientRect().top >= row.querySelector('.path').getBoundingClientRect().bottom };
  })`);
  const wide = await searchRows();
  assert.deepEqual(wide[0], { text: '第 3 轨 · 12:36', dots: true, below: false });
  assert.equal(wide[1].text, '第 2 轨 · 01:23');
  assert.equal(wide[3].text, '');
  assert.equal(wide[5].text, '');
  win.setContentSize(360, 710);
  await new Promise(resolve => setTimeout(resolve, 200));
  const narrow = await searchRows();
  assert.ok(await js("parseFloat(getComputedStyle(document.querySelector('dialog')).borderRadius) < 30"));
  assert.ok(narrow[0].below && narrow[0].dots);
  await capture('search-narrow');
  for (const keyCode of ['Down', 'Enter']) {
    wc.sendInputEvent({ type: 'keyDown', keyCode });
    wc.sendInputEvent({ type: 'keyUp', keyCode });
  }
  await new Promise(resolve => setTimeout(resolve, 150));
  assert.equal(await js('window.located'), 8001);
  report.search = { wide, narrow, selected: 8001 };
  save();
  await layout('comic', 1, 1210);
  await click(card(18001), 'right');
  await capture('comic-menu');
  await click('[role=menuitem]', 'left', '继续阅读上次章节');
  report.resumeChapter = await js('window.opened');
  save();
  for (const [viewer, id] of [['comic', 18001], ['comic', 18000], ['video', 28000], ['gallery', 38000], ['audio', 8000]]) {
    log('Clear ' + id);
    await layout(viewer, 1, 1210);
    await click(card(id), 'right');
    await click('[role=menuitem]', 'left', '清除我的使用记录');
    if (id === 18001) await capture('clear-confirm');
    // Never mistake the preceding operation's toast for the new confirmation.
    for (let i = 0; i < 35 && await js('!!document.querySelector(".semi-toast")'); i++) await wait(100);
    assert.equal(await js('document.querySelectorAll(".semi-toast").length'), 0);
    await click('.app-compact-confirm button', 'left', '清除');
    await wait(180);
    report.clears ??= [];
    const rows = await js('inspectCards(2)');
    const feedback = await js(`[...document.querySelectorAll('.semi-toast')].filter(el =>
      el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })).map(el => el.innerText.trim())`);
    report.clears.push({ id, row: rows.find(row => row.id === id), controls: await js('window.controls'), feedback });
    await capture('cleared-' + id);
    if (id === 18001) report.afterClear = await open(id);
    save();
  }
  await layout('chapters', 1, 1210);
  report.clearedChapter = (await js('inspectCards(4)'))[3];
  save();
  app.exit(0);
}).catch(error => { log(error.stack); app.exit(1); });

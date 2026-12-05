'use strict';
const assert = require('node:assert/strict');
const { BrowserWindow } = require('electron');

async function run({ main, phase, origin, enterBrowser, thirdLibraryWindow, js, click, visible, fill, until, key, navigate,
  historyList, openHistory, clearRange, mark }) {
  const owner = main.webContents;
  const query = 'library-scope';
  const common = origin + '/library-scope/common';
  const winOnly = origin + '/library-scope/win';
  const otherOnly = origin + '/library-scope/other';
  const winUrls = [common, winOnly], otherUrls = [common, otherOnly];
  const list = wc => historyList(wc, query);
  const bridge = 'window.electronEmbeddedBrowser.history';
  const search = '[data-history-tab] input[type=search]';
  const field = '[data-browser-address-field=new-tab]';
  const suggestions = '[data-address-surface=document] [role=option]';
  const equalUrls = (actual, expected) => actual.length === expected.length && expected.every(url => actual.includes(url));

  async function commit(wc, url) {
    await click(wc, '.browser-tabs-add');
    await navigate(wc, url);
    await until('committed ' + url, async () => (await list(wc)).rows.some(row => row.url === url));
  }
  async function expectHistory(wc, expected) {
    await until('visible library history rows', async () => {
      const urls = await js(wc, '[...document.querySelectorAll(".history-open")].filter(el=>el.getClientRects().length).map(el=>el.title)');
      return equalUrls(urls, expected) && (urls.length > 0 || await visible(wc,'.history-list .site-empty button'));
    });
    assert.ok(equalUrls((await list(wc)).rows.map(row => row.url), expected));
  }
  async function historyPage(wc, expected) {
    await click(wc, '.browser-tabs-add');
    await openHistory(wc);
    await fill(wc, search, query);
    await expectHistory(wc, expected);
  }
  async function addressResults(wc, expected, needle = query) {
    BrowserWindow.fromWebContents(wc).focus();
    wc.focus();
    await click(wc, '.browser-tabs-add');
    await fill(wc, field, needle);
    await until('painted address suggestions', async () => {
      const urls = await js(wc, '[...document.querySelectorAll(' + JSON.stringify(suggestions + ' .address-suggestion-url') + ')].map(el=>el.textContent)');
      return equalUrls(urls, expected);
    });
  }
  async function switchLibrary(id) {
    const name = id === 602 ? 'Fixture Win' : 'Fixture Other';
    assert.ok(id === 602 || id === 603);
    await js(owner, 'location.hash="/libraries"');
    const card = '[title="' + name + '"][tabindex]';
    await until('library card ' + name, () => visible(owner, card));
    await js(owner, 'document.querySelector(' + JSON.stringify(card) + ').dispatchEvent(new MouseEvent("dblclick",{bubbles:true}))');
    await until('selected library route', () => js(owner, 'location.hash===' + JSON.stringify('#/libraries/' + id)));
    await enterBrowser(owner);
  }
  async function stale(wc, operation) {
    assert.equal(await js(wc, bridge + '.' + operation + '.then(()=>true,()=>false)'), false, 'operation from the previous library expired');
  }

  if (phase === 'scope-setup') {
    await commit(owner, common);
    await commit(owner, winOnly);
    const tabId = await js(owner, "document.querySelector('.browser-tab-btn.active').dataset.workspaceTabId");
    const winView = await until('Win page in the main window', () => main.contentView.children.find(
      view => view.getVisible() && view.webContents.getURL() === winOnly,
    ));
    const winPage = winView.webContents;
    await js(winPage, `(() => {
      document.body.style.height = '4000px';
      const draft = document.createElement('textarea');
      draft.id = 'retained-draft';
      document.body.prepend(draft);
      draft.value = 'Unsaved fixture edit';
      window.scrollTo(0, 420);
    })()`);
    await historyPage(owner, winUrls);
    await addressResults(owner, winUrls);
    const preview = await js(owner, bridge + '.previewClear("all")');
    assert.equal(preview.count, 2);
    const [suggestion] = await js(owner, bridge + '.suggest(' + JSON.stringify(common) + ')');
    const oldClear = 'clear(' + JSON.stringify(preview.token) + ')';
    const oldRemove = 'removeSuggestion(' + JSON.stringify(suggestion.removeToken) + ')';
    const peer = await thirdLibraryWindow(main);
    await historyPage(peer, []);
    await commit(peer, common);
    await commit(peer, otherOnly);
    await historyPage(peer, otherUrls);
    await addressResults(peer, otherUrls);
    await historyPage(peer, otherUrls);

    // Two full windows now show library 603. Keep the peer's history page open
    // while the first window deletes the shared URL from its address bar.
    await switchLibrary(603);
    assert.equal(winPage.isDestroyed(), false);
    assert.ok(!main.contentView.children.includes(winView) || !winView.getVisible());
    await historyPage(owner, otherUrls);
    await stale(owner, oldClear);
    await stale(owner, oldRemove);
    await addressResults(owner, [common], common);
    await key(owner, 'Down');
    await until('common URL explicitly selected', () => js(owner,
      'document.querySelector(' + JSON.stringify(suggestions + '[aria-selected=true] .address-suggestion-url') + ')?.textContent===' + JSON.stringify(common)));
    await key(owner, 'Delete', ['shift']);
    await expectHistory(peer, [otherOnly]);
    await commit(owner, common);
    await expectHistory(peer, otherUrls);
    await switchLibrary(602);
    await click(owner, '.browser-tab-btn[data-workspace-tab-id="' + tabId + '"]');
    await until('same native Win view is attached again', () => main.contentView.children.includes(winView) && winView.getVisible());
    assert.deepEqual(await js(winPage, "[document.querySelector('#retained-draft')?.value, window.scrollY]"),
      ['Unsaved fixture edit', 420]);
    mark('same live guest, draft and scroll restored after a two-library round trip');
    await stale(owner, oldClear);
    await stale(owner, oldRemove);
    await historyPage(owner, winUrls);
    await addressResults(owner, winUrls);
    mark('exact URL suggestion removal, same-library live changes, cross-library isolation, expired switch credentials, switch back');
    return;
  }

  assert.equal(phase, 'scope-restart');
  await historyPage(owner, winUrls);
  await addressResults(owner, winUrls);
  const peer = await thirdLibraryWindow(main);
  await historyPage(peer, otherUrls);
  await addressResults(peer, otherUrls);
  await historyPage(peer, otherUrls);
  const theirs = (await list(peer)).rows.find(row => row.url === common);
  assert.equal(await js(owner, bridge + '.remove(' + theirs.id + ')'), 0);
  await historyPage(owner, winUrls);
  const ours = (await list(owner)).rows.find(row => row.url === common);
  await js(owner, 'document.querySelector(' + JSON.stringify('.history-open[data-visit-id="' + ours.id + '"]') + ').focus()');
  await key(owner, 'Delete');
  await expectHistory(owner, [winOnly]);
  await expectHistory(peer, otherUrls);
  assert.equal((await js(owner, bridge + '.previewClear("all")')).count, 1);
  const prompt = await clearRange(owner, 'all');
  assert.match(prompt,/1 visit\b/);
  await expectHistory(owner, []);
  await expectHistory(peer, otherUrls);
  assert.deepEqual(await js(owner,bridge+'.suggest("")'), []);
  await switchLibrary(603);
  await historyPage(owner, otherUrls);
  await addressResults(owner, otherUrls);
  mark('both library scopes survive restart, foreign row ID is inert, row deletion and all-time clear affect one library only');
}

module.exports = { run };

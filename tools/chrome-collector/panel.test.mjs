import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test, vi } from 'vitest';
import { parse, parseFragment } from 'parse5';
import { bindImageDrop, readDroppedImage } from '../../chrome-extension/panel-drop.js';
import { messages, panelLanguage } from '../../chrome-extension/panel-i18n.js';
import { changedFolder, createSession, dropCommand, inProgress, taskAction, taskCounts } from '../../chrome-extension/panel-session.js';

function descendants(node) {
  return [node, ...(node.childNodes ?? []).flatMap(descendants)];
}
const attribute = (node, key) => node.attrs?.find(attr => attr.name === key)?.value;
const parseImages = html => descendants(parseFragment(html)).filter(node => node.tagName === 'img').map(node => attribute(node, 'src'));
function transfer({ html = '', url = '', text = '', files = [] }) {
  const parts = { 'text/plain': text, 'text/html': html, 'text/uri-list': url };
  return { files, getData: key => parts[key] };
}
const image = options => readDroppedImage(transfer(options), parseImages);

test('one HTML image takes precedence over the linked page, without loading the source', () => {
  const url = 'https://site.invalid/article';
  const html = '<a href="https://site.invalid/article"><img src="https://images.invalid/render?id=5&amp;w=8"></a>';
  const result = image({ html, url, text: url });
  assert.deepEqual(result, { source: 'https://images.invalid/render?id=5&w=8' });
  const placed = { libraryId: 15, parentId: 28, libraryName: 'Example', path: '/Folder' };
  assert.deepEqual(dropCommand(result, placed), { type: 'save', libraryId: 15, parentId: 28, ...result });
  assert.deepEqual(dropCommand(result), { type: 'stage', ...result });
});

test('URI list needs a supported extension, a single source and no conflicting representation', () => {
  const url = 'https://images.invalid/sample.WEbP?size=1';
  assert.deepEqual(image({ url: '#comment\r\n' + url, text: url }), { source: url });
  for (const option of [
    { url: 'https://site.invalid/post?name=x.jpg' }, { url: 'https://site.invalid/post' },
    { url: 'https://images.invalid/a.svg' }, { text: url }, { url, text: 'https://images.invalid/b.jpg' },
    { url, files: [{}] }, { url, html: '<a href="https://site.invalid/">plain link</a>' },
    { url, html: '<img src="blob:https://site.invalid/temporary">' }, { html: '<img src="/private">' },
    { html: '<img src="https://user@site.invalid/pic">' }, { html: '<img src="data:image/png,fixture">' },
    { html: '<img src="file:///local">' }, { html: '<img src="javascript:void(0)">' },
    { url, html: ' '.repeat(256 * 1024 + 1) },
  ]) assert.deepEqual(image(option), { error: 'unsupportedDrop' });
  for (const option of [{ url: url + '\n' + url }, { files: [{}, {}] }, { html: '<img><img>' }]) {
    assert.deepEqual(image(option), { error: 'singleImage' });
  }
});

test('landing point is taken from drop, not hover or a previous pin', () => {
  const events = {};
  const root = { addEventListener: (name, fn) => { events[name] = fn; }, classList: new Set() };
  const destination = { libraryId: 11, parentId: 14 };
  const row = { destination, classList: { add() {}, remove() {} } };
  const input = { preventDefault() {}, dataTransfer: transfer({ url: 'https://images.invalid/a.png' }) };
  const results = [];
  bindImageDrop(root, (image, target) => results.push(dropCommand(image, target)));
  events.dragover({ ...input, target: { closest: () => row } });
  events.drop({ ...input, target: { closest: () => null } });
  events.drop({ ...input, target: { closest: () => row } });
  assert.deepEqual(results.map(result => result.type), ['stage', 'save']);
  assert.equal(results[1].parentId, 14);
});

test('drag preview waits on the same folder and restores nested branches without changing the drop target', () => {
  vi.useFakeTimers();
  try {
    const events = {}, changes = [], saved = [];
    const classList = { add() {}, remove() {} };
    const root = { addEventListener: (key, fn) => { events[key] = fn; }, contains: () => false, classList };
    const folder = id => ({
      classList, destination: { libraryId: 9, parentId: id },
      previewFolder() { changes.push(id); return () => changes.push(-id); },
    });
    const a = folder(12), b = folder(13);
    const drag = (row, types = ['text/uri-list']) => ({
      target: { closest: () => row }, preventDefault() {},
      dataTransfer: { ...transfer({ url: 'https://images.invalid/a.png' }), types },
    });
    bindImageDrop(root, (source, target) => saved.push(dropCommand(source, target)));
    events.dragover(drag(b));
    vi.advanceTimersByTime(490);
    events.dragenter(drag(a));
    vi.advanceTimersByTime(250);
    events.dragover(drag(a));
    assert.deepEqual(changes, []);
    vi.advanceTimersByTime(250);
    events.dragenter(drag(b, ['text/html']));
    vi.advanceTimersByTime(500);
    assert.deepEqual(changes, [12, 13]);
    assert.deepEqual(saved, []);
    events.drop(drag(b));
    events.dragend();
    assert.deepEqual(changes, [12, 13, -13, -12]);
    assert.deepEqual(saved, [{ type: 'save', libraryId: 9, parentId: 13, source: 'https://images.invalid/a.png' }]);
    events.dragover(drag(a));
    events.dragleave({ relatedTarget: null });
    vi.advanceTimersByTime(500);
    events.dragover(drag(b, ['Files', 'text/html']));
    vi.advanceTimersByTime(500);
    events.dragend();
    assert.equal(changes.length, 4);
  } finally {
    vi.useRealTimers();
  }
});

const online = { ok: true, connected: true, connectionId: 'example', recent: [], tasks: [] };
const offline = { ok: true, connected: false, recent: [], tasks: [] };
function harness(send) {
  const sent = [], notices = [], snapshots = [], busy = [];
  const session = createSession(message => {
    sent.push(message);
    return send(message);
  }, next => snapshots.push(next), code => notices.push(code), type => busy.push(type));
  return { ...session, sent, notices, snapshots, busy };
}
function deferred() {
  let resolve;
  const promise = new Promise(done => { resolve = done; });
  return { promise, resolve };
}

test('opening only reads state, disconnected actions never pick a target or issue a save', async () => {
  const s = harness(() => ({ ...offline, pending: { id: 'pending' } }));
  await s.sync('refresh', { resolve: true });
  assert.deepEqual(s.sent, [{ type: 'refresh', resolve: true }]);
  assert.equal(await s.execute('save', { libraryId: 2, parentId: 7, id: 'pending' }), false);
  assert.equal(s.notices.at(-1), 'notConnected');
  assert.ok(!s.sent.some(message => message.type === 'save' || message.type === 'connect'));
  await s.execute('discard', { id: 'pending' });
  assert.deepEqual(s.sent.at(-2), { type: 'discard', id: 'pending' });
});

test('a lost save acknowledgment and repeated gestures do not replay a pending ID', async () => {
  const save = deferred();
  const state = deferred();
  const s = harness(({ type }) => {
    if (type === 'save') return save.promise;
    if (type === 'state') return state.promise;
    return { ...online, pending: { id: 'one' } };
  });
  await s.sync('refresh');
  const fields = { id: 'one', libraryId: 12, parentId: 34 };
  const attempt = s.execute('save', fields);
  assert.equal(await s.execute('save', fields), false);
  void s.sync();
  save.resolve({ ok: false, error: 'timeout' });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(s.sent.at(-1).type, 'state');
  assert.equal(await s.execute('save', fields), false);
  state.resolve({ ...online, tasks: [{ state: 'unknown' }] });
  assert.equal(await attempt, false);
  assert.deepEqual(s.sent, [{ type: 'refresh' }, { ...fields, type: 'save', connectionId: 'example' }, { type: 'state' }]);
  assert.equal(s.snapshots.at(-1).tasks[0].state, 'unknown');
  assert.equal(s.notices.at(-1), 'timeout');
});

test('a reset notification cannot replace the exact failure from the in-flight refresh', async () => {
  for (const error of ['desktopOffline', 'notSignedIn', 'versionMismatch', 'sessionChanged']) {
    const pending = deferred();
    const s = harness(({ type }) => type === 'connect' ? online : type === 'refresh' ? pending.promise : offline);
    await s.execute('connect');
    const refresh = s.sync('refresh');
    void s.sync();
    pending.resolve({ ok: false, error });
    await refresh;
    assert.deepEqual(s.sent.map(m => m.type), ['connect', 'refresh', 'state']);
    assert.equal(s.notices.at(-1), error);
    assert.equal(s.snapshots.at(-1).connected, false);
  }
});

test('disconnect clears sensitive rows immediately and supersedes a delayed success', async () => {
  const pending = deferred(), closing = deferred();
  const s = harness(({ type }) => type === 'connect' ? online : type === 'disconnect' ? closing.promise : pending.promise);
  await s.execute('connect');
  const refresh = s.sync('refresh');
  const disconnect = s.execute('disconnect');
  assert.equal(s.snapshots.at(-1).connected, false);
  assert.deepEqual(s.sent.at(-1), { type: 'disconnect', connectionId: 'example' });
  pending.resolve({ ...online, tasks: [{ state: 'saved' }] });
  closing.resolve(offline);
  await Promise.all([refresh, disconnect]);
  assert.ok(s.snapshots.slice(1).every(snapshot => !snapshot.connected && !snapshot.tasks.length));
});

test('only confirmed saves can be located and uncertain outcomes need explicit checks', () => {
  const tasks = ['queued', 'reading', 'uploading', 'saved', 'unknown', 'failed', 'cancelled'].map(state => ({ state }));
  assert.deepEqual(tasks.map(inProgress), [true, true, true, false, false, false, false]);
  assert.deepEqual(tasks.map(taskAction), ['cancel', 'cancel', 'cancel', 'locate', 'recheck', null, null]);
  assert.deepEqual(taskCounts(tasks), { saved: 1, active: 3, attention: 2, cancelled: 1 });
});

test('panel template labels, accessible names and placeholders exist in both locales', async () => {
  const html = await readFile(new URL('../../chrome-extension/panel.html', import.meta.url), 'utf8');
  const nodes = descendants(parse(html));
  const zh = panelLanguage('zh-CN'), en = panelLanguage('en-US');
  const variables = value => value.match(/\{\w+\}/g)?.sort() ?? [];
  for (const pair of Object.values(messages)) {
    assert.equal(pair.length, 2);
    assert.deepEqual(variables(pair[0]), variables(pair[1]));
    assert.ok(pair.every(value => value.trim()));
  }
  for (const node of nodes) {
    const key = attribute(node, 'data-t') ?? attribute(node, 'data-label');
    if (key) {
      assert.ok(Object.hasOwn(messages, key), key);
      assert.equal(zh.t(key), messages[key][0]);
      assert.equal(en.t(key), messages[key][1]);
    }
    if (node.tagName === 'script') assert.equal(attribute(node, 'src'), 'panel.js');
    assert.ok(!node.attrs?.some(attr => attr.name.startsWith('on')));
  }
  assert.equal(zh.t('unexpected'), messages.internalError[0]);
  assert.equal(en.t('constructor'), messages.internalError[1]);
});

test('image size and format guidance appears in the relevant error only', async () => {
  const html = await readFile(new URL('../../chrome-extension/panel.html', import.meta.url), 'utf8');
  const labels = descendants(parse(html)).map(node => attribute(node, 'data-t')).filter(Boolean);
  for (const locale of ['zh-CN', 'en-US']) {
    const { t } = panelLanguage(locale);
    assert.doesNotMatch(labels.map(key => t(key)).join(' '), /MiB|PNG|公开图片|public image/i);
    assert.match(t('tooLarge'), /25 MiB/);
    assert.match(t('notImage'), /PNG/);
  }
});

test('only renamed, moved or invalidated destinations require refreshing the selected library tree', () => {
  const target = { libraryId: 11, parentId: 21, libraryName: 'Library', path: '/Folder' };
  const prior = { ...online, target, recent: [target] };
  const moved = { ...target, path: '/Other/Folder' };
  const refreshed = { ...online, target: moved, recent: [moved] };
  assert.equal(changedFolder(prior, refreshed, 11), moved);
  assert.equal(changedFolder(prior, refreshed, 12), undefined);
  assert.equal(changedFolder(prior, { ...prior, tasks: [{ state: 'uploading' }] }, 11), undefined);
  assert.equal(changedFolder(prior, { ...online, recent: [target] }, 11), undefined);
  assert.equal(changedFolder(prior, { ...online, notice: 'targetInvalid' }, 11), target);
  assert.equal(changedFolder(prior, { ...refreshed, connectionId: 'new' }, 11), undefined);
});

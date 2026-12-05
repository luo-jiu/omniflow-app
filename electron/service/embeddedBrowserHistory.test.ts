import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import sqlite3 from 'sqlite3';
import type { WebContents } from 'electron';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { EmbeddedBrowserHistory } from './embeddedBrowserHistory';
import { BrowserHistoryStore } from './embeddedBrowserHistoryStore';
import { browserHistoryUrl } from '../../src/shared/browser-history-url';

const account = { username: 'one', id: 71, token: 'synthetic-a' };
const other = { ...account, id: 72, token: 'synthetic-b' };
const backend = 'http://example.test/api';
const page = 'https://site.test/p?q=1';
const library = 602;
const alternateLibrary = 708;
const workspaceUrl = (id: number | null) => 'file:///synthetic-workspace/index.html#' + (id === null ? '/libraries' : '/libraries/' + id);
const nativeOwner = (libraryId: number | null = library) => ({
  isDestroyed: () => false, mainFrame: { detached: false, url: workspaceUrl(libraryId), send: vi.fn() },
} as unknown as WebContents);

function setRoute(owner: WebContents, libraryId: number | null) {
  Object.assign(owner.mainFrame, { url: workspaceUrl(libraryId) });
}
const jobs: (() => Promise<void>)[] = [];
afterEach(async () => { while (jobs.length) await jobs.pop()!(); });

async function fixture() {
  const dir = await mkdtemp(path.join(tmpdir(), 'omniflow-history-test-'));
  const store = new BrowserHistoryStore(() => path.join(dir, 'history.sqlite3'));
  const history = new EmbeddedBrowserHistory(store, backend);
  jobs.push(() => rm(dir, { recursive: true, force: true }), () => history.close());
  const owner = nativeOwner();
  history.bind(owner, account);
  return { dir, store, history, owner };
}

describe('browser visit URL privacy', () => {
  it.each([
    'file:///tmp/fixture', 'about:blank', 'https://name:pw@site.test/', 'https://name@site.test/',
    '/relative', 'https://site.test/?X-Amz-Signature=abc', 'https://site.test/?OSSAccessKeyId=x&Signature=y',
    'https://site.test/?q-signature=x', 'https://site.test/?sv=v&se=now&sig=a',
    'https://site.test/?policy=x&Key-Pair-Id=q&Signature=y', 'https://site.test/auth/callback',
    'https://site.test/oidc/callback?state=x', 'https://site.test/custom?code=1&state=2',
    'https://site.test/login/oauth2/code/google?code=x', 'https://site.test/#?access_token=abc', 'https://site.test/#!/auth/complete?code=x',
    'https://site.test/#/download?x-goog-signature=x', 'https://site.test/#access_token=x',
  ])('drops %s before storage', url => { expect(browserHistoryUrl(url)).toBeNull(); });

  it('keeps content paths, meaningful parameters and hash routes while folding scroll anchors', () => {
    for (const suffix of ['/?q=Hello&code=offer&sign=leo', '/watch?v=2&t=10', '/#/a?q=y', '/#!/a']) {
      expect(browserHistoryUrl('https://site.test' + suffix)?.url).toBe('https://site.test' + suffix);
    }
    expect(browserHistoryUrl(page + '#chapter')?.url).toBe(page);
    expect(browserHistoryUrl(page + '#/books#chapter')?.url).toBe(page + '#/books');
  });
});

describe('main-owned browser history', () => {
  it('orders native commits and late metadata, and never revives a removed record', async () => {
    const { owner, history } = await fixture();
    const recorder = history.createRecorder(owner);
    recorder.commit(page, true);
    const firstIcon = recorder.favicon(page)!;
    recorder.commit(page + '#chapter', true);
    recorder.commit(page + '0', true);
    recorder.title(page, 'stale');
    firstIcon('local pixels');
    recorder.commit(page, true);
    recorder.title(page, 'Revisit');
    const { rows } = await history.list(owner);
    expect(rows.map(r => [r.url, r.title, r.iconUrl])).toEqual([[page, 'Revisit', ''], [page + '0', '', ''], [page, '', 'local pixels']]);
    const lateIcon = recorder.favicon(page)!;
    expect(await history.remove(owner, rows[0].id)).toBe(1);
    recorder.title(page, 'too late'); lateIcon('late'); recorder.commit(page, true);
    expect((await history.list(owner)).rows).toHaveLength(2);
  });

  it('rejects queued queries, clear tickets, events and metadata after a shared session is replaced', async () => {
    const { owner, history } = await fixture();
    const peer = nativeOwner();
    history.bind(peer, account);
    const recorder = history.createRecorder(peer);
    recorder.commit(page, true);
    const { token } = await history.previewClear(owner, 'all');
    const queued = history.list(peer);
    history.bind(owner, other);
    await expect(queued).rejects.toThrow();
    recorder.commit(page + '2', true); recorder.title(page, 'old');
    expect((await history.list(owner)).rows).toHaveLength(0);
    await expect(history.clear(owner, token)).rejects.toThrow();
    history.bind(owner, account);
    recorder.commit(page + '3', true);
    expect((await history.list(owner)).rows.map(row => row.url)).toEqual([page]);
    history.bind(owner, null);
    await expect(history.list(owner)).rejects.toThrow();
  });

  it('arms an early-created tab only at a new main-frame navigation in its first bound session', async () => {
    const { history } = await fixture();
    const late = nativeOwner();
    const recorder = history.createRecorder(late);
    recorder.start();
    history.bind(late, account);
    recorder.commit(page, true);
    recorder.title(page, 'pending anonymous page');
    expect((await history.list(late)).rows).toEqual([]);
    recorder.start();
    recorder.commit(page, true);
    expect((await history.list(late)).rows).toHaveLength(1);
    history.bind(late, null);
    history.bind(late, other);
    recorder.start();
    recorder.commit(page + '2', true);
    expect((await history.list(late)).rows).toEqual([]);
  });

  it('isolates stored visits, address suggestions and mutations between libraries and preserves legacy rows', async () => {
    const { history, owner, store } = await fixture();
    const peer = nativeOwner(alternateLibrary);
    history.bind(peer, account);
    const legacyScope = JSON.stringify([backend, account.id]);
    const legacy = await store.insert(legacyScope, page, 'site.test', Date.now(), 'Account-only visit', '');
    history.createRecorder(owner).commit(page, true, 'First workspace');
    history.createRecorder(peer).commit(page, true, 'Other workspace');
    const [first] = (await history.list(owner)).rows;
    const [second] = (await history.list(peer)).rows;
    expect((await history.suggest(owner, '')).map(row => row.title)).toEqual(['First workspace']);
    expect((await history.list(peer)).rows.map(row => row.title)).toEqual(['Other workspace']);
    expect(await history.suggest(peer, 'First workspace')).toEqual([]);
    expect(await history.remove(owner, second.id)).toBe(0);
    expect(await history.remove(owner, legacy)).toBe(0);
    const [choice] = await history.suggest(peer, '');
    expect(await history.removeSuggestion(peer, choice.removeToken)).toBe(1);
    expect((await history.list(owner)).rows.map(row => row.id)).toEqual([first.id]);
    history.createRecorder(peer).commit(page, true, 'Second visit');
    const ticket = await history.previewClear(owner, 'all');
    expect(ticket.count).toBe(1);
    expect(await history.clear(owner, ticket.token)).toBe(1);
    expect((await history.suggest(peer, '')).map(row => row.title)).toEqual(['Second visit']);
    expect((await store.list(legacyScope, {})).rows.map(row => row.id)).toEqual([legacy]);
  });

  it('expires queued work, tickets and recorder metadata across a library switch and switch back', async () => {
    const { history, owner } = await fixture();
    const peer = nativeOwner();
    history.bind(peer, account);
    const stale = history.createRecorder(owner);
    stale.commit(page, true, 'Original visit');
    const pixels = stale.favicon(page)!;
    const [choice] = await history.suggest(owner, '');
    const preview = await history.previewClear(owner, 'all');
    const query = history.list(owner);
    const deletion = history.removeSuggestion(owner, choice.removeToken);
    const nextPage = page + '2';
    stale.commit(nextPage, true);
    // Navigation can invalidate the old library before the new hash commits.
    history.setLibrary(owner, alternateLibrary);
    history.bind(owner, account);
    await expect(query).rejects.toThrow('session expired');
    await expect(deletion).rejects.toThrow('session expired');
    await expect(history.list(owner)).rejects.toThrow('session expired');
    setRoute(owner, alternateLibrary);
    expect((await history.list(owner)).rows).toEqual([]);
    expect((await history.list(peer)).rows.map(row => row.title)).toEqual(['Original visit']);
    history.createRecorder(owner).commit(page, true, 'Second workspace');
    stale.start(); stale.commit(page, true); stale.title(page, 'Late title'); pixels('Late icon');
    expect((await history.suggest(owner, '')).map(row => row.title)).toEqual(['Second workspace']);
    setRoute(owner, library);
    // A committed route can also precede the main-process library notification.
    await expect(history.list(owner)).rejects.toThrow('session expired');
    history.setLibrary(owner, library);
    await expect(history.removeSuggestion(owner, choice.removeToken)).rejects.toThrow('selection expired');
    await expect(history.clear(owner, preview.token)).rejects.toThrow('selection expired');
    stale.start(); stale.commit(nextPage, true); pixels('Late icon');
    expect((await history.list(owner)).rows.map(row => [row.title, row.iconUrl])).toEqual([['Original visit', '']]);
  });

  it('discards an in-flight database response if the workspace route changed before the result arrives', async () => {
    const { history, owner, store } = await fixture();
    history.createRecorder(owner).commit(page, true, 'Private to original library');
    let started!: () => void;
    let resume!: () => void;
    const reading = new Promise<void>(resolve => { started = resolve; });
    const held = new Promise<void>(resolve => { resume = resolve; });
    const list = store.list.bind(store);
    vi.spyOn(store, 'list').mockImplementationOnce(async (...args) => {
      const result = await list(...args);
      started();
      await held;
      return result;
    });
    const query = history.list(owner);
    await reading;
    setRoute(owner, alternateLibrary);
    resume();
    await expect(query).rejects.toThrow('session expired');
  });

  it('requires a library to read or record and retains library-less account identity for peer sign-out', async () => {
    const { history, owner } = await fixture();
    const listWindow = nativeOwner(null);
    history.bind(listWindow, account);
    const anonymousTab = history.createRecorder(listWindow);
    anonymousTab.commit(page, true);
    expect(history.hasSession(listWindow)).toBe(false);
    await expect(history.suggest(listWindow, '')).rejects.toThrow('session expired');
    await expect(history.previewClear(listWindow, 'all')).rejects.toThrow('session expired');
    setRoute(listWindow, alternateLibrary);
    const early = history.createRecorder(listWindow);
    early.start();
    history.setLibrary(listWindow, alternateLibrary);
    early.commit(page, true, 'Started before library bind');
    anonymousTab.start(); anonymousTab.commit(page + '2', true);
    expect((await history.list(listWindow)).rows).toEqual([]);
    early.start(); early.commit(page, true, 'Started in library');
    expect((await history.list(listWindow)).rows.map(row => row.title)).toEqual(['Started in library']);
    setRoute(listWindow, null);
    history.setLibrary(listWindow, null);
    history.bind(listWindow, null);
    expect(history.hasSession(owner)).toBe(false);
    history.setLibrary(owner, library);
    await expect(history.list(owner)).rejects.toThrow('session expired');
  });

  it('uses inclusive time bounds and an insertion watermark even when multiple windows act in the same millisecond', async () => {
    const { owner, history, store } = await fixture();
    const time = Date.now();
    const scope = JSON.stringify([backend, account.id, library]);
    await store.insert(scope, page, 'site.test', time - 3_600_100, '', '');
    await store.insert(scope, page, 'site.test', time - 100, '', '');
    const before = await history.previewClear(owner, 'hour');
    expect(before.count).toBe(1);
    await store.insert(scope, page, 'site.test', time - 100, 'later insertion', '');
    expect(await history.clear(owner, before.token)).toBe(1);
    expect((await history.list(owner)).rows.map(row => row.title)).toEqual(['later insertion', '']);
    await expect(history.clear(owner, before.token)).rejects.toThrow();
  });

  it('searches decoded URL text, literal punctuation and partial titles or domains across stable page boundaries', async () => {
    const { owner, history, store } = await fixture();
    const scope = JSON.stringify([backend, account.id, library]);
    const now = Date.now();
    for (let i = 0; i < 106; i++) {
      await store.insert(scope, new URL('https://archive.example/专题/' + i + '?q=foo%26bar').href,
        'archive.example', now, 'Chapter ' + i, '');
    }
    const first = await history.list(owner, { query: '专题/' });
    expect(first.rows).toHaveLength(100);
    expect(first.rows[0].title).toBe('Chapter 105');
    await store.insert(scope, 'https://site.test/专题/updated', 'site.test', now + 1, 'New', '');
    const next = await history.list(owner, { query: '专题/', cursor: first.nextCursor });
    expect(next.rows.map(row => row.title)).toEqual(['Chapter 5', 'Chapter 4', 'Chapter 3', 'Chapter 2', 'Chapter 1', 'Chapter 0']);
    expect(next.nextCursor).toBeNull();
    for (const query of ['ARCHIVE.', 'ter 1', 'foo&bar', '%26']) expect((await history.list(owner, { query })).rows.length).toBeGreaterThan(0);
    expect((await history.list(owner, { query: '%_wildcard' })).rows).toEqual([]);
  });

  it('suggests recent distinct URLs with address prefixes before literal title and URL substrings', async () => {
    const { store, history, owner } = await fixture();
    const scope = JSON.stringify([backend, account.id, library]);
    const now = Date.now();
    const record = (url: string, title: string, at: number, target = scope) =>
      store.insert(target, new URL(url).href, new URL(url).host, at, title, '');
    const site = 'https://archive.example/专题/';
    await record(site, 'Old heading', now - 3000);
    const newest = await record(site, 'New heading', now - 2000);
    await record('https://www.archive.example/index', 'WWW site', now - 2500);
    await record('https://example.test/books/archive', 'A book', now - 1000);
    await record('https://example.test/story', 'The archive', now);
    await record('https://archive.example/expired', 'Expired', now - 91 * 86400000);
    await record('https://archive.example/private', 'Other account', now, JSON.stringify([backend, other.id, library]));
    expect((await history.suggest(owner, 'ARCHIVE')).map(row => row.title)).toEqual(['New heading', 'WWW site', 'The archive', 'A book']);
    expect(await history.suggest(owner, 'archive.example/专题')).toEqual([
      { url: new URL(site).href, title: 'New heading', iconUrl: '', removeToken: expect.any(String) },
    ]);
    expect((await history.suggest(owner, 'https://archive.example/index'))[0]?.title).toBe('WWW site');
    expect((await history.suggest(owner, 'old heading'))[0]?.title).toBe('Old heading');
    expect((await history.suggest(owner, '  ')).map(row => row.title)).toEqual(['The archive', 'A book', 'New heading', 'WWW site']);
    expect(await history.suggest(owner, '%_')).toEqual([]);
    expect(await history.suggest(owner, 'a'.repeat(2049))).toEqual([]);
    await history.remove(owner, newest);
    expect((await history.suggest(owner, 'archive')).map(row => row.title)).toEqual(['WWW site', 'Old heading', 'The archive', 'A book']);
    const pending = history.suggest(owner, 'archive');
    history.bind(owner, other);
    await expect(pending).rejects.toThrow();
    expect((await history.suggest(owner, '')).map(row => row.title)).toEqual(['Other account']);
  });

  it('removes all visits to the exact suggested URL through the click and preserves later visits', async ({ onTestFinished }) => {
    const clock = vi.spyOn(Date, 'now').mockReturnValue(Date.now());
    onTestFinished(() => clock.mockRestore());
    const { history, owner } = await fixture();
    const peer = nativeOwner();
    const otherOwner = nativeOwner();
    history.bind(peer, account);
    history.bind(otherOwner, other);
    const visit = history.createRecorder(owner);
    visit.commit(page, true, 'Original heading');
    visit.commit(page + '2', true, 'Different parameter');
    visit.commit(page, true, 'New heading');
    history.createRecorder(otherOwner).commit(page, true, 'Other account');
    const [selected] = await history.suggest(owner, 'Original heading');
    const [peerSelection] = await history.suggest(peer, 'New heading');
    await expect(history.removeSuggestion(peer, selected.removeToken)).rejects.toThrow('expired');
    await expect(history.removeSuggestion(otherOwner, selected.removeToken)).rejects.toThrow('expired');
    const png = visit.favicon(page)!;
    history.createRecorder(peer).commit(page, true, 'Before the click');
    const deletion = history.removeSuggestion(owner, selected.removeToken);
    history.createRecorder(peer).commit(page, true, 'After the click');
    visit.title(page, 'Stale title');
    png('Stale pixels');
    expect(await deletion).toBe(3);
    // A duplicate click in either window cannot consume a new visit to the same URL.
    expect(await history.removeSuggestion(owner, selected.removeToken)).toBe(0);
    expect(await history.removeSuggestion(peer, peerSelection.removeToken)).toBe(0);
    expect((await history.list(peer)).rows.map(row => [row.url, row.title, row.iconUrl])).toEqual([
      [page, 'After the click', ''], [page + '2', 'Different parameter', ''],
    ]);
    expect((await history.list(otherOwner)).rows.map(row => row.title)).toEqual(['Other account']);
  });

  it('rejects a pending or previously displayed selection after account replacement or sign-out', async () => {
    const { history, owner } = await fixture();
    history.createRecorder(owner).commit(page, true, 'Keep this visit');
    const [row] = await history.suggest(owner, '');
    const pending = history.removeSuggestion(owner, row.removeToken);
    history.bind(owner, other);
    await expect(pending).rejects.toThrow('session expired');
    history.createRecorder(owner).commit(page, true, 'New account');
    await expect(history.removeSuggestion(owner, row.removeToken)).rejects.toThrow('selection expired');
    expect((await history.list(owner)).rows.map(visit => visit.title)).toEqual(['New account']);
    history.bind(owner, null);
    await expect(history.removeSuggestion(owner, row.removeToken)).rejects.toThrow('session expired');
    history.bind(owner, account);
    await expect(history.removeSuggestion(owner, row.removeToken)).rejects.toThrow('selection expired');
    expect((await history.list(owner)).rows.map(visit => visit.title)).toEqual(['Keep this visit']);
  });

  it('notifies windows bound to the changed account and library after removing an address', async () => {
    const { history, owner, store } = await fixture();
    const peer = nativeOwner();
    const otherOwner = nativeOwner();
    const otherLibrary = nativeOwner(alternateLibrary);
    history.bind(peer, account);
    history.bind(otherOwner, other);
    history.bind(otherLibrary, account);
    await store.insert(JSON.stringify([backend, account.id, library]), page, 'site.test', Date.now(), '', '');
    const [selected] = await history.suggest(owner, '');
    expect(await history.removeSuggestion(owner, selected.removeToken)).toBe(1);
    await vi.waitFor(() => expect(peer.mainFrame.send).toHaveBeenCalledWith('embedded-browser:history:changed', 'visits'));
    expect(owner.mainFrame.send).toHaveBeenCalledWith('embedded-browser:history:changed', 'visits');
    expect(otherOwner.mainFrame.send).not.toHaveBeenCalledWith('embedded-browser:history:changed', 'visits');
    expect(otherLibrary.mainFrame.send).not.toHaveBeenCalledWith('embedded-browser:history:changed', 'visits');
  });

  it('bounds focus and typed suggestions to eight addresses over ten thousand visits', async () => {
    const { store, history, owner, dir } = await fixture();
    await store.list('fixture', {});
    const writer = await new Promise<sqlite3.Database>((resolve, reject) => {
      const db = new sqlite3.Database(path.join(dir, 'history.sqlite3'), error => error ? reject(error) : resolve(db));
    });
    try {
      await new Promise<void>((resolve, reject) => writer.run(`WITH RECURSIVE seq(x) AS (
        VALUES(1) UNION ALL SELECT x+1 FROM seq WHERE x<10000
      ) INSERT INTO visits(scope,visitedAt,url,domain,title,iconUrl)
        SELECT ?,?+x/3,'https://fixture.test/p/'||(x%1000),'fixture.test','Visit '||x,'' FROM seq`,
      [JSON.stringify([backend, account.id, library]), Date.now() - 10_000], error => error ? reject(error) : resolve()));
    } finally { await new Promise<void>((resolve, reject) => writer.close(error => error ? reject(error) : resolve())); }
    for (const query of ['', 'fixture.test/p', 'Visit']) {
      const rows = await history.suggest(owner, query);
      expect(rows.map(row => row.title)).toEqual(Array.from({ length: 8 }, (_, offset) => 'Visit ' + (10000 - offset)));
      expect(new Set(rows.map(row => row.url)).size).toBe(8);
    }
    const [selected] = await history.suggest(owner, 'Visit 8123');
    expect(selected).toEqual({ url: 'https://fixture.test/p/123', title: 'Visit 8123', iconUrl: '', removeToken: expect.any(String) });
    expect(await history.removeSuggestion(owner, selected.removeToken)).toBe(10);
    expect(await history.suggest(owner, 'Visit 8123')).toEqual([]);
    expect(await history.suggest(owner, 'no matching fixture')).toEqual([]);
    const ticket = await history.previewClear(owner, 'all');
    expect(await history.clear(owner, ticket.token)).toBe(9_990);
    expect(await history.suggest(owner, '')).toEqual([]);
  });

  it('retries a failed open and drains accepted work on shutdown without reopening for late events', async () => {
    const { dir, owner } = await fixture();
    const folder = path.join(dir, 'pending');
    const file = path.join(folder, 'history.sqlite3');
    const store = new BrowserHistoryStore(() => file);
    const service = new EmbeddedBrowserHistory(store, backend);
    jobs.push(() => service.close());
    service.bind(owner, account);
    await expect(service.list(owner)).rejects.toThrow();
    await mkdir(folder);
    expect((await service.list(owner)).rows).toEqual([]);
    const recorder = service.createRecorder(owner);
    recorder.commit(page, true);
    const finishing = service.close();
    recorder.commit(page + 'late', true);
    await expect(service.list(owner)).rejects.toThrow('closed');
    await finishing;
    const restarted = new EmbeddedBrowserHistory(new BrowserHistoryStore(() => file), backend);
    jobs.push(() => restarted.close());
    restarted.bind(owner, account);
    expect((await restarted.list(owner)).rows.map(row => row.url)).toEqual([page]);
  });

  it('persists across reopen and prunes expired visits across accounts', async () => {
    const { owner, history, store, dir } = await fixture();
    const scope = JSON.stringify([backend, account.id, library]);
    await store.insert(scope, page, 'site.test', Date.now() - 91 * 86400000, '', '');
    history.createRecorder(owner).commit(page, true);
    await store.prune();
    await history.close();
    const again = new EmbeddedBrowserHistory(new BrowserHistoryStore(() => path.join(dir, 'history.sqlite3')), backend);
    jobs.push(() => again.close());
    again.bind(owner, { ...account, token: 'new token' });
    expect((await again.list(owner)).rows.map(row => row.url)).toEqual([page]);
    const secondServer = new EmbeddedBrowserHistory(new BrowserHistoryStore(() => path.join(dir, 'history.sqlite3')), backend + '/two');
    jobs.push(() => secondServer.close());
    secondServer.bind(owner, account);
    expect((await secondServer.list(owner)).rows).toEqual([]);
  });
});

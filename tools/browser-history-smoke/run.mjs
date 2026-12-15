import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { copyFile, mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { createServer as createTlsServer } from 'node:https';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sqlite3 from 'sqlite3';
import { assertNodeSupervisor, runFixture } from '../computer-use/safe-fixture-launcher.mjs';

assertNodeSupervisor();
// macOS 14.4 (Darwin 23.4) introduced window capture scoped to this process.
const [kernelMajor, kernelMinor] = os.release().split('.').map(Number);
const supportsAppKit = process.platform === 'darwin' && (kernelMajor > 23 || (kernelMajor === 23 && kernelMinor >= 4));
const directory = await mkdtemp(path.join(os.tmpdir(), 'omniflow-history-smoke-'));
const fixture = fileURLToPath(new URL('./fixture.cjs', import.meta.url));
// Build the test addon into this synthetic run only. The Electron process
// remains behind the existing single-instance supervisor and spawns no helper.
const clickSource = fileURLToPath(new URL('./window-click.mm', import.meta.url));
if (supportsAppKit) execFileSync('/usr/bin/xcrun', ['--sdk', 'macosx', 'clang++', '-std=c++17', '-fobjc-arc',
  '-bundle', '-undefined', 'dynamic_lookup', '-framework', 'AppKit', '-framework', 'ScreenCaptureKit', '-framework', 'CoreGraphics', '-framework', 'CoreFoundation', '-DNAPI_VERSION=8',
  '-I', path.resolve(path.dirname(process.execPath), '../include/node'), clickSource,
  '-o', path.join(directory, 'window-click.node')], { stdio: 'inherit', timeout: 30_000 });
const publicHttps = process.argv.includes('--site-info-public');
const siteInfo = publicHttps || process.argv.includes('--site-info');
let tlsOrigin = '';
let tlsServer;
const tlsCounts = { connections:0, pages:0, scripts:0 };
const libraries = [{ id: 601, name: 'Reserved' }, { id: 602, name: 'Fixture Win' }, { id: 603, name: 'Fixture Other' }];
const requests = { icons: 0, pages: 0 };
const loggedNavigationPhases = [];
let origin;
let english = false;
let rendererServer;
let rendererUrl = '';
let addressPhase = false;
const bookmarks = new Map();
const server = createServer(async (request, response) => {
  const url = new URL(request.url, origin);
  const json = data => {
    response.writeHead(200, { 'Content-Type': 'application/json' });
    response.end(JSON.stringify({ code: 0, success: true, data }));
  };
  const account = request.headers.username === 'fixture-b' ? 702 : 701;
  async function readBody() {
    let body = '';
    for await (const chunk of request) body += chunk;
    return JSON.parse(body);
  }
  if (url.pathname.startsWith('/api/')) {
    if (url.pathname === '/api/v1/auth/login') {
      const { username } = await readBody();
      assert.ok(['fixture-a', 'fixture-b'].includes(username));
      return json({ token: 'token-' + username, username, userInfo: { id: username === 'fixture-a' ? 701 : 702, username } });
    }
    if (url.pathname === '/api/v1/user/me') return json({
      id: account, username: account === 701 ? 'fixture-a' : 'fixture-b',
      ext: JSON.stringify({ omniflowPreferencesV1: { language: english ? 'en-US' : 'zh-CN' } }),
    });
    if (url.pathname === '/api/v1/libraries/scroll') return json(libraries);
    if (url.pathname.includes('/601')) { response.writeHead(403).end(); return; }
    if (url.pathname.endsWith('/access-lock')) return json({ accessLocked: false, unlocked: true });
    if (url.pathname.endsWith('/root')) return json(802);
    if (url.pathname.endsWith('/tree-revision')) return json({ treeRevision: '1', labelRevision: '1' });
    const library = libraries.slice(1).find(item => url.pathname === '/api/v1/libraries/' + item.id);
    if (library) return json(library);
    if (url.pathname.endsWith('/browser-bookmarks') && request.method === 'POST') {
      const bookmark = { ...await readBody(), id: 904, ownerUserId: account, sortOrder: 1 };
      bookmarks.set(account, bookmark);
      return json(bookmark);
    }
    if (addressPhase && url.pathname.endsWith('/browser-bookmarks/tree')) {
      const titles = english ? ['Reading list', 'Reference', 'Design', 'Projects'] : ['阅读清单', '参考资料', '设计', '项目'];
      const link = (id, title) => ({ id, title, kind: 'url', ownerUserId: account, iconUrl: origin + '/favicon.svg',
        sortOrder: id, url: origin + '/bookmarked-' + id });
      const folders = titles.slice(0, 2).map((title, i) => ({ id: 910 + i, title, ownerUserId: account,
        kind: 'folder', sortOrder: i, children: [
          { id: 950 + i, parentId: 910 + i, kind: 'folder', ownerUserId: account, sortOrder: 0,
            title: english ? 'Articles' : '文章', children: [link(970 + i, english ? 'Saved page' : '已保存网页')] },
          link(960 + i, english ? 'Saved article' : '已收藏文章'),
        ] }));
      const links = Array.from({ length: 20 }, (_, i) => link(920 + i, titles[2 + (i % 2)] + ' ' + (i + 1)));
      return json([...folders, ...links]);
    }
    if (process.argv.includes('--bookmark-location') || process.argv.includes('--bookmark-edit')) {
      const bookmark = bookmarks.get(account);
      const folder = { id: 910, title: 'Fixture folder', kind: 'folder', ownerUserId: account, sortOrder: 0 };
      if (url.pathname.endsWith('/browser-bookmarks/tree')) return json([
        { ...folder, children: bookmark?.parentId === folder.id ? [bookmark] : [] },
        ...(bookmark && !bookmark.parentId ? [bookmark] : []),
      ]);
      if (url.pathname.endsWith('/browser-bookmarks/904') && request.method === 'PUT') {
        assert.ok(bookmark);
        const patch = await readBody();
        if ('title' in patch) assert.equal(patch.title, 'Moved fixture');
        Object.assign(bookmark, patch);
        return json(bookmark);
      }
      if (url.pathname.endsWith('/browser-bookmarks/904/move') && request.method === 'PATCH') {
        assert.ok(bookmark);
        assert.equal((await readBody()).parentId, folder.id);
        bookmark.parentId = folder.id;
        requests.bookmarkMoves = (requests.bookmarkMoves ?? 0) + 1;
        return json(bookmark);
      }
      if (url.pathname.endsWith('/browser-bookmarks/904') && request.method === 'DELETE') {
        assert.equal(bookmark?.parentId, folder.id);
        bookmarks.delete(account);
        return json(null);
      }
    }
    if (url.pathname.endsWith('/browser-bookmarks/tree')) return json(bookmarks.has(account) ? [bookmarks.get(account)] : []);
    if (url.pathname.endsWith('/browser-bookmarks/match')) {
      const bookmark = bookmarks.get(account);
      return json(bookmark?.url === url.searchParams.get('url') ? { matched: true, bookmark } : { matched: false });
    }
    return json([]);
  }
  if (url.pathname === '/site-info-counts') return json(tlsCounts);
  if (url.pathname === '/site-http') return response.writeHead(200,{'Content-Type':'text/html'}).end(
    '<!doctype html><title>Local HTTP</title><body><h1>Local HTTP</h1><script>document.documentElement.dataset.proof=location.protocol</script>');
  if (url.pathname === '/counts') return json(requests);
  if (url.pathname === '/redirect') {
    response.writeHead(302, { Location: origin.replace('127.0.0.1', 'localhost') + '/article?edition=7' }).end();
    return;
  }
  if (url.pathname === '/favicon.svg') {
    requests.icons++;
    response.writeHead(200, { 'Content-Type': 'image/svg+xml' }).end('<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16"><rect width="16" height="16" fill="teal"/></svg>');
    return;
  }
  if (url.pathname === '/download') {
    response.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Disposition': 'attachment; filename=fixture.txt' }).end('synthetic download');
    return;
  }
  if (url.pathname === '/uncommitted') { request.socket.destroy(); return; }
  if (url.origin !== origin && url.hostname !== 'localhost') { response.writeHead(404).end(); return; }
  requests.pages++;
  const title = url.pathname === '/article' ? 'Synthetic lighthouse' : 'Fixture ' + url.pathname.replace(/[^a-z0-9-]/gi, '');
  response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(
    '<!doctype html><title>' + title + '</title><link rel="icon" href="/favicon.svg"><p>' + title + '</p>' +
    (url.pathname === '/address-current' ? '<style>body{background:#a7d3ca;color:#183c35;font:18px system-ui;padding:16px}article{height:68px;border-bottom:1px solid #528c80}</style>' +
      Array.from({length:36},(_,n)=>'<article>Scrollable fixture · section '+(n+1)+'</article>').join('') : '') +
    (url.pathname === '/article' ? '<iframe src="/frame"></iframe>' : ''),
  );
});
server.on('connect', (_request, socket) => socket.destroy());
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
origin = 'http://127.0.0.1:' + server.address().port;

async function phase(name, userDataSuffix = 'history-smoke', iconTheme = 'material') {
  addressPhase = name.startsWith('address-') || name.startsWith('toolbar-');
  const result = await runFixture({ fixture, durationMs: 60_000, maxProcesses: 16, env: {
    OMNIFLOW_HISTORY_SMOKE_DIR: directory, OMNIFLOW_HISTORY_SMOKE_PHASE: name, OMNIFLOW_FIXTURE_RENDERER_URL: rendererUrl,
    OMNIFLOW_SITE_TLS_ORIGIN:tlsOrigin, OMNIFLOW_SITE_PUBLIC_HTTPS: publicHttps ? '1' : '',
    OMNIFLOW_HISTORY_SMOKE_ORIGIN: origin, OMNIFLOW_USER_DATA_SUFFIX: userDataSuffix, OMNIFLOW_HISTORY_SMOKE_ICON_THEME: iconTheme,
    OMNIFLOW_ENABLE_RUNTIME_LOGS: 'true', OMNIFLOW_DISABLE_THIRD_PARTY: '1', VITE_DEV_SERVER_URL: '', ELECTRON_RENDERER_URL: '',
  } });
  const report = await readFile(path.join(directory, name + '.json'), 'utf8').catch(() => '(no report)');
  console.log(name, JSON.stringify(result), report);
  assert.equal(result.reason, 'completed');
  assert.equal(result.cleanupConfirmed, true);
  assert.equal(result.exitCode, 0);
  assert.equal(JSON.parse(report).passed, true);
  // Bookmarks may query their own API with the active address, including an
  // address the history classifier correctly rejected. Check encoded forms too.
  const log = (await readFile(path.join(result.runDirectory, 'fixture.log'), 'utf8')).toLowerCase();
  const local = origin.replace('127.0.0.1', 'localhost');
  const addresses = [local + '/article', local + '/oauth/callback', local + '/download?',
    origin + '/detached', origin + '/mapped', origin + '/volume/', origin + '/after-snapshot',
    origin + '/address-current', origin + '/updated-in-background', origin + '/library-scope/', 'fixture-no-matching-entry-anywhere'];
  if (tlsOrigin) addresses.push(tlsOrigin+'/site-failed');
  if (addresses.some(address => log.includes(address) || log.includes(encodeURIComponent(address).toLowerCase()))) {
    loggedNavigationPhases.push(name);
  }
}

async function withHistoryDb(suffix, action) {
  const file = path.join(directory, 'omniflow-app-' + suffix, 'browser-history.sqlite3');
  const db = await new Promise((resolve, reject) => {
    const handle = new sqlite3.Database(file, sqlite3.OPEN_READWRITE, error => error ? reject(error) : resolve(handle));
  });
  const run = (sql, ...params) => new Promise((resolve, reject) =>
    db.run(sql, params, error => error ? reject(error) : resolve()));
  const get = (sql, ...params) => new Promise((resolve, reject) =>
    db.get(sql, params, (error, row) => error ? reject(error) : resolve(row)));
  try { return await action({ run, get }); }
  finally { await new Promise((resolve, reject) => db.close(error => error ? reject(error) : resolve())); }
}

async function libraryScope(get, url) {
  const row = await get("SELECT scope FROM visits WHERE url=? AND json_extract(scope,'$[1]')=? AND json_extract(scope,'$[2]')=? LIMIT 1", url, 701, 602);
  assert.ok(row, 'fixture user 701 must have a recorded visit in library 602');
  return row.scope;
}

async function seedOlderVisits() {
  // The production process is fully stopped. Copy the scope of the real visit.
  const dbPath = path.join(directory, 'omniflow-app-history-smoke', 'browser-history.sqlite3');
  // Verify the on-disk result, including any remaining SQLite WAL from this
  // isolated profile, before any volume data or bulk deletes can change it.
  for (const file of [dbPath, dbPath + '-wal']) {
    const bytes = await readFile(file).catch(error => {
      if (file.endsWith('-wal') && error.code === 'ENOENT') return Buffer.alloc(0);
      throw error;
    });
    for (const excluded of ['/oauth/callback', 'X-Amz-Signature', 'fixture:dummy@', '/mapped/subpage', '/local-page.html']) {
      assert.ok(!bytes.includes(excluded), 'An excluded fixture navigation reached history storage');
    }
  }
  await withHistoryDb('history-smoke', async ({ run, get }) => {
    const scope = await libraryScope(get, origin + '/detached-article');
    const baseTime = Date.now() - 3 * 86_400_000;
    await run(`WITH RECURSIVE n(i) AS (VALUES(1) UNION ALL SELECT i+1 FROM n WHERE i<10000)
      INSERT INTO visits(scope,visitedAt,url,title,domain,iconUrl)
      SELECT ?, ?+i, ? || '/volume/' || i, 'Volume entry ' || i,
        '127.0.0.1', '' FROM n`, scope, baseTime, origin);
    const yesterday = new Date(); yesterday.setDate(yesterday.getDate() - 1); yesterday.setHours(11, 0, 0, 0);
    for (const [title, at] of [['Day marker', yesterday.getTime()], ['Midnight marker', new Date().setHours(0, 0, 0, 0)], ['Expired marker', Date.now() - 91 * 86_400_000]]) {
      await run("INSERT INTO visits(scope,visitedAt,url,title,domain) VALUES(?,?,?,?,'127.0.0.1')",
        scope, at, origin + '/marker', title);
    }
  });
}

try {
  console.log('Temporary synthetic profile and results:', directory);
  if (process.argv.includes('--memory-saver')) {
    await phase('memory-saver');
  } else if (process.argv.includes('--library-scope')) {
    english = true;
    const suffix = 'library-scope';
    await phase('scope-setup', suffix);
    // This row predates library attribution. Keep it through a library-specific
    // clear, while allowing the normal retention sweep to remove it in time.
    const legacy = origin + '/library-scope/legacy';
    await withHistoryDb(suffix, async ({ run, get }) => {
      const scope = await libraryScope(get, origin + '/library-scope/win');
      const [backend, user] = JSON.parse(scope);
      await run("INSERT INTO visits(scope,visitedAt,url,title,domain) VALUES(?,?,?,'Legacy visit','127.0.0.1')",
        JSON.stringify([backend, user]), Date.now(), legacy);
    });
    await phase('scope-restart', suffix);
    await withHistoryDb(suffix, async ({ get }) => {
      assert.equal((await get('SELECT count(*) AS n FROM visits WHERE url=?', legacy)).n, 1);
    });
  } else if (process.argv.includes('--bookmark-edit')) {
    assert.ok(supportsAppKit, 'Bookmark editing coordinates require macOS 14.4 or later');
    if (process.argv.includes('--dev-renderer')) {
      const { createServer: createVite, loadConfigFromFile } = await import('vite');
      const { config } = await loadConfigFromFile({ command: 'serve', mode: 'development' });
      // Keep renderer transforms only. The fixture supervisor owns the sole Electron launch.
      async function collect(plugins) {
        const values = await Promise.all(plugins);
        return (await Promise.all(values.map(value => Array.isArray(value) ? collect(value) : value))).flat();
      }
      const plugins = (await collect(config.plugins)).filter(plugin => plugin && [
        'omniflow-csp-network-origins', 'vite:react-babel', 'vite:react-refresh',
      ].includes(plugin.name));
      rendererServer = await createVite({ ...config, configFile: false, plugins, mode: 'development',
        cacheDir: path.join(directory, 'vite-cache'), server: { ...config.server, port: 0, host: '127.0.0.1', hmr: false, open: false } });
      await rendererServer.listen();
      rendererUrl = rendererServer.resolvedUrls.local[0];
    }
    english = true;
    bookmarks.set(701, { id: 904, title: 'Root fixture', url: origin + '/bookmarked', kind: 'url', ownerUserId: 701, sortOrder: 1 });
    const editPhase = process.argv.includes('--detached') ? 'bookmark-edit-detached-en' : 'bookmark-edit-en';
    await phase(editPhase, editPhase);
    assert.equal(requests.bookmarkMoves, 1);
  } else if (process.argv.includes('--bookmark-location')) {
    assert.ok(supportsAppKit, 'Bookmark location coordinates require macOS 14.4 or later');
    english = true;
    await phase('bookmark-location-en', 'bookmark-location-en');
    assert.equal(requests.bookmarkMoves, 2);
    assert.equal(bookmarks.size, 0);
  } else if (process.argv.includes('--toolbar')) {
    assert.ok(supportsAppKit, 'The native toolbar fixture requires macOS 14.4 or later');
    for (const [theme, locale] of [['material', 'zh'], ['outline', 'zh'], ['minimal', 'zh'], ['minimal', 'en']]) {
      english = locale === 'en';
      const name = 'toolbar-' + theme + '-' + locale;
      await phase(name, name, theme);
    }
  } else if (siteInfo) {
    assert.ok(supportsAppKit,'The site-information UI fixture requires macOS 14.4 or later');
    const certificate = path.join(directory,'synthetic-local-cert.pem'), key = path.join(directory,'synthetic-local-key.pem');
    execFileSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-sha256','-days','2',
      '-subj','/CN=OmniFlow synthetic localhost','-addext','subjectAltName=IP:127.0.0.1,DNS:localhost',
      '-addext','basicConstraints=critical,CA:FALSE','-addext','extendedKeyUsage=serverAuth',
      '-out',certificate,'-keyout',key],{stdio:'ignore'});
    tlsServer = createTlsServer({key:await readFile(key),cert:await readFile(certificate)},(request,response)=>{
      if (request.url==='/site-failed') tlsCounts.pages++;
      if (request.url==='/script-ran') tlsCounts.scripts++;
      response.writeHead(200,{'Content-Type':'text/html'}).end('<!doctype html><script>fetch("/script-ran")</script>Untrusted fixture');
    });
    tlsServer.on('connection',()=>tlsCounts.connections++);
    await new Promise(resolve=>tlsServer.listen(0,'127.0.0.1',resolve));
    tlsOrigin='https://127.0.0.1:'+tlsServer.address().port;
    for (const locale of ['zh','en']) {
      english=locale==='en';
      await phase('site-'+locale,'site-info-'+locale);
    }
    assert.ok(tlsCounts.connections>=2);
    assert.equal(tlsCounts.pages,0);
    assert.equal(tlsCounts.scripts,0);
  } else {
    await mkdir(path.join(directory, 'omniflow-app-history-smoke', 'browser-history.sqlite3'), {recursive:true});
    await phase('recovery');
    await phase('navigation');
    await seedOlderVisits();
    for (const language of supportsAppKit ? ['zh', 'en'] : []) {
      const name = 'address-' + language;
      const suffix = 'history-smoke-' + language;
      const cloned = path.join(directory, 'omniflow-app-' + suffix);
      await mkdir(cloned);
      await copyFile(path.join(directory, 'omniflow-app-history-smoke', 'browser-history.sqlite3'), path.join(cloned, 'browser-history.sqlite3'));
      english = language === 'en';
      await phase(name, suffix);
    }
    if (!supportsAppKit) console.log('Skipping address-field coordinate and capture checks, which require macOS 14.4 or later.');
    english = true;
    await phase('restart');
  }
  await writeFile(path.join(directory, 'requests.json'), JSON.stringify(requests));
  assert.deepEqual(loggedNavigationPhases, [], 'A fixture navigation address appeared in the diagnostic log');
} finally { await rendererServer?.close(); tlsServer?.closeAllConnections(); tlsServer?.close(); server.closeAllConnections(); server.close(); }

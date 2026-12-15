// From a production build: node tools/library-open-smoke/run.mjs --runs 5 --delay-ms 50
import assert from 'node:assert/strict';
import { access, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { assertNodeSupervisor, runFixture } from '../computer-use/safe-fixture-launcher.mjs';

assertNodeSupervisor();
const { values } = parseArgs({ options: {
  runs: { type: 'string', default: '5' },
  'delay-ms': { type: 'string', default: '50' },
  'memory-saver': { type: 'boolean' },
  'detached-workspace': { type: 'boolean' },
  app: { type: 'string', default: fileURLToPath(new URL('../..', import.meta.url)) },
} });
const runs = Number(values.runs);
const delayMs = Number(values['delay-ms']);
assert.ok(Number.isSafeInteger(runs) && runs > 0, '--runs must be a positive integer');
assert.ok(Number.isSafeInteger(delayMs) && delayMs >= 0, '--delay-ms must be a nonnegative integer');
const appRoot = path.resolve(values.app);
await Promise.all(['dist/index.html', 'dist-electron/main.js'].map(file => access(path.join(appRoot, file))));
const output = await mkdtemp(path.join(tmpdir(), 'omniflow-library-open-'));
console.log('Synthetic profiles and results:', output);

const reserved = { id: 601, name: 'Reserved' };
const win = { id: 602, name: 'Win', accessLocked: false };
const nodes = new Map();
function children(parentId, firstId, count, directories, prefix) {
  nodes.set(parentId, Array.from({ length: count }, (_, i) => ({
    id: firstId + i, parentId, libraryId: win.id, name: prefix + ' ' + i,
    ...(i < directories ? { type: 'dir' } : { type: 'file', ext: 'txt', mimeType: 'text/plain', fileSize: 32 }),
  })));
}
children(802, 900, 28, 12, 'Root');
for (let i = 0; i < 3; i++) {
  children(900 + i, 1000 + 100 * i, 8, 3, 'Branch');
  children(1000 + 100 * i, 3000 + 10 * i, 4, 0, 'Leaf');
}

const memorySaver = values['memory-saver'];
if (memorySaver) {
  nodes.get(802).find(node => node.id === 901).name = '测试';
  const names = ['reading.md', 'draft.txt', 'foreground.txt', 'stream.txt'];
  for (const [index, name] of names.entries()) {
    const file = nodes.get(1100)[index];
    Object.assign(file, { name, path: '/测试/Branch 0/' + name });
    if (!index) Object.assign(file, { ext: 'md', mimeType: 'text/markdown' });
  }
}

function responseFor(url) {
  const route = url.pathname;
  if (memorySaver && route.endsWith('/directory/link')) {
    const id = Number(url.searchParams.get('node_id'));
    assert.equal(url.searchParams.get('library_id'), '602');
    if (id === 3013) return 'http://127.0.0.1:' + server.address().port + '/stream.txt';
    const body = id === 3010 ? '# Reading\n\n' + 'A scrollable paragraph.\n\n'.repeat(150) : 'Text ' + id;
    return 'data:text/plain;base64,' + Buffer.from(body).toString('base64');
  }
  if (route.endsWith('/user/me')) return { id: 701, username: 'library-benchmark' };
  if (route.endsWith('/libraries/scroll')) return [reserved, win];
  if (route.endsWith('/602/access-lock')) return { accessLocked: false, unlocked: true };
  if (route.endsWith('/libraries/602')) return win;
  if (route.endsWith('/602/root')) return 802;
  if (route.endsWith('/602/tree-revision')) return { treeRevision: '1', labelRevision: '1' };
  if (route.endsWith('/tags')) return { entries: [], hasMore: false };
  if (route.endsWith('/nodes/file-labels')) {
    const ids = (url.searchParams.get('nodeIds') || '').split(',').filter(Boolean);
    return { entries: ids.map(id => ({ nodeId: Number(id), tags: [] })) };
  }
  const folder = route.match(/\/nodes\/(\d+)\/children$/);
  return folder ? nodes.get(Number(folder[1])) ?? [] : [];
}

const timeline = [];
let firstLibraryRequested = false;
let streamState;
const server = createServer(async (request, response) => {
  const url = new URL(request.url, 'http://fixture.invalid');
  if (/\/(?:libraries|library)\/601(?:\/|$)/.test(url.pathname)
    || ['libraryId', 'library_id'].some(key => url.searchParams.get(key) === String(reserved.id))) {
    firstLibraryRequested = true;
    response.writeHead(403).end();
    return;
  }
  if (memorySaver && url.pathname === '/stream-state') return response.end(streamState);
  if (memorySaver && url.pathname === '/stream.txt') {
    // Keep one actual response in flight until the viewer cancels it. Reopen through
    // the same IPC with a complete body large enough to exercise Worker decoding.
    const body = Buffer.from('\uFEFF断点读取\n' + '文档正文。\n'.repeat(40_000));
    if (request.headers.range) {
      return response.writeHead(206, { 'Content-Range': 'bytes 0-4095/' + body.length }).end(body.subarray(0, 4096));
    }
    response.writeHead(200, { 'Content-Type': 'text/plain', 'Content-Length': body.length, 'Cache-Control': 'no-store' });
    if (streamState === 'aborted') return response.end(body);
    streamState = 'started';
    response.on('close', () => { if (!response.writableFinished) streamState = 'aborted'; });
    return response.write(body.subarray(0, 8192));
  }
  const entry = { path: url.pathname, start: Date.now() };
  timeline.push(entry);
  if (delayMs > 0) await delay(delayMs);
  entry.end = Date.now();
  response.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  response.end(JSON.stringify({ code: 0, success: true, data: responseFor(url) }));
});
server.on('connect', (_request, socket) => socket.destroy());

const samples = [];
try {
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  for (let i = 0; i < runs; i++) {
    streamState = 'idle';
    const start = timeline.length;
    const samplePath = path.join(output, 'sample-' + (i + 1) + '.json');
    const result = await runFixture({
      fixture: fileURLToPath(new URL('./fixture.cjs', import.meta.url)),
      durationMs: 60_000,
      maxProcesses: 16,
      env: {
        OMNIFLOW_LIBRARY_SMOKE_APP: appRoot,
        OMNIFLOW_LIBRARY_SMOKE_SAMPLE: samplePath,
        OMNIFLOW_LIBRARY_SMOKE_MEMORY_SAVER: memorySaver ? '1' : '0',
        OMNIFLOW_LIBRARY_SMOKE_DETACH: values['detached-workspace'] ? '1' : '0',
        OMNIFLOW_LIBRARY_SMOKE_ORIGIN: 'http://127.0.0.1:' + server.address().port,
        OMNIFLOW_USER_DATA_SUFFIX: 'library-open-' + i,
        OMNIFLOW_DISABLE_THIRD_PARTY: '1',
        VITE_DEV_SERVER_URL: '',
        ELECTRON_RENDERER_URL: '',
      },
    });
    const requests = timeline.slice(start);
    await writeFile(path.join(output, 'requests-' + (i + 1) + '.json'), JSON.stringify(requests, null, 2));
    assert.equal(firstLibraryRequested, false, 'The reserved first library was accessed');
    assert.ok(result.cleanupConfirmed && result.reason === 'completed' && result.exitCode === 0,
      'The supervised GUI run failed. See ' + result.runDirectory);
    const sample = JSON.parse(await readFile(samplePath, 'utf8'));
    if (values['detached-workspace']) assert.ok(sample.detachedWorkspace?.scrollTop > 0);
    if (memorySaver) {
      assert.ok(sample.memorySaver?.restored);
      assert.equal(streamState, 'aborted');
    }
    for (const mode of ['cold', 'warm']) {
      const step = sample[mode];
      const checks = requests.filter(req => req.path.endsWith('/602/access-lock')
        && req.start >= Math.floor(step.doubleClick) && req.start <= step.nestedReady);
      step.accessRequests = checks.length;
      assert.ok(checks.length > 0, 'Expected a library access check');
    }
    samples.push(sample);
  }
  const median = values => {
    const sorted = [...values].sort((a, b) => a - b);
    return (sorted[Math.floor((sorted.length - 1) / 2)] + sorted[Math.floor(sorted.length / 2)]) / 2;
  };
  const summary = {};
  for (const mode of ['cold', 'warm']) {
    summary[mode] = {
      medianTreeMs: median(samples.map(s => Math.round(s[mode].treeReady - s[mode].doubleClick))),
      accessRequests: samples.map(s => s[mode].accessRequests),
    };
  }
  await writeFile(path.join(output, 'results.json'), JSON.stringify({ runs, delayMs, summary, samples }, null, 2));
  console.log(JSON.stringify({ runs, delayMs, ...summary }, null, 2));
} finally {
  server.closeAllConnections();
  server.close();
}

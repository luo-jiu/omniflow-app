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
  'activity-marks': { type: 'boolean' },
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
const activityMarks = values['activity-marks'];
if (memorySaver || activityMarks) {
  nodes.get(802).find(node => node.id === 901).name = '测试';
  const names = ['reading.md', 'draft.txt', 'foreground.txt', 'stream.txt'];
  for (const [index, name] of names.entries()) {
    const file = nodes.get(1100)[index];
    Object.assign(file, { name, path: '/测试/Branch 0/' + name });
    if (!index) Object.assign(file, { ext: 'md', mimeType: 'text/markdown' });
  }
}

const paragraphs = '# Reading\n\n' + 'A scrollable paragraph.\n\n'.repeat(150);
const reading = paragraphs + Array.from({ length: 220 }, (_, i) => '- Entry ' + (i + 1)).join('\n')
  + '\n\n| Index | Type |\n| --- | --- |\n'
  + Array.from({ length: 220 }, (_, i) => '| Item ' + (i + 1) + ' | Row |').join('\n');

function activityFixture() {
  const files = [...nodes.values()].flat().filter(n => n.type === 'file');
  const groups = [3011, 3012, 3010, 3000, 3001, 3002, 3003, 3020, 3021, 3022, 3023].map((workId, index) => {
    const { name, type, path, ext } = files.find(n => n.id === workId);
    const anchor = { kind: 'text', line: workId === 3010 ? 101 : 1 };
    const mark = { id: index + 1, workId, itemId: workId, revision: 1, version: 'v1', anchor, note: 'Bookmark ' + index };
    const marks = [mark];
    if (workId === 3010) {
      marks.push({ ...mark, id: 55, anchor: { kind: 'text', line: 155 }, note: 'Second' });
      for (const [i, note] of ['- Entry 180', '| Item 180 | Row |'].entries()) {
        const line = reading.split('\n').indexOf(note) + 1;
        marks.push({ ...mark, id: 57 + i, anchor: { kind: 'text', line }, note });
      }
    }
    return { workId, name, type, path, ext, marks };
  });
  const settings = { enabled: true, generation: 1 };
  let cleared = false;
  return (route, body) => {
    if (route.endsWith('/activity/marks')) {
      return { groups: groups.filter(g => !body.workId || body.workId === g.workId), hasMore: false };
    }
    if (route.endsWith('/activity/mark')) {
      const group = groups.find(g => g.workId === body.workId);
      if (body.action === 'create') {
        assert.equal(body.workId, 3010);
        assert.equal(body.itemId, 3010);
        assert.equal(body.version, 'v1');
        assert.equal(body.anchor.kind, 'text');
        assert.equal(body.anchor.line, 155);
        const mark = { id: 56, revision: 1, ...body };
        group.marks.push(mark);
        return { mark };
      }
      const mark = group.marks.find(m => m.id === body.id);
      assert.equal(body.id, mark.id);
      assert.equal(body.revision, mark.revision);
      if (body.action === 'delete') {
        group.marks = group.marks.filter(m => m !== mark);
        return {};
      }
      assert.equal(body.action, 'update');
      assert.equal(body.version, mark.version);
      assert.equal(body.itemId, mark.itemId);
      mark.note = body.note;
      mark.revision++;
      return { mark };
    }
    if (route.endsWith('/activity/query')) {
      // A stale restore must never win over the explicit jump to line 101.
      const summaries = body.workIds.map(workId => ({
        workId, itemId: workId, clearVersion: 1, version: 'v1',
        anchor: !cleared && workId === 3010 ? { kind: 'text', line: 13 } : undefined,
      }));
      return { ...settings, summaries };
    }
    if (route.endsWith('/activity/control')) {
      if (body.action === 'clear') cleared = true;
      else settings.enabled = body.action === 'resume';
      settings.generation++;
      return settings;
    }
    return {};
  };
}

let activity;
function responseFor(url, payload) {
  const route = url.pathname;
  if (activityMarks && route.includes('/activity/')) return activity(route, payload);
  const node = route.match(/\/nodes\/(\d+)$/);
  if (activityMarks && node) return [...nodes.values()].flat().find(n => n.id === Number(node[1]));
  if ((memorySaver || activityMarks) && route.endsWith('/directory/link')) {
    const id = Number(url.searchParams.get('node_id'));
    assert.equal(url.searchParams.get('library_id'), '602');
    if (id === 3013) return 'http://127.0.0.1:' + server.address().port + '/stream.txt';
    const body = id === 3010 ? (activityMarks ? reading : paragraphs) : 'Text ' + id;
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
  let payload;
  if (activityMarks && url.pathname.includes('/activity/')) {
    let data = '';
    for await (const chunk of request) data += chunk;
    payload = JSON.parse(data);
  }
  if (/\/(?:libraries|library)\/601(?:\/|$)/.test(url.pathname)
    || payload?.libraryId === reserved.id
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
  if (payload) {
    assert.equal(payload.libraryId, win.id);
    if (payload.action) entry.action = payload.action;
    if (payload.workId) entry.workId = payload.workId;
  }
  timeline.push(entry);
  if (delayMs > 0) await delay(delayMs);
  entry.end = Date.now();
  response.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  response.end(JSON.stringify({ code: 0, success: true, data: responseFor(url, payload) }));
});
server.on('connect', (_request, socket) => socket.destroy());

const samples = [];
try {
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  for (let i = 0; i < runs; i++) {
    streamState = 'idle';
    if (activityMarks) activity = activityFixture();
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
        OMNIFLOW_LIBRARY_SMOKE_MARKS: activityMarks ? '1' : '0',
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
    if (activityMarks) {
      assert.ok(sample.marks?.scrollTop > 0);
      const controls = requests.filter(r => r.path.endsWith('/activity/control'));
      assert.deepEqual(controls.map(r => r.action), ['pause', 'resume', 'clear']);
      assert.ok(controls.every(r => r.workId === undefined), 'Expected library-wide controls');
      assert.deepEqual(requests.filter(r => r.path.endsWith('/activity/mark')).map(r => r.action), ['create', 'update', 'delete']);
      assert.ok(requests.some(r => r.path.endsWith('/activity/marks') && r.workId === 3010));
      assert.ok(requests.some(r => r.path.endsWith('/activity/marks') && r.start >= controls.at(-1).end));
      assert.ok(!requests.some(r => r.path.endsWith('/activity/event') && r.start < controls[0].start),
        'A jump wrote progress without user interaction');
    }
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
  if (activityMarks) summary.marks = samples.map(s => s.marks);
  await writeFile(path.join(output, 'results.json'), JSON.stringify({ runs, delayMs, summary, samples }, null, 2));
  console.log(JSON.stringify({ runs, delayMs, ...summary }, null, 2));
} finally {
  server.closeAllConnections();
  server.close();
}

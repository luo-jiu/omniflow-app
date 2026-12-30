import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test, vi } from 'vitest'
import { createCollector } from '../../chrome-extension/worker-session.js'

const pair = { libraryId: 8, parentId: 12 }
const source = 'https://images.example/a?signature=private-value'
const location = { ...pair, libraryName: 'Design', path: '/Palette' }
const scope = 'a'.repeat(64)
const ok = fields => ({ ok: true, ...fields })
const fail = error => ({ ok: false, error })

function deferred() {
  let resolve
  const promise = new Promise(done => { resolve = done })
  return { promise, resolve }
}

function area() {
  const data = {}
  return {
    data,
    async get(key) { return structuredClone({ [key]: data[key] }) },
    async set(values) { Object.assign(data, structuredClone(values)) },
  }
}

function fixture() {
  const db = { local: area(), session: area() }
  const native = []
  const events = []
  const tasks = []
  const handlers = {
    connect: () => ok({ connectionId: randomUUID(), accountScope: scope }),
    disconnect: () => ok(),
    tasks: () => ok({ tasks }),
    resolve: ({ libraryId, parentId }) => ok({ location: { ...location, libraryId, parentId } }),
    save: ({ requestId, libraryId, parentId }) => {
      const task = { requestId, libraryId, parentId, createdAt: Date.now(), state: 'queued',
        location: { ...location, libraryId, parentId } }
      tasks.unshift(task)
      return ok({ task })
    },
  }
  const api = {
    storage: db,
    runtime: {
      async sendNativeMessage(host, envelope) {
        assert.equal(host, 'com.loyce.omniflow.collector')
        assert.equal(envelope.v, 1)
        native.push(envelope)
        return structuredClone(await handlers[envelope.action](envelope))
      },
      async sendMessage(event) { events.push(event) },
    },
  }
  let collector = createCollector(api)
  let connectionId
  const send = (type, extra) => collector.command({ type, windowId: 7, connectionId, ...extra })
  async function connect() {
    const result = await send('connect')
    assert.equal(result.ok, true)
    connectionId = result.connectionId
    return result
  }
  return {
    send, db, native, api, handlers, events, tasks, connect,
    wake() { collector = createCollector(api) },
    image(url = source, choose = false) { return collector.image(7, url, choose) },
    close() { return collector.closeWindow(7) },
  }
}

test('direct image only, synchronous gesture, bilingual menus and trusted panel sender', async t => {
  const { api, native } = fixture()
  const listener = () => ({ addListener(fn) { this.fire = fn } })
  const menus = []
  const opened = []
  let language = 'zh-CN'
  const panel = 'chrome-extension://fixture/panel.html'
  Object.assign(api.runtime, {
    onMessage: listener(), onStartup: listener(), onInstalled: listener(), id: 'fixture',
    getURL: file => 'chrome-extension://fixture/' + file,
  })
  api.i18n = { getUILanguage: () => language }
  api.contextMenus = {
    onClicked: listener(), removeAll(callback) { menus.length = 0; callback() },
    create(item) { menus.push(item) },
  }
  api.sidePanel = { async setPanelBehavior() {}, async open(options) { opened.push(options) } }
  api.windows = {
    onRemoved: listener(),
    async get(id) { return { type: id === 3 ? 'popup' : 'normal', incognito: id === 4 } },
  }
  vi.stubGlobal('chrome', api)
  t.onTestFinished(() => vi.unstubAllGlobals())
  await import('../../chrome-extension/worker.js')
  api.runtime.onInstalled.fire()
  assert.deepEqual(menus.map(m => m.contexts), [['image'], ['image']])
  assert.match(menus[0].title, /保存图片/)
  language = 'en-US'
  api.runtime.onStartup.fire()
  assert.match(menus[0].title, /Save image/)
  const sender = { id: 'fixture', url: panel }
  const message = (windowId, type = 'state') => new Promise(resolve => {
    assert.equal(api.runtime.onMessage.fire({ windowId, type }, sender, resolve), true)
  })
  for (const from of [{ ...sender, id: 'other' }, { ...sender, url: panel + '?site' },
    { ...sender, tab: { incognito: true } }]) {
    assert.equal(api.runtime.onMessage.fire({ type: 'connect', windowId: 7 }, from), false)
  }
  assert.deepEqual(await message(4, 'connect'), fail('accessDenied'))
  assert.deepEqual(await message(3, 'connect'), fail('accessDenied'))
  const info = { menuItemId: 'save-image', mediaType: 'image', linkUrl: source, pageUrl: source }
  api.contextMenus.onClicked.fire(info, { windowId: 1, incognito: true })
  assert.deepEqual(opened, [])
  api.contextMenus.onClicked.fire(info, { windowId: 1 })
  assert.deepEqual(opened, [{ windowId: 1 }])
  assert.equal((await message(1)).notice, 'invalidSource')
  api.contextMenus.onClicked.fire({ ...info, srcUrl: source }, { windowId: 1 })
  const state = await message(1)
  assert.ok(state.pending.id)
  assert.equal((await message(2)).pending, undefined)
  assert.doesNotMatch(JSON.stringify(state), /private-value/)
  assert.equal(native.length, 0)
  api.windows.onRemoved.fire(1)
  assert.equal((await message(1)).pending, undefined)
})

test('single pending per window, no implicit save, quick target and one-off drop stay separate', async () => {
  const f = fixture()
  await f.image()
  const { pending } = await f.send('state')
  await f.image('https://images.example/b')
  assert.equal((await f.send('state')).notice, 'pendingExists')
  await f.connect()
  assert.equal(f.native.some(m => m.action === 'save'), false)
  assert.deepEqual(await f.send('target', pair), ok({ location }))
  assert.deepEqual(await f.send('save', { id: pending.id, ...pair, windowId: 2 }), fail('conflict'))
  const replies = await Promise.all([1, 2].map(() => f.send('save', { id: pending.id, ...pair })))
  assert.equal(replies.filter(r => r.ok).length, 1)
  assert.equal(f.tasks.length, 1)
  await f.image(source, true)
  const staged = (await f.send('state')).pending
  await f.send('discard', { id: staged.id })
  await f.send('save', { ...pair, parentId: 99, source })
  await f.image()
  const saves = f.native.filter(m => m.action === 'save')
  assert.deepEqual(saves.map(m => m.parentId), [12, 99, 12])
  assert.equal(saves[0].source, source)
  assert.equal(new Set(saves.map(m => m.requestId)).size, 3)
  assert.doesNotMatch(JSON.stringify([f.db.local.data, f.events]), /private-value|Palette|Design/)
  assert.deepEqual((await f.send('state')).target, location)
  await f.send('clearTarget')
  await f.image()
  assert.equal(f.tasks.length, 3)
  await f.close()
  assert.equal((await f.send('state')).pending, undefined)
})

test('scope and cold worker recovery never restore an unverified target or replay an image', async () => {
  const f = fixture()
  const { connectionId } = await f.connect()
  await f.send('target', pair)
  await f.image(source, true)
  f.wake()
  const state = await f.send('state')
  assert.equal(state.connectionId, connectionId)
  assert.ok(state.pending.id)
  assert.deepEqual(state.target, location)
  assert.deepEqual(f.native.slice(-2).map(m => m.action), ['tasks', 'resolve'])
  f.handlers.resolve = () => fail('targetInvalid')
  f.wake()
  assert.equal((await f.send('state')).target, undefined)
  assert.deepEqual((await f.send('state')).recent, [])
  f.handlers.tasks = () => fail('sessionChanged')
  assert.deepEqual(await f.send('refresh'), fail('sessionChanged'))
  assert.deepEqual(await f.send('state'), ok({ connected: false, tasks: [], recent: [], notice: 'sessionChanged' }))
  f.handlers.tasks = () => ok({ tasks: [] })
  f.handlers.connect = () => ok({ connectionId: randomUUID(), accountScope: 'b'.repeat(64) })
  assert.equal((await f.connect()).recent.length, 0)
  assert.deepEqual(await f.send('save', { connectionId, ...pair, source }), fail('sessionChanged'))
  assert.equal(f.tasks.length, 0)
})

test('lost response: persist identity before send, query after restart in same scope only', async () => {
  const f = fixture()
  await f.connect()
  await f.send('target', pair)
  const { pending } = await f.send('stage', { source })
  let persisted
  f.handlers.save = () => {
    persisted = JSON.stringify(f.db.local.data)
    throw new Error('host went away ' + source)
  }
  assert.deepEqual(await f.send('save', { id: pending.id, ...pair }), fail('desktopOffline'))
  const { requestId, profileId } = f.native.at(-1)
  assert.equal(persisted.includes(requestId), true)
  assert.doesNotMatch(persisted, /private-value|Palette|Design/)
  f.db.session = area()
  f.wake()
  assert.equal((await f.send('state')).connected, false)
  const connect = f.handlers.connect
  f.handlers.connect = () => ok({ connectionId: randomUUID(), accountScope: 'b'.repeat(64) })
  const other = await f.connect()
  assert.deepEqual(other.tasks, [])
  assert.deepEqual(other.recent, [])
  await f.send('disconnect')
  f.handlers.connect = connect
  const same = await f.connect()
  assert.equal(same.target, undefined)
  assert.deepEqual(same.recent, [location])
  assert.equal(same.tasks[0].requestId, requestId)
  assert.equal(same.tasks[0].state, 'unknown')
  f.handlers.recheck = () => ok({ task: { ...same.tasks[0], state: 'saved', proof: 'private' } })
  const reply = await f.send('recheck', { requestId })
  assert.equal(reply.task.state, 'saved')
  assert.equal('proof' in reply.task, false)
  assert.equal(JSON.stringify(f.db.local.data).includes(requestId), false)
  await f.send('clearRecent')
  assert.deepEqual((await f.send('state')).recent, [])
  assert.equal(f.native.filter(m => m.action === 'save').length, 1)
  assert.equal(f.native.every(m => m.profileId === profileId), true)
})

test('invalid sources, malformed commands and request over-posting cannot bypass the native allowlist', async () => {
  const f = fixture()
  await f.connect()
  const count = f.native.length
  for (const bad of [null, '', 'data:image/png;base64,blob', 'blob:https://images.example/id', '../logo',
    'http://user@example.org', 'https://site.example:9000', source + '\n', source + 'a'.repeat(8192)]) {
    assert.equal((await f.send('save', { ...pair, source: bad })).ok, false)
  }
  for (const extra of [{ ...pair, parentId: 0 }, { ...pair, libraryId: '8' }, { ...pair, libraryId: Infinity }]) {
    assert.deepEqual(await f.send('target', extra), fail('invalidRequest'))
  }
  assert.deepEqual(await f.send('run', { action: 'save', ...pair, source }), fail('invalidRequest'))
  assert.equal(f.native.length, count)
  f.handlers.libraries = () => ok({ libraries: [{ id: 8, name: 'Library', proof: 'private' }], next: 2 })
  f.handlers.folders = () => ok({ location, folders: [], next: 'cursor' })
  assert.deepEqual(await f.send('libraries', { cursor: 1 }), ok({ libraries: [{ id: 8, name: 'Library' }], next: 2 }))
  assert.deepEqual(await f.send('folders', { libraryId: 8, action: 'save', source, requestId: 'bogus' }),
    ok({ location, folders: [], next: 'cursor' }))
  assert.deepEqual(Object.keys(f.native.at(-1)).sort(), ['action', 'connectionId', 'includeFiles', 'libraryId', 'profileId', 'v'])
  assert.equal(f.native.at(-1).includeFiles, true)
  const { task } = await f.send('save', { ...pair, source: source + '#private-fragment', requestId: 'invalid' })
  assert.equal(f.native.at(-1).source, source)
  assert.notEqual(task.requestId, 'invalid')
  f.handlers.locate = () => ok({ nodeId: 9999 })
  assert.deepEqual(await f.send('locate', { requestId: task.requestId }), ok())
})

test('requests mixed folders, preserves order and only exposes directory IDs', async () => {
  const f = fixture()
  await f.connect()
  const file = { type: 'file', name: 'a'.repeat(512) + '.' + 'x'.repeat(80), icon: 'react_ts' }
  const dir = { type: 'dir', id: 17, name: '绘画', icon: 'folder-comic' }
  const entries = [file, dir, { type: 'file', name: 'demo', icon: 'json_schema' }]
  const iconTheme = 'minimal-colored-outline-dark'
  f.handlers.folders = () => ok({
    location, iconTheme, next: 'more', entries: [
      { ...file, id: 99, filePath: '/private', source },
      { ...dir, storageKey: 'private' }, entries[2],
    ],
  })
  assert.deepEqual(await f.send('folders', { ...pair, cursor: 'page', includeFiles: false }),
    ok({ location, iconTheme, next: 'more', entries }))
  assert.equal(f.native.at(-1).includeFiles, true)
  assert.equal(f.native.at(-1).cursor, 'page')
  assert.equal(f.native.at(-1).parentId, pair.parentId)
  f.handlers.folders = () => ok({ location, entries: [] })
  assert.deepEqual(await f.send('folders', pair), ok({ location, entries: [] }))
  // Older desktops ignore includeFiles.
  f.handlers.folders = () => ok({ location, folders: [{ id: 17, name: dir.name, path: '/private' }] })
  assert.deepEqual(await f.send('folders', pair), ok({ location, folders: [{ id: 17, name: dir.name }] }))
})

test('malformed mixed or legacy replies cannot turn files into destinations', async () => {
  const f = fixture()
  await f.connect()
  const file = { type: 'file', name: 'demo', icon: 'warning' }
  const dir = { type: 'dir', id: 19, name: '目录', icon: 'folder-base' }
  for (const invalid of [
    { entries: null, folders: [] }, { entries: [null] }, { entries: Array(51).fill(file) },
    { entries: [file], iconTheme: 'minimal-unknown-light' },
    { entries: [{ ...dir, icon: 'folder-base-open' }] }, { entries: [{ ...dir, id: 0 }] },
    { entries: [{ ...file, icon: '../file' }] }, { entries: [{ ...file, icon: 'folder-base' }] },
    { entries: [{ ...file, name: 'a\\b' }] }, { entries: [{ ...file, name: 'a\u0000b' }] },
    { entries: [{ ...file, name: 'x'.repeat(594) }] }, { entries: [{ id: 19, name: 'plain' }] },
    { entries: [dir], location: { ...location, parentId: 42 } }, { entries: [dir], next: {} },
    { folders: [{ ...file, id: 19 }] },
  ]) {
    f.handlers.folders = () => ok({ location, ...invalid })
    assert.deepEqual(await f.send('folders', pair), fail('internalError'))
  }
  assert.equal((await f.send('state')).connected, true)
})

test('definitive invalid target leaves selection reusable, ambiguous failure does not', async () => {
  const f = fixture()
  await f.connect()
  await f.send('target', pair)
  const { pending } = await f.send('stage', { source })
  const save = () => f.send('save', { ...pair, id: pending.id })
  f.handlers.save = () => fail('targetInvalid')
  assert.deepEqual(await save(), fail('targetInvalid'))
  const state = await f.send('state')
  assert.deepEqual(state.pending, pending)
  assert.equal(state.target, undefined)
  assert.deepEqual(state.tasks, [])
  f.handlers.save = () => fail('timeout')
  assert.deepEqual(await save(), fail('timeout'))
  assert.equal((await f.send('state')).tasks[0].state, 'unknown')
  assert.deepEqual(await save(), fail('conflict'))
  assert.equal(f.native.filter(m => m.action === 'save').length, 2)
})

test('an outstanding request does not block cancellation, stale poll cannot undo it', async () => {
  const f = fixture()
  await f.connect()
  const { task } = await f.send('save', { ...pair, source })
  const gate = deferred()
  const polling = deferred()
  f.handlers.tasks = () => {
    polling.resolve()
    return gate.promise
  }
  const poll = f.send('refresh')
  await polling.promise
  f.handlers.cancel = () => ok({ task: { ...task, state: 'cancelled' } })
  assert.equal((await f.send('cancel', { requestId: task.requestId })).task.state, 'cancelled')
  gate.resolve(ok({ tasks: [task] }))
  assert.equal((await poll).tasks[0].state, 'cancelled')
})

test('a delayed save cannot discard a recovery identity when disconnect wins the race', async () => {
  const f = fixture()
  await f.connect()
  const gate = deferred()
  const started = deferred()
  f.handlers.save = ({ requestId }) => {
    started.resolve(requestId)
    return gate.promise
  }
  const saving = f.send('save', { ...pair, source })
  const requestId = await started.promise
  await f.send('disconnect')
  gate.resolve(ok({ task: { requestId, ...pair, createdAt: Date.now(), state: 'queued' } }))
  assert.deepEqual(await saving, fail('sessionChanged'))
  assert.equal((await f.send('state')).tasks.length, 0)
  const reconnected = await f.connect()
  assert.equal(reconnected.tasks[0]?.requestId, requestId)
})

test('late confirmation cannot override a newer quick target decision', async () => {
  const f = fixture()
  await f.connect()
  const gate = deferred()
  const started = deferred()
  f.handlers.resolve = () => {
    started.resolve()
    return gate.promise
  }
  const resolving = f.send('target', pair)
  await started.promise
  await f.send('clearTarget')
  gate.resolve(ok({ location }))
  assert.deepEqual(await resolving, fail('conflict'))
  await f.image()
  assert.equal(f.tasks.length, 0)
  assert.ok((await f.send('state')).pending.id)
})

test('save sessionChanged keeps original identity, busy allows explicit retry, neither is replayed', async () => {
  const f = fixture()
  await f.connect()
  const { pending } = await f.send('stage', { source })
  const save = () => f.send('save', { ...pair, id: pending.id })
  f.handlers.save = () => fail('busy')
  assert.deepEqual(await save(), fail('busy'))
  assert.deepEqual((await f.send('state')).pending, pending)
  assert.equal((await f.send('state')).tasks.length, 0)
  f.handlers.save = () => fail('sessionChanged')
  assert.deepEqual(await save(), fail('sessionChanged'))
  const original = f.native.at(-1).requestId
  const offline = await f.send('state')
  assert.equal(offline.connected, false)
  assert.equal(offline.pending, undefined)
  assert.equal(offline.notice, 'sessionChanged')
  const restored = await f.connect()
  assert.equal(restored.tasks.length, 1)
  assert.equal(restored.tasks[0].requestId, original)
  assert.equal(restored.tasks[0].state, 'unknown')
  assert.equal(f.native.filter(m => m.action === 'save').length, 2)
})

test('desktop resolves queued destination later; visible refresh validates it but progress polls do not', async () => {
  const f = fixture()
  await f.connect()
  f.handlers.save = ({ requestId }) => ok({ task: { requestId, ...pair, createdAt: Date.now(), state: 'queued' } })
  const { task } = await f.send('save', { ...pair, source })
  assert.deepEqual((await f.send('state')).recent, [])
  f.tasks.push({ ...task, state: 'reading', location })
  assert.deepEqual((await f.send('refresh')).recent, [location])
  await f.send('target', pair)
  const count = f.native.length
  await Promise.all([f.send('refresh'), f.send('refresh')])
  assert.deepEqual(f.native.slice(count).map(m => m.action), ['tasks'])
  const renamed = { ...location, path: '/New name' }
  f.handlers.resolve = () => ok({ location: renamed })
  assert.deepEqual((await f.send('refresh', { resolve: true })).target, renamed)
  f.handlers.resolve = () => fail('targetInvalid')
  const state = await f.send('refresh', { resolve: true })
  assert.equal(state.target, undefined)
  assert.equal(state.notice, 'targetInvalid')
  assert.equal((await f.send('state', { windowId: 3 })).notice, undefined)
  assert.deepEqual(state.recent, [])
  await f.image()
  assert.ok((await f.send('state')).pending.id)
})

test('closed windows cannot regain pending signed sources from late rejection', async () => {
  const f = fixture()
  await f.connect()
  await f.send('target', pair)
  f.handlers.save = () => fail('targetInvalid')
  await f.image()
  const state = await f.send('state')
  assert.equal(state.target, undefined)
  assert.ok(state.pending.id)
  const gate = deferred()
  const started = deferred()
  f.handlers.save = () => {
    started.resolve()
    return gate.promise
  }
  const saving = f.send('save', { ...pair, id: state.pending.id })
  await started.promise
  await f.close()
  gate.resolve(fail('targetInvalid'))
  assert.deepEqual(await saving, fail('targetInvalid'))
  assert.doesNotMatch(JSON.stringify(f.db.session.data), /private-value/)
  assert.equal((await f.send('state')).pending, undefined)
})

test('failure to record recovery prevents dispatch; expired pending cannot be revived by a worker restart', async () => {
  const f = fixture()
  await f.connect()
  const { pending } = await f.send('stage', { source })
  const write = f.db.local.set
  f.db.local.set = async () => { throw new Error('quota') }
  const save = () => f.send('save', { ...pair, id: pending.id })
  assert.deepEqual(await save(), fail('internalError'))
  assert.equal(f.native.some(m => m.action === 'save'), false)
  assert.deepEqual((await f.send('state')).pending, pending)
  f.db.local.set = write
  f.db.session.data.collector.pending[7].expiresAt = 1
  f.wake()
  assert.equal((await f.send('state')).pending, undefined)
  assert.deepEqual(await save(), fail('conflict'))
  assert.doesNotMatch(JSON.stringify(f.db.session.data), /private-value/)
})

test('unknown remains queryable after repeated manual checks, including a missing receipt', async () => {
  const f = fixture()
  await f.connect()
  f.handlers.save = () => fail('timeout')
  assert.deepEqual(await f.send('save', { ...pair, source }), fail('timeout'))
  const [unknown] = (await f.send('state')).tasks
  const { requestId } = unknown
  const check = () => f.send('recheck', { requestId })
  f.handlers.recheck = () => fail('taskMissing')
  assert.deepEqual(await check(), fail('taskMissing'))
  f.handlers.recheck = () => ok({ task: unknown })
  assert.equal((await check()).task.state, 'unknown')
  assert.equal((await check()).task.state, 'unknown')
  f.wake()
  assert.equal((await f.send('state')).tasks[0].requestId, requestId)
  assert.equal((await check()).task.state, 'unknown')
  const requests = f.native.filter(m => m.action === 'save' || m.action === 'recheck')
  assert.deepEqual(requests.map(m => m.action), ['save', 'recheck', 'recheck', 'recheck', 'recheck'])
  assert.ok(requests.every(m => m.requestId === requestId))
  assert.ok(requests.slice(1).every(m => !('source' in m)))
})

test('a delayed queue acknowledgment cannot regress a task already cancelled in another window', async () => {
  const f = fixture()
  await f.connect()
  const gate = deferred()
  const started = deferred()
  f.handlers.save = ({ requestId }) => {
    const task = { requestId, ...pair, createdAt: Date.now(), state: 'queued' }
    f.tasks.push(task)
    started.resolve(task)
    return gate.promise
  }
  const save = f.send('save', { ...pair, source })
  const task = await started.promise
  await f.send('refresh', { windowId: 9 })
  f.handlers.cancel = () => ok({ task: { ...task, state: 'cancelled' } })
  assert.equal((await f.send('cancel', { windowId: 9, requestId: task.requestId })).task.state, 'cancelled')
  gate.resolve(ok({ task }))
  await save
  assert.equal((await f.send('state')).tasks[0].state, 'cancelled')
})

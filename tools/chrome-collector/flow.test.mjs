import { EventEmitter } from 'node:events'
import { randomUUID } from 'node:crypto'
import { createElement } from 'react'
import { act, create } from 'react-test-renderer'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { COLLECTOR_IPC as ipc } from '@/shared/chrome-collector'
import { uploadManager } from '@/utils/uploadManager'
import { AppearanceViewContext } from '@/features/appearance/appearance.context'
import ChromeCollector from '@/features/chrome-collector/ChromeCollector'
import { createCollectorBroker } from '../../electron/service/chrome-collector/broker'
import { createCollector } from '../../chrome-extension/worker-session.js'

// Run the Chrome worker, desktop broker, authenticated React listener, metadata
// adapter and UploadManager together. Substitute only platform and service I/O.
const fixture = vi.hoisted(() => ({
  user: { id: 9, username: 'sample' }, dialog: vi.fn(), stage: vi.fn(), metadata: vi.fn(),
  access: vi.fn(), notify: vi.fn(), locate: vi.fn(), navigate: vi.fn(),
  fetch: vi.fn(), put: vi.fn(), cleanup: vi.fn(), stop: vi.fn(),
}))
vi.mock('electron', () => ({ dialog: { showMessageBox: fixture.dialog } }))
vi.mock('../../electron/service/chrome-collector/transport', () => ({
  isCollectorInstalled: () => true,
  startCollectorTransport: async callback => { fixture.receive = callback; return fixture.stop },
}))
vi.mock('../../electron/service/chrome-collector/public-image', () => ({
  stagePublicImage: fixture.stage, PublicImageError: class extends Error {},
}))
vi.mock('react-router-dom', () => ({ useNavigate: () => fixture.navigate }))
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: fixture.user, loading: false }) }))
vi.mock('@/config/api', () => ({ API_CONFIG: { BASE_URL: 'https://app.invalid' } }))
vi.mock('@/utils/auth', () => ({ auth: {
  getToken: () => 'fixture', getUsername: () => fixture.user?.username, getUserInfo: () => fixture.user,
} }))
vi.mock('@/utils/runtimeLogger', () => ({ runtimeLogger: { warn: vi.fn() } }))
vi.mock('@/service/auth-session-release', () => ({
  registerAuthSessionRuntime: () => () => {}, clearAuthSessionAndDisposeWorkspaces: vi.fn(),
}))
vi.mock('@/service/request/ipcRequest', () => ({ ipcRequest: fixture.metadata }))
vi.mock('@/service/library-access.api', () => ({ libraryAccessApi: { status: fixture.access } }))
vi.mock('@/features/file-explorer/services/tree-locate', () => ({ locateNodeInDirectoryTree: fixture.locate }))
vi.mock('@/features/file-viewer/services/local-text-edits', () => ({ confirmLocalEdits: async () => true }))
vi.mock('@/features/file-explorer/services/node-mutation-events', () => ({ notifyLibraryNodesMutated: fixture.notify }))

const library = { id: 12, userId: 9, accessLocked: false, name: '资料库' }
const root = { libraryId: 12, id: 20, parentId: 0, path: '/', type: 'dir', name: 'Root', archiveMode: 0 }
const folder = { ...root, id: 32, parentId: root.id, path: '/参考', name: '参考' }
const target = { libraryId: 12, parentId: 32 }
const node = { ...target, type: 'file', id: 46, name: 'image (2)', ext: 'png', fileSize: 4,
  archiveMode: 0, path: '/参考/image (2).png', storageKey: 'private-key' }
const source = 'https://images.invalid/main?signature=private-parameter'
const preview = { ...node, id: 35, parentId: root.id, name: 'drawing', path: '/drawing.png', source }
const staged = { filePath: '/fixture/image.png', cleanupPath: '/fixture', fileName: 'image.png', size: 4, mimeType: 'image/png' }
const ok = data => ({ status: 200, body: { code: '0', data } })

function area() {
  const data = {}
  return {
    data,
    async get(key) { return structuredClone({ [key]: data[key] }) },
    async set(values) { Object.assign(data, structuredClone(values)) },
  }
}

let broker, win, renderer, worker, api, connectionId, wire
const command = (type, fields) => worker.command({ type, windowId: 11, connectionId, ...fields })

beforeEach(async () => {
  vi.resetAllMocks()
  fixture.user = { id: 9, username: 'sample' }
  fixture.stage.mockResolvedValue(staged)
  fixture.cleanup.mockResolvedValue(true)
  fixture.access.mockResolvedValue({ accessLocked: false, unlocked: true })
  fixture.metadata.mockImplementation(async (path, options) => {
    if (path.startsWith('/v1/libraries/scroll?')) return { data: { items: [library] } }
    if (path === '/v1/libraries/12') return { data: library }
    if (path !== '/v1/nodes/metadata/query') throw new Error('unexpected read')
    const query = JSON.parse(options.body)
    const entries = [root, folder, preview, node].filter(n => query.mode === 'node'
      ? n.id === query.nodeId
      : query.mode === 'children' && n.parentId === (query.parentId ?? root.id) && (!query.nodeType || query.nodeType === n.type))
    return { data: { root, entries, hasMore: false } }
  })
  fixture.put.mockResolvedValue({ etag: 'etag', sourceVersion: 'v1', sourceSize: 4 })
  fixture.fetch.mockResolvedValueOnce(ok({
    uploadId: 'private-upload', storageKey: node.storageKey, mode: 'single', partSize: 4, totalParts: 1,
  })).mockResolvedValueOnce(ok({ parts: [{ partNumber: 1, url: 'https://store.invalid/put' }] }))

  const handlers = new Map()
  const contents = Object.assign(new EventEmitter(), {
    ipc: { handle: (name, callback) => handlers.set(name, callback) },
    send: (name, value) => contents.emit(name, structuredClone(value)),
  })
  win = Object.assign(new EventEmitter(), {
    webContents: contents, isDestroyed: () => false, isMinimized: () => true, restore: vi.fn(), show: vi.fn(),
  })
  broker = createCollectorBroker('https://app.invalid', () => win, vi.fn())
  broker.bind(win, event => event.trusted)
  await broker.start()
  const invoke = async (name, ...args) => handlers.get(name)({ trusted: true }, ...structuredClone(args))
  vi.stubGlobal('localStorage', { getItem: () => null })
  vi.stubGlobal('window', {
    location: { hash: '#/libraries/12' },
    electronChromeCollector: {
      bind: owner => invoke(ipc.bind, owner),
      onRequest: fn => { contents.on(ipc.dispatch, fn); return () => contents.off(ipc.dispatch, fn) },
      reply: (...args) => invoke(ipc.reply, ...args),
      stageDroppedImage: (...args) => invoke(ipc.stage, ...args),
      cancelRead: id => invoke(ipc.cancel, id),
    },
    BroadcastChannel: class { postMessage() {} close() {} },
    electronAPI: {
      fetch: fixture.fetch, uploadPresignedPut: fixture.put, cleanupTempImportPath: fixture.cleanup,
      uploadAbort: async () => {}, onUploadProgress: () => () => {},
    },
  })
  act(() => { renderer = create(createElement(ChromeCollector)) })
  connectionId = undefined
  wire = []
  api = { storage: { local: area(), session: area() }, runtime: {
    async sendMessage() {},
    async sendNativeMessage(host, request) {
      expect(host).toBe('com.loyce.omniflow.collector')
      const reply = structuredClone(await fixture.receive(request))
      wire.push({ request, reply })
      return reply
    },
  } }
  worker = createCollector(api)
})

afterEach(() => {
  act(() => renderer.unmount())
  broker.dispose()
  uploadManager.clearTaskRecords()
  vi.unstubAllGlobals()
})

async function connect() {
  const connected = await command('connect')
  expect(connected).toMatchObject({ ok: true, connected: true })
  connectionId = connected.connectionId
}

it('uses the active desktop theme on the next page without replacing the paired workspace', async () => {
  const view = (iconThemeId, mode) => createElement(AppearanceViewContext.Provider,
    { value: { iconThemeId, mode } }, createElement(ChromeCollector))
  act(() => renderer.update(view('omniflow.outline', 'light')))
  await connect()
  expect(await command('folders', { libraryId: 12 })).toMatchObject({ ok: true, iconTheme: 'outline' })
  act(() => renderer.update(view('omniflow.minimal-soft-fill', 'dark')))
  expect(await command('folders', { libraryId: 12 })).toMatchObject({ ok: true, iconTheme: 'minimal-soft-fill-dark' })
  expect(wire.filter(({ request }) => request.action === 'connect')).toHaveLength(1)
})

it('picks an image before pairing, resolves a real directory ID, saves once and locates the renamed file', async () => {
  fixture.fetch.mockResolvedValueOnce(ok(node))
  await worker.image(11, source, true)
  const { pending } = await command('state')
  expect(pending.id).toBeTruthy()
  expect(wire).toHaveLength(0)
  await connect()
  expect(fixture.dialog).not.toHaveBeenCalled()
  expect(await command('libraries')).toEqual({ ok: true, libraries: [{ id: 12, name: '资料库' }] })
  const page = await command('folders', { libraryId: 12 })
  expect(page.location).toMatchObject({ parentId: root.id, path: '/' })
  expect(page.entries).toStrictEqual([
    { type: 'dir', id: folder.id, name: '参考', icon: 'folder-base' },
    { type: 'file', name: 'drawing.png', icon: 'image' },
  ])
  const { request, reply } = wire.at(-1)
  expect(request).toMatchObject({ action: 'folders', includeFiles: true })
  expect(reply).toStrictEqual(page)
  expect(JSON.parse(fixture.metadata.mock.lastCall[1].body)).toEqual({ libraryId: 12, mode: 'children', limit: 50 })
  expect(await fixture.receive({ ...request, includeFiles: undefined })).toEqual({
    ok: true, location: page.location, folders: [{ id: folder.id, name: '参考' }],
  })
  const { task } = await command('save', { ...target, id: pending.id })
  expect(task).toMatchObject({ ...target, location: { path: '/参考' } })
  expect(await command('save', { ...target, id: pending.id })).toMatchObject({ ok: false, error: 'conflict' })
  await vi.waitFor(() => expect(fixture.cleanup).toHaveBeenCalledWith(staged.cleanupPath))
  worker = createCollector(api)
  const state = await command('refresh')
  expect(uploadManager.getTasks()[0].error).toBeNull()
  expect(state.recent).toMatchObject([{ ...target, path: '/参考' }])
  expect(state.tasks).toMatchObject([{ requestId: task.requestId, state: 'saved', fileName: 'image (2).png' }])
  expect(await command('locate', { requestId: randomUUID() })).toEqual({ ok: false, error: 'taskMissing' })
  expect(win.restore).not.toHaveBeenCalled()
  expect(win.show).not.toHaveBeenCalled()
  expect(await command('locate', { requestId: task.requestId })).toEqual({ ok: true })
  expect(win.restore).toHaveBeenCalledOnce()
  expect(win.show).toHaveBeenCalledOnce()
  expect(fixture.locate).toHaveBeenCalledWith({ libraryId: 12, nodeId: node.id })
  expect(fixture.put).toHaveBeenCalledOnce()
  expect(fixture.notify).toHaveBeenCalledOnce()
  expect(JSON.stringify(wire.map(x => x.reply))).not.toMatch(/private-|\/fixture|storageKey|nodeId|uploadId/)
  expect(JSON.stringify(api.storage.local.data)).not.toMatch(/参考|资料库|image|private-/)
})

it('rejects a guessed file ID as a target or save destination without losing the gesture or session', async () => {
  await connect()
  await worker.image(11, source, true)
  const { pending } = await command('state')
  await command('target', target)
  const forged = { libraryId: library.id, parentId: preview.id }
  const refused = { ok: false, error: 'targetInvalid' }
  expect(await command('target', forged)).toEqual(refused)
  expect(await command('save', { ...forged, id: pending.id })).toEqual(refused)
  expect(await command('refresh')).toMatchObject({ connected: true, connectionId, target, pending, tasks: [] })
  expect(fixture.stage).not.toHaveBeenCalled()
  expect(fixture.fetch).not.toHaveBeenCalled()
})

it('rechecks an uncertain quick save under its own operation without another upload or temporary file', async () => {
  fixture.fetch.mockResolvedValueOnce({ status: 503 }).mockResolvedValueOnce(ok({ state: 'uncommitted' }))
  await connect()
  await command('target', target)
  await worker.image(11, source, false)
  await vi.waitFor(() => expect(fixture.cleanup).toHaveBeenCalledOnce())
  const { tasks } = await command('refresh')
  expect(tasks).toMatchObject([{ state: 'unknown', ...target }])
  const requestId = tasks[0].requestId
  fixture.fetch.mockResolvedValueOnce(ok({ state: 'committed', node }))
  expect(await command('recheck', { requestId })).toMatchObject({ ok: true, task: { requestId, state: 'saved' } })
  expect(fixture.fetch.mock.calls[3][0]).toBe(fixture.fetch.mock.calls[4][0])
  expect(fixture.stage).toHaveBeenCalledOnce()
  expect(fixture.put).toHaveBeenCalledOnce()
  expect(fixture.notify).toHaveBeenCalledOnce()
})

it('revokes the old profile and does not stage an image after a target is locked', async () => {
  await connect()
  await command('target', target)
  expect((await command('folders', target)).entries).toStrictEqual([{ type: 'file', name: 'image (2).png', icon: 'image' }])
  fixture.access.mockResolvedValue({ accessLocked: true, unlocked: true })
  expect(await command('folders', target)).toEqual({ ok: false, error: 'accessDenied' })
  expect(wire.at(-1).reply).toEqual({ ok: false, error: 'accessDenied' })
  await worker.image(11, source, false)
  const state = await command('state')
  expect(state.target).toBeUndefined()
  expect(state.pending).toBeTruthy()
  expect(fixture.stage).not.toHaveBeenCalled()
  fixture.user = { id: 10, username: 'another' }
  act(() => renderer.update(createElement(ChromeCollector)))
  expect(broker.connected()).toBe(false)
  expect(await command('refresh')).toEqual({ ok: false, error: 'notConnected' })
  const fresh = await command('connect')
  expect(fresh).toMatchObject({ ok: true, recent: [], tasks: [] })
  expect(fresh.pending).toBeUndefined()
  expect(fixture.fetch).not.toHaveBeenCalled()
})

it('requires a bound workspace after navigation and rejects a mismatched profile', async () => {
  await connect()
  win.webContents.emit('did-start-navigation', { isMainFrame: true, isSameDocument: false })
  expect(broker.connected()).toBe(false)
  expect(await command('refresh')).toEqual({ ok: false, error: 'notConnected' })
  expect(await command('connect')).toEqual({ ok: false, error: 'notSignedIn' })
  act(() => renderer.update(createElement(ChromeCollector, { key: 'new-page' })))
  await connect()
  const request = { v: 1, action: 'tasks', profileId: randomUUID(), connectionId }
  expect(await fixture.receive(request)).toEqual({ ok: false, error: 'notConnected' })
  expect(await fixture.receive({ ...request, v: 2 })).toEqual({ ok: false, error: 'versionMismatch' })
  expect(await command('disconnect')).toMatchObject({ ok: true, connected: false })
  expect(broker.connected()).toBe(false)
})

it('replaces a profile immediately, releasing its pending page and revoking its connection ID', async () => {
  await connect()
  let release
  fixture.metadata.mockImplementationOnce(() => new Promise(resolve => { release = resolve }))
  const page = command('libraries')
  await vi.waitFor(() => expect(release).toBeTypeOf('function'))
  const profileId = randomUUID()
  const replacement = fixture.receive({ v: 1, action: 'connect', profileId })
  const old = { v: 1, action: 'tasks', profileId: api.storage.local.data.profileId, connectionId }
  expect(await fixture.receive(old)).toEqual({ ok: false, error: 'notConnected' })
  const fresh = await replacement
  expect(fresh.ok).toBe(true)
  expect(fresh.connectionId).not.toBe(connectionId)
  expect(await page).toEqual({ ok: false, error: 'sessionChanged' })
  release({ data: { items: [library] } })
  expect(await fixture.receive({ ...old, profileId })).toEqual({ ok: false, error: 'notConnected' })
  expect(await fixture.receive({ ...old, profileId, connectionId: fresh.connectionId })).toEqual({ ok: true, tasks: [] })
  expect(fixture.dialog).not.toHaveBeenCalled()
  expect(win.show).not.toHaveBeenCalled()
})

it('keeps the selected image on an explicit catalog rejection without marking an upload uncertain', async () => {
  await connect()
  await worker.image(11, source, true)
  const { pending } = await command('state')
  fixture.metadata.mockRejectedValueOnce(new Error('private failure'))
  const response = await command('save', { ...target, id: pending.id })
  expect(response).toEqual({ ok: false, error: 'catalogUnavailable' })
  expect(await command('state')).toMatchObject({ pending, tasks: [] })
  expect(fixture.stage).not.toHaveBeenCalled()
})

it('rejects invalid commands and coalesces concurrent request IDs before accepting any image bytes', async () => {
  await connect()
  const save = {
    v: 1, action: 'save', profileId: api.storage.local.data.profileId, connectionId,
    requestId: randomUUID(), ...target, source,
  }
  const receive = fixture.receive
  for (const fields of [{ action: 'fetch' }, { parentId: 0 }, { libraryId: '12' }, { requestId: 'bad' }]) {
    expect(await receive({ ...save, ...fields })).toEqual({ ok: false, error: 'invalidRequest' })
  }
  expect(await receive({ ...save, source: 'file:///example' })).toEqual({ ok: false, error: 'invalidSource' })
  let release
  fixture.access.mockImplementationOnce(() => new Promise(resolve => { release = resolve }))
  const first = receive(save)
  await vi.waitFor(() => expect(release).toBeTypeOf('function'))
  const repeated = receive(save)
  expect(await receive({ ...save, parentId: root.id })).toEqual({ ok: false, error: 'conflict' })
  expect((await command('refresh')).tasks).toEqual([])
  expect(fixture.stage).not.toHaveBeenCalled()
  fixture.fetch.mockResolvedValueOnce(ok(node))
  release({ accessLocked: false, unlocked: true })
  const replies = await Promise.all([first, repeated])
  for (const reply of replies) expect(reply).toMatchObject({ ok: true, task: { requestId: save.requestId } })
  await vi.waitFor(() => expect(fixture.cleanup).toHaveBeenCalledOnce())
  expect(await receive(save)).toMatchObject({ ok: true, task: { state: 'saved' } })
  expect(fixture.stage).toHaveBeenCalledOnce()
  expect(fixture.put).toHaveBeenCalledOnce()
})

it('cancels queued and active reads, enforcing a three-image cap with no upload calls', async () => {
  await connect()
  fixture.stage.mockImplementation((_, signal) => new Promise((_, reject) => {
    signal.addEventListener('abort', () => reject(new Error('cancelled')), { once: true })
  }))
  const items = []
  for (let i = 0; i < 4; i++) {
    const { task } = await command('save', { ...target, source: source + i })
    items.push(task)
  }
  expect(items.map(t => t.state)).toEqual(['reading', 'reading', 'reading', 'queued'])
  for (const { requestId } of items.reverse()) await command('cancel', { requestId })
  await vi.waitFor(async () => {
    const { tasks } = await command('refresh')
    expect(tasks.map(t => t.state)).toEqual(Array(4).fill('cancelled'))
  })
  expect(fixture.stage).toHaveBeenCalledTimes(3)
  expect(fixture.fetch).not.toHaveBeenCalled()
})

it('ignores a directory page that arrives after a desktop disconnect', async () => {
  await connect()
  let release
  fixture.metadata.mockImplementationOnce(() => new Promise(resolve => { release = resolve }))
  const page = command('libraries')
  await vi.waitFor(() => expect(release).toBeTypeOf('function'))
  broker.disconnect()
  release({ data: { items: [library] } })
  expect(await page).toEqual({ ok: false, error: 'sessionChanged' })
  expect(await command('state')).toMatchObject({ connected: false, tasks: [], recent: [] })
})

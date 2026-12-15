import { EventEmitter } from 'node:events'
import type { WebContents } from 'electron'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { isSystemMemoryLow } from '../system-memory'
import { EmbeddedBrowserMemorySaver } from './embeddedBrowserMemorySaver'
import { restoreIdlePage } from './embeddedBrowserPageResume'

vi.mock('../system-memory', async importOriginal => ({
  ...await importOriginal<typeof import('../system-memory')>(), isSystemMemoryLow: vi.fn(() => false),
}))

const maximum = { mode: 'maximum', keepActiveSites: [] }
const idle = 10 * 60_000
const review = 30_000
const advance = (ms: number) => vi.advanceTimersByTimeAsync(ms)
const url = 'https://read.example.test/chapter'

function guestStub(id: number) {
  const inactive = (): boolean => false
  const ipc = new EventEmitter()
  const event = new EventEmitter()
  const mainFrame = { frames: [] as unknown[], detached: false, send: vi.fn() }
  const navigationHistory = {
    getActiveIndex: () => 1,
    length: () => 2,
    getAllEntries: () => [
      { title: 'Book', url: 'https://example.test/', pageState: 'form-values' },
      { title: 'Page', url, pageState: 'sensitive-state' },
    ],
    restore: vi.fn(() => Promise.resolve()),
  }
  const contents = Object.assign(event, {
    id, ipc, mainFrame, navigationHistory,
    getZoomFactor: () => 1.15, getURL: (): string => url, setZoomFactor: vi.fn(),
    debugger: { isAttached: () => false },
    isDestroyed: inactive, isCrashed: inactive, isLoading: inactive, isLoadingMainFrame: inactive, isWaitingForResponse: inactive,
    isCurrentlyAudible: inactive, isBeingCaptured: inactive, isDevToolsOpened: inactive,
    close: vi.fn(),
  })
  const guest = contents as unknown as WebContents
  return { guest, contents, mainFrame, ipc }
}

function fixture() {
  const owner = { isDestroyed: () => false } as WebContents
  const { guest, contents, mainFrame, ipc } = guestStub(88)
  const host = {
    isAttached: vi.fn(() => false), ownsPage: vi.fn(() => true), canRelease: vi.fn(() => true),
    released: vi.fn(), markDiscarded: vi.fn(), wake: vi.fn(),
  }
  const saver = new EmbeddedBrowserMemorySaver(host)
  const reply = (position: unknown = { x: 0, y: 182 }, frame: unknown = mainFrame) => {
    const nonce = mainFrame.send.mock.calls.at(-1)?.[1]
    ipc.emit('browser-memory:checked', { sender: guest, senderFrame: frame }, nonce, position)
  }
  saver.configure(owner, maximum, [])
  saver.track('tab', owner, guest)
  saver.requestActivity(contents.id, 1, 'document-read')
  contents.emit('did-navigate', {}, url)
  return { contents, owner, guest, saver, host, reply, mainFrame, ipc }
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] })
  vi.mocked(isSystemMemoryLow).mockReturnValue(false)
})
afterEach(() => { vi.clearAllTimers(); vi.useRealTimers() })

describe('browser page private memory', () => {
  const response = 'browser-memory:measured'

  it('shares an in-flight read only for the current guest, even when saving is disabled', async () => {
    const { saver, owner, guest, mainFrame, ipc, host } = fixture()
    saver.configure(owner, { ...maximum, mode: 'off' }, [])
    host.canRelease.mockReturnValue(false)
    await advance(idle)
    await expect(saver.getPagePrivateBytes(guest, 'tab')).resolves.toBeNull()
    await expect(saver.getPagePrivateBytes(owner, 'unknown')).resolves.toBeNull()
    expect(mainFrame.send).not.toHaveBeenCalled()
    const first = saver.getPagePrivateBytes(owner, 'tab')
    const second = saver.getPagePrivateBytes(owner, 'tab')
    expect(mainFrame.send).toHaveBeenCalledOnce()
    expect(mainFrame.send).toHaveBeenCalledWith('browser-memory:measure', expect.any(String))
    const token = mainFrame.send.mock.calls[0][1]
    const event = { sender: guest, senderFrame: mainFrame }
    ipc.emit(response, { ...event, sender: owner }, token, 1)
    ipc.emit(response, { ...event, senderFrame: {} }, token, 2)
    ipc.emit(response, event, 'unknown', 3)
    expect(ipc.listenerCount(response)).toBe(1)
    ipc.emit(response, event, token, 1537)
    expect(await Promise.all([first, second])).toEqual([1537 * 1024, 1537 * 1024])
    const fresh = saver.getPagePrivateBytes(owner, 'tab')
    ipc.emit(response, event, token, 1)
    ipc.emit(response, event, mainFrame.send.mock.calls[1][1], 2048)
    await expect(fresh).resolves.toBe(2048 * 1024)
    expect(ipc.listenerCount(response)).toBe(0)
    expect(vi.getTimerCount()).toBe(0)
    expect(host.wake).not.toHaveBeenCalled()
  })

  it('keeps concurrent tabs independent when one guest navigates and starts another read', async () => {
    const { saver, owner, guest, contents, ipc, mainFrame } = fixture()
    const other = guestStub(89)
    saver.track('other', owner, other.guest)
    const stale = saver.getPagePrivateBytes(owner, 'tab')
    const unaffected = saver.getPagePrivateBytes(owner, 'other')
    contents.emit('did-start-navigation', { isMainFrame: true })
    contents.emit('did-navigate', {}, url)
    other.contents.emit('did-start-navigation', { isMainFrame: false })
    const fresh = saver.getPagePrivateBytes(owner, 'tab')
    await expect(stale).resolves.toBeNull()
    const duplicate = saver.getPagePrivateBytes(owner, 'tab')
    expect(mainFrame.send).toHaveBeenCalledTimes(2)
    expect(other.mainFrame.send).toHaveBeenCalledOnce()
    const event = { sender: guest, senderFrame: mainFrame }
    ipc.emit(response, event, mainFrame.send.mock.calls[0][1], 1)
    ipc.emit(response, event, mainFrame.send.mock.calls[1][1], 2)
    other.ipc.emit(response, { sender: other.guest, senderFrame: other.mainFrame }, other.mainFrame.send.mock.calls[0][1], 3)
    expect(await Promise.all([fresh, duplicate, unaffected])).toEqual([2048, 2048, 3072])
    saver.dispose()
  })

  it('rejects invalid counters, unavailable frames, timeouts and late replies without retaining listeners', async () => {
    const { saver, owner, guest, contents, mainFrame, ipc, host } = fixture()
    host.ownsPage.mockReturnValueOnce(false)
    await expect(saver.getPagePrivateBytes(owner, 'tab')).resolves.toBeNull()
    contents.isCrashed = () => true
    await expect(saver.getPagePrivateBytes(owner, 'tab')).resolves.toBeNull()
    contents.isCrashed = () => false
    contents.isLoadingMainFrame = () => true
    await expect(saver.getPagePrivateBytes(owner, 'tab')).resolves.toBeNull()
    contents.isLoadingMainFrame = () => false
    mainFrame.detached = true
    await expect(saver.getPagePrivateBytes(owner, 'tab')).resolves.toBeNull()
    mainFrame.detached = false
    expect(mainFrame.send).not.toHaveBeenCalled()
    mainFrame.send.mockImplementationOnce(() => { throw new Error('unavailable') })
    await expect(saver.getPagePrivateBytes(owner, 'tab')).resolves.toBeNull()
    const event = { sender: guest, senderFrame: mainFrame }
    for (const counter of [null, '1024', -1, 0, Infinity, Number.MAX_SAFE_INTEGER]) {
      const pending = saver.getPagePrivateBytes(owner, 'tab')
      ipc.emit(response, event, mainFrame.send.mock.calls.at(-1)?.[1], counter)
      await expect(pending).resolves.toBeNull()
    }
    const pending = saver.getPagePrivateBytes(owner, 'tab')
    await advance(1000)
    await expect(pending).resolves.toBeNull()
    expect(ipc.emit(response, event, mainFrame.send.mock.calls.at(-1)?.[1], 2048)).toBe(false)
    saver.dispose()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('drops a sample on navigation, library switch, crash, replacement or loss of ownership', async () => {
    for (const change of ['start', 'commit', 'same-page', 'library', 'crash', 'frame', 'replace', 'destroyed', 'forget', 'dispose', 'owner']) {
      const { saver, owner, guest, contents, mainFrame, ipc, host } = fixture()
      const pending = saver.getPagePrivateBytes(owner, 'tab')
      expect(ipc.listenerCount(response)).toBe(1)
      switch (change) {
        case 'start': contents.emit('did-start-navigation', { isMainFrame: true }); break
        case 'commit': contents.emit('did-navigate', {}, url); break
        case 'same-page': contents.emit('did-navigate-in-page', {}, url + '#part', true); break
        case 'library': saver.configure(owner, null, []); saver.configure(owner, maximum, []); break
        case 'crash': contents.emit('render-process-gone'); break
        case 'frame': contents.mainFrame = guestStub(99).mainFrame; break
        case 'replace': saver.track('tab', owner, guestStub(99).guest); break
        case 'destroyed': contents.emit('destroyed'); break
        case 'forget': saver.forget('tab'); break
        case 'dispose': saver.dispose(); break
        case 'owner': host.ownsPage.mockReturnValue(false); break
      }
      ipc.emit(response, { sender: guest, senderFrame: mainFrame }, mainFrame.send.mock.calls[0][1], 1024)
      expect(await pending, change).toBeNull()
      expect(ipc.listenerCount(response)).toBe(0)
      saver.dispose()
    }
  })

  it('never delays idle release or wakes a closing or discarded page', async () => {
    const { saver, owner, contents, host, mainFrame, reply } = fixture()
    await advance(idle - 1)
    const reading = saver.getPagePrivateBytes(owner, 'tab')
    await advance(1)
    expect(mainFrame.send).toHaveBeenLastCalledWith('browser-memory:check', expect.any(String))
    reply()
    await advance(0)
    await expect(reading).resolves.toBeNull()
    expect(contents.close).toHaveBeenCalledOnce()
    await expect(saver.getPagePrivateBytes(owner, 'tab')).resolves.toBeNull()
    contents.emit('destroyed')
    await expect(saver.getPagePrivateBytes(owner, 'tab')).resolves.toBeNull()
    expect(mainFrame.send).toHaveBeenCalledTimes(2)
    expect(host.wake).not.toHaveBeenCalled()
    expect(saver.resumeState('tab', owner)).toBeDefined()
  })
})

describe('browser guest memory ownership', () => {
  it('retains the logical tab, preserving navigation and zoom only after native destruction', async () => {
    const { owner, guest, contents, saver, host, reply, mainFrame } = fixture()
    await advance(idle - 1)
    expect(mainFrame.send).not.toHaveBeenCalled()
    await advance(1)
    expect(mainFrame.send).toHaveBeenCalledWith('browser-memory:check', expect.any(String))
    reply(undefined, {}) // A stale frame cannot grant release.
    await advance(0)
    expect(contents.close).not.toHaveBeenCalled()
    reply()
    await advance(0)
    expect(contents.close).toHaveBeenCalledWith({ waitForBeforeUnload: true })
    expect(saver.resumeState('tab', owner)).toBeUndefined()
    contents.emit('destroyed')
    expect(host.released).toHaveBeenCalledOnce()
    expect(saver.resumeState('tab', guest)).toBeUndefined()
    const state = saver.resumeState('tab', owner)!
    expect(state).toEqual({
      position: { x: 0, y: 182 }, index: 1, zoom: 1.15,
      entries: [{ title: 'Book', url: 'https://example.test/' }, { title: 'Page', url }],
    })
    if ('navigateTo' in state) throw new Error('Expected saved history')
    restoreIdlePage(guest, state)
    expect(contents.navigationHistory.restore).toHaveBeenCalledWith({ entries: state.entries, index: 1 })
    contents.emit('did-finish-load')
    expect(contents.setZoomFactor).toHaveBeenCalledWith(1.15)
    expect(mainFrame.send).toHaveBeenLastCalledWith('browser-memory:restore', 0, 182)
    saver.forget('tab')
    expect(saver.resumeState('tab', owner)).toBeUndefined()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('replays only live sleep markers on workspace return without repeating cleanup', async () => {
    const { contents, guest, owner, host, reply, saver } = fixture()
    await advance(idle)
    reply()
    await advance(0)
    contents.emit('destroyed')
    expect(host.markDiscarded).toHaveBeenCalledWith('tab')
    saver.configure(owner, null, [])
    saver.configure(guest, maximum, [])
    expect(host.markDiscarded).toHaveBeenCalledOnce()
    saver.configure(owner, maximum, [])
    saver.configure(owner, maximum, ['other'])
    expect(host.markDiscarded).toHaveBeenCalledTimes(2)
    expect(host.released).toHaveBeenCalledOnce()
    saver.configure(owner, null, [])
    saver.forget('tab')
    saver.configure(owner, maximum, [])
    expect(host.markDiscarded).toHaveBeenCalledTimes(2)
  })

  it.each(['destroyed', 'will-prevent-unload'])('keeps only the latest explicit navigation when a closing guest emits %s', async outcome => {
    const { contents, guest, owner, host, reply, saver } = fixture()
    const next = 'https://read.example.test/latest'
    expect(saver.deferNavigation('tab', guest, next)).toBe(false)
    await advance(idle)
    reply()
    await advance(0)
    expect(contents.close).toHaveBeenCalledOnce()
    host.isAttached.mockReturnValue(true)
    saver.visibilityChanged('tab')
    expect(saver.deferNavigation('tab', guest, 'https://read.example.test/earlier')).toBe(true)
    expect(saver.deferNavigation('tab', guest, next)).toBe(true)
    expect(saver.deferNavigation('tab', guestStub(99).guest, url)).toBe(false)
    expect(saver.resumeState('tab', owner)).toBeUndefined()
    const actions: unknown[] = []
    host.wake.mockImplementation(() => {
      actions.push(saver.resumeState('tab', owner))
      saver.clearResumeState('tab')
    })
    contents.emit(outcome)
    expect(host.released).toHaveBeenCalledTimes(outcome === 'destroyed' ? 1 : 0)
    expect(saver.resumeState('tab', guest)).toBeUndefined()
    await advance(0)
    expect(actions).toEqual([{ navigateTo: next }])
    expect(saver.resumeState('tab', owner)).toBeUndefined()
    contents.emit('destroyed')
    await advance(0)
    expect(host.wake).toHaveBeenCalledOnce()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('does not reactivate a parked, replaced or closed tab when native close settles', async () => {
    for (const change of ['detach', 'replace', 'forget', 'dispose', 'supersede']) {
      const { contents, guest, owner, host, reply, saver } = fixture()
      const next = 'https://read.example.test/next'
      await advance(idle)
      reply()
      await advance(0)
      host.isAttached.mockReturnValue(true)
      expect(saver.deferNavigation('tab', guest, next)).toBe(true)
      if (change === 'replace') saver.track('tab', owner, guestStub(99).guest)
      contents.emit('destroyed')
      if (change === 'detach') host.isAttached.mockReturnValue(false)
      if (change === 'forget') saver.forget('tab')
      if (change === 'dispose') saver.dispose()
      if (change === 'supersede') saver.clearResumeState('tab')
      await advance(0)
      expect(host.wake, change).not.toHaveBeenCalled()
      expect(saver.resumeState('tab', owner), change).toEqual(change === 'detach' ? { navigateTo: next } : undefined)
      saver.dispose()
    }
  })

  it('cleans up failed restores and never moves a later load or a detached frame', () => {
    const state = { entries: [{ url, title: 'Reader' }], index: 0, position: { x: 0, y: 90 }, zoom: 1.1 }
    const { contents, guest, mainFrame } = guestStub(90)
    restoreIdlePage(guest, state)
    contents.emit('did-fail-load', {}, -3, 'aborted', url, true)
    contents.emit('did-finish-load')
    expect(contents.setZoomFactor).not.toHaveBeenCalled()
    expect(contents.listenerCount('did-fail-load')).toBe(0)

    restoreIdlePage(guest, state)
    contents.emit('did-fail-load', {}, -3, 'subframe', url, false)
    mainFrame.detached = true
    contents.emit('did-finish-load')
    expect(contents.setZoomFactor).toHaveBeenCalledWith(1.1)
    expect(mainFrame.send).not.toHaveBeenCalled()
    expect(contents.listenerCount('destroyed')).toBe(0)
  })

  it('treats negative, invalid and missing activity responses as a veto and respects beforeunload', async () => {
    const { contents, saver, reply, mainFrame, owner } = fixture()
    await advance(idle)
    reply(null)
    await advance(review)
    reply({ x: 0, y: Infinity })
    await advance(review)
    await advance(2000)
    expect(contents.ipc.listenerCount('browser-memory:checked')).toBe(0)
    reply()
    await advance(review - 2000)
    expect(mainFrame.send).toHaveBeenCalledTimes(4)
    expect(contents.close).not.toHaveBeenCalled()
    reply()
    await advance(0)
    contents.emit('will-prevent-unload')
    await advance(idle * 2)
    expect(contents.close).toHaveBeenCalledOnce()
    contents.emit('destroyed')
    expect(saver.resumeState('tab', owner)).toBeUndefined()
  })

  it('cancels pending decisions on selection, transfer, navigation, settings, replacement and task start', async () => {
    for (const change of ['active', 'dialog', 'navigation', 'off', 'site', 'replace', 'upload', 'task', 'close', 'dispose']) {
      const { contents, saver, reply, owner, host } = fixture()
      await advance(idle)
      expect(contents.ipc.listenerCount('browser-memory:checked')).toBe(1)
      switch (change) {
        case 'active': host.isAttached.mockReturnValue(true); saver.visibilityChanged('tab'); break
        case 'dialog': saver.configure(owner, maximum, ['tab']); break
        case 'navigation': contents.emit('did-start-navigation', { isMainFrame: true }); break
        case 'off': saver.configure(owner, { ...maximum, mode: 'off' }, []); break
        case 'site': saver.configure(owner, { ...maximum, keepActiveSites: ['example.test'] }, []); break
        case 'replace': saver.track('tab', owner, guestStub(89).guest); break
        case 'upload': saver.requestActivity(88, 2, 'write'); break
        case 'task': host.canRelease.mockReturnValue(false); break
        case 'close': saver.forget('tab'); break
        case 'dispose': saver.dispose(); break
      }
      reply()
      await advance(0)
      expect(contents.close, change).not.toHaveBeenCalled()
      expect(contents.ipc.listenerCount('browser-memory:checked')).toBe(0)
      saver.dispose()
    }
  })

  it('does not probe protected pages and stays dormant while disabled or selected', async () => {
    const { contents, owner, saver, mainFrame, host } = fixture()
    for (const settings of [null, { mode: 'balanced' }, { ...maximum, mode: 'off' }]) {
      saver.configure(owner, settings, [])
      expect(vi.getTimerCount()).toBe(0)
    }
    saver.configure(owner, maximum, ['tab'])
    expect(vi.getTimerCount()).toBe(0)
    saver.configure(owner, { ...maximum, keepActiveSites: ['example.test'] }, [])
    await advance(idle)
    saver.configure(owner, maximum, [])
    for (const field of ['isCurrentlyAudible', 'isBeingCaptured', 'isDevToolsOpened', 'isLoading', 'isWaitingForResponse'] as const) {
      contents[field] = () => true
      await advance(review)
      contents[field] = () => false
    }
    mainFrame.frames.push({})
    await advance(review)
    mainFrame.frames.length = 0
    host.canRelease.mockReturnValue(false)
    await advance(review)
    host.canRelease.mockReturnValue(true)
    saver.requestActivity(contents.id, 2, 'write')
    await advance(review)
    expect(mainFrame.send).not.toHaveBeenCalled()
    saver.requestActivity(contents.id, 2, 'done')
    await advance(review)
    expect(mainFrame.send).toHaveBeenCalledOnce()
    saver.requestActivity(contents.id, 3, 'document-write')
    saver.requestActivity(contents.id, 4, 'document-read')
    await advance(idle)
    expect(mainFrame.send).toHaveBeenCalledOnce()
  })

  it('never replays synthetic history addresses, including after returning to the original document', async () => {
    for (const path of ['?action=save', '/export']) {
      const { contents, mainFrame, saver } = fixture()
      contents.emit('did-navigate-in-page', {}, url + path, true)
      contents.emit('did-navigate-in-page', {}, url, true)
      await advance(idle)
      expect(mainFrame.send).not.toHaveBeenCalled()
      saver.dispose()
    }
    const { contents, mainFrame, saver, reply } = fixture()
    contents.emit('did-navigate-in-page', {}, url + '#chapter', true)
    await advance(idle)
    expect(mainFrame.send).toHaveBeenCalledOnce()
    contents.getURL = () => url + '?action=save'
    reply()
    await advance(0)
    expect(contents.close).not.toHaveBeenCalled()
    saver.dispose()
  })

  it('uses the last actual deselection and reacts to pressure without touching visible tabs', async () => {
    const { saver, host, mainFrame } = fixture()
    host.isAttached.mockReturnValue(true)
    saver.visibilityChanged('tab')
    vi.mocked(isSystemMemoryLow).mockReturnValue(true)
    await advance(idle)
    host.isAttached.mockReturnValue(false)
    saver.visibilityChanged('tab')
    await advance(idle / 10 - 1)
    expect(mainFrame.send).not.toHaveBeenCalled()
    await advance(1)
    expect(mainFrame.send).toHaveBeenCalledOnce()
  })

  it('keeps both ends of a window.opener relationship until the linked tab closes', async () => {
    const { saver, owner, mainFrame } = fixture()
    const child = guestStub(89)
    Object.defineProperty(child.guest, 'opener', { value: { top: mainFrame } })
    saver.track('child', owner, child.guest)
    saver.requestActivity(89, 1, 'document-read')
    child.contents.emit('did-navigate', {}, url)
    await advance(idle)
    expect(mainFrame.send).not.toHaveBeenCalled()
    expect(child.mainFrame.send).not.toHaveBeenCalled()
    saver.forget('child')
    await advance(review)
    expect(mainFrame.send).toHaveBeenCalledOnce()
    saver.dispose()
  })

  it('bounds each round and rotates past unresponsive guests without leaking probes', async () => {
    const { saver, owner, contents } = fixture()
    const pages = [contents]
    for (let id = 89; id <= 104; id++) {
      const extra = guestStub(id)
      saver.track('tab-' + id, owner, extra.guest)
      saver.requestActivity(id, 1, 'document-read')
      extra.contents.emit('did-navigate', {}, url)
      pages.push(extra.contents)
    }
    const waiting = () => pages.filter(page => page.ipc.listenerCount('browser-memory:checked'))
    await advance(idle)
    expect(waiting()).toHaveLength(8)
    await advance(1500)
    expect(waiting()).toHaveLength(0)
    await advance(review - 1500)
    expect(waiting()).toHaveLength(8)
    await advance(review)
    expect(pages.every(page => page.mainFrame.send.mock.calls.length > 0)).toBe(true)
    expect(pages.some(page => page.close.mock.calls.length > 0)).toBe(false)
    saver.dispose()
    expect(waiting()).toHaveLength(0)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('keeps reviewing on an equivalent render but stops when the last page is protected', async () => {
    const { saver, contents, owner } = fixture()
    await advance(idle)
    saver.configure(owner, { ...maximum }, [])
    expect(contents.ipc.listenerCount('browser-memory:checked')).toBe(1)
    saver.protect(contents.id)
    expect(contents.ipc.listenerCount('browser-memory:checked')).toBe(0)
    expect(vi.getTimerCount()).toBe(0)
  })
})

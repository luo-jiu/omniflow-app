import type { BrowserWindow, WebContentsView } from 'electron'
import { afterEach, expect, it, vi } from 'vitest'
import type { ActiveResourceStateSnapshot, CaptureMode } from '../contracts/captured-resource'
import { createCaptureModes } from './capture-modes'
import { createMseQueues } from './mse-queues'

const { install, suspend } = vi.hoisted(() => ({ install: vi.fn(), suspend: vi.fn() }))
vi.mock('../../embeddedBrowserViewLifecycle', () => ({
  installEmbeddedBrowserResourceProbe: install, suspendEmbeddedBrowserResourceProbe: suspend,
}))
vi.mock('../../../runtimeLogger', () => ({ runtimeLogger: { warn: vi.fn() } }))
afterEach(() => vi.resetAllMocks())

const url = 'https://capture.invalid/'
function fixture(initial: CaptureMode) {
  const events: string[] = []
  const snapshot: ActiveResourceStateSnapshot = {
    tabId: 'tab', captureMode: initial, status: 'active', incarnation: 1, revision: 1, resources: [],
  }
  const page = { webContents: {
    isDestroyed: () => false, getURL: () => url, isWaitingForResponse: () => false, isLoadingMainFrame: () => false,
  } } as WebContentsView
  const window = {} as BrowserWindow
  const runtime = {
    getSnapshot: () => snapshot,
    setCaptureMode: (_: string, mode: CaptureMode) => {
      events.push('mode:' + mode)
      snapshot.captureMode = mode
      return { ...snapshot, type: 'mode' as const }
    },
    bindProbeDocument: vi.fn(), prepareNextProbeDocument: vi.fn(), clearResources: vi.fn(),
    getNavigationGeneration: () => snapshot.revision,
  }
  const work = createMseQueues(vi.fn())
  const modes = createCaptureModes(() => runtime, {
    getView: () => page, createWaitingView: () => page,
    hosts: { host: () => window, activeTab: () => 'tab', revision: () => 1 },
    syncObservers: (_, attribution, timing) => events.push('observers:' + attribution + ':' + timing),
    reload: async () => { events.push('reload') },
  }, {
    forgetBufferedPlayer: () => events.push('forget'),
    startBufferedPlayer: () => events.push('start'),
    startBufferedPlayerAfterNavigation: () => events.push('after-navigation'),
  }, { pendingMseWrites: work.pendingMseWrites, hasDocumentWork: work.hasPending, hasStreamWork: () => false })
  return { modes, page, work, events, snapshot }
}

it('holds suspension through accepted writes, serializes a second switch and drains the save queue separately', async () => {
  const { modes, page, work, events } = fixture('buffered')
  let finish!: () => void
  const write = work.enqueueEmbeddedBrowserMseControl('tab', () => new Promise(resolve => { finish = resolve }))
  const clear = modes.changeResourceCaptureMode('tab', () => 'off')
  const enable = modes.setCaptureFeature('tab', 'network', true)
  await work.enqueueMseSave('tab', async () => { events.push('save') })
  expect(events).toEqual(['save'])
  expect(modes.isSuspending(page)).toBe(true)
  expect(modes.hasTransition('tab')).toBe(true)
  expect(work.pendingMseWrites('tab')).toBe(write)
  finish()
  await Promise.all([clear, enable])
  expect(events).toEqual(['save', 'mode:off', 'observers:false:false', 'forget',
    'mode:network', 'observers:true:true', 'forget', 'reload'])
  expect(suspend).toHaveBeenCalledOnce()
  expect(modes.isSuspending(page)).toBe(false)
  expect(modes.hasTransition('tab')).toBe(false)
  expect(work.hasPending('tab')).toBe(false)
})

it('removes a failed write without discarding the next accepted one', async () => {
  const { work, events } = fixture('buffered')
  const first = work.enqueueEmbeddedBrowserMseControl('tab', async () => { throw Error('fixture') })
  let finish!: () => void
  const blocked = new Promise<void>(resolve => { finish = resolve })
  const second = work.enqueueEmbeddedBrowserMseControl('tab', async () => {
    await blocked
    events.push('second')
  })
  await expect(first).rejects.toThrow('fixture')
  expect(work.pendingMseWrites('tab')).toBe(second)
  finish()
  await work.pending()
  work.clear()
  expect(events).toEqual(['second'])
  expect(work.hasPending('tab')).toBe(false)
})

it('rejects a probe installed for a replaced document and protects a buffered page from reload', async () => {
  const { modes, snapshot, events } = fixture('off')
  install.mockImplementationOnce(async () => { snapshot.revision++; return true })
  await expect(modes.reloadWithDeepSearch('tab', url)).resolves.toBe('unavailable')
  expect(events).toEqual(['mode:search', 'observers:true:false', 'forget'])
  snapshot.captureMode = 'buffered'
  await expect(modes.reloadWithDeepSearch('tab', url)).resolves.toBe('protected')
  expect(install).toHaveBeenCalledOnce()
  expect(modes.hasTransition('tab')).toBe(false)
})

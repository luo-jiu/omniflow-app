import type { WebContentsView } from 'electron'
import { afterEach, expect, it, vi } from 'vitest'
import { createLibraryDrops } from './library-file-drops'

const io = vi.hoisted(() => ({
  claim: vi.fn(), stage: vi.fn(), cleanup: vi.fn(), cleanupSync: vi.fn(), dispatch: vi.fn(),
}))
vi.mock('node:fs/promises', () => ({ stat: async () => ({ size: 12 }) }))
vi.mock('../../fileTransferRuntime', () => ({ getFileTransferDownloadUrlBroker: () => ({ waitForResolvedClaim: io.claim }) }))
vi.mock('../../embeddedBrowserOpenFile', () => ({
  cleanupEmbeddedBrowserOpenFile: io.cleanup, cleanupEmbeddedBrowserOpenFileSync: io.cleanupSync,
  stageEmbeddedBrowserOpenFile: io.stage, dispatchEmbeddedBrowserFileDrop: io.dispatch,
  EMBEDDED_BROWSER_LIBRARY_FILE_DROP_MAX_BYTES: 20,
}))
afterEach(() => { vi.useRealTimers(); vi.resetAllMocks() })

const input = {
  claimId: 'fixture-12345678', fileName: 'sample', clientX: -1, clientY: 9,
  frameCoordinateSupported: true, pageUrl: 'https://page.invalid/#part',
}

function fixture() {
  vi.useFakeTimers()
  const frame = { url: 'https://page.invalid/', framesInSubtree: [] }
  const view = { webContents: { mainFrame: frame, isDestroyed: () => false } } as unknown as WebContentsView
  const events: string[] = []
  io.claim.mockResolvedValue({ sourceUrl: 'https://source.invalid/', fileName: input.fileName })
  io.cleanup.mockResolvedValue(undefined)
  io.stage.mockResolvedValue('/fixture/item')
  const drops = createLibraryDrops(() => view, tab => tab === 'active', result => events.push(result.status))
  return { frame, view, events, drops }
}

it('refuses inactive, unsupported or invalid drops before redeeming a claim', async () => {
  const { drops, events } = fixture()
  await drops.handleLibraryFileDropPayload('other', input)
  await drops.handleLibraryFileDropPayload('active', { ...input, pageUrl: 'file:///bad' })
  await drops.handleLibraryFileDropPayload('active', { ...input, frameCoordinateSupported: false })
  expect(io.claim).not.toHaveBeenCalled()
  expect(events).toEqual(['failed'])
  expect(drops.hasTab('active')).toBe(false)
})

it('aborts the old request, releases its late file and retains just the replacement until shutdown', async () => {
  const { drops, events, view } = fixture()
  let finish!: () => void
  io.stage.mockImplementationOnce(() => new Promise(resolve => { finish = () => resolve('/fixture/late') }))
  io.dispatch.mockResolvedValue(true)
  const old = drops.handleLibraryFileDropPayload('active', input)
  await Promise.resolve()
  await drops.handleLibraryFileDropPayload('active', input)
  expect(io.claim.mock.calls[0][2].aborted).toBe(true)
  finish()
  await old
  expect(io.dispatch.mock.calls).toEqual([[view, '/fixture/item', { x: 0, y: 9 }]])
  expect(events).toEqual(['preparing', 'preparing', 'delivered'])
  expect(io.cleanup.mock.calls).toEqual([['/fixture/late']])
  expect(drops.hasTab('active')).toBe(true)
  drops.disposeSync()
  expect(io.cleanupSync.mock.calls).toEqual([['/fixture/item']])
  expect(vi.getTimerCount()).toBe(0)
})

it.each([false, true])('cleans up a staged file after failed dispatch or document replacement: %s', async replaced => {
  const { frame, drops, events } = fixture()
  io.dispatch.mockResolvedValue(false)
  const current = drops.handleLibraryFileDropPayload('active', input)
  if (replaced) frame.url = 'https://page.invalid/next'
  await current
  expect(events).toEqual(['preparing', 'failed'])
  expect(io.dispatch).toHaveBeenCalledTimes(replaced ? 0 : 1)
  expect(io.cleanup.mock.calls).toEqual([['/fixture/item']])
  expect(drops.hasTab('active')).toBe(false)
  expect(vi.getTimerCount()).toBe(0)
})

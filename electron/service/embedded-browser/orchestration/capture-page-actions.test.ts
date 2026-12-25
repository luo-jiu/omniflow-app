import type { WebContentsView } from 'electron'
import { afterEach, expect, it, vi } from 'vitest'
import { createBufferedPlayers } from './buffered-players'
import { createPageResources } from './captured-page-resources'

const io = vi.hoisted(() => ({
  frames: vi.fn(), run: vi.fn(), open: vi.fn(), read: vi.fn(), inspect: vi.fn(), navigate: vi.fn(),
}))
vi.mock('electron', () => ({ shell: { openPath: io.open } }))
vi.mock('node:fs/promises', () => ({ readFile: io.read }))
vi.mock('./capture-frames', () => ({
  getEmbeddedBrowserFrameList: io.frames, mergeCatchToolkitStatePayloads: vi.fn(),
}))
vi.mock('../../embeddedBrowserResourceActionService', () => ({ runEmbeddedBrowserResourceProbeAction: io.run }))
vi.mock('../../embeddedBrowserResourcePageBridge', () => ({ createBufferedTrackPreviewScript: vi.fn() }))
vi.mock('../../embeddedBrowserViewLifecycle', () => ({ afterBufferedCaptureNavigation: io.navigate }))
vi.mock('../../embeddedBrowserCatchToolkitPageBridge', () => ({}))
vi.mock('../../embeddedBrowserCatchToolkitActionService', () => ({ getEmbeddedBrowserCatchToolkitState: io.inspect }))
vi.mock('../../../runtimeLogger', () => ({ runtimeLogger: { warn: vi.fn() } }))
afterEach(() => { vi.useRealTimers(); vi.resetAllMocks() })

const host = {
  webContents: { mainFrame: {}, getURL: () => 'https://fixture.invalid/', isDestroyed: () => false },
} as WebContentsView

function fixture(key: string) {
  vi.useFakeTimers()
  const track = { fileName: 'sample', filePath: '/fixture/track.mp4', mseSnapshotLeaseId: 'lease' }
  const release = vi.fn().mockResolvedValue(undefined)
  const save = vi.fn().mockResolvedValue({ ok: true })
  const resources = createPageResources({
    withEmbeddedBrowserView: (_, run) => run(host),
    extractEmbeddedBrowserMseResourceFromFrames: async () => track,
    extractEmbeddedBrowserResourceFromFrames: async () => track,
    releaseMseSnapshots: release,
  }, () => key, save, () => 'en-US', () => undefined)
  return { resources, release, track, save }
}

it('opens and exports a redeemed page key in each frame even when one frame has detached', async () => {
  const { resources, save } = fixture('page-key')
  io.frames.mockReturnValue([{}, {}])
  io.run.mockRejectedValueOnce(Error('detached')).mockResolvedValueOnce(true).mockResolvedValue(false)
  expect(await resources.handleOpenResource('tab', 'id')).toBe(true)
  expect(await resources.handleExportResource('tab', 'id')).toBe(false)
  expect(io.run.mock.calls.map(args => args.slice(1))).toEqual([
    ['openResource', 'page-key'], ['openResource', 'page-key'],
    ['exportResource', 'page-key'], ['exportResource', 'page-key'],
  ])
  expect(save).not.toHaveBeenCalled()
})

it('keeps MSE export separate and releases failed previews and failed reads immediately', async () => {
  const { resources, release, track, save } = fixture('mse-stream:42')
  io.open.mockResolvedValue('unavailable')
  io.read.mockRejectedValue(Error('read failed'))
  expect(await resources.handleExportResource('tab', 'id')).toBe(true)
  expect(save.mock.calls).toEqual([['tab', { resourceId: 'id' }]])
  expect(await resources.handleOpenResource('tab', 'id')).toBe(false)
  expect(await resources.handleReadResource('tab', 'id')).toBeNull()
  expect(release.mock.calls).toEqual([[[track]], [[track]]])
  expect(io.frames).not.toHaveBeenCalled()
  expect(vi.getTimerCount()).toBe(0)
})

it('expires an opened snapshot once and clears the remaining expiry timer at exit', async () => {
  const { resources, release } = fixture('mse-stream:42')
  io.open.mockResolvedValue('')
  expect(await resources.handleOpenResource('tab', 'id')).toBe(true)
  await vi.advanceTimersByTimeAsync(12 * 60 * 60 * 1000 - 1)
  expect(release).not.toHaveBeenCalled()
  await vi.advanceTimersByTimeAsync(1)
  expect(release).toHaveBeenCalledOnce()
  await resources.handleOpenResource('tab', 'id')
  expect(vi.getTimerCount()).toBe(1)
  resources.dispose()
  expect(vi.getTimerCount()).toBe(0)
})

it('cancels a pending navigation and coalesces player hints without refreshing a forgotten target', async () => {
  vi.useFakeTimers()
  const cancel = vi.fn()
  io.navigate.mockReturnValue(cancel)
  io.frames.mockReturnValue([{ frameToken: 'top', processId: 1 }])
  const players = createBufferedPlayers({
    getView: () => host, withView: (_, run) => run(host), lastUrl: () => undefined,
  }, () => null, { enqueueEmbeddedBrowserMseControl: vi.fn(), clearEmbeddedBrowserMseSpoolFiles: vi.fn() })
  players.startBufferedPlayerAfterNavigation('tab', host)
  players.forgetBufferedPlayer(host)
  expect(cancel).toHaveBeenCalledOnce()
  players.startBufferedPlayer('tab', host)
  players.scheduleBufferedPlayerRefresh('tab', host)
  await vi.advanceTimersByTimeAsync(120)
  expect(io.inspect).toHaveBeenCalledOnce()
  players.scheduleBufferedPlayerRefresh('tab', host)
  players.forgetBufferedPlayer(host)
  await vi.advanceTimersByTimeAsync(120)
  expect(io.inspect).toHaveBeenCalledOnce()
  players.startBufferedPlayer('tab', host)
  players.dispose()
  expect(vi.getTimerCount()).toBe(0)
})

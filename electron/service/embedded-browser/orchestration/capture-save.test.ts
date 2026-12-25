import { describe, expect, it, vi } from 'vitest'
import type { EmbeddedBrowserCaptureRuntime } from './embedded-browser-capture-runtime'
import { createCaptureOutput } from './capture-output'
import { createCaptureDelivery } from './capture-save'

vi.mock('node:fs/promises', () => ({
  mkdir: vi.fn(), stat: async () => ({ size: 1 }), rm: async () => {},
}))
vi.mock('electron', () => ({}))
vi.mock('../../../runtimeLogger', () => ({}))
vi.mock('../../embeddedBrowserService', () => ({ getEmbeddedBrowserDownloadStagingRoot: () => 'staging' }))
vi.mock('../../embeddedBrowserResourceFileSaveService', () => ({}))
vi.mock('../processing/staged-output-publisher', () => ({}))
vi.mock('../processing/staged-output-lease', () => ({}))

type SaveDeps = Parameters<typeof createCaptureDelivery>[0]
const downloadId = 'hls-save-' + 'a'.repeat(36)
const payload = { resourceId: 'track', captureSave: { kind: 'hls', destination: 'library', downloadId } } as const

function fixture(saveQuickHls: SaveDeps['saveQuickHls']) {
  const events: string[] = []
  const getSnapshot = vi.fn<EmbeddedBrowserCaptureRuntime['getSnapshot']>().mockReturnValue({
    tabId: 'tab', status: 'active', captureMode: 'network', incarnation: 1, revision: 1,
    resources: [{ tabId: 'tab', capturedAt: 1, kind: 'manifest', id: 'track', source: 'network', url: 'https://example.test' }],
  })
  const delivery = createCaptureDelivery({
    getRuntime: () => ({ getSnapshot, access: {} as EmbeddedBrowserCaptureRuntime['access'] }),
    captureStreamUploads: { send: vi.fn(), renewQueueWait: vi.fn(), stage: vi.fn() },
    emitEmbeddedBrowserDownload: event => events.push(event.state),
    forgetDownload: id => events.push('forget ' + id),
    output: createCaptureOutput(() => null),
    saveEmbeddedBrowserCapturedResourceForRenderer: vi.fn(),
    saveQuickHls,
  })
  return { delivery, events, getSnapshot }
}

describe('capture save ownership', () => {
  it('hides a suspended retry without dropping the cancellation handle', async () => {
    const f = fixture(async () => ({ ok: false, failedFragments: [2] }))
    await f.delivery.saveCapturedResourceToDestination('tab', payload)
    expect(f.events).toEqual(['started'])
    expect(f.delivery.hasActive('tab')).toBe(false)
    expect(f.delivery.cancel(downloadId)).toBe('tab')
  })

  it('forgets a cancelled save after the terminal event, even with failed fragments', async () => {
    const f = fixture(async () => {
      expect(f.delivery.hasActive('tab')).toBe(true)
      f.delivery.cancelTab('tab')
      return { ok: false, cancelled: true, failedFragments: [2] }
    })
    await f.delivery.saveCapturedResourceToDestination('tab', payload)
    expect(f.events).toEqual(['started', 'cancelled', 'forget ' + downloadId])
    expect([...f.delivery.activeDownloads()]).toEqual([])
    expect(f.delivery.cancel(downloadId)).toBeUndefined()
  })

  it('leaves a published library handoff owned and rejects a subsequent expired capture before reservation', async () => {
    const f = fixture(async (_tab, _payload, output) => ({ ok: true, outputPath: await output.deliver() }))
    await f.delivery.saveCapturedResourceToDestination('tab', payload)
    f.getSnapshot.mockReturnValue(null)
    expect(await f.delivery.saveCapturedResourceToDestination('tab', payload)).toEqual({ ok: false, error: 'HLS_CAPTURE_EXPIRED' })
    expect(f.events).toEqual(['started', 'completed'])
    expect(f.delivery.cancel(downloadId)).toBeUndefined()
  })
})

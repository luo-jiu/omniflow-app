import type { WebContents, WebContentsView } from 'electron'
import { afterEach, expect, it, vi } from 'vitest'
import { createCaptureInspection } from './capture-inspection'
import { createPageDrag } from './page-drag'

const io = vi.hoisted(() => ({ stage: vi.fn(), blob: vi.fn(), preview: vi.fn(), size: vi.fn() }))
vi.mock('../../embeddedBrowserPageDragService', () => ({
  stageEmbeddedBrowserPageDrag: io.stage, readEmbeddedBrowserPageBlob: io.blob,
}))
vi.mock('../../embeddedBrowserService', () => ({ getEmbeddedBrowserSession: () => ({}) }))
vi.mock('../processing/captured-video-size', () => ({ probeCapturedVideoSize: io.size }))
vi.mock('../integrations/captured-resource-inspection', () => ({
  DEFAULT_MAX_INSPECTION_BYTES: 64, projectPageBlobPreview: io.preview,
}))
vi.mock('./embedded-browser-transfer', () => ({
  runRegisteredEmbeddedBrowserTransfer: (_: string, run: (signal: AbortSignal) => unknown) => run(new AbortController().signal),
}))
afterEach(() => vi.resetAllMocks())

it('rejects another tab before staging and checks resource access again when the stage callback runs', async () => {
  const sender = {} as WebContents
  const stage = createPageDrag(() => 'active', (_, tab) => tab === 'active', () => null, () => null)
  await expect(stage(sender, { tabId: 'other' })).rejects.toThrow()
  expect(io.stage).not.toHaveBeenCalled()
  await stage(sender, { sessionId: 'fixture' })
  const [[request, callbacks]] = io.stage.mock.calls
  expect(request).toEqual({ tabId: 'active', sessionId: 'fixture' })
  await expect(callbacks.fetchCapturedResource({ tabId: 'active', resourceId: 'stale' })).rejects.toThrow()
  await expect(callbacks.readPageBlob('active', 'blob:unavailable', 10)).rejects.toThrow()
  expect(io.blob).not.toHaveBeenCalled()
})

it('drops a blob read if its page key changed and rejects a non-GET video before probing', async () => {
  let key = 'original'
  const resource = { id: 'r', source: 'probe', url: 'blob:https://fixture.invalid/resource' }
  const runtime = {
    getSnapshot: () => ({ status: 'active', resources: [resource] }), resolvePageResourceKey: () => key,
    access: { redeem: () => ({ resource: { ...resource, source: 'network', method: 'POST' } }) },
  } as unknown as ReturnType<Parameters<typeof createCaptureInspection>[0]>
  const inspection = createCaptureInspection(() => runtime, () => ({} as WebContentsView), vi.fn())
  const read = inspection.inspectEmbeddedBrowserCapturedResource('tab', 'r', 'base64', 'preview')
  expect(io.blob).toHaveBeenCalledOnce()
  key = 'replacement'
  await expect(read).rejects.toThrow('CAPTURE_PREVIEW_EXPIRED')
  expect(io.preview).not.toHaveBeenCalled()
  expect(await inspection.probeEmbeddedBrowserVideoSize('tab', 'r', 'preview')).toBeNull()
  expect(io.size).not.toHaveBeenCalled()
})

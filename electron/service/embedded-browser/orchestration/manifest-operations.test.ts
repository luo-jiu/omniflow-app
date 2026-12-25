import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { parseHlsManifest } from '../cat-catch-port/hls/parser'
import { createHlsDownloadPlan } from '../cat-catch-port/hls/plan'
import type { HlsTaskExecutionEvent } from '../processing/hls-task'
import { defaultProcessingTaskRegistry } from '../processing/task-registry'
import { createDashOperations } from './dash-operations'
import { createHlsOperations } from './hls-operations'
import type { ManifestHost } from './manifest-output'

const io = vi.hoisted(() => ({
  execute: vi.fn(), merge: vi.fn(), append: vi.fn(), snapshot: vi.fn(), discard: vi.fn(),
  publish: vi.fn(), remove: vi.fn(), tools: vi.fn(),
}))
vi.mock('electron', () => ({ app: { getPath: () => '/stub' } }))
vi.mock('node:fs/promises', () => ({
  mkdtemp: async () => '/stub/work', rm: io.remove, rmdir: io.remove,
}))
vi.mock('../../../runtimeLogger', () => ({ runtimeLogger: { warn: vi.fn() } }))
vi.mock('../../ffmpegRuntime', () => ({ discoverFfprobe: vi.fn() }))
vi.mock('../../embeddedBrowserResourceMergeService', () => ({ resolveEmbeddedBrowserFfmpegPath: io.tools }))
vi.mock('../../embeddedBrowserResourceManifestDownloadService', () => ({
  deriveEmbeddedBrowserManifestOutputFileName: () => 'out.mp4',
  downloadEmbeddedBrowserManifestResource: io.merge,
}))
vi.mock('../processing/hls-library-upload', () => ({ tryStreamHlsToLibrary: vi.fn() }))
vi.mock('../processing/hls-local-track-merge', () => ({ downloadEmbeddedBrowserHlsLocalTracks: vi.fn() }))
vi.mock('../processing/hls-live-alignment', () => ({}))
vi.mock('../processing/hls-live-capture', () => ({
  HlsLiveCapture: class {
    async start() {}
    async stop() { return { totalFragments: 1, workDirectoryPath: '/stub/work' } }
    discard = io.discard
  },
}))
vi.mock('../processing/hls-task', () => ({
  defaultHlsTaskExecutor: { executePlanToOutput: io.execute }, HlsPendingFragmentsError: class extends Error {},
}))
vi.mock('../processing/dash-live-adapter', () => ({ createDashLiveSnapshotLoader: () => io.snapshot }))
vi.mock('../processing/dash-task', () => ({ appendDashRepresentationSegments: io.append }))
vi.mock('../processing/dash-output', () => ({ mergeDashTaskTracksToOutput: io.merge }))
vi.mock('../processing/staged-output-publisher', () => ({ publishStagedOutput: io.publish }))

const manifestUrl = 'https://stream.example/manifest'
const text = '#EXTM3U\n#EXT-X-TARGETDURATION:2\n#EXTINF:2,\na.ts\n#EXTINF:2,\nb.ts\n#EXT-X-ENDLIST'
const plan = createHlsDownloadPlan({ manifestUrl, manifest: parseHlsManifest({ baseUrl: manifestUrl, text }) })
const request = { requestId: 'one', resourceId: 'source', manifestUrl }
const video = {
  id: 'v', contentType: 'video' as const, baseUrls: [], segmentCount: 1, unsupportedReasons: [],
  segments: [{ index: 0, url: 'v.bin' }],
}
const mpd = { manifestUrl, hasDrm: false, isDynamic: true, representations: [video], headers: {}, protections: [] }

function fixture() {
  const sender = {} as Electron.WebContents
  const origin = vi.fn(() => ({ sender, libraryId: 1 }))
  const grant = { resource: { url: manifestUrl }, headers: [] as string[][] }
  const redeem = vi.fn((): typeof grant | null => grant)
  const capture = {
    access: { redeem }, resolveResourceIdByUrl: () => null,
    getSnapshot: () => ({ status: 'active', resources: [{ id: 'source', kind: 'manifest', url: manifestUrl }] }),
    resolvePageResourceKey: vi.fn(() => 'page-key'),
  }
  const resolvePath = vi.fn().mockResolvedValue('/stub/out.mp4')
  const sendTaskEvent = vi.fn()
  const host: ManifestHost = {
    capture: () => capture as unknown as ReturnType<ManifestHost['capture']>,
    capturedFetch: vi.fn(() => vi.fn().mockResolvedValue(new Response(text))),
    getStore: vi.fn(), resolvePath, sendTaskEvent,
  }
  const hls = createHlsOperations(host, {
    tabOwners: { get: () => sender, origin }, forgetDownload: vi.fn(), uploads: { run: vi.fn() },
  }, { readResource: vi.fn(), getPageUrl: vi.fn() })
  const dash = createDashOperations(host)
  return { hls, dash, capture, origin, redeem, resolvePath, sendTaskEvent }
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.resetAllMocks()
  io.tools.mockResolvedValue('stub')
  io.discard.mockResolvedValue(undefined)
  io.remove.mockResolvedValue(undefined)
  io.snapshot.mockResolvedValue(mpd)
  io.append.mockResolvedValue({ bytesReceived: 2 })
  io.merge.mockResolvedValue({ ffmpegPath: 'stub' })
  io.publish.mockImplementation(async ({ write, targetPath }) => {
    await write('/stub/staged.mp4')
    return { outputPath: targetPath }
  })
  io.execute.mockImplementation(async ({ onEvent }: { onEvent: (event: HlsTaskExecutionEvent) => void }) => {
    onEvent({ stage: 'error', status: 'error', failedFragments: [2], cachedFragmentNumbers: [1], missingFragmentNumbers: [2] })
    throw new Error('fragment')
  })
})

afterEach(() => {
  const timers = vi.getTimerCount()
  vi.useRealTimers()
  expect(defaultProcessingTaskRegistry.size).toBe(0)
  expect(timers).toBe(0)
})

it('rejects expired grants before output selection and rechecks the page key on preview reads', async () => {
  const { capture, dash, hls, redeem, resolvePath } = fixture()
  const preview = await hls.openHlsPreview('a', 'source')
  capture.resolvePageResourceKey.mockReturnValue('next')
  await expect(hls.hlsPreviews.read('a', { ...preview, requestId: 'read' })).rejects.toThrow('HLS_CAPTURE_EXPIRED')
  hls.hlsPreviews.release('a')
  expect(hls.hlsPreviews.hasTab('a')).toBe(false)
  redeem.mockReturnValue({ resource: { url: manifestUrl + '/other' }, headers: [] })
  expect((await dash.startEmbeddedBrowserDashRecordingResource('a', request)).ok).toBe(false)
  redeem.mockImplementation(() => null)
  expect((await hls.handleEmbeddedBrowserHlsPlanDownload('a', { ...request, plan })).ok).toBe(false)
  expect((await dash.downloadEmbeddedBrowserMpdPlanResource('a', { ...request, plan: mpd })).ok).toBe(false)
  expect(resolvePath).not.toHaveBeenCalled()
  expect(io.tools).not.toHaveBeenCalled()
})

it('retains only failed HLS fragments, rejects unrelated retries and completes after publication', async () => {
  const { hls, sendTaskEvent } = fixture()
  const owner = hls.embeddedBrowserHlsSessionOwner
  const run = hls.retryEmbeddedBrowserHlsPlanFailedFragments
  expect(await hls.handleEmbeddedBrowserHlsPlanDownload('a', { ...request, plan })).toMatchObject({ failedFragments: [2] })
  expect(owner.listTaskSnapshots({ tabId: 'a' })[0]).toMatchObject({ canRetry: true, fragmentStates: '23' })
  expect((await run('b', request)).ok).toBe(false)
  expect((await run('a', { ...request, fragmentNumber: 1 })).remainingOnly).toBe(true)
  expect(io.remove).not.toHaveBeenCalled()
  io.execute.mockResolvedValueOnce({ ffmpegPath: 'stub' })
  const retry = run('a', { ...request, fragmentNumber: 2 })
  expect((await run('a', request)).remainingOnly).toBe(true)
  expect(await retry).toMatchObject({ ok: true, outputPath: '/stub/out.mp4' })
  expect(io.execute).toHaveBeenCalledTimes(2)
  expect(io.execute.mock.calls[1][0]).toMatchObject({ fragmentIndexes: [1], onlyRequestedFragments: true })
  expect(sendTaskEvent.mock.calls.map(([, , event]) => event.stage)).toEqual(['error', 'error', 'completed'])
  expect(owner.hasDocumentWork('a')).toBe(false)
  expect(io.remove).toHaveBeenCalledTimes(1)
})

it('does not revive a retry or notify a different renderer after navigation during tool discovery', async () => {
  const { hls, origin, sendTaskEvent } = fixture()
  await hls.handleEmbeddedBrowserHlsPlanDownload('a', { ...request, plan })
  let resume!: (value: string) => void
  io.tools.mockReturnValueOnce(new Promise<string>(resolve => { resume = resolve }))
  const pending = hls.retryEmbeddedBrowserHlsPlanFailedFragments('a', request)
  origin.mockReturnValue({ sender: {} as Electron.WebContents, libraryId: 2 })
  await hls.embeddedBrowserHlsHostLifecycle.onDocumentNavigated('a')
  resume('stub')
  expect(await pending).toEqual({ cancelled: true, ok: false })
  expect(io.execute).toHaveBeenCalledTimes(1)
  expect(sendTaskEvent.mock.calls.map(([, channel]) => channel)).not.toContain('embedded-browser:hls-retry-released')
  expect(hls.embeddedBrowserHlsSessionOwner.listTaskSnapshots({ tabId: 'a' })).toEqual([])
})

it('isolates live sessions even with the same tab and request, preserving stopped DASH tracks on merge failure', async () => {
  const { hls, dash, sendTaskEvent } = fixture()
  expect((await hls.startEmbeddedBrowserHlsRecordingResource('a', request)).ok).toBe(true)
  expect((await dash.startEmbeddedBrowserDashRecordingResource('a', request)).ok).toBe(true)
  expect(io.append).toHaveBeenCalledTimes(1)
  io.discard.mockRejectedValueOnce(new Error('discard'))
  await hls.embeddedBrowserHlsHostLifecycle.onViewDestroyed('a')
  expect(hls.embeddedBrowserHlsSessionOwner.hasDocumentWork('a')).toBe(false)
  expect(dash.embeddedBrowserDashSessionOwner.hasDocumentWork('a')).toBe(true)
  expect(sendTaskEvent.mock.calls.at(-1)?.[1]).toBe('embedded-browser:hls-retry-released')
  io.merge.mockRejectedValueOnce(new Error('merge'))
  expect((await dash.stopEmbeddedBrowserDashRecordingResource('a', request)).error).toBe('merge')
  expect(dash.embeddedBrowserDashSessionOwner.hasDocumentWork('a')).toBe(true)
  await dash.embeddedBrowserDashHostLifecycle.dispose()
  expect(dash.embeddedBrowserDashSessionOwner.hasDocumentWork('a')).toBe(false)
  expect(io.remove).toHaveBeenCalledTimes(2)
})

it('uses only the granted MPD URL and headers for a captured manifest', async () => {
  const { dash, redeem } = fixture()
  const captured = manifestUrl + '/captured'
  redeem.mockReturnValue({ resource: { url: captured }, headers: [['x-fixture', 'stub']] })
  const result = await dash.downloadEmbeddedBrowserMpdResource('a', { ...request, headers: { 'x-other': 'old' } })
  expect(result.ok).toBe(true)
  expect(io.merge.mock.calls[0][0].manifestUrl).toBe(captured)
  expect(io.merge.mock.calls[0][0].headers).toEqual({ 'x-fixture': 'stub' })
})

it('waits for cancellation of staged HLS output before closing the tab', async () => {
  const { hls } = fixture()
  let finish!: (result: { ffmpegPath: string }) => void
  const write = new Promise<{ ffmpegPath: string }>(resolve => { finish = resolve })
  const writing = new Promise<void>(resolve => {
    io.execute.mockImplementationOnce(() => {
      resolve()
      return write
    })
  })
  const pending = hls.handleEmbeddedBrowserHlsPlanDownload('a', { ...request, plan })
  await writing
  const closing = hls.embeddedBrowserHlsHostLifecycle.onTabClosed('a')
  expect(defaultProcessingTaskRegistry.size).toBe(1)
  finish({ ffmpegPath: 'stub' })
  expect(await pending).toEqual({ cancelled: true, ok: false })
  await closing
  expect(hls.embeddedBrowserHlsSessionOwner.hasDocumentWork('a')).toBe(false)
  expect(io.remove).toHaveBeenCalledTimes(1)
})

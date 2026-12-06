import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { Toast } from '@douyinfe/semi-ui'
import {
  downloadEmbeddedBrowserMpdPlan, subscribeEmbeddedBrowserDashTask,
} from '@/features/embedded-browser/resources/services/embedded-browser-resource.api'
import type { ToolWorkspaceMediaMpdRequest } from '../types'
import { useMpdDownloadTask } from './useMpdDownloadTask'

vi.mock('@/features/embedded-browser/resources/services/embedded-browser-resource.api', () => ({
  reserveEmbeddedBrowserTaskStart: async () => {}, releaseEmbeddedBrowserTaskStart: async () => {},
  downloadEmbeddedBrowserMpdPlan: vi.fn(), subscribeEmbeddedBrowserDashTask: vi.fn(),
}))
vi.mock('@douyinfe/semi-ui', () => ({ Toast: { error: vi.fn(), warning: vi.fn() } }))

type HookInput = Parameters<typeof useMpdDownloadTask>[0]
type DashEvent = Parameters<Parameters<typeof subscribeEmbeddedBrowserDashTask>[0]>[0]
type DownloadResult = Awaited<ReturnType<typeof downloadEmbeddedBrowserMpdPlan>>
const download = vi.mocked(downloadEmbeddedBrowserMpdPlan)
const subscribe = vi.mocked(subscribeEmbeddedBrowserDashTask)
const unsubscribe = vi.fn()

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>(done => { resolve = done })
  return { resolve, promise }
}

function request(id: number): ToolWorkspaceMediaMpdRequest {
  const url = 'https://media.test/manifest.mpd'
  const representations = [
    { id: 'hd', contentType: 'video' as const, bandwidth: 4000, segmentCount: 1,
      segments: [{ index: 0, url: 'https://media.test/hd.m4s' }] },
    { id: 'sd', contentType: 'video' as const, bandwidth: 1000, segmentCount: 1,
      segments: [{ index: 0, url: 'https://media.test/sd.m4s' }] },
    { id: 'a', contentType: 'audio' as const, segmentCount: 1,
      segments: [{ index: 0, url: 'https://media.test/audio.m4s' }] },
  ]
  return {
    id, kind: 'mpd-download',
    resource: { capturedAt: 1, id: 'mpd', source: 'network', kind: 'manifest', tabId: 'tab', url },
    manifest: { baseUrl: url, representations, protections: [], hasDrm: false },
    plan: { manifestUrl: url, representations, protections: [], hasDrm: false, headers: {} },
  }
}

let view: ReactTestRenderer
let hook: ReturnType<typeof useMpdDownloadTask>
function Harness(props: HookInput) {
  hook = useMpdDownloadTask(props)
  return null
}

async function startDownload() {
  let done!: Promise<void>
  await act(async () => { done = hook.handlers.onSaveMpd() })
  const [tabId, { requestId, plan }] = download.mock.lastCall!
  const [listener] = subscribe.mock.lastCall!
  const event: DashEvent = {
    tabId, requestId, manifestUrl: plan.manifestUrl, stage: 'downloading', status: 'running',
    completedSegments: 2, totalSegments: 5, message: '', revision: 1,
  }
  return { done, emit: (patch: Partial<DashEvent> = {}) => act(() => listener({ ...event, ...patch })) }
}

beforeEach(() => {
  vi.resetAllMocks()
  subscribe.mockReturnValue(unsubscribe)
})
afterEach(() => { act(() => view?.unmount()) })

it('accepts progress only for the active tab and run, then waits for the library import receipt', async () => {
  const output = '/staging/manifest.mp4'
  const transfer = deferred<DownloadResult>()
  const receipt = deferred<void>()
  download.mockReturnValue(transfer.promise)
  const persistOutput = vi.fn(() => receipt.promise)
  const cleanupOutputDirectory = vi.fn(async () => {})
  const props = {
    mpdRequest: request(1), onPersistOutput: vi.fn(),
    createOutputTargetSnapshot: async () => ({
      stagedForImport: true, outputDirectoryPath: '/staging', persistOutput, cleanupOutputDirectory,
    }),
  }
  act(() => { view = create(<Harness {...props} />) })
  const run = await startDownload()
  run.emit({ tabId: 'other' })
  run.emit({ requestId: 'another-run' })
  expect(hook.mpdTaskStatus).toEqual({ stage: 'preparing', state: 'running' })
  run.emit()
  expect(hook.mpdTaskStatus).toMatchObject({ stage: 'downloading', completedSegments: 2, totalSegments: 5 })
  run.emit({ completedSegments: 5, stage: 'merging' })
  await act(async () => { transfer.resolve({ ok: true, outputPath: output }) })
  expect(persistOutput).toHaveBeenCalledWith(output)
  expect(unsubscribe).toHaveBeenCalledOnce()
  expect(hook.savingMpd).toBe(true)
  act(() => hook.handlers.onSetSelectedVideoRepresentationId('sd'))
  expect(hook.selectedVideoRepresentationId).toBe('hd')
  expect(hook.mpdTaskStatus).toMatchObject({ stage: 'saving', state: 'running', completedSegments: 5, totalSegments: 5 })
  await act(async () => { receipt.resolve(); await run.done })
  expect(hook.savingMpd).toBe(false)
  expect(hook.mpdTaskStatus).toMatchObject({ state: 'success', completedSegments: 5, totalSegments: 5 })
  expect(hook.mpdTaskStatus.lastOutputPath).toBeUndefined()
  expect(props.onPersistOutput).not.toHaveBeenCalled()
  expect(cleanupOutputDirectory).not.toHaveBeenCalled()
  act(() => hook.handlers.onSetSelectedVideoRepresentationId('hd'))
  expect(hook.mpdTaskStatus.state).toBe('success')
  act(() => hook.handlers.onSetSelectedVideoRepresentationId('sd'))
  expect(hook.selectedVideoRepresentationId).toBe('sd')
  expect(hook.mpdTaskStatus).toEqual({ state: 'idle' })
})

it('keeps a new request on the same tab isolated from an old run and its late failure', async () => {
  const first = deferred<DownloadResult>()
  const second = deferred<DownloadResult>()
  download.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise)
  const onPersistOutput = vi.fn(async () => {})
  act(() => { view = create(<Harness mpdRequest={request(1)} onPersistOutput={onPersistOutput} />) })
  const old = await startDownload()
  act(() => view.update(<Harness mpdRequest={request(2)} onPersistOutput={onPersistOutput} />))
  const current = await startDownload()
  old.emit()
  expect(hook.mpdTaskStatus).toEqual({ stage: 'preparing', state: 'running' })
  current.emit({ completedSegments: 1 })
  await act(async () => { first.resolve({ ok: false, error: 'old failure' }); await old.done })
  expect(hook.savingMpd).toBe(true)
  expect(hook.mpdTaskStatus).toMatchObject({ state: 'running', completedSegments: 1 })
  expect(Toast.error).not.toHaveBeenCalled()
  await act(async () => { second.resolve({ ok: true, outputPath: '/downloads/new.mp4' }); await current.done })
  expect(hook.mpdTaskStatus).toMatchObject({ state: 'success', lastOutputPath: '/downloads/new.mp4' })
  expect(onPersistOutput.mock.calls).toEqual([['/downloads/new.mp4']])
})

it('keeps the last observed fragment counts when the transfer fails and cleans the unused staging directory', async () => {
  const transfer = deferred<DownloadResult>()
  download.mockReturnValue(transfer.promise)
  const cleanupOutputDirectory = vi.fn(async () => {})
  const persistOutput = vi.fn(async () => {})
  act(() => { view = create(<Harness mpdRequest={request(1)} onPersistOutput={persistOutput}
    createOutputTargetSnapshot={async () => ({ cleanupOutputDirectory, persistOutput })} />) })
  const run = await startDownload()
  run.emit()
  run.emit({ stage: 'error', completedSegments: undefined, totalSegments: undefined, status: 'error' })
  await act(async () => { transfer.resolve({ ok: false, error: 'connection closed' }); await run.done })
  expect(hook.mpdTaskStatus).toMatchObject({ state: 'error', completedSegments: 2, totalSegments: 5, error: 'connection closed' })
  expect(hook.savingMpd).toBe(false)
  expect(cleanupOutputDirectory).toHaveBeenCalledOnce()
  expect(persistOutput).not.toHaveBeenCalled()
  expect(unsubscribe).toHaveBeenCalledOnce()
  act(() => hook.handlers.onSetSelectedAudioRepresentationId(''))
  expect(hook.selectedAudioRepresentationId).toBe('')
  expect(hook.mpdTaskStatus).toEqual({ state: 'idle' })
})

it('keeps simultaneous rows on the same tab independent when visibility and the selected destination change', async () => {
  const first = request(1)
  const second = request(2)
  second.resource = { ...second.resource, id: 'second-mpd' }
  const english = { ...second.plan.representations[2], id: 'en', language: 'en' }
  second.plan = { ...second.plan, representations: [...second.plan.representations, english] }
  const local = { kind: 'local' as const, path: '/downloads' }
  const library = { kind: 'library' as const, path: '/video', storageProvider: 'bucket' }
  const runs = [deferred<DownloadResult>(), deferred<DownloadResult>()]
  download.mockReturnValueOnce(runs[0].promise).mockReturnValueOnce(runs[1].promise)
  const localPersist = vi.fn(async () => {})
  const libraryPersist = vi.fn(async () => {})
  const rows: ReturnType<typeof useMpdDownloadTask>[] = []
  function Row({ index, visible, ...props }: HookInput & { index: number; visible: boolean }) {
    rows[index] = useMpdDownloadTask(props)
    return visible ? <span>{rows[index].mpdTaskStatus.state}</span> : null
  }
  function List({ useLibrary, visible }: { useLibrary: boolean; visible: boolean }) {
    const props = {
      destination: useLibrary ? library : local,
      createOutputTargetSnapshot: async () => ({
        outputDirectoryPath: useLibrary ? '/tmp/import' : '/downloads',
        cleanupOutputDirectory: async () => {},
        persistOutput: useLibrary ? libraryPersist : localPersist,
        stagedForImport: useLibrary,
      }),
      onPersistOutput: vi.fn(),
    }
    return <><Row {...props} mpdRequest={{ ...first }} index={0} visible={visible} />
      <Row {...props} mpdRequest={{ ...second }} index={1} visible={visible} /></>
  }
  act(() => { view = create(<List useLibrary={false} visible />) })
  let firstDone!: Promise<void>
  await act(async () => { firstDone = rows[0].handlers.onSaveMpd() })
  act(() => view.update(<List useLibrary visible />))
  act(() => {
    rows[1].handlers.onSetSelectedVideoRepresentationId('sd')
    rows[1].handlers.onSetSelectedAudioRepresentationId('en')
  })
  let secondDone!: Promise<void>
  await act(async () => { secondDone = rows[1].handlers.onSaveMpd() })
  act(() => view.update(<List useLibrary={false} visible={false} />))
  expect(rows.map(row => row.mpdTaskDestination)).toEqual([local, library])
  const [firstCall, secondCall] = download.mock.calls
  expect(firstCall[1]).toMatchObject({ outputDirectoryPath: '/downloads', selectedVideoRepresentationId: 'hd', selectedAudioRepresentationId: 'a' })
  expect(secondCall[1]).toMatchObject({ outputDirectoryPath: '/tmp/import', selectedVideoRepresentationId: 'sd', selectedAudioRepresentationId: 'en' })
  function broadcast(requestId: string, completedSegments: number) {
    for (const [listener] of subscribe.mock.calls) listener({
      tabId: 'tab', requestId, manifestUrl: first.plan.manifestUrl, stage: 'downloading', status: 'running',
      completedSegments, totalSegments: 5, message: '', revision: 1,
    })
  }
  act(() => {
    broadcast(secondCall[1].requestId!, 3)
    broadcast(firstCall[1].requestId!, 1)
  })
  expect(rows.map(row => row.mpdTaskStatus.completedSegments)).toEqual([1, 3])
  await act(async () => { runs[1].resolve({ ok: true, outputPath: '/tmp/import/second.mp4' }); await secondDone })
  expect(rows.map(row => row.mpdTaskStatus.state)).toEqual(['running', 'success'])
  await act(async () => { runs[0].resolve({ ok: true, outputPath: '/downloads/first.mp4' }); await firstDone })
  expect(libraryPersist.mock.calls).toEqual([['/tmp/import/second.mp4']])
  expect(localPersist.mock.calls).toEqual([['/downloads/first.mp4']])
  expect(rows.map(row => row.mpdTaskDestination)).toEqual([local, library])
})

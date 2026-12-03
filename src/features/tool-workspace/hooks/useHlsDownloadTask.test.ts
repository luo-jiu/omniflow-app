import React from 'react'
import TestRenderer, { act } from 'react-test-renderer'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { EmbeddedBrowserHlsTaskProjection } from '@/features/embedded-browser/resources/services/embedded-browser-resource.api'
import type { ToolWorkspaceMediaHlsRequest } from '../types'
import { takeHlsOutput } from './hls-retry-output'
import { useHlsDownloadTask } from './useHlsDownloadTask'

const apiMocks = vi.hoisted(() => ({
  discardEmbeddedBrowserHlsRecording: vi.fn(),
  downloadEmbeddedBrowserDirectFile: vi.fn(),
  downloadEmbeddedBrowserHlsManifest: vi.fn(),
  inspectEmbeddedBrowserHlsSelection: vi.fn(async () => ({ isLive: false })),
  downloadEmbeddedBrowserHlsPlan: vi.fn(),
  listEmbeddedBrowserCapturedResources: vi.fn(),
  listEmbeddedBrowserHlsTaskSnapshots: vi.fn(),
  retryEmbeddedBrowserHlsPlanFailed: vi.fn(),
  startEmbeddedBrowserHlsRecording: vi.fn(),
  stopEmbeddedBrowserHlsRecording: vi.fn(),
  subscribeEmbeddedBrowserHlsTask: vi.fn(),
  subscribeEmbeddedBrowserHlsRetryReleased: vi.fn(),
}))

vi.mock('@douyinfe/semi-ui', () => ({
  Toast: {
    error: vi.fn(),
    success: vi.fn(),
    warning: vi.fn(),
  },
}))
vi.mock('@/features/embedded-browser/resources/services/embedded-browser-resource.api', () => apiMocks)

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((resolvePromise) => {
    resolve = resolvePromise
  })
  return { promise, resolve }
}

function createLiveHlsRequest(): ToolWorkspaceMediaHlsRequest {
  const manifestUrl = 'https://example.com/live.m3u8'
  return {
    id: 1,
    kind: 'hls-download',
    manifest: {
      baseUrl: 'https://example.com/',
      discontinuityCount: 0,
      durationSeconds: 0,
      hasEndList: false,
      isLive: true,
      isMaster: false,
      keys: [],
      maps: [],
      mediaSequence: 1,
      renditions: [],
      segmentCount: 0,
      segments: [],
      variants: [],
    },
    plan: {
      durationSeconds: 0,
      encryptedSegmentCount: 0,
      fragmentCount: 0,
      fragments: [],
      headers: {},
      isLive: true,
      isMaster: false,
      keys: [],
      manifestUrl,
      maps: [],
      mapTag: '',
      partCount: 0,
      renditions: [],
      segmentCount: 0,
      segments: [],
      suggestedThreadCount: 6,
      variants: [],
    },
    resource: {
      capturedAt: 1,
      id: 'resource-1',
      kind: 'manifest',
      source: 'network',
      tabId: 'tab-1',
      url: manifestUrl,
    },
  }
}

function createStaticHlsRequest(): ToolWorkspaceMediaHlsRequest {
  const request = createLiveHlsRequest()
  return {
    ...request,
    manifest: {
      ...request.manifest,
      hasEndList: true,
      isLive: false,
    },
    plan: {
      ...request.plan,
      isLive: false,
    },
  }
}

function createMasterTrackHlsRequest(): ToolWorkspaceMediaHlsRequest {
  const request = createStaticHlsRequest()
  const manifestUrl = 'https://example.com/master.m3u8'
  const videoManifestUrl = 'https://example.com/video.m3u8'
  const audioManifestUrl = 'https://example.com/audio.m3u8'
  return {
    ...request,
    manifest: {
      ...request.manifest,
      baseUrl: manifestUrl,
      isMaster: true,
      renditions: [{
        groupId: 'audio-main',
        name: 'Main audio',
        rawAttributes: {},
        rawLine: '#EXT-X-MEDIA',
        type: 'AUDIO',
        uri: audioManifestUrl,
        url: audioManifestUrl,
      }],
      variants: [{
        audioGroupId: 'audio-main',
        audioGroupIds: ['audio-main'],
        bandwidth: 1_000_000,
        rawAttributes: {},
        rawLine: '#EXT-X-STREAM-INF',
        uri: videoManifestUrl,
        url: videoManifestUrl,
      }],
    },
    plan: {
      ...request.plan,
      isMaster: true,
      manifestUrl,
      renditions: [{
        groupId: 'audio-main',
        name: 'Main audio',
        type: 'AUDIO',
        url: audioManifestUrl,
      }],
      variants: [{
        audioGroupId: 'audio-main',
        audioGroupIds: ['audio-main'],
        bandwidth: 1_000_000,
        url: videoManifestUrl,
      }],
    },
    resource: {
      ...request.resource,
      id: 'master-resource',
      url: manifestUrl,
    },
  }
}

function renderHlsHook(
  hlsRequest: ToolWorkspaceMediaHlsRequest,
  overrides: Partial<Parameters<typeof useHlsDownloadTask>[0]> = {},
) {
  let current: ReturnType<typeof useHlsDownloadTask> | null = null

  function Harness() {
    current = useHlsDownloadTask({
      hlsRequest,
      onPersistOutput: async () => undefined,
      ...overrides,
    })
    return null
  }

  let renderer!: TestRenderer.ReactTestRenderer
  act(() => {
    renderer = TestRenderer.create(React.createElement(Harness))
  })
  return {
    get current() {
      if (!current) throw new Error('HLS hook was not rendered')
      return current
    },
    unmount: () => act(() => renderer.unmount()),
  }
}

describe('useHlsDownloadTask task projection recovery', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    apiMocks.inspectEmbeddedBrowserHlsSelection.mockResolvedValue({ isLive: false })
    apiMocks.discardEmbeddedBrowserHlsRecording.mockResolvedValue({ ok: true })
    apiMocks.listEmbeddedBrowserHlsTaskSnapshots.mockResolvedValue([])
    apiMocks.subscribeEmbeddedBrowserHlsTask.mockReturnValue(() => undefined)
    apiMocks.subscribeEmbeddedBrowserHlsRetryReleased.mockReturnValue(() => undefined)
  })

  afterEach(() => {
    for (const [tabId, { requestId }] of apiMocks.startEmbeddedBrowserHlsRecording.mock.calls) {
      takeHlsOutput(tabId, requestId);
    }
  })

  it.each(['retry', 'discard'] as const)('preserves the frozen upload destination across unmount until %s', async action => {
    const request = createStaticHlsRequest()
    const cleanupOutputDirectory = vi.fn().mockResolvedValue(undefined)
    const persistOutput = vi.fn().mockResolvedValue(undefined)
    const wrongTarget = vi.fn()
    const firstMount = renderHlsHook(request, {
      createOutputTargetSnapshot: async () => ({ cleanupOutputDirectory, persistOutput, outputDirectoryPath: '/tmp/original-staging' }),
    })
    apiMocks.downloadEmbeddedBrowserHlsPlan.mockResolvedValue({ ok: false, failedFragments: [2], error: 'HTTP 404' })
    act(() => firstMount.current.handlers.onSaveHls())
    await vi.waitFor(() => expect(firstMount.current.hlsTaskStatus.state).toBe('error'))
    const requestId = apiMocks.downloadEmbeddedBrowserHlsPlan.mock.calls[0][1].requestId
    firstMount.unmount()
    expect(cleanupOutputDirectory).not.toHaveBeenCalled()
    if (action === 'discard') {
      const release = apiMocks.subscribeEmbeddedBrowserHlsRetryReleased.mock.calls[0][0]
      release({ tabId: 'unrelated-tab', requestId })
      expect(cleanupOutputDirectory).not.toHaveBeenCalled()
      release({ tabId: request.resource.tabId, requestId })
      release({ tabId: request.resource.tabId, requestId })
      expect(cleanupOutputDirectory).toHaveBeenCalledTimes(1)
      expect(persistOutput).not.toHaveBeenCalled()
      return
    }
    apiMocks.listEmbeddedBrowserHlsTaskSnapshots.mockResolvedValue([{
      tabId: request.resource.tabId, requestId, manifestUrl: request.plan.manifestUrl, revision: 9,
      status: 'error', mode: 'local-plan', stage: 'error', failedFragments: [2],
    }])
    const secondMount = renderHlsHook(request, { createOutputTargetSnapshot: wrongTarget, onPersistOutput: wrongTarget })
    await vi.waitFor(() => expect(secondMount.current.hlsTaskStatus.requestId).toBe(requestId))
    apiMocks.retryEmbeddedBrowserHlsPlanFailed.mockResolvedValue({ ok: true, outputPath: '/tmp/original-staging/movie.mp4' })
    act(() => secondMount.current.handlers.onRetryFailed())
    await vi.waitFor(() => expect(persistOutput).toHaveBeenCalledWith('/tmp/original-staging/movie.mp4'))
    expect(wrongTarget).not.toHaveBeenCalled()
    expect(cleanupOutputDirectory).not.toHaveBeenCalled()
    secondMount.unmount()
  })

  it('offers a fresh recording after FFmpeg becomes available', async () => {
    apiMocks.startEmbeddedBrowserHlsRecording.mockResolvedValueOnce({ ok: false, error: 'FFmpeg is required' }).mockResolvedValueOnce({ ok: true })
    const mount = renderHlsHook(createLiveHlsRequest())
    act(() => mount.current.handlers.onStartLiveRecording())
    await vi.waitFor(() => expect(mount.current.hlsTaskStatus.state).toBe('error'))
    expect(mount.current.hlsTaskStatus.requestId).toBeUndefined()
    act(() => mount.current.handlers.onStartLiveRecording())
    await vi.waitFor(() => expect(mount.current.hlsLiveRecordingState).toBe('recording'))
    mount.unmount()
  })

  it('does not offer live re-export after a finished recording was handed to the upload center', async () => {
    const request = createLiveHlsRequest()
    apiMocks.startEmbeddedBrowserHlsRecording.mockResolvedValue({ ok: true })
    apiMocks.stopEmbeddedBrowserHlsRecording.mockResolvedValue({ ok: true, outputPath: '/tmp/rec.mp4' })
    const mount = renderHlsHook(request, { onPersistOutput: async () => { throw new Error('Retry in Upload Center') } })
    act(() => mount.current.handlers.onStartLiveRecording())
    await vi.waitFor(() => expect(mount.current.hlsLiveRecordingState).toBe('recording'))
    act(() => mount.current.handlers.onStopLiveRecording())
    await vi.waitFor(() => expect(mount.current.hlsTaskStatus.state).toBe('error'))
    expect(mount.current.hlsTaskStatus.requestId).toBeUndefined()
    expect(mount.current.hlsTaskStatus.error).toBe('Retry in Upload Center')
    mount.unmount()
  })

  it('hls.renderer-task-listener-recovery', async () => {
    const firstSnapshot = deferred<EmbeddedBrowserHlsTaskProjection[]>()
    let listener: ((payload: EmbeddedBrowserHlsTaskProjection) => void) | null = null
    apiMocks.subscribeEmbeddedBrowserHlsTask.mockImplementation((nextListener) => {
      listener = nextListener
      return () => {
        if (listener === nextListener) {
          listener = null
        }
      }
    })
    apiMocks.listEmbeddedBrowserHlsTaskSnapshots
      .mockReturnValueOnce(firstSnapshot.promise)
      .mockResolvedValueOnce([{
        completedFragments: 8,
        manifestUrl: 'https://example.com/live.m3u8',
        message: 'recording completed while detached',
        mode: 'local-plan',
        outputPath: '/tmp/live.mp4',
        requestId: 'request-1',
        revision: 6,
        stage: 'completed',
        status: 'success',
        tabId: 'tab-1',
        totalFragments: 8,
      }])

    const firstMount = renderHlsHook(createStaticHlsRequest())
    act(() => {
      listener?.({
        completedFragments: 5,
        manifestUrl: 'https://example.com/live.m3u8',
        message: 'recording',
        mode: 'local-plan',
        requestId: 'request-1',
        revision: 5,
        stage: 'downloading-fragments',
        status: 'running',
        tabId: 'tab-1',
        totalFragments: 8,
      })
    })
    expect(firstMount.current.hlsTaskStatus.stage).toBe('downloading-fragments')
    expect(firstMount.current.hlsLiveRecordingState).toBe('idle')

    await act(async () => {
      firstSnapshot.resolve([{
        manifestUrl: 'https://example.com/live.m3u8',
        message: 'stale preparing snapshot',
        mode: 'local-plan',
        requestId: 'request-1',
        revision: 4,
        stage: 'preparing',
        status: 'running',
        tabId: 'tab-1',
      }])
      await firstSnapshot.promise
    })
    expect(firstMount.current.hlsTaskStatus.stage).toBe('downloading-fragments')

    firstMount.unmount()
    expect(apiMocks.discardEmbeddedBrowserHlsRecording).not.toHaveBeenCalled()

    const secondMount = renderHlsHook(createStaticHlsRequest())
    await act(async () => {
      await Promise.resolve()
    })
    expect(secondMount.current.hlsTaskStatus).toEqual(expect.objectContaining({
      completedFragments: 8,
      lastOutputPath: '/tmp/live.mp4',
      requestId: 'request-1',
      stage: 'completed',
      state: 'success',
    }))
    expect(secondMount.current.hlsLiveRecordingState).toBe('idle')
    secondMount.unmount()
  })

  it.each(['release', 'stop', 'retry', 'discard'] as const)('hls.live-unmount-output-cleanup: %s', async action => {
    const cleanupOutputDirectory = vi.fn().mockResolvedValue(undefined)
    const persistOutput = vi.fn().mockResolvedValue(undefined)
    const wrongTarget = vi.fn()
    apiMocks.startEmbeddedBrowserHlsRecording.mockResolvedValue({ ok: true })
    const original = renderHlsHook(createLiveHlsRequest(), {
      createOutputTargetSnapshot: async () => ({ cleanupOutputDirectory, outputDirectoryPath: '/tmp/hls-live-output', persistOutput }),
    })
    act(() => original.current.handlers.onStartLiveRecording())
    await vi.waitFor(() => expect(original.current.hlsLiveRecordingState).toBe('recording'))
    const requestId = original.current.hlsTaskStatus.requestId!
    original.unmount()
    expect(apiMocks.discardEmbeddedBrowserHlsRecording).not.toHaveBeenCalled()
    const remount = renderHlsHook(createLiveHlsRequest(), { onPersistOutput: wrongTarget, createOutputTargetSnapshot: wrongTarget })
    expect(remount.current.hlsLiveRecordingState).toBe('recording')
    expect(remount.current.hlsTaskStatus.requestId).toBe(requestId)
    const release = apiMocks.subscribeEmbeddedBrowserHlsRetryReleased.mock.calls[0][0]
    act(() => release({ tabId: 'another-tab', requestId }))
    expect(cleanupOutputDirectory).not.toHaveBeenCalled()
    if (action === 'release') {
      act(() => { release({ tabId: 'tab-1', requestId }); release({ tabId: 'tab-1', requestId }) })
      await vi.waitFor(() => expect(cleanupOutputDirectory).toHaveBeenCalledTimes(1))
      expect(remount.current.hlsLiveRecordingState).toBe('idle')
      expect(remount.current.hlsTaskStatus.requestId).toBeUndefined()
    } else {
      if (action === 'retry' || action === 'discard') {
        apiMocks.stopEmbeddedBrowserHlsRecording.mockResolvedValueOnce({ ok: false, error: 'alignment error', outputPath: '/tmp/incomplete' })
        act(() => remount.current.handlers.onStopLiveRecording())
        await vi.waitFor(() => expect(remount.current.hlsTaskStatus.canRetryLiveExport).toBe(true))
        expect(persistOutput).not.toHaveBeenCalled()
      }
      if (action === 'discard') {
        act(() => remount.current.handlers.onDiscardLiveRecording())
        await vi.waitFor(() => expect(cleanupOutputDirectory).toHaveBeenCalledTimes(1))
        expect(apiMocks.discardEmbeddedBrowserHlsRecording).toHaveBeenCalledWith('tab-1', { requestId })
        expect(remount.current.hlsTaskStatus.requestId).toBeUndefined()
      } else {
        apiMocks.stopEmbeddedBrowserHlsRecording.mockResolvedValue({ ok: true, outputPath: '/tmp/hls-live-output/movie.mp4' })
        act(() => remount.current.handlers.onStopLiveRecording())
        await vi.waitFor(() => expect(persistOutput).toHaveBeenCalledWith('/tmp/hls-live-output/movie.mp4'))
        expect(remount.current.hlsTaskStatus.state).toBe('success')
        expect(cleanupOutputDirectory).not.toHaveBeenCalled()
      }
    }
    expect(wrongTarget).not.toHaveBeenCalled()
    remount.unmount()
  })

  it('keeps a detached export pending until the original destination acknowledges delivery', async () => {
    const delivered = deferred<void>()
    const stopped = deferred<{ ok: boolean; outputPath: string }>()
    const persistOutput = vi.fn(() => delivered.promise)
    const cleanupOutputDirectory = vi.fn(async () => undefined)
    apiMocks.startEmbeddedBrowserHlsRecording.mockResolvedValue({ ok: true })
    apiMocks.stopEmbeddedBrowserHlsRecording.mockReturnValue(stopped.promise)
    const request = createLiveHlsRequest()
    const original = renderHlsHook(request, {
      createOutputTargetSnapshot: async () => ({ cleanupOutputDirectory, persistOutput }),
    })
    act(() => original.current.handlers.onStartLiveRecording())
    await vi.waitFor(() => expect(original.current.hlsLiveRecordingState).toBe('recording'))
    const requestId = original.current.hlsTaskStatus.requestId!
    act(() => original.current.handlers.onStopLiveRecording())
    original.unmount()
    const restored = renderHlsHook(request)
    const notify = apiMocks.subscribeEmbeddedBrowserHlsTask.mock.calls.at(-1)![0]
    act(() => notify({
      tabId: 'tab-1', requestId, manifestUrl: request.plan.manifestUrl, revision: 10,
      status: 'success', stage: 'completed', mode: 'local-plan', outputPath: '/tmp/confirmed.mp4',
    }))
    expect(restored.current.hlsLiveRecordingState).toBe('stopping')
    expect(restored.current.hlsTaskStatus.state).toBe('running')
    act(() => stopped.resolve({ ok: true, outputPath: '/tmp/confirmed.mp4' }))
    await vi.waitFor(() => expect(persistOutput).toHaveBeenCalledTimes(1))
    const release = apiMocks.subscribeEmbeddedBrowserHlsRetryReleased.mock.calls[0][0]
    act(() => release({ tabId: 'tab-1', requestId }))
    expect(cleanupOutputDirectory).not.toHaveBeenCalled()
    expect(restored.current.hlsTaskStatus.state).toBe('running')
    await act(async () => { delivered.resolve(); await delivered.promise })
    expect(restored.current.hlsTaskStatus.state).toBe('success')
    expect(restored.current.hlsTaskStatus.lastOutputPath).toBe('/tmp/confirmed.mp4')
    restored.unmount()
  })

  it('releases an output allocated after the source tab closed without starting a recorder', async () => {
    const cleanupOutputDirectory = vi.fn(async () => undefined)
    const preparing = deferred<{ cleanupOutputDirectory: typeof cleanupOutputDirectory; persistOutput: () => Promise<void> }>()
    const mount = renderHlsHook(createLiveHlsRequest(), { createOutputTargetSnapshot: () => preparing.promise })
    act(() => mount.current.handlers.onStartLiveRecording())
    const release = apiMocks.subscribeEmbeddedBrowserHlsRetryReleased.mock.calls[0][0]
    act(() => release({ tabId: 'tab-1', requestId: mount.current.hlsTaskStatus.requestId }))
    await act(async () => {
      preparing.resolve({ cleanupOutputDirectory, persistOutput: vi.fn() })
      await preparing.promise
    })
    expect(apiMocks.startEmbeddedBrowserHlsRecording).not.toHaveBeenCalled()
    expect(cleanupOutputDirectory).toHaveBeenCalledTimes(1)
    mount.unmount()
  })

  it('hls.segment-query-static-plan-integration', async () => {
    const request = createStaticHlsRequest()
    request.plan = {
      ...request.plan,
      fragmentCount: 1,
      fragments: [{
        discontinuitySequence: 0,
        duration: 4,
        index: 0,
        initSegment: {
          url: 'https://example.com/init.mp4?map-auth=keep',
        },
        key: {
          method: 'AES-128',
          url: 'https://example.com/key.bin?key-auth=keep',
        },
        part: false,
        sequence: 1,
        url: 'https://example.com/segment.ts?old=1',
      }],
      keys: [{
        method: 'AES-128',
        url: 'https://example.com/key.bin?key-auth=keep',
      }],
      maps: [{
        url: 'https://example.com/init.mp4?map-auth=keep',
      }],
      segmentCount: 1,
      segments: [{
        discontinuitySequence: 0,
        duration: 4,
        keyUrl: 'https://example.com/key.bin?key-auth=keep',
        mapUrl: 'https://example.com/init.mp4?map-auth=keep',
        part: false,
        sequence: 1,
        url: 'https://example.com/segment.ts?old=1',
      }],
    }
    const persistOutput = vi.fn().mockResolvedValue(undefined)
    apiMocks.downloadEmbeddedBrowserHlsPlan.mockResolvedValue({
      ok: true,
      outputPath: '/tmp/hls-query.mp4',
    })
    const mount = renderHlsHook(request, {
      createOutputTargetSnapshot: async () => ({
        cleanupOutputDirectory: async () => undefined,
        outputDirectoryPath: '/tmp/hls-query-output',
        persistOutput,
      }),
    })

    act(() => {
      mount.current.handlers.onSetHlsSegmentQueryEnabled(true)
      mount.current.handlers.onSetHlsSegmentQueryDraft('token=new&expires=9')
    })
    act(() => {
      mount.current.handlers.onSaveHls()
    })

    await vi.waitFor(() => {
      expect(apiMocks.downloadEmbeddedBrowserHlsPlan).toHaveBeenCalledTimes(1)
    })
    const payload = apiMocks.downloadEmbeddedBrowserHlsPlan.mock.calls[0]?.[1]
    expect(payload.plan.fragments[0]).toMatchObject({
      initSegment: { url: 'https://example.com/init.mp4?map-auth=keep' },
      key: { url: 'https://example.com/key.bin?key-auth=keep' },
      url: 'https://example.com/segment.ts?token=new&expires=9',
    })
    expect(payload.plan.segments[0]).toMatchObject({
      keyUrl: 'https://example.com/key.bin?key-auth=keep',
      mapUrl: 'https://example.com/init.mp4?map-auth=keep',
      url: 'https://example.com/segment.ts?token=new&expires=9',
    })
    expect(apiMocks.downloadEmbeddedBrowserHlsManifest).not.toHaveBeenCalled()
    await vi.waitFor(() => expect(persistOutput).toHaveBeenCalledWith('/tmp/hls-query.mp4'))
    mount.unmount()
  })

  it.each([
    [undefined, 'video.m3u8', 'audio.m3u8', 'video.mp4'],
    ['video', 'video.m3u8', undefined, 'video-video.mp4'],
    ['audio', 'audio.m3u8', undefined, 'audio-audio.mp4'],
  ] as const)('records a live master using %s track selection', async (track, video, audio, fileName) => {
    apiMocks.inspectEmbeddedBrowserHlsSelection.mockResolvedValue({ isLive: true })
    apiMocks.startEmbeddedBrowserHlsRecording.mockResolvedValue({ ok: true })
    const mount = renderHlsHook(createMasterTrackHlsRequest())
    await vi.waitFor(() => expect(mount.current.isLive).toBe(true))
    act(() => { mount.current.handlers.onStartLiveRecording(track); mount.current.handlers.onStartLiveRecording(track) })
    await vi.waitFor(() => expect(mount.current.hlsLiveRecordingState).toBe('recording'))
    expect(apiMocks.startEmbeddedBrowserHlsRecording).toHaveBeenCalledTimes(1)
    expect(apiMocks.startEmbeddedBrowserHlsRecording).toHaveBeenCalledWith('tab-1', expect.objectContaining({
      resourceId: 'master-resource', manifestUrl: 'https://example.com/' + video,
      audioRenditionUrl: audio && 'https://example.com/' + audio, suggestedFileName: fileName,
    }))
    mount.unmount()
  })

  it('hls.segment-query-track-plan-integration', async () => {
    const request = createMasterTrackHlsRequest()
    apiMocks.downloadEmbeddedBrowserHlsManifest.mockResolvedValue({
      ok: true,
      outputPath: '/tmp/hls-query-tracks.mp4',
    })
    const persistOutput = vi.fn().mockResolvedValue(undefined)
    const mount = renderHlsHook(request, {
      createOutputTargetSnapshot: async () => ({
        cleanupOutputDirectory: async () => undefined,
        outputDirectoryPath: '/tmp/hls-query-track-output',
        persistOutput,
      }),
    })

    act(() => {
      mount.current.handlers.onSetSelectedHlsVariantUrl('https://example.com/video.m3u8')
      mount.current.handlers.onSetSelectedHlsAudioRenditionUrl('https://example.com/audio.m3u8')
      mount.current.handlers.onSetHlsSegmentQueryEnabled(true)
      mount.current.handlers.onSetHlsSegmentQueryDraft('token=new&expires=9')
    })
    act(() => {
      mount.current.handlers.onSaveHls()
    })

    await vi.waitFor(() => {
      expect(apiMocks.downloadEmbeddedBrowserHlsManifest).toHaveBeenCalledTimes(1)
    })
    expect(apiMocks.downloadEmbeddedBrowserHlsManifest.mock.calls[0]?.[1]).toEqual(expect.objectContaining({
      audioRenditionUrl: 'https://example.com/audio.m3u8',
      segmentQuery: 'token=new&expires=9',
      resourceId: 'master-resource',
      variantUrl: 'https://example.com/video.m3u8',
    }))
    expect(apiMocks.downloadEmbeddedBrowserHlsPlan).not.toHaveBeenCalled()
    expect(apiMocks.listEmbeddedBrowserCapturedResources).not.toHaveBeenCalled()
    await vi.waitFor(() => expect(persistOutput).toHaveBeenCalledWith('/tmp/hls-query-tracks.mp4'))
    mount.unmount()
  })

  it('hls.segment-query-live-empty-integration', async () => {
    apiMocks.startEmbeddedBrowserHlsRecording.mockResolvedValue({ ok: true })
    const mount = renderHlsHook(createLiveHlsRequest(), {
      createOutputTargetSnapshot: async () => ({
        cleanupOutputDirectory: async () => undefined,
        outputDirectoryPath: '/tmp/hls-live-query-output',
        persistOutput: async () => undefined,
      }),
    })

    act(() => {
      mount.current.handlers.onSetHlsSegmentQueryEnabled(true)
      mount.current.handlers.onSetHlsSegmentQueryDraft('')
    })
    act(() => {
      mount.current.handlers.onStartLiveRecording()
    })

    await vi.waitFor(() => {
      expect(apiMocks.startEmbeddedBrowserHlsRecording).toHaveBeenCalledTimes(1)
    })
    expect(apiMocks.startEmbeddedBrowserHlsRecording.mock.calls[0]?.[1])
      .toEqual(expect.objectContaining({ segmentQuery: '' }))
    mount.unmount()
  })
})

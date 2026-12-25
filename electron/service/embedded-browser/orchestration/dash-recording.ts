import { mkdtemp, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import type {
  EmbeddedBrowserDashRecordingDiscardPayload,
  EmbeddedBrowserDashRecordingDiscardResponse,
  EmbeddedBrowserDashRecordingStartPayload,
  EmbeddedBrowserDashRecordingStartResponse,
  EmbeddedBrowserDashRecordingStopPayload,
  EmbeddedBrowserDashRecordingStopResponse,
  EmbeddedBrowserDashTaskEventInput,
} from '../../embeddedBrowserMainTypes'
import { deriveEmbeddedBrowserManifestOutputFileName } from '../../embeddedBrowserResourceManifestDownloadService'
import type { EmbeddedBrowserFragmentFetch } from '../cat-catch-port/processing/transfer-engine'
import { resolveDashManifestAuthority } from '../integrations/dash-manifest-authority'
import { createDashLiveSnapshotLoader } from '../processing/dash-live-adapter'
import type { EmbeddedBrowserDashLiveSessionOwner } from '../processing/dash-live-session-owner'
import { DashLiveTask, type DashLiveTaskOptions } from '../processing/dash-live-task'
import { mergeDashTaskTracksToOutput } from '../processing/dash-output'
import { appendDashRepresentationSegments } from '../processing/dash-task'
import { isEmbeddedBrowserAbortError } from './embedded-browser-transfer'
import { type ManifestHost, resolveManifestPath, publishManifestOutput } from './manifest-output'

type DashRecording = {
  audioRepresentationId?: string
  ffmpegPath?: string
  manifestUrl: string
  outputPath: string
  recorder: {
    discard: () => Promise<void>
    getCurrentWorkDirectoryPath: () => string
  }
  requestId: string
  task: DashLiveTask
  tabId: string
  videoRepresentationId?: string
  workDirectoryPath?: string
}

export type DashSessions = EmbeddedBrowserDashLiveSessionOwner<DashRecording>
type Emit = (payload: EmbeddedBrowserDashTaskEventInput) => void

function createLiveTracks(
  payload: EmbeddedBrowserDashRecordingStartPayload,
  workDirectoryPath: string,
  capturedFetch: () => EmbeddedBrowserFragmentFetch,
  manifestHeaders: Record<string, string>,
) {
  const initializedRepresentations = new Set<string>()
  let selectedVideoId = String(payload.selectedVideoRepresentationId || '').trim() || undefined
  let selectedAudioId = String(payload.selectedAudioRepresentationId || '').trim() || undefined
  let trackBytes = 0
  let trackPromise = Promise.resolve()

  const append: DashLiveTaskOptions['onNewSegments'] = async (delta, signal) => {
    const videoRepresentations = delta.plan.representations.filter(item => item.contentType === 'video')
    const audioRepresentations = delta.plan.representations.filter(item => item.contentType === 'audio')
    selectedVideoId = selectedVideoId || videoRepresentations[0]?.id
    selectedAudioId = selectedAudioId || audioRepresentations[0]?.id
    if (!selectedVideoId && !selectedAudioId) throw new Error('当前 DASH MPD 没有可录制的音视频轨道')
    if (selectedVideoId && !videoRepresentations.some(item => item.id === selectedVideoId)) {
      throw new Error(`请求的 DASH video Representation 不存在：${selectedVideoId}`)
    }
    if (selectedAudioId && !audioRepresentations.some(item => item.id === selectedAudioId)) {
      throw new Error(`请求的 DASH audio Representation 不存在：${selectedAudioId}`)
    }
    const selected = delta.representations.filter(item => item.id === selectedVideoId || item.id === selectedAudioId)
    trackPromise = trackPromise.then(async () => {
      for (const representation of selected) {
        const trackPath = path.join(workDirectoryPath, `${representation.contentType}-track.bin`)
        const result = await appendDashRepresentationSegments(representation, trackPath, {
          appendInitialization: !initializedRepresentations.has(representation.id),
          fetch: capturedFetch(),
          headers: manifestHeaders,
          signal,
        })
        initializedRepresentations.add(representation.id)
        trackBytes += result.bytesReceived
      }
    })
    await trackPromise
  }

  return {
    append,
    get selectedVideoId() { return selectedVideoId },
    get selectedAudioId() { return selectedAudioId },
    get bytes() { return trackBytes },
  }
}

export function createDashRecording(host: ManifestHost, owner: DashSessions, emit: Emit) {
  async function startEmbeddedBrowserDashRecordingResource(
    tabId: string,
    payload: EmbeddedBrowserDashRecordingStartPayload,
  ): Promise<EmbeddedBrowserDashRecordingStartResponse> {
    const normalizedTabId = String(tabId || '').trim()
    const requestedManifestUrl = String(payload.manifestUrl || '').trim()
    const requestedResourceId = String(payload.resourceId || '').trim()
    const requestId = String(payload.requestId || '').trim()
    if (!normalizedTabId || !requestId || !requestedResourceId || !/^https?:\/\//i.test(requestedManifestUrl)) {
      return { error: '缺少可录制的 DASH 直播 manifest', ok: false }
    }

    const exactResourceId = host.capture()?.resolveResourceIdByUrl(normalizedTabId, requestedManifestUrl)
    const authorityResourceId = exactResourceId || requestedResourceId
    const manifestAuthority = resolveDashManifestAuthority(host.capture()?.access || null, {
      manifestUrl: requestedManifestUrl,
      resourceId: authorityResourceId,
      tabId: normalizedTabId,
    })
    if (!manifestAuthority) {
      return { error: 'DASH 直播捕捉资源已过期或不属于当前页面', ok: false }
    }
    const manifestUrl = manifestAuthority.manifestUrl
    const manifestHeaders = manifestAuthority.headers
    if (owner.findLiveByTab(normalizedTabId)) {
      return { error: '当前 tab 仍有未完成的 DASH 直播录制，请先停止或清理', ok: false }
    }

    let workDirectoryPath = ''
    try {
      const suggestedFileName = String(payload.suggestedFileName || '').trim()
        || deriveEmbeddedBrowserManifestOutputFileName(manifestUrl, 'mpd')
      const outputPath = await resolveManifestPath(host, tabId, payload, suggestedFileName, {
        extensions: ['mp4', 'm4a', 'webm'], name: '媒体文件',
      })
      if (!outputPath) return { cancelled: true, ok: false }

      workDirectoryPath = await mkdtemp(path.join(os.tmpdir(), 'omniflow-dash-live-'))
      const capturedFetch = () => host.capturedFetch(normalizedTabId, authorityResourceId)
      const tracks = createLiveTracks(payload, workDirectoryPath, capturedFetch, manifestHeaders)
      const task = new DashLiveTask({
        loadSnapshot: createDashLiveSnapshotLoader({
          fetch: capturedFetch(),
          headers: manifestHeaders,
          manifestUrl,
        }),
        onTerminalError: () => {
          void owner.clearLive({ requestId, tabId: normalizedTabId })
        },
        onEvent: (event) => emit({
          bytesReceived: tracks.bytes,
          completedSegments: event.completedSegments,
          durationSeconds: event.durationSeconds,
          error: event.error,
          manifestUrl,
          message: event.message,
          requestId,
          stage: event.stage,
          status: event.status,
          tabId: normalizedTabId,
          totalSegments: event.totalSegments,
        }),
        onNewSegments: tracks.append,
      })
      const recorder = {
        discard: () => task.discard(),
        getCurrentWorkDirectoryPath: () => workDirectoryPath,
      }
      owner.upsertLive({
        audioRepresentationId: tracks.selectedAudioId,
        ffmpegPath: payload.ffmpegPath,
        manifestUrl,
        outputPath,
        recorder,
        requestId,
        task,
        tabId: normalizedTabId,
        videoRepresentationId: tracks.selectedVideoId,
        workDirectoryPath,
      })
      emit({
        manifestUrl,
        message: '开始准备 DASH 直播录制任务',
        requestId,
        stage: 'preparing',
        status: 'running',
        tabId: normalizedTabId,
      })
      await task.start()
      const currentPlan = task.getCurrentPlan()
      const { selectedVideoId, selectedAudioId } = tracks
      if (!currentPlan || (!selectedVideoId && !selectedAudioId)) {
        throw new Error('当前 DASH MPD 没有可录制的音视频轨道')
      }
      if (selectedVideoId && !currentPlan.representations.some(item => item.id === selectedVideoId && item.contentType === 'video' && item.segments.length > 0)) {
        throw new Error(`请求的 DASH video Representation 不存在：${selectedVideoId}`)
      }
      if (selectedAudioId && !currentPlan.representations.some(item => item.id === selectedAudioId && item.contentType === 'audio' && item.segments.length > 0)) {
        throw new Error(`请求的 DASH audio Representation 不存在：${selectedAudioId}`)
      }
      const session = owner.getLive(requestId, normalizedTabId)
      if (session) {
        session.audioRepresentationId = selectedAudioId
        session.videoRepresentationId = selectedVideoId
      }
      emit({
        bytesReceived: tracks.bytes,
        manifestUrl,
        message: 'DASH 直播录制已开始，继续等待你手动停止',
        requestId,
        stage: 'downloading',
        status: 'running',
        tabId: normalizedTabId,
      })
      return { ok: true, requestId }
    } catch (error) {
      await owner.clear({ requestId, tabId: normalizedTabId })
      if (workDirectoryPath) await rm(workDirectoryPath, { force: true, recursive: true }).catch(() => undefined)
      const message = error instanceof Error ? error.message : String(error)
      emit({
        error: message,
        manifestUrl: requestedManifestUrl,
        message,
        requestId,
        stage: 'error',
        status: 'error',
        tabId: normalizedTabId,
      })
      return { error: message, ok: false }
    }
  }

  async function stopEmbeddedBrowserDashRecordingResource(
    tabId: string,
    payload: EmbeddedBrowserDashRecordingStopPayload,
  ): Promise<EmbeddedBrowserDashRecordingStopResponse> {
    const normalizedTabId = String(tabId || '').trim()
    const requestId = String(payload.requestId || '').trim()
    const session = requestId ? owner.getLive(requestId, normalizedTabId) : undefined
    if (!normalizedTabId || !requestId || !session) return { error: 'DASH 直播录制任务不存在或已结束', ok: false }

    let activeTask: { complete: () => void; signal: AbortSignal } | undefined
    let stopped: Awaited<ReturnType<DashLiveTask['stop']>> | undefined
    try {
      activeTask = owner.beginActiveTask({ requestId, tabId: normalizedTabId })
      emit({
        manifestUrl: session.manifestUrl,
        message: '正在停止 DASH 直播录制并整理轨道',
        requestId,
        stage: 'stopped',
        status: 'running',
        tabId: normalizedTabId,
      })
      stopped = await session.task.stop()
      const plan = stopped.plan
      const videoRepresentation = session.videoRepresentationId
        ? plan.representations.find(item => item.id === session.videoRepresentationId)
        : undefined
      const audioRepresentation = session.audioRepresentationId
        ? plan.representations.find(item => item.id === session.audioRepresentationId)
        : undefined
      if (!videoRepresentation && !audioRepresentation) throw new Error('DASH 录制没有生成可合并的轨道')
      emit({
        completedSegments: stopped.totalSegments,
        durationSeconds: plan.durationSeconds,
        manifestUrl: session.manifestUrl,
        message: 'DASH 轨道已完成，开始交给 ffmpeg',
        requestId,
        stage: 'merging',
        status: 'running',
        tabId: normalizedTabId,
        totalSegments: stopped.totalSegments,
      })
      const activeSignal = activeTask.signal
      let ffmpegPath: string | undefined
      const published = await publishManifestOutput(
        host, 'dash-live', session.outputPath, undefined,
        async stagedPath => {
          const result = await mergeDashTaskTracksToOutput({
            audio: audioRepresentation ? { path: path.join(session.workDirectoryPath || '', 'audio-track.bin'), representation: audioRepresentation } : undefined,
            durationSeconds: plan.durationSeconds,
            ffmpegPath: session.ffmpegPath,
            outputPath: stagedPath,
            signal: activeSignal,
            video: videoRepresentation ? { path: path.join(session.workDirectoryPath || '', 'video-track.bin'), representation: videoRepresentation } : undefined,
          })
          ffmpegPath = result.ffmpegPath
        },
      )
      emit({
        completedSegments: stopped.totalSegments,
        durationSeconds: plan.durationSeconds,
        manifestUrl: session.manifestUrl,
        message: 'DASH 直播录制文件已完成',
        outputPath: published.outputPath,
        requestId,
        stage: 'completed',
        status: 'success',
        tabId: normalizedTabId,
        totalSegments: stopped.totalSegments,
      })
      owner.takeLive(requestId, normalizedTabId)
      await rm(session.workDirectoryPath || '', { force: true, recursive: true }).catch(() => undefined)
      return { ffmpegPath, ok: true, outputPath: published.outputPath }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      emit({
        error: message,
        manifestUrl: session.manifestUrl,
        message,
        requestId,
        stage: 'error',
        status: 'error',
        tabId: normalizedTabId,
      })
      if (!stopped) await owner.clear({ requestId, tabId: normalizedTabId })
      if (activeTask?.signal.aborted || isEmbeddedBrowserAbortError(error)) return { cancelled: true, ok: false }
      return { error: message, ok: false }
    } finally {
      activeTask?.complete()
    }
  }

  async function discardEmbeddedBrowserDashRecordingResource(
    tabId: string,
    payload: EmbeddedBrowserDashRecordingDiscardPayload,
  ): Promise<EmbeddedBrowserDashRecordingDiscardResponse> {
    const normalizedTabId = String(tabId || '').trim()
    const requestId = String(payload.requestId || '').trim()
    if (!normalizedTabId || !requestId) return { error: '缺少可清理的 DASH 直播录制任务', ok: false }
    await owner.clear({ requestId, tabId: normalizedTabId })
    return { ok: true }
  }

  return {
    startEmbeddedBrowserDashRecordingResource,
    stopEmbeddedBrowserDashRecordingResource,
    discardEmbeddedBrowserDashRecordingResource,
  }
}

import { mkdtemp, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import type {
  EmbeddedBrowserHlsDownloadPayload,
  EmbeddedBrowserHlsRecordingDiscardPayload,
  EmbeddedBrowserHlsRecordingDiscardResponse,
  EmbeddedBrowserHlsRecordingStartPayload,
  EmbeddedBrowserHlsRecordingStartResponse,
  EmbeddedBrowserHlsRecordingStopPayload,
  EmbeddedBrowserHlsRecordingStopResponse,
} from '../../embeddedBrowserMainTypes'
import {
  deriveEmbeddedBrowserManifestOutputFileName,
  downloadEmbeddedBrowserManifestResource,
  downloadEmbeddedBrowserManifestTracks,
} from '../../embeddedBrowserResourceManifestDownloadService'
import { resolveEmbeddedBrowserFfmpegPath } from '../../embeddedBrowserResourceMergeService'
import { discoverFfprobe } from '../../ffmpegRuntime'
import { resolveHlsLiveParentVariableList } from '../integrations/hls-manifest-authority'
import { probeHlsLiveTrack, alignHlsLiveTracks } from '../processing/hls-live-alignment'
import { type FrozenHlsCapture, HlsLiveCapture } from '../processing/hls-live-capture'
import type { HlsLiveTaskOptions } from '../processing/hls-live-task'
import type { resolveHlsMediaSelection } from '../processing/hls-media-selection'
import { savingToDirectory } from './capture-output'
import { isEmbeddedBrowserAbortError } from './embedded-browser-transfer'
import type { HlsRecording, HlsSessions, HlsDelivery } from './hls-sessions'
import { type ManifestHost, resolveManifestPath, publishManifestOutput } from './manifest-output'

function createTrackTotals() {
  const totals = {
    video: { bytesReceived: 0, completedFragments: 0, totalFragments: 0 },
    audio: { bytesReceived: 0, completedFragments: 0, totalFragments: 0 },
  }
  return (track: 'video' | 'audio', event: {
    bytesReceived?: number; completedFragments?: number; totalFragments?: number
  }) => {
    const stats = totals[track]
    stats.bytesReceived = event.bytesReceived ?? stats.bytesReceived
    stats.completedFragments = event.completedFragments ?? stats.completedFragments
    stats.totalFragments = event.totalFragments ?? stats.totalFragments
    return {
      bytesReceived: totals.video.bytesReceived + totals.audio.bytesReceived,
      completedFragments: totals.video.completedFragments + totals.audio.completedFragments,
      totalFragments: totals.video.totalFragments + totals.audio.totalFragments,
    }
  }
}

function recordingOutput(
  session: HlsRecording,
  completedRecording: FrozenHlsCapture,
  activeSignal: AbortSignal,
  emit: HlsSessions['emit'],
) {
  const { requestId, tabId } = session
  let ffmpegPath = ''
  async function write(stagedPath: string) {
    const options = {
      durationSeconds: completedRecording.durationSeconds,
      ffmpegPath: session.ffmpegPath,
      onProgress: (progress: { processedSeconds?: number; speedText?: string }) => {
        emit({
          completedFragments: completedRecording.totalFragments,
          durationSeconds: completedRecording.durationSeconds,
          ffmpegSpeedText: progress.speedText,
          manifestUrl: session.manifestUrl,
          mode: 'local-plan',
          processedSeconds: progress.processedSeconds,
          requestId,
          stage: 'ffmpeg',
          status: 'running',
          tabId,
          totalFragments: completedRecording.totalFragments,
        })
      },
      outputPath: stagedPath,
      signal: activeSignal,
    }
    let result
    if (completedRecording.audio) {
      const audio = completedRecording.audio
      if (!session.ffprobePath) throw new Error('HLS_FFPROBE_UNAVAILABLE')
      const [videoWindow, audioWindow] = await Promise.allSettled([
        probeHlsLiveTrack(session.ffprobePath, completedRecording.playlistPath, 'v', activeSignal),
        probeHlsLiveTrack(session.ffprobePath, audio.playlistPath, 'a', activeSignal),
      ])
      if (videoWindow.status === 'rejected') throw videoWindow.reason
      if (audioWindow.status === 'rejected') throw audioWindow.reason
      const offsets = alignHlsLiveTracks(completedRecording, audio, videoWindow.value, audioWindow.value)
      result = await downloadEmbeddedBrowserManifestTracks({
        ...options, ...offsets,
        videoManifestUrl: completedRecording.playlistPath, audioManifestUrl: audio.playlistPath,
      })
    } else {
      result = await downloadEmbeddedBrowserManifestResource({ ...options, kind: 'hls', manifestUrl: completedRecording.playlistPath })
    }
    ffmpegPath = result.ffmpegPath
  }
  return { write, get ffmpegPath() { return ffmpegPath } }
}

type ReadSelection = (
  tabId: string,
  payload: EmbeddedBrowserHlsDownloadPayload,
  signal?: AbortSignal,
) => ReturnType<typeof resolveHlsMediaSelection>

export function createHlsRecording(
  host: ManifestHost,
  delivery: Pick<HlsDelivery, 'tabOwners'>,
  sessions: HlsSessions,
  readCapturedHlsSelection: ReadSelection,
) {
  const { owner, emit, releaseDestination } = sessions

  async function clearLive(filter: Parameters<typeof owner.clearLive>[0]) {
    await owner.clearLive(filter)
  }

  async function clearAll(filter: Parameters<typeof owner.clear>[0]) {
    await owner.clear(filter)
  }

  async function startEmbeddedBrowserHlsRecordingResource(
    tabId: string,
    payload: EmbeddedBrowserHlsRecordingStartPayload,
  ): Promise<EmbeddedBrowserHlsRecordingStartResponse> {
    const normalizedTabId = String(tabId || '').trim()
    const requestedManifestUrl = String(payload.manifestUrl || '').trim()
    const audioUrl = payload.audioRenditionUrl?.trim()
    const requestedResourceId = String(payload.resourceId || '').trim() || undefined
    const requestId = String(payload.requestId || '').trim() || undefined
    if (!normalizedTabId || !requestId || !/^https?:\/\//i.test(requestedManifestUrl)) {
      return { error: '缺少可录制的直播 manifest', ok: false }
    }

    const exactResourceId = host.capture()?.resolveResourceIdByUrl(normalizedTabId, requestedManifestUrl)
    const authorityResourceId = exactResourceId || requestedResourceId
    const authorityGrant = authorityResourceId
      ? host.capture()?.access.redeem({
          purpose: 'resource-download',
          resourceId: authorityResourceId,
          tabId: normalizedTabId,
        })
      : null
    if (!authorityGrant) {
      return { error: 'HLS 直播捕捉资源已过期或不属于当前页面', ok: false }
    }
    const manifestUrl = authorityGrant?.resource.url === requestedManifestUrl
      ? authorityGrant.resource.url
      : requestedManifestUrl
    const existingSession = owner.findLiveByTab(normalizedTabId)
    if (existingSession) {
      return { error: 'HLS_LIVE_BUSY', ok: false }
    }

    const executablePath = await resolveEmbeddedBrowserFfmpegPath(payload.ffmpegPath)
    if (!executablePath) return { ok: false, error: 'HLS_FFMPEG_UNAVAILABLE' }

    const ffprobePath = audioUrl ? (await discoverFfprobe({
      environment: { ...process.env, OMNIFLOW_FFMPEG_PATH: executablePath },
    }))?.path : undefined
    if (audioUrl && !ffprobePath) return { ok: false, error: 'HLS_FFPROBE_UNAVAILABLE' }
    if (audioUrl && !requestedResourceId) return { ok: false, error: 'HLS_INVALID_SELECTION' }

    let ownedSession: HlsRecording | undefined
    let rootDirectory: string | undefined
    const task = owner.beginActiveTask({ requestId, tabId: normalizedTabId })
    try {
      if (audioUrl && requestedResourceId) {
        const selected = await readCapturedHlsSelection(normalizedTabId, {
          resourceId: requestedResourceId, variantUrl: requestedManifestUrl, audioRenditionUrl: audioUrl,
        }, task.signal)
        if (!selected.video.isLive || !selected.audio?.isLive) throw new Error('HLS_INVALID_SELECTION')
      }
      task.signal.throwIfAborted()
      const suggestedFileName = String(payload.suggestedFileName || '').trim()
        || deriveEmbeddedBrowserManifestOutputFileName(manifestUrl, 'hls')
      const outputPath = await resolveManifestPath(host, tabId, payload, suggestedFileName, {
        extensions: ['mp4'], name: 'MP4 Video',
      })
      if (!outputPath) {
        return { cancelled: true, ok: false }
      }

      emit({
        manifestUrl,
        message: '开始准备直播录制任务',
        mode: 'local-plan',
        requestId,
        stage: 'preparing',
        status: 'running',
        tabId: normalizedTabId,
        usingManualKey: Boolean(payload.manualKeyBase64),
      })

      const parentVariableAccess = host.capture()?.access || null
      const updateTotals = createTrackTotals()
      const trackOptions = (url: string, track: 'video' | 'audio'): HlsLiveTaskOptions => ({
        fetch: host.capturedFetch(normalizedTabId, authorityResourceId),
        manifestUrl: url,
        manualKeyBase64: payload.manualKeyBase64,
        resolveParentVariableList: requestedResourceId && parentVariableAccess
          ? signal => resolveHlsLiveParentVariableList(parentVariableAccess, {
              selectedManifestUrl: url, signal, sourceResourceId: requestedResourceId, tabId: normalizedTabId,
            })
          : undefined,
        onEvent: event => {
          if (ownedSession?.stopping) return
          emit({
            ...event, manifestUrl, requestId, mode: 'local-plan', tabId: normalizedTabId,
            ...updateTotals(track, event),
            usingManualKey: Boolean(payload.manualKeyBase64),
          })
        },
        segmentQuery: typeof payload.segmentQuery === 'string' ? payload.segmentQuery : undefined,
        suggestedThreadCount: payload.suggestedThreadCount,
      })
      rootDirectory = await mkdtemp(path.join(os.tmpdir(), 'omniflow-hls-live-'))
      task.signal.throwIfAborted()
      if (owner.findLiveByTab(normalizedTabId)) throw new Error('HLS_LIVE_BUSY')
      const recorder = new HlsLiveCapture(rootDirectory, trackOptions(manifestUrl, 'video'), audioUrl ? trackOptions(audioUrl, 'audio') : undefined)
      const renderer = delivery.tabOwners.origin(normalizedTabId)?.sender
      ownedSession = {
        uniqueName: savingToDirectory(payload),
        ffmpegPath: executablePath, ffprobePath: ffprobePath || undefined,
        manifestUrl, outputPath, recorder, requestId, tabId: normalizedTabId, workDirectoryPath: rootDirectory,
        onDiscard: () => releaseDestination(renderer, normalizedTabId, requestId, path.dirname(outputPath)),
      }
      owner.upsertLive(ownedSession)
      const abort = () => { void recorder.discard() }
      task.signal.addEventListener('abort', abort, { once: true })
      try {
        await recorder.start()
        task.signal.throwIfAborted()
      } finally {
        task.signal.removeEventListener('abort', abort)
      }
      emit({
        manifestUrl,
        message: '直播录制已开始，继续等待你手动停止',
        mode: 'local-plan',
        requestId,
        stage: 'downloading-fragments',
        status: 'running',
        tabId: normalizedTabId,
        usingManualKey: Boolean(payload.manualKeyBase64),
      })
      return { ok: true, requestId }
    } catch (error) {
      if (ownedSession && owner.getLive(requestId, normalizedTabId) === ownedSession) {
        if (!task.signal.aborted) ownedSession.onDiscard = undefined
        await clearLive({ requestId, tabId: normalizedTabId })
      } else if (rootDirectory) {
        await rm(rootDirectory, { recursive: true, force: true }).catch(() => undefined)
      }
      if (task.signal.aborted) return { ok: false, cancelled: true }
      const message = error instanceof Error ? error.message : String(error)
      emit({
        error: message,
        manifestUrl,
        message,
        mode: 'local-plan',
        requestId,
        stage: 'error',
        status: 'error',
        tabId: normalizedTabId,
        usingManualKey: Boolean(payload.manualKeyBase64),
      })
      return { error: message, ok: false }
    } finally {
      task.complete()
    }
  }

  async function stopEmbeddedBrowserHlsRecordingResource(
    tabId: string,
    payload: EmbeddedBrowserHlsRecordingStopPayload,
  ): Promise<EmbeddedBrowserHlsRecordingStopResponse> {
    const normalizedTabId = String(tabId || '').trim()
    const requestId = String(payload.requestId || '').trim()
    if (!normalizedTabId || !requestId) {
      return { error: '缺少可停止的直播录制任务', ok: false }
    }
    const session = owner.getLive(requestId, normalizedTabId)
    if (!session) {
      return { error: '直播录制任务不存在或已结束', ok: false }
    }

    if (session.stopping) return { ok: false, error: 'HLS_LIVE_BUSY' }
    session.stopping = true
    let activeTask: ReturnType<typeof owner.beginActiveTask> | undefined
    try {
      activeTask = owner.beginActiveTask({
        requestId,
        tabId: normalizedTabId,
      })
      const activeSignal = activeTask.signal
      emit({
        manifestUrl: session.manifestUrl,
        message: '正在停止直播录制并整理本地 playlist',
        mode: 'local-plan',
        requestId,
        stage: 'rewriting-playlist',
        status: 'running',
        tabId: normalizedTabId,
      })
      const completedRecording = await session.recorder.stop(activeSignal)
      session.workDirectoryPath = completedRecording.workDirectoryPath
      emit({
        completedFragments: completedRecording.totalFragments,
        durationSeconds: completedRecording.durationSeconds,
        manifestUrl: session.manifestUrl,
        message: '直播录制已停止，开始交给 ffmpeg',
        mode: 'local-plan',
        requestId,
        stage: 'ffmpeg',
        status: 'running',
        tabId: normalizedTabId,
        totalFragments: completedRecording.totalFragments,
      })

      const output = recordingOutput(session, completedRecording, activeSignal, emit)
      const published = await publishManifestOutput(host, 'hls-live', session.outputPath, session.uniqueName, output.write)
      emit({
        completedFragments: completedRecording.totalFragments,
        durationSeconds: completedRecording.durationSeconds,
        manifestUrl: session.manifestUrl,
        message: '直播录制文件已完成',
        mode: 'local-plan',
        outputPath: published.outputPath,
        requestId,
        stage: 'completed',
        status: 'success',
        tabId: normalizedTabId,
        totalFragments: completedRecording.totalFragments,
      })
      owner.takeLive(requestId, normalizedTabId)
      await rm(completedRecording.workDirectoryPath, { force: true, recursive: true }).catch(() => undefined)
      return {
        ffmpegPath: output.ffmpegPath,
        ok: true,
        outputPath: published.outputPath,
      }
    } catch (error) {
      const wasAborted = activeTask?.signal.aborted
        || isEmbeddedBrowserAbortError(error)
      const message = error instanceof Error ? error.message : String(error)
      emit({
        error: message,
        manifestUrl: session.manifestUrl,
        message,
        mode: 'local-plan',
        requestId,
        stage: 'error',
        status: 'error',
        tabId: normalizedTabId,
      })
      if (wasAborted) {
        return { cancelled: true, ok: false }
      }
      return { error: message, ok: false }
    } finally {
      session.stopping = false
      activeTask?.complete()
    }
  }

  async function discardEmbeddedBrowserHlsRecordingResource(
    tabId: string,
    payload: EmbeddedBrowserHlsRecordingDiscardPayload,
  ): Promise<EmbeddedBrowserHlsRecordingDiscardResponse> {
    const normalizedTabId = String(tabId || '').trim()
    const requestId = String(payload.requestId || '').trim()
    if (!normalizedTabId || !requestId) {
      return { error: '缺少可清理的直播录制任务', ok: false }
    }

    const session = owner.getLive(requestId, normalizedTabId)
    if (!session) {
      return { ok: true }
    }

    await clearAll({ requestId, tabId: normalizedTabId })
    return { ok: true }
  }

  return {
    startEmbeddedBrowserHlsRecordingResource,
    stopEmbeddedBrowserHlsRecordingResource,
    discardEmbeddedBrowserHlsRecordingResource,
  }
}

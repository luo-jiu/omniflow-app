import path from 'node:path'
import { runtimeLogger } from '../../../runtimeLogger'
import type {
  EmbeddedBrowserDashTaskEventInput,
  EmbeddedBrowserMpdDownloadPayload,
  EmbeddedBrowserMpdDownloadResponse,
  EmbeddedBrowserMpdPlanDownloadPayload,
  EmbeddedBrowserMpdPlanDownloadResponse,
} from '../../embeddedBrowserMainTypes'
import {
  deriveEmbeddedBrowserManifestOutputFileName,
  downloadEmbeddedBrowserManifestResource,
} from '../../embeddedBrowserResourceManifestDownloadService'
import type { DashRepresentation } from '../cat-catch-port/dash/parser'
import {
  createEmbeddedBrowserDashHostLifecycle,
  EmbeddedBrowserDashLiveSessionOwner,
} from '../processing/dash-live-session-owner'
import { mergeDashTaskTracksToOutput } from '../processing/dash-output'
import { DashTaskExecutor, type DashTaskPlan } from '../processing/dash-task'
import { publishStagedOutput } from '../processing/staged-output-publisher'
import { savingToDirectory } from './capture-output'
import { createDashRecording, type DashSessions } from './dash-recording'
import { isEmbeddedBrowserAbortError, runRegisteredEmbeddedBrowserTransfer } from './embedded-browser-transfer'
import { type ManifestHost, resolveManifestPath, publishManifestOutput } from './manifest-output'

function toDashTaskPlan(
  plan: EmbeddedBrowserMpdPlanDownloadPayload['plan'],
): DashTaskPlan {
  return {
    durationSeconds: plan.durationSeconds,
    hasDrm: Boolean(plan.hasDrm),
    headers: plan.headers,
    isDynamic: Boolean(plan.isDynamic),
    manifestUrl: plan.manifestUrl,
    minimumUpdatePeriodSeconds: plan.minimumUpdatePeriodSeconds,
    representations: plan.representations.map((representation): DashRepresentation => ({
      bandwidth: representation.bandwidth,
      baseUrls: representation.baseUrls?.length
        ? representation.baseUrls
        : [plan.manifestUrl],
      codecs: representation.codecs,
      contentType: representation.contentType,
      frameRate: representation.frameRate,
      height: representation.height,
      id: representation.id,
      initializationRange: representation.initializationRange,
      initializationUrl: representation.initializationUrl,
      language: representation.language,
      mimeType: representation.mimeType,
      segmentBase: representation.segmentBase,
      segmentCount: representation.segmentCount,
      segments: representation.segments,
      unsupportedReasons: representation.unsupportedReasons || [],
      width: representation.width,
    })),
    unsupportedReasons: plan.unsupportedReasons || [],
  }
}

export function createDashOperations(host: ManifestHost) {
  const owner: DashSessions = new EmbeddedBrowserDashLiveSessionOwner()
  const embeddedBrowserDashHostLifecycle = createEmbeddedBrowserDashHostLifecycle(owner)

  function emit(payload: EmbeddedBrowserDashTaskEventInput) {
    const snapshot = owner.recordTaskEvent(payload)
    if (snapshot) host.sendTaskEvent(snapshot.tabId, 'embedded-browser:dash-task', snapshot)
  }

  async function downloadEmbeddedBrowserMpdResource(
    tabId: string,
    payload: EmbeddedBrowserMpdDownloadPayload,
  ): Promise<EmbeddedBrowserMpdDownloadResponse> {
    const resourceId = String(payload.resourceId || '').trim()
    const grant = resourceId && host.capture()?.access.redeem({ purpose: 'resource-download', resourceId, tabId })
    if (resourceId && !grant) return { ok: false, error: '捕捉资源已过期或不属于当前页面' }
    const manifestUrl = (grant && grant.resource.url) || payload.manifestUrl
    if (!tabId || !manifestUrl) return { ok: false, error: '缺少要下载的 mpd 地址' }
    try {
      const defaultFileName = payload.suggestedFileName || deriveEmbeddedBrowserManifestOutputFileName(manifestUrl, 'mpd')
      const outputPath = await resolveManifestPath(host, tabId, payload, defaultFileName, {
        extensions: ['mp4'], name: 'MP4 Video',
      })
      if (!outputPath) return { cancelled: true, ok: false }
      return await runRegisteredEmbeddedBrowserTransfer(tabId, async (signal, ownerTaskId) => {
        let ffmpegPath = ''
        const result = await publishStagedOutput({
          fileName: path.basename(outputPath), ownerTaskId, purpose: 'mpd-manifest-download',
          store: host.getStore(), targetPath: outputPath,
          write: async stagedPath => {
            const output = await downloadEmbeddedBrowserManifestResource({
              durationSeconds: payload.durationSeconds,
              ffmpegPath: payload.ffmpegPath,
              headers: grant ? Object.fromEntries(grant.headers) : payload.headers,
              kind: 'mpd', manifestUrl, outputPath: stagedPath, signal,
            })
            ffmpegPath = output.ffmpegPath
          },
        })
        return { ffmpegPath, ok: true, outputPath: result.outputPath }
      })
    } catch (error) {
      if (isEmbeddedBrowserAbortError(error)) return { cancelled: true, ok: false }
      runtimeLogger.warn('embedded browser manifest download failed', { kind: 'mpd', tabId, error: String(error) })
      return { ok: false, error: error instanceof Error ? error.message : String(error) }
    }
  }

  async function downloadEmbeddedBrowserMpdPlanResource(
    tabId: string,
    payload: EmbeddedBrowserMpdPlanDownloadPayload,
  ): Promise<EmbeddedBrowserMpdPlanDownloadResponse> {
    const normalizedTabId = String(tabId || '').trim()
    const resourceId = String(payload.resourceId || '').trim() || undefined
    const requestId = String(payload.requestId || '').trim() || undefined
    const plan = payload.plan
    if (!normalizedTabId || !plan || !Array.isArray(plan.representations) || plan.representations.length === 0) {
      return { error: '缺少可下载的 MPD 计划', ok: false }
    }
    if (
      resourceId
      && /^https?:\/\//i.test(String(plan.manifestUrl || ''))
      && (!host.capture()?.access.redeem({
        purpose: 'resource-download',
        resourceId,
        tabId: normalizedTabId,
      }))
    ) {
      return { error: 'MPD 捕捉资源已过期或不属于当前页面', ok: false }
    }
    const taskPlan = toDashTaskPlan(plan)
    if (taskPlan.hasDrm) {
      return { error: '当前 DASH 检测到 DRM，暂不支持下载', ok: false }
    }
    if (taskPlan.unsupportedReasons?.length) {
      return { error: `当前 DASH 计划暂不可下载：${taskPlan.unsupportedReasons[0]}`, ok: false }
    }
    const selectedVideoRepresentation = String(payload.selectedVideoRepresentationId || '').trim()
      ? taskPlan.representations.find((item) => item.contentType === 'video' && item.id === String(payload.selectedVideoRepresentationId || '').trim())
      : undefined
    const selectedAudioRepresentation = String(payload.selectedAudioRepresentationId || '').trim()
      ? taskPlan.representations.find((item) => item.contentType === 'audio' && item.id === String(payload.selectedAudioRepresentationId || '').trim())
      : undefined

    if (!selectedVideoRepresentation && !selectedAudioRepresentation) {
      return { error: '至少需要选择一条 MPD 轨道', ok: false }
    }

    let completedSegments: number | undefined
    let totalSegments: number | undefined
    let activeTask: ReturnType<typeof owner.beginActiveTask> | undefined
    try {
      const defaultFileName = String(payload.suggestedFileName || '').trim()
        || deriveEmbeddedBrowserManifestOutputFileName(plan.manifestUrl, 'mpd')
      const outputPath = await resolveManifestPath(host, tabId, payload, defaultFileName, {
        extensions: ['mp4', 'm4a', 'webm'], name: '媒体文件',
      })
      if (!outputPath) {
        return { cancelled: true, ok: false }
      }

      activeTask = owner.beginActiveTask({
        requestId,
        tabId: normalizedTabId,
      })
      const activeSignal = activeTask.signal
      let ffmpegPath: string | undefined
      const published = await publishManifestOutput(
        host, 'dash-plan', outputPath, savingToDirectory(payload),
        async stagedPath => {
          const result = await new DashTaskExecutor({
            fetch: host.capturedFetch(normalizedTabId, resourceId),
            onEvent: event => {
              completedSegments = event.completedFragments ?? completedSegments
              totalSegments = event.totalFragments ?? totalSegments
              if (requestId && event.status === 'running') emit({
                completedSegments: event.completedFragments,
                totalSegments: event.totalFragments,
                manifestUrl: plan.manifestUrl,
                message: event.message,
                requestId,
                stage: event.stage,
                status: event.status,
                tabId: normalizedTabId,
              })
            },
            mergeTracks: input => mergeDashTaskTracksToOutput({
              ...input,
              durationSeconds: taskPlan.durationSeconds,
              ffmpegPath: payload.ffmpegPath,
            }),
            outputPath: stagedPath,
            plan: taskPlan,
            selectedAudioRepresentation,
            selectedVideoRepresentation,
            signal: activeSignal,
          }).run()
          ffmpegPath = result.ffmpegPath
        },
      )
      if (requestId) emit({
        completedSegments, totalSegments, manifestUrl: plan.manifestUrl, message: 'DASH 输出已完成', requestId,
        stage: 'completed', status: 'success', tabId: normalizedTabId,
      })
      return {
        ffmpegPath,
        ok: true,
        outputPath: published.outputPath,
      }
    } catch (error) {
      runtimeLogger.warn('embedded browser mpd plan download failed', {
        error: error instanceof Error ? error.message : String(error),
        manifestUrl: plan.manifestUrl,
        requestId,
        tabId: normalizedTabId,
      })
      const message = error instanceof Error ? error.message : String(error)
      if (activeTask?.signal.aborted || isEmbeddedBrowserAbortError(error)) {
        if (requestId) emit({
          completedSegments, totalSegments, manifestUrl: plan.manifestUrl, message: 'DASH 下载已取消', requestId,
          stage: 'stopped', status: 'success', tabId: normalizedTabId,
        })
        return { cancelled: true, ok: false }
      }
      if (requestId) emit({
        completedSegments, totalSegments, error: message, manifestUrl: plan.manifestUrl, message, requestId,
        stage: 'error', status: 'error', tabId: normalizedTabId,
      })
      return { error: message, ok: false }
    } finally {
      activeTask?.complete()
    }
  }

  const tasks: Pick<DashSessions, 'hasDocumentWork' | 'listTaskSnapshots'> = owner
  return {
    embeddedBrowserDashSessionOwner: tasks,
    embeddedBrowserDashHostLifecycle,
    downloadEmbeddedBrowserMpdResource,
    downloadEmbeddedBrowserMpdPlanResource,
    ...createDashRecording(host, owner, emit),
  }
}

import { mkdtemp, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import type { HlsSaveMode } from '../../../../src/shared/browser-transfer-buffer'
import { runtimeLogger } from '../../../runtimeLogger'
import type {
  EmbeddedBrowserHlsPlanDownloadPayload,
  EmbeddedBrowserHlsPlanDownloadResponse,
} from '../../embeddedBrowserMainTypes'
import { deriveEmbeddedBrowserManifestOutputFileName } from '../../embeddedBrowserResourceManifestDownloadService'
import { resolveEmbeddedBrowserFfmpegPath } from '../../embeddedBrowserResourceMergeService'
import type { CaptureSaveOutput } from '../processing/capture-save-output'
import { tryStreamHlsToLibrary } from '../processing/hls-library-upload'
import { savingToDirectory } from './capture-output'
import { isEmbeddedBrowserAbortError } from './embedded-browser-transfer'
import { createPlanProgress, executeHlsOutput, emitPlanCompletion } from './hls-plan-output'
import type { HlsSessions, HlsDelivery } from './hls-sessions'
import { type ManifestHost, resolveManifestPath, publishManifestOutput } from './manifest-output'

export function createHlsPlanDownload(host: ManifestHost, delivery: HlsDelivery, sessions: HlsSessions) {
  const { owner, emit, clearRetry, releaseDestination } = sessions

  async function handleEmbeddedBrowserHlsPlanDownload(
    tabId: string,
    payload: EmbeddedBrowserHlsPlanDownloadPayload,
    audioPlan?: EmbeddedBrowserHlsPlanDownloadPayload['plan'],
    captureOutput?: CaptureSaveOutput,
    hlsMode?: HlsSaveMode,
  ): Promise<EmbeddedBrowserHlsPlanDownloadResponse> {
    const normalizedTabId = String(tabId || '').trim()
    const resourceId = String(payload.resourceId || '').trim() || undefined
    const renderer = delivery.tabOwners.origin(normalizedTabId)?.sender
    if (payload.requestId) await clearRetry({ tabId: normalizedTabId, requestId: payload.requestId })
    if (!normalizedTabId || !payload.plan || !Array.isArray(payload.plan.fragments) || payload.plan.fragments.length === 0) {
      return { error: '缺少可下载的 HLS 计划', ok: false }
    }
    if (
      resourceId
      && /^https?:\/\//i.test(String(payload.plan.manifestUrl || ''))
      && (!host.capture()?.access.redeem({
        purpose: 'resource-download',
        resourceId,
        tabId: normalizedTabId,
      }))
    ) {
      return { error: 'HLS 捕捉资源已过期或不属于当前页面', ok: false }
    }

    const executablePath = await resolveEmbeddedBrowserFfmpegPath(payload.ffmpegPath)
    if (!executablePath) return { ok: false, error: 'HLS_FFMPEG_UNAVAILABLE' }

    let latestFailedFragments: number[] | undefined
    let outputPath: string | null = null
    let retainRetrySession = false
    let workDirectoryPath = ''
    let activeTask: ReturnType<typeof owner.beginActiveTask> | undefined
    const requestId = String(payload.requestId || '').trim() || undefined
    try {
      const defaultFileName = String(payload.suggestedFileName || '').trim()
        || deriveEmbeddedBrowserManifestOutputFileName(payload.plan.manifestUrl, 'hls')
      outputPath = captureOutput?.path ?? await resolveManifestPath(host, tabId, payload, defaultFileName, {
        extensions: ['mp4'], name: 'MP4 Video',
      })
      if (!outputPath) {
        return { cancelled: true, ok: false }
      }
      captureOutput?.signal.throwIfAborted()
      activeTask = owner.beginActiveTask({
        requestId,
        tabId: normalizedTabId,
      })
      const activeSignal = captureOutput ? AbortSignal.any([activeTask.signal, captureOutput.signal]) : activeTask.signal
      if (captureOutput?.internal && requestId && hlsMode && hlsMode !== 'compatible') {
        const progress = createPlanProgress(emit, {
          audioPlan, plan: payload.plan, displayName: defaultFileName, requestId, tabId: normalizedTabId,
          usingManualKey: Boolean(payload.manualKeyBase64), onFailedFragments: () => undefined,
        })
        const streamed = await tryStreamHlsToLibrary({
          mode: hlsMode, output: captureOutput, uploads: delivery.uploads,
          audioPlan, plan: payload.plan, fetch: host.capturedFetch(normalizedTabId, resourceId),
          ffmpegPath: executablePath, manualKeyBase64: payload.manualKeyBase64, onEvent: progress.accept,
          signal: activeSignal,
        }).finally(progress.flush)
        if (streamed) {
          const count = payload.plan.fragmentCount + (audioPlan?.fragmentCount ?? 0)
          emit({
            completedFragments: count, totalFragments: count, durationSeconds: payload.plan.durationSeconds,
            manifestUrl: payload.plan.manifestUrl, mode: 'local-plan', requestId, stage: 'completed',
            status: 'success', tabId: normalizedTabId,
          })
          return { ok: true }
        }
      }
      activeSignal.throwIfAborted()
      workDirectoryPath = await mkdtemp(path.join(os.tmpdir(), 'omniflow-hls-download-'))
      let ffmpegPath = ''
      const published = await publishManifestOutput(
        host, 'hls-plan', outputPath, !captureOutput && savingToDirectory(payload),
        async stagedPath => {
          const result = await executeHlsOutput({
            audioPlan,
            fetch: host.capturedFetch(normalizedTabId, resourceId),
            ffmpegPath: executablePath,
            manualKeyBase64: payload.manualKeyBase64,
            progress: createPlanProgress(emit, {
              audioPlan,
              displayName: defaultFileName,
              onFailedFragments: failedFragments => {
                latestFailedFragments = failedFragments
              },
              plan: payload.plan,
              requestId,
              tabId: normalizedTabId,
              usingManualKey: Boolean(payload.manualKeyBase64),
            }),
            outputPath: stagedPath,
            plan: payload.plan,
            signal: activeSignal,
            workDirectoryPath,
          })
          activeSignal.throwIfAborted()
          ffmpegPath = result.ffmpegPath
        },
      )
      const destination = captureOutput ? await captureOutput.deliver() : published.outputPath
      emitPlanCompletion(emit, normalizedTabId, requestId, { plan: payload.plan, audioPlan }, destination, 'HLS 下载完成')
      latestFailedFragments = undefined
      return {
        ffmpegPath,
        ok: true,
        outputPath: destination,
      }
    } catch (error) {
      const wasAborted = captureOutput?.signal.aborted || activeTask?.signal.aborted
        || isEmbeddedBrowserAbortError(error)
      if (!wasAborted && requestId && workDirectoryPath && outputPath && latestFailedFragments?.length) {
        const directory = path.dirname(outputPath)
        owner.upsertRetry({
          captureOutput,
          uniqueName: !captureOutput && savingToDirectory(payload),
          onDiscard: async () => {
            if (captureOutput) {
              captureOutput.release()
              delivery.forgetDownload(requestId)
            }
            await releaseDestination(renderer, normalizedTabId, requestId, directory)
          },
          audioPlan,
          failedFragments: latestFailedFragments,
          ffmpegPath: executablePath,
          manualKeyBase64: payload.manualKeyBase64,
          outputPath,
          plan: payload.plan,
          resourceId,
          requestId,
          tabId: normalizedTabId,
          workDirectoryPath,
        })
        retainRetrySession = true
      } else if (requestId) {
        owner.takeRetry(requestId, normalizedTabId)
      }
      emit({
        durationSeconds: payload.plan.durationSeconds,
        canRetry: retainRetrySession,
        failedFragments: latestFailedFragments,
        error: error instanceof Error ? error.message : String(error),
        manifestUrl: payload.plan.manifestUrl,
        message: error instanceof Error ? error.message : String(error),
        mode: 'local-plan',
        requestId,
        stage: 'error',
        status: 'error',
        tabId: normalizedTabId,
        totalFragments: payload.plan.fragmentCount + (audioPlan?.fragmentCount || 0),
        usingManualKey: Boolean(payload.manualKeyBase64),
      })
      runtimeLogger.warn('embedded browser hls plan download failed', {
        error: error instanceof Error ? error.message : String(error),
        manifestUrl: payload.plan.manifestUrl,
        tabId: normalizedTabId,
      })
      if (wasAborted) {
        return { cancelled: true, ok: false }
      }
      return {
        failedFragments: retainRetrySession ? latestFailedFragments : undefined,
        error: error instanceof Error ? error.message : String(error),
        ok: false,
      }
    } finally {
      if (workDirectoryPath && !retainRetrySession) {
        await rm(workDirectoryPath, { force: true, recursive: true }).catch(() => undefined)
      }
      activeTask?.complete()
    }
  }

  return handleEmbeddedBrowserHlsPlanDownload
}

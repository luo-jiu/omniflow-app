import { rm } from 'node:fs/promises'
import path from 'node:path'
import type {
  EmbeddedBrowserHlsPlanRetryPayload,
  EmbeddedBrowserHlsPlanRetryResponse,
} from '../../embeddedBrowserMainTypes'
import { resolveEmbeddedBrowserFfmpegPath } from '../../embeddedBrowserResourceMergeService'
import { HlsPendingFragmentsError } from '../processing/hls-task'
import { isEmbeddedBrowserAbortError } from './embedded-browser-transfer'
import { createPlanProgress, executeHlsOutput, emitPlanCompletion } from './hls-plan-output'
import type { HlsRetry, HlsSessions, HlsDelivery } from './hls-sessions'
import { type ManifestHost, publishManifestOutput } from './manifest-output'

export function createHlsRetry(host: ManifestHost, delivery: Pick<HlsDelivery, 'forgetDownload'>, sessions: HlsSessions) {
  const { owner, emit } = sessions

  const activeHlsRetries = new Set<string>()
  async function retryEmbeddedBrowserHlsPlanFailedFragments(
    tabId: string,
    payload: EmbeddedBrowserHlsPlanRetryPayload,
  ): Promise<EmbeddedBrowserHlsPlanRetryResponse> {
    const normalizedTabId = String(tabId || '').trim()
    const requestId = String(payload.requestId || '').trim()
    if (!normalizedTabId || !requestId) {
      return { error: '缺少可重试的 HLS 任务', ok: false }
    }

    const session = owner.getRetry(requestId, normalizedTabId)
    if (!session) {
      return { error: '这条 HLS 失败任务已经过期，请重新执行一次完整下载', ok: false }
    }

    const number = payload.fragmentNumber
    const key = JSON.stringify([normalizedTabId, requestId])
    if (activeHlsRetries.has(key) || (number !== undefined && (!Number.isSafeInteger(number) || !session.failedFragments.includes(number)))) {
      return { ok: false, remainingOnly: true, failedFragments: session.failedFragments }
    }
    activeHlsRetries.add(key)
    try {
      return await runHlsFragmentRetry(session, number, number !== undefined || payload.onlyFailedFragments === true)
    } finally {
      activeHlsRetries.delete(key)
    }
  }

  async function runHlsFragmentRetry(
    session: HlsRetry,
    fragmentNumber: number | undefined,
    onlyRequestedFragments: boolean,
  ): Promise<EmbeddedBrowserHlsPlanRetryResponse> {
    const { tabId: normalizedTabId, requestId } = session
    const executablePath = await resolveEmbeddedBrowserFfmpegPath(session.ffmpegPath)
    if (owner.getRetry(requestId, normalizedTabId) !== session) return { ok: false, cancelled: true }
    if (session.captureOutput?.signal.aborted) {
      session.captureOutput.failed(undefined, true)
      return { ok: false, cancelled: true }
    }
    if (!executablePath) {
      const error = 'HLS_FFMPEG_UNAVAILABLE'
      emit({
        canRetry: true, error, failedFragments: session.failedFragments,
        manifestUrl: session.plan.manifestUrl, mode: 'local-plan', requestId, stage: 'error', status: 'error', tabId: normalizedTabId,
      })
      return { ok: false, error, failedFragments: session.failedFragments }
    }

    let latestFailedFragments: number[] | undefined = session.failedFragments
    let retainRetrySession = false
    let activeTask: ReturnType<typeof owner.beginActiveTask> | undefined
    try {
      session.captureOutput?.signal.throwIfAborted()
      session.captureOutput?.resume()
      activeTask = owner.beginActiveTask({
        requestId,
        tabId: normalizedTabId,
      })
      const activeSignal = activeTask.signal
      let ffmpegPath = ''
      const published = await publishManifestOutput(
        host, 'hls-plan-retry', session.outputPath, session.uniqueName,
        async stagedPath => {
          const result = await executeHlsOutput({
            audioPlan: session.audioPlan,
            fetch: host.capturedFetch(normalizedTabId, session.resourceId),
            ffmpegPath: executablePath,
            fragmentIndexes: fragmentNumber === undefined ? session.failedFragments.map(value => value - 1) : [fragmentNumber - 1],
            onlyRequestedFragments,
            manualKeyBase64: session.manualKeyBase64,
            progress: createPlanProgress(emit, {
              audioPlan: session.audioPlan,
              displayName: session.captureOutput?.fileName ?? path.basename(session.outputPath),
              onFailedFragments: failedFragments => {
                latestFailedFragments = failedFragments
              },
              previousStates: owner.listTaskSnapshots({ tabId: normalizedTabId, requestId })[0]?.fragmentStates,
              plan: session.plan,
              requestId,
              tabId: normalizedTabId,
              usingManualKey: Boolean(session.manualKeyBase64),
            }),
            outputPath: stagedPath,
            plan: session.plan,
            signal: activeSignal,
            workDirectoryPath: session.workDirectoryPath,
          })
          activeSignal.throwIfAborted()
          ffmpegPath = result.ffmpegPath
        },
      )
      const destination = session.captureOutput ? await session.captureOutput.deliver() : published.outputPath
      emitPlanCompletion(emit, normalizedTabId, requestId, session, destination, 'HLS 下载完成')
      latestFailedFragments = undefined
      owner.takeRetry(requestId, normalizedTabId)
      await rm(session.workDirectoryPath, { force: true, recursive: true }).catch(() => undefined)
      return {
        ffmpegPath,
        ok: true,
        outputPath: destination,
      }
    } catch (error) {
      const wasAborted = session.captureOutput?.signal.aborted || activeTask?.signal.aborted
        || isEmbeddedBrowserAbortError(error)
      if (!wasAborted && latestFailedFragments?.length) {
        owner.upsertRetry({
          ...session,
          failedFragments: latestFailedFragments,
        })
        retainRetrySession = true
      } else {
        owner.takeRetry(requestId, normalizedTabId)
      }
      emit({
        canRetry: retainRetrySession,
        durationSeconds: session.plan.durationSeconds,
        error: error instanceof Error ? error.message : String(error),
        failedFragments: latestFailedFragments,
        manifestUrl: session.plan.manifestUrl,
        message: error instanceof Error ? error.message : String(error),
        mode: 'local-plan',
        requestId,
        stage: 'error',
        status: 'error',
        tabId: normalizedTabId,
        totalFragments: session.plan.fragmentCount + (session.audioPlan?.fragmentCount || 0),
        usingManualKey: Boolean(session.manualKeyBase64),
      })
      if (!retainRetrySession) {
        session.captureOutput?.failed(error instanceof Error ? error.message : String(error), wasAborted)
        await rm(session.workDirectoryPath, { force: true, recursive: true }).catch(() => undefined)
      }
      if (wasAborted) {
        return { cancelled: true, ok: false }
      }
      return {
        failedFragments: retainRetrySession ? latestFailedFragments : undefined,
        remainingOnly: error instanceof HlsPendingFragmentsError || undefined,
        error: error instanceof Error ? error.message : String(error),
        ok: false,
      }
    } finally {
      if (retainRetrySession) session.captureOutput?.suspend()
      else if (session.captureOutput) {
        if (!session.captureOutput.handoffPublished) {
          await session.captureOutput.cleanupUnpublished()
          delivery.forgetDownload(requestId)
        }
        session.captureOutput.release()
      }
      activeTask?.complete()
    }
  }

  return retryEmbeddedBrowserHlsPlanFailedFragments
}

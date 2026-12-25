import type { CaptureStreamUploads } from '../processing/capture-stream-upload'
import type { HlsSaveMode } from '../../../../src/shared/browser-transfer-buffer'
import { CaptureUploads } from '../processing/capture-upload'
import { deliverCapturedFile } from '../processing/capture-delivery'
import { CaptureSaveOutputs, type CaptureSaveOutput } from '../processing/capture-save-output'
import path from 'node:path'
import type {
  EmbeddedBrowserHlsDownloadPayload,
  EmbeddedBrowserHlsDownloadResponse,
  EmbeddedBrowserDirectFileDownloadPayload,
  EmbeddedBrowserDirectFileDownloadResponse,
  EmbeddedBrowserCapturedResourceDownloadPayload,
} from '../../embeddedBrowserMainTypes'
import { getEmbeddedBrowserDownloadStagingRoot, type EmbeddedBrowserDownloadPayload } from '../../embeddedBrowserService'
import type { EmbeddedBrowserCaptureRuntime } from './embedded-browser-capture-runtime'
import { publishStagedOutput } from '../processing/staged-output-publisher'
import { isEmbeddedBrowserAbortError, runRegisteredEmbeddedBrowserTransfer } from './embedded-browser-transfer'
import type { CaptureStreamTicket, CaptureUploadBatch } from '../contracts/capture-upload'
import type { createBufferedExport } from './buffered-export'
import { deriveEmbeddedBrowserDirectFileName, sanitizeEmbeddedBrowserOutputFileName, type CaptureOutput } from './capture-output'

export function createCaptureDelivery({
  getRuntime, captureStreamUploads, emitEmbeddedBrowserDownload, forgetDownload, output,
  saveEmbeddedBrowserCapturedResourceForRenderer, saveQuickHls,
}: {
  getRuntime: () => Pick<EmbeddedBrowserCaptureRuntime, 'getSnapshot' | 'access'> | null
  captureStreamUploads: Pick<CaptureStreamUploads, 'send' | 'stage' | 'renewQueueWait'>
  emitEmbeddedBrowserDownload: (payload: EmbeddedBrowserDownloadPayload) => void
  forgetDownload: (id: string) => void
  output: Pick<CaptureOutput, 'resolveEmbeddedBrowserOutputPath' | 'getEmbeddedBrowserStagedOutputLeaseStore' | 'embeddedBrowserStreamingTransfer'>
  saveEmbeddedBrowserCapturedResourceForRenderer: ReturnType<typeof createBufferedExport>['saveEmbeddedBrowserCapturedResourceForRenderer']
  saveQuickHls: (
    tabId: string, payload: EmbeddedBrowserHlsDownloadPayload & { requestId: string },
    output: CaptureSaveOutput, mode?: HlsSaveMode,
  ) => Promise<EmbeddedBrowserHlsDownloadResponse>
}) {
  const captureUploads = new CaptureUploads()
  const captureSaveOutputs = new CaptureSaveOutputs(getEmbeddedBrowserDownloadStagingRoot, emitEmbeddedBrowserDownload)
  const { resolveEmbeddedBrowserOutputPath, getEmbeddedBrowserStagedOutputLeaseStore, embeddedBrowserStreamingTransfer } = output

  async function downloadEmbeddedBrowserDirectFile(
    tabId: string,
    payload: EmbeddedBrowserDirectFileDownloadPayload,
  ): Promise<EmbeddedBrowserDirectFileDownloadResponse> {
    const resourceUrl = String(payload.url || '').trim()
    if (!/^https?:\/\//i.test(resourceUrl)) {
      return {
        error: '缺少可下载的字幕或文件链接',
        ok: false,
      }
    }

    try {
      const outputPath = await resolveEmbeddedBrowserOutputPath(tabId, {
        defaultFileName: deriveEmbeddedBrowserDirectFileName(resourceUrl, String(payload.suggestedFileName || '').trim() || 'resource.txt'),
        outputDirectoryPath: payload.outputDirectoryPath,
        useSystemSaveDialog: payload.useSystemSaveDialog,
      })
      if (!outputPath) {
        return {
          cancelled: true,
          ok: false,
        }
      }
      return await runRegisteredEmbeddedBrowserTransfer(tabId, async (signal, taskId) => {
        const result = await publishStagedOutput({
          fileName: path.basename(outputPath),
          ownerTaskId: taskId,
          purpose: 'direct-file-download',
          store: getEmbeddedBrowserStagedOutputLeaseStore(),
          targetPath: outputPath,
          write: async (stagedPath) => {
            const response = await fetch(resourceUrl, {
              headers: payload.headers,
              signal,
            })
            await embeddedBrowserStreamingTransfer.writeResponse(response, stagedPath, { signal })
          },
        })
        return {
          ok: true,
          outputPath: result.outputPath,
        }
      })
    } catch (error) {
      if (isEmbeddedBrowserAbortError(error)) {
        return { cancelled: true, ok: false }
      }
      return {
        error: error instanceof Error ? error.message : String(error),
        ok: false,
      }
    }
  }

  async function saveCapturedResourceToDestination(tabId: string, payload: EmbeddedBrowserCapturedResourceDownloadPayload) {
    const save = payload.captureSave
    if (!save) return downloadEmbeddedBrowserCapturedResource(tabId, payload)
    const snapshot = getRuntime()?.getSnapshot(tabId)
    const resource = snapshot?.status === 'active' && snapshot.resources.find(item => item.id === payload.resourceId)
    const validId = /^([a-z]+)-save-[a-f0-9-]{36}$/.exec(save.downloadId)
    if (!resource || !validId || validId[1] !== (save.kind === 'hls' ? 'hls' : 'capture')
        || !['file', 'page', 'hls'].includes(save.kind) || !['local', 'library'].includes(save.destination)) {
      return { ok: false, error: 'HLS_CAPTURE_EXPIRED' }
    }
    const fileName = sanitizeEmbeddedBrowserOutputFileName(payload.suggestedFileName || resource.name || 'download')
    const local = save.destination === 'local'
    let output: CaptureSaveOutput
    try {
      output = await captureSaveOutputs.reserve({
        downloadId: save.downloadId, tabId, url: resource.url, fileName,
        mimeType: save.kind === 'hls' ? 'video/mp4' : resource.mimeType,
      }, local ? payload.outputDirectoryPath || '' : undefined)
    } catch (error) {
      return isEmbeddedBrowserAbortError(error) ? { ok: false, cancelled: true } : {
        ok: false, error: error instanceof Error ? error.message : String(error),
      }
    }
    let retainForRetry = false
    try {
      if (save.kind === 'hls') {
        const result = await saveQuickHls(tabId, {
          resourceId: payload.resourceId, requestId: save.downloadId, suggestedFileName: fileName,
          audioRenditionUrl: save.audioRenditionUrl, variantUrl: save.variantUrl,
        }, output, save.hlsMode)
        retainForRetry = Boolean(result.failedFragments?.length && !output.signal.aborted)
        if (!result.ok && !retainForRetry) {
          await output.cleanupUnpublished()
          output.failed(result.error, result.cancelled)
        }
        return result
      }
      const result = save.kind === 'page'
        ? await saveEmbeddedBrowserCapturedResourceForRenderer(tabId, payload, undefined, output)
        : await downloadEmbeddedBrowserCapturedResource(tabId, payload, output)
      if ('streamed' in result && result.streamed) return { ok: true }
      if (result.ok && save.kind !== 'page') return { ...result, outputPath: await output.deliver() }
      if (!result.ok) {
        await output.cleanupUnpublished()
        output.failed(result.error, result.cancelled)
      }
      return result
    } catch (error) {
      await output.cleanupUnpublished()
      const cancelled = isEmbeddedBrowserAbortError(error)
      const message = error instanceof Error ? error.message : String(error)
      output.failed(message, cancelled)
      return { ok: false, error: message, cancelled }
    } finally {
      if (retainForRetry) output.suspend()
      else output.release()
      if (!retainForRetry && !output.handoffPublished) forgetDownload(save.downloadId)
    }
  }

  async function downloadEmbeddedBrowserCapturedResource(
    tabId: string,
    payload: EmbeddedBrowserCapturedResourceDownloadPayload,
    output?: CaptureSaveOutput,
  ): Promise<EmbeddedBrowserDirectFileDownloadResponse & { streamed?: boolean }> {
    const normalizedTabId = String(tabId || '').trim()
    const resourceId = String(payload.resourceId || '').trim()
    const runtime = getRuntime()
    if (!normalizedTabId || !resourceId || !runtime) {
      return { error: '缺少可下载的捕捉资源', ok: false }
    }
    try {
      return await runRegisteredEmbeddedBrowserTransfer(normalizedTabId, async (taskSignal, taskId) => {
        const signal = output ? AbortSignal.any([taskSignal, output.signal]) : taskSignal
        signal.throwIfAborted()
        const direct = output?.internal && payload.allowStream === true && payload.captureSave?.kind === 'file'
        const request = {
          manualFileSave: output !== undefined && payload.captureSave?.kind === 'file',
          cache: direct ? 'no-store' as const : undefined,
          purpose: 'resource-download' as const,
          resourceId,
          signal,
          tabId: normalizedTabId,
        }
        const accessResult = await runtime.access.fetch(request)
        const outputPath = output?.path ?? await resolveEmbeddedBrowserOutputPath(tabId, {
          defaultFileName: String(payload.suggestedFileName || '').trim()
            || deriveEmbeddedBrowserDirectFileName(accessResult.resource.url, 'resource'),
          outputDirectoryPath: payload.outputDirectoryPath,
          useSystemSaveDialog: payload.useSystemSaveDialog,
        })
        if (!outputPath) {
          await accessResult.response.body?.cancel().catch(() => undefined)
          return { cancelled: true, ok: false }
        }
        const stage = async (response: Response, expectedBytes?: number) => {
          const result = await publishStagedOutput({
            fileName: path.basename(outputPath),
            mimeType: accessResult.resource.mimeType,
            ownerTaskId: taskId,
            purpose: 'captured-resource-download',
            store: getEmbeddedBrowserStagedOutputLeaseStore(),
            targetPath: outputPath,
            write: async (stagedPath) => {
              const { bytesReceived } = await embeddedBrowserStreamingTransfer.writeResponse(
                response,
                stagedPath,
                { signal, onProgress: output?.progress },
              )
              signal.throwIfAborted()
              if (!bytesReceived || (expectedBytes !== undefined && bytesReceived !== expectedBytes)) {
                throw new Error('NETWORK_TRACK_INCOMPLETE')
              }
            },
          })
          return { ok: true, outputPath: result.outputPath }
        }
        return deliverCapturedFile<EmbeddedBrowserDirectFileDownloadResponse & { streamed?: boolean }>(
          accessResult, signal,
          (resumeOffset, signal) => runtime.access.fetch({ ...request, signal, resumeOffset }),
          {
            stage,
            stream: !direct || !output ? undefined : async (body, size) => {
              await captureUploads.run({
                id: output.requestId, size, body, type: accessResult.resource.mimeType, signal,
                ready: () => output.streamReady(size),
                progress: received => output.progress(received, size),
              })
              return { ok: true, streamed: true }
            },
          },
        )
      }, undefined, output?.requestId)
    } catch (error) {
      if (isEmbeddedBrowserAbortError(error)) {
        return { cancelled: true, ok: false }
      }
      return {
        error: error instanceof Error ? error.message : String(error),
        ok: false,
      }
    }
  }

  return {
    downloadEmbeddedBrowserDirectFile,
    saveCapturedResourceToDestination,
    activeDownloads: () => captureSaveOutputs.active.values(),
    hasActive: (tabId: string) => Array.from(captureSaveOutputs.active.values()).some(item => item.tabId === tabId),
    cancelTab: (tabId: string) => captureSaveOutputs.cancelTab(tabId),
    cancel: (id: string) => captureSaveOutputs.cancel(id),
    renewQueueWait: (id: string) => captureUploads.renewQueueWait(id) || captureStreamUploads.renewQueueWait(id),
    stage: (id: string) => captureStreamUploads.stage(id),
    sendStream: (ticket: CaptureStreamTicket) => captureStreamUploads.send(ticket),
    sendParts: (batch: CaptureUploadBatch) => captureUploads.send(batch),
  }
}

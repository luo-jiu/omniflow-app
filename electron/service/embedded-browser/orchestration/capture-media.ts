import type { EmbeddedBrowserTabOwners } from '../../embeddedBrowserTabOwners'
import { ownsWorkspaceLibrary } from '../../workspaceLibraryRoute'
import { consumeWorkspaceMediaStart, runWorkspaceMediaTask } from '../processing/workspace-media-tasks'
import { mediaStartInput } from '../contracts/media-selection'
import path from 'node:path'
import { app } from 'electron'
import { runtimeLogger } from '../../../runtimeLogger'
import type {
  EmbeddedBrowserCapturedResourceTranscodePayload,
  EmbeddedBrowserCapturedResourceTranscodeResponse,
} from '../../embeddedBrowserMainTypes'
import type { EmbeddedBrowserCaptureRuntime } from './embedded-browser-capture-runtime'
import type { WorkspaceMediaSelectionRequest } from '../contracts/media-selection'
import { processWorkspaceMediaSelection, validateWorkspaceMediaSelection } from '../processing/workspace-media-selection'
import {
  normalizeEmbeddedBrowserResourceTranscodeFormat,
  transcodeEmbeddedBrowserResource,
  type EmbeddedBrowserExtractedResourceFile,
} from '../../embeddedBrowserResourceMergeService'
import { publishStagedOutput } from '../processing/staged-output-publisher'
import { isEmbeddedBrowserAbortError, runRegisteredEmbeddedBrowserTransfer } from './embedded-browser-transfer'
import type { CaptureFrames } from './capture-frames'
import { deriveEmbeddedBrowserDirectFileName, sanitizeEmbeddedBrowserOutputFileName, type CaptureOutput } from './capture-output'

function deriveTranscodedFileName(fileName: string, outputFormat: string) {
  const parsedName = path.parse(String(fileName || '').trim() || 'media')
  const baseName = parsedName.name || parsedName.base || 'media'
  return `${baseName}.${outputFormat}`
}

export function createCaptureMedia({
  getRuntime, tabOwners, frames, output,
}: {
  getRuntime: () => Pick<EmbeddedBrowserCaptureRuntime, 'getSnapshot' | 'resolvePageResourceKey' | 'access'> | null
  tabOwners: Pick<EmbeddedBrowserTabOwners, 'get' | 'origin'>
  frames: Pick<CaptureFrames, 'withEmbeddedBrowserView' | 'extractEmbeddedBrowserResourceFromFrames' | 'releaseMseSnapshots'>
  output: Pick<CaptureOutput, 'resolveEmbeddedBrowserOutputPath' | 'getEmbeddedBrowserStagedOutputLeaseStore' | 'embeddedBrowserStreamingTransfer'>
}) {
  const { withEmbeddedBrowserView, extractEmbeddedBrowserResourceFromFrames, releaseMseSnapshots } = frames
  const { resolveEmbeddedBrowserOutputPath, getEmbeddedBrowserStagedOutputLeaseStore, embeddedBrowserStreamingTransfer } = output

  async function processMediaSelection(owner: Electron.WebContents, request: WorkspaceMediaSelectionRequest, acceptedLibrary?: number) {
    const inputs = validateWorkspaceMediaSelection(request)
    const reserved = acceptedLibrary ?? consumeWorkspaceMediaStart(owner, request.startId,
      request.operation === 'extract' ? request.track : request.operation, inputs.map(mediaStartInput))
    for (const file of inputs) {
      if (file.source === 'library') {
        if (!(reserved ? reserved === file.libraryId : ownsWorkspaceLibrary(owner, file.libraryId))) throw new Error('INVALID_MEDIA_OWNER')
      } else {
        const origin = tabOwners.origin(file.tabId)
        if (origin?.sender !== owner || (reserved ? origin.libraryId !== reserved : tabOwners.get(file.tabId) !== owner)) throw new Error('INVALID_MEDIA_OWNER')
      }
    }
    const capture = inputs.find(file => file.source === 'capture')
    const captureOwner = capture && tabOwners.origin(capture.tabId)
    try {
      return await runWorkspaceMediaTask(owner, (signal, taskId) => (
        processWorkspaceMediaSelection(request, {
          signal, taskId, store: getEmbeddedBrowserStagedOutputLeaseStore(), transfer: embeddedBrowserStreamingTransfer,
          resolveOutput: name => path.join(request.outputDirectoryPath || app.getPath('downloads'), sanitizeEmbeddedBrowserOutputFileName(name)),
          getCapture: async ({ tabId, resourceId }) => {
            const runtime = getRuntime()
            const snapshot = runtime?.getSnapshot(tabId)
            const resource = snapshot?.status === 'active' && snapshot.resources.find(item => item.id === resourceId && item.kind === 'media')
            if (!runtime || !resource || !captureOwner || tabOwners.origin(tabId) !== captureOwner) throw new Error('MSE_CAPTURE_EXPIRED')
            if (resource.source === 'network') {
              const track = await runtime.access.fetch({ purpose: 'resource-download', tabId, resourceId, signal })
              return { response: track.response, name: resource.name || deriveEmbeddedBrowserDirectFileName(resource.url, 'media') }
            }
            const key = runtime.resolvePageResourceKey(tabId, resourceId)
            if (!key) throw new Error('MSE_CAPTURE_EXPIRED')
            const file = await withEmbeddedBrowserView(tabId, view => extractEmbeddedBrowserResourceFromFrames(tabId, view, key))
            if (!file || file.resourceKey !== key) {
              if (file) await releaseMseSnapshots([file])
              throw new Error('MSE_CAPTURE_EXPIRED')
            }
            return { name: file.fileName, snapshot: file }
          },
        })
      ), capture?.tabId, reserved)
    } catch (error) {
      if (isEmbeddedBrowserAbortError(error)) return { cancelled: true, ok: false }
      return { ok: false, error: error instanceof Error ? error.message : String(error) }
    }
  }

  async function transcodeEmbeddedBrowserCapturedResourceForRenderer(
    tabId: string,
    payload: EmbeddedBrowserCapturedResourceTranscodePayload,
    acceptedLibrary?: number,
  ): Promise<EmbeddedBrowserCapturedResourceTranscodeResponse> {
    const normalizedTabId = String(tabId || '').trim()
    const resourceId = String(payload.resourceId || '').trim()
    const resourceKey = getRuntime()?.resolvePageResourceKey(normalizedTabId, resourceId) || ''
    const outputFormat = normalizeEmbeddedBrowserResourceTranscodeFormat(payload.outputFormat || 'mp4')
    const owner = acceptedLibrary ? tabOwners.origin(normalizedTabId)?.sender : tabOwners.get(normalizedTabId)
    const snapshot = getRuntime()?.getSnapshot(normalizedTabId)
    const track = snapshot?.status === 'active' ? snapshot.resources.find(item => item.id === resourceId) : undefined
    if (!resourceKey && owner && track?.source === 'network' && track.kind === 'media' && outputFormat && payload.useSystemSaveDialog === false) {
      return processMediaSelection(owner, {
        operation: 'transcode', file: { source: 'capture', tabId: normalizedTabId, resourceId },
        outputFormat, outputDirectoryPath: payload.outputDirectoryPath,
      }, acceptedLibrary)
    }
    if (!normalizedTabId || !resourceKey) {
      return {
        error: '缺少要转格式的媒体资源',
        ok: false,
      }
    }
    if (!outputFormat) {
      return {
        error: '请输入 1-12 位字母或数字格式，例如 mp3、m4a、mp4',
        ok: false,
      }
    }

    const snapshots: EmbeddedBrowserExtractedResourceFile[] = []
    try {
      const resource = await withEmbeddedBrowserView(
        normalizedTabId,
        async (view) => extractEmbeddedBrowserResourceFromFrames(normalizedTabId, view, resourceKey),
      )
      if (!resource) {
        return {
          error: '当前媒体资源还没有整理完成，先继续播放几秒再试试',
          ok: false,
        }
      }

      snapshots.push(resource)
      const defaultFileName = String(payload.suggestedFileName || '').trim()
        || deriveTranscodedFileName(resource.fileName, outputFormat)
      const outputPath = await resolveEmbeddedBrowserOutputPath(tabId, {
        defaultFileName,
        filters: [
          { extensions: [outputFormat], name: `${outputFormat.toUpperCase()} Media` },
        ],
        outputDirectoryPath: payload.outputDirectoryPath,
        useSystemSaveDialog: payload.useSystemSaveDialog,
      })
      if (!outputPath) {
        return {
          cancelled: true,
          ok: false,
        }
      }

      let ffmpegPath: string | undefined
      const published = await runRegisteredEmbeddedBrowserTransfer(
        normalizedTabId,
        async (signal, taskId) => publishStagedOutput({
          fileName: path.basename(outputPath),
          mimeType: `${resource.streamType === 'video' ? 'video' : 'audio'}/${outputFormat}`,
          ownerTaskId: taskId,
          purpose: 'captured-resource-transcode',
          store: getEmbeddedBrowserStagedOutputLeaseStore(),
          targetPath: outputPath,
          write: async (stagedPath) => {
            const result = await transcodeEmbeddedBrowserResource({
              ffmpegPath: payload.ffmpegPath,
              outputFormat,
              outputPath: stagedPath,
              resource,
              signal,
            })
            ffmpegPath = result.ffmpegPath
          },
        }),
      )
      return {
        ffmpegPath,
        ok: true,
        outputPath: published.outputPath,
      }
    } catch (error) {
      if (isEmbeddedBrowserAbortError(error)) {
        return { cancelled: true, ok: false }
      }
      runtimeLogger.warn('embedded browser resource transcode failed', {
        error: error instanceof Error ? error.message : String(error),
        resourceId,
        tabId: normalizedTabId,
      })
      return {
        error: error instanceof Error ? error.message : String(error),
        ok: false,
      }
    } finally {
      await releaseMseSnapshots(snapshots)
    }
  }

  return { processMediaSelection, transcodeEmbeddedBrowserCapturedResourceForRenderer }
}

import type { CaptureSaveOutput } from '../processing/capture-save-output'
import type { EmbeddedBrowserTabOwners } from '../../embeddedBrowserTabOwners'
import path from 'node:path'
import type { WebContentsView } from 'electron'
import { bufferedImportJobs } from '../processing/buffered-import-jobs'
import { runtimeLogger } from '../../../runtimeLogger'
import type { EmbeddedBrowserCatchToolkitStatePayload } from '../../embeddedBrowserCatchToolkitPageBridge'
import type {
  EmbeddedBrowserCapturedResourceMergePayload,
  EmbeddedBrowserCapturedResourceMergeResponse,
  EmbeddedBrowserCapturedResourceSavePayload,
  EmbeddedBrowserCapturedResourceSaveResponse,
} from '../../embeddedBrowserMainTypes'
import type { EmbeddedBrowserCaptureRuntime } from './embedded-browser-capture-runtime'
import type { BufferedLibraryExportResult, BufferedLibrarySelection } from '../contracts/captured-resource'
import { getCapturedTrackRole, isNetworkM4sPair } from '../contracts/captured-resource'
import { BufferedLibraryExports, type BufferedLibraryTarget } from '../processing/buffered-library-export'
import { mergeCapturedNetworkTracks } from '../processing/captured-network-track-merge'
import {
  deriveEmbeddedBrowserMergedFileName,
  mergeEmbeddedBrowserResourceTracks,
  type EmbeddedBrowserExtractedResourceFile,
} from '../../embeddedBrowserResourceMergeService'
import { deriveEmbeddedBrowserExtractedResourceOutputFileName } from '../../embeddedBrowserResourceFileSaveService'
import { publishStagedOutput } from '../processing/staged-output-publisher'
import { isEmbeddedBrowserAbortError, runRegisteredEmbeddedBrowserTransfer } from './embedded-browser-transfer'
import { acknowledgeSavedMseTracks, type CaptureFrames } from './capture-frames'
import { deriveEmbeddedBrowserDirectFileName, type CaptureOutput } from './capture-output'

export function createBufferedExport({
  getRuntime, getEmbeddedBrowserView, tabOwners, handleGetCatchToolkitState, frames, output,
}: {
  getRuntime: () => Pick<EmbeddedBrowserCaptureRuntime,
    'getSnapshot' | 'getMseTrack' | 'resolvePageResourceId' | 'resolvePageResourceKey' | 'access'> | null
  getEmbeddedBrowserView: (tabId: string) => WebContentsView | null
  tabOwners: Pick<EmbeddedBrowserTabOwners, 'get'>
  handleGetCatchToolkitState: (tabId: string) => Promise<EmbeddedBrowserCatchToolkitStatePayload | null>
  frames: CaptureFrames
  output: Pick<CaptureOutput,
    'resolveEmbeddedBrowserOutputPath' | 'publishEmbeddedBrowserExtractedResource'
    | 'getEmbeddedBrowserStagedOutputLeaseStore' | 'embeddedBrowserStreamingTransfer'>
}) {
  const bufferedLibraryExports = new BufferedLibraryExports<WebContentsView>()
  const {
    withEmbeddedBrowserView, extractEmbeddedBrowserMseResourceFromFrames,
    extractEmbeddedBrowserResourceFromFrames, releaseMseSnapshots,
  } = frames
  const {
    resolveEmbeddedBrowserOutputPath, publishEmbeddedBrowserExtractedResource,
    getEmbeddedBrowserStagedOutputLeaseStore, embeddedBrowserStreamingTransfer,
  } = output

  async function mergeEmbeddedBrowserCapturedMseResources(
    tabId: string,
    payload: EmbeddedBrowserCapturedResourceMergePayload,
    libraryTarget?: BufferedLibraryTarget,
  ): Promise<EmbeddedBrowserCapturedResourceMergeResponse> {
    const normalizedTabId = String(tabId || '').trim()
    const runtime = getRuntime()
    const snapshot = runtime?.getSnapshot(normalizedTabId)
    const tracks = snapshot?.status === 'active' ? snapshot.resources : []
    const unordered = payload.networkTrackIds
    if (unordered !== undefined && (!Array.isArray(unordered) || unordered.length !== 2
      || payload.videoResourceId !== undefined || payload.audioResourceId !== undefined)) {
      return { error: 'M4S_TRACKS_UNMATCHED', ok: false }
    }
    const [firstId, secondId] = unordered ?? [payload.videoResourceId, payload.audioResourceId].map(value => {
      const id = String(value || '').trim()
      return runtime?.resolvePageResourceId(normalizedTabId, id) || id
    })
    const first = tracks.find(track => track.id === firstId && track.kind === 'media')
    const second = tracks.find(track => track.id === secondId && track.kind === 'media')
    if (!runtime || !first || !second || first.id === second.id) {
      return { error: unordered ? 'M4S_TRACKS_UNMATCHED' : '缺少要合并的音频或视频资源', ok: false }
    }
    const m4sPair = isNetworkM4sPair([first, second])
    const orderedRoles = getCapturedTrackRole(first) === 'video' && getCapturedTrackRole(second) === 'audio'
    const networkPair = m4sPair || (orderedRoles && first.source === 'network' && second.source === 'network'
      && /^https?:\/\//i.test(first.url) && /^https?:\/\//i.test(second.url))
    const bufferedPair = orderedRoles && first.resourceType === 'mse-stream' && second.resourceType === 'mse-stream'
      && Boolean(first.mseGroupId) && first.mseGroupId === second.mseGroupId
    if (unordered ? !m4sPair : !networkPair && !bufferedPair) {
      return { error: unordered ? 'M4S_TRACKS_UNMATCHED' : '缺少要合并的音频或视频资源', ok: false }
    }
    const writeFailure = first.mseWriteFailure ?? second.mseWriteFailure
    if (writeFailure) return { ok: false, error: writeFailure.code }
    const savedTracks: EmbeddedBrowserExtractedResourceFile[] = []
    try {
      const suggestedName = String(payload.suggestedFileName || '').trim()
      const captureName = bufferedPair && !suggestedName ? (await handleGetCatchToolkitState(normalizedTabId))?.currentFileName : ''
      const defaultFileName = suggestedName || deriveEmbeddedBrowserMergedFileName(
          captureName || first.name || deriveEmbeddedBrowserDirectFileName(first.url, 'video'),
          second.name || deriveEmbeddedBrowserDirectFileName(second.url, 'audio'),
        )
      const outputPath = await resolveEmbeddedBrowserOutputPath(tabId, {
        defaultFileName,
        filters: [
          { extensions: ['mp4'], name: 'MP4 Video' },
        ],
        outputDirectoryPath: libraryTarget?.directory ?? payload.outputDirectoryPath,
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
          mimeType: 'video/mp4',
          ownerTaskId: taskId,
          purpose: networkPair ? 'network-resource-merge' : 'mse-resource-merge',
          store: getEmbeddedBrowserStagedOutputLeaseStore(),
          targetPath: outputPath,
          write: async (stagedPath) => {
            if (networkPair) {
              const merged = await mergeCapturedNetworkTracks({
                ...(m4sPair ? { networkTrackIds: [first.id, second.id] as const } : { videoId: first.id, audioId: second.id }),
                access: runtime.access, ffmpegPath: payload.ffmpegPath, outputPath: stagedPath,
                signal, store: getEmbeddedBrowserStagedOutputLeaseStore(), tabId: normalizedTabId, taskId,
                transfer: embeddedBrowserStreamingTransfer,
              })
              ffmpegPath = merged.ffmpegPath
              return
            }
            const audioKey = runtime.resolvePageResourceKey(normalizedTabId, second.id)
            const videoKey = runtime.resolvePageResourceKey(normalizedTabId, first.id)
            if (!audioKey || !videoKey) throw new Error('MSE_CAPTURE_EXPIRED')
            const files = await withEmbeddedBrowserView(normalizedTabId, async view => {
              for (const key of [audioKey, videoKey]) {
                const file = await extractEmbeddedBrowserMseResourceFromFrames(normalizedTabId, view, key)
                if (!file) return null
                savedTracks.push(file)
              }
              return savedTracks
            })
            if (!files || files.length !== 2) throw new Error('当前音频或视频资源还没有整理完成，先继续播放几秒再试试')
            const mergeResult = await mergeEmbeddedBrowserResourceTracks({
              audio: files[0], ffmpegPath: payload.ffmpegPath, outputPath: stagedPath, signal, video: files[1],
            })
            ffmpegPath = mergeResult.ffmpegPath
          },
        }),
      )
      if (libraryTarget) libraryTarget.recordTracks(savedTracks)
      else if (savedTracks.length) await withEmbeddedBrowserView(normalizedTabId, view => acknowledgeSavedMseTracks(view, savedTracks)).catch(() => undefined)
      return {
        ffmpegPath,
        ok: true,
        outputPath: published.outputPath,
      }
    } catch (error) {
      if (isEmbeddedBrowserAbortError(error)) {
        return { cancelled: true, ok: false }
      }
      runtimeLogger.warn('embedded browser resource merge failed', {
        resourceIds: [firstId, secondId],
        error: error instanceof Error ? error.message : String(error),
        tabId: normalizedTabId,
      })
      return {
        error: error instanceof Error ? error.message : String(error),
        ok: false,
      }
    } finally {
      await releaseMseSnapshots(savedTracks)
    }
  }

  async function saveEmbeddedBrowserCapturedResourceForRenderer(
    tabId: string,
    payload: EmbeddedBrowserCapturedResourceSavePayload,
    libraryTarget?: BufferedLibraryTarget,
    captureOutput?: CaptureSaveOutput,
  ): Promise<EmbeddedBrowserCapturedResourceSaveResponse> {
    const normalizedTabId = String(tabId || '').trim()
    const resourceId = String(payload.resourceId || '').trim()
    const resourceKey = getRuntime()?.resolvePageResourceKey(normalizedTabId, resourceId) || ''
    if (!normalizedTabId || !resourceKey) {
      return {
        error: '缺少要保存的捕捉资源',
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
          error: '当前捕捉资源还没有整理完成，先继续播放几秒再试试',
          ok: false,
        }
      }

      snapshots.push(resource)
      captureOutput?.signal.throwIfAborted()
      const defaultFileName = deriveEmbeddedBrowserExtractedResourceOutputFileName(
        resource.fileName,
        payload.suggestedFileName,
      )
      const targetPath = captureOutput?.path ?? await resolveEmbeddedBrowserOutputPath(normalizedTabId, {
        defaultFileName,
        outputDirectoryPath: libraryTarget?.directory,
      })
      if (!targetPath) return { cancelled: true, ok: false }

      const outputPath = await publishEmbeddedBrowserExtractedResource(
        normalizedTabId,
        resource,
        targetPath,
        'captured-resource-local-save',
        captureOutput?.requestId,
      )
      const destination = captureOutput ? await captureOutput.deliver() : outputPath
      if (libraryTarget) libraryTarget.recordTracks([resource])
      else if (!captureOutput?.internal) await withEmbeddedBrowserView(normalizedTabId, view => acknowledgeSavedMseTracks(view, [resource])).catch(() => undefined)
      return {
        ok: true,
        outputPath: destination,
      }
    } catch (error) {
      if (isEmbeddedBrowserAbortError(error)) {
        return { cancelled: true, ok: false }
      }
      runtimeLogger.warn('embedded browser resource save failed', {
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

  async function stageBufferedLibraryExport(tabId: string, selection: BufferedLibrarySelection): Promise<BufferedLibraryExportResult> {
    const runtime = getRuntime()
    const view = getEmbeddedBrowserView(tabId)
    const snapshot = runtime?.getSnapshot(tabId)
    if (!view || !runtime || snapshot?.status !== 'active' || !selection) return { ok: false, error: 'MSE_CAPTURE_EXPIRED' }
    const ids = selection.audioTrackId === undefined ? [selection.trackId] : [selection.trackId, selection.audioTrackId]
    const idsByKey = new Map<string, string>()
    for (const id of ids) {
      const track = typeof id === 'string' ? runtime.getMseTrack(tabId, id) : null
      const key = track?.resourceKey
      if (!key || track?.id !== id || !key.startsWith('mse-stream:') || idsByKey.has(key)) {
        return { ok: false, error: 'MSE_CAPTURE_EXPIRED' }
      }
      if (track.mseWriteFailure) return { ok: false, error: track.mseWriteFailure.code }
      idsByKey.set(key, id)
    }
    const owner = tabOwners.get(tabId)
    if (!owner) return { ok: false, cancelled: true }
    return bufferedImportJobs.stage(owner, directory => bufferedLibraryExports.stage(view, directory, idsByKey, target => selection.audioTrackId
      ? mergeEmbeddedBrowserCapturedMseResources(tabId, { videoResourceId: selection.trackId, audioResourceId: selection.audioTrackId }, target)
      : saveEmbeddedBrowserCapturedResourceForRenderer(tabId, { resourceId: selection.trackId }, target)))
  }

  async function finishBufferedLibraryExport(tabId: string, receiptId: string, imported: boolean) {
    const view = getEmbeddedBrowserView(tabId)
    if (!view) return
    const tracks = bufferedLibraryExports.settle(view, receiptId, imported, id => getRuntime()?.resolvePageResourceKey(tabId, id) ?? null)
    if (tracks.length) await acknowledgeSavedMseTracks(view, tracks)
  }

  return {
    mergeEmbeddedBrowserCapturedMseResources, saveEmbeddedBrowserCapturedResourceForRenderer,
    stageBufferedLibraryExport, finishBufferedLibraryExport,
  }
}

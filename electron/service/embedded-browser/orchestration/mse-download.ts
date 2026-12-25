import path from 'node:path'
import { rm } from 'node:fs/promises'
import type { WebContentsView } from 'electron'
import { runtimeLogger } from '../../../runtimeLogger'
import { getEmbeddedBrowserDownloadStagingRoot, type EmbeddedBrowserDownloadPayload } from '../../embeddedBrowserService'
import type { EmbeddedBrowserCaptureRuntime } from './embedded-browser-capture-runtime'
import {
  createMseDownloadStagingPath,
  emitMseDownloadCompleted,
  selectMseDownloadGroups,
  stageMseDownloadResource,
} from '../processing/mse-download-output'
import {
  deriveEmbeddedBrowserMergedFileName,
  mergeEmbeddedBrowserResourceTracks,
  type EmbeddedBrowserExtractedResourceFile,
} from '../../embeddedBrowserResourceMergeService'
import { deriveEmbeddedBrowserExtractedResourceOutputFileName, saveEmbeddedBrowserExtractedResourceFile } from '../../embeddedBrowserResourceFileSaveService'
import { createEmbeddedBrowserAbortError, isEmbeddedBrowserAbortError, runRegisteredEmbeddedBrowserTransfer } from './embedded-browser-transfer'
import { acknowledgeSavedMseTracks, type CaptureFrames } from './capture-frames'

export function createMseDownload({
  getRuntime, getLastCommittedUrl, emitEmbeddedBrowserDownload,
  frames: { extractEmbeddedBrowserMseResourceFromFrames, releaseMseSnapshots },
}: {
  getRuntime: () => Pick<EmbeddedBrowserCaptureRuntime, 'getSnapshot' | 'resolvePageResourceKey' | 'getMseTrack'> | null
  getLastCommittedUrl: (tabId: string) => string | undefined
  emitEmbeddedBrowserDownload: (payload: EmbeddedBrowserDownloadPayload) => void
  frames: Pick<CaptureFrames, 'extractEmbeddedBrowserMseResourceFromFrames' | 'releaseMseSnapshots'>
}) {
  async function downloadEmbeddedBrowserMseResourcesToDownloads(
    tabId: string,
    view: WebContentsView,
    options: { checkpoint?: number; periodic?: boolean; signal?: AbortSignal; triggerKey?: string } = {},
  ) {
    const throwIfAborted = () => {
      if (options.signal?.aborted) {
        throw createEmbeddedBrowserAbortError()
      }
    }
    throwIfAborted()
    const snapshot = getRuntime()?.getSnapshot(tabId)
    if (!snapshot || snapshot.status !== 'active') {
      return false
    }

    const tracks = snapshot.resources.filter(resource => resource.kind === 'media' && resource.resourceType === 'mse-stream')
      .map(resource => ({ resource, key: getRuntime()?.resolvePageResourceKey(tabId, resource.id) || '' }))
      .filter(track => track.key)
    const groups = selectMseDownloadGroups(tracks, options.triggerKey)
    const resourceKeys = groups.flatMap(group => group.map(track => track.key))
    if (!resourceKeys.length) {
      return false
    }

    const extractedResources: EmbeddedBrowserExtractedResourceFile[] = []
    try {
      for (const resourceKey of resourceKeys) {
        try {
          throwIfAborted()
          const resource = await extractEmbeddedBrowserMseResourceFromFrames(tabId, view, resourceKey, options.periodic ? 'original' : 'export')
          if (resource) {
            if (options.checkpoint) {
              const parsed = path.parse(resource.fileName)
              resource.fileName = `${parsed.name}-snapshot${options.checkpoint}${parsed.ext}`
            }
            extractedResources.push(resource)
          }
          throwIfAborted()
        } catch (error) {
          if (isEmbeddedBrowserAbortError(error)) {
            throw error
          }
          runtimeLogger.warn('embedded browser MSE resource download failed', {
            error: error instanceof Error ? error.message : String(error),
            resourceKey,
            tabId,
          })
        }
      }

      if (!extractedResources.length) {
        return false
      }

      const pageUrl = view.webContents.getURL() || getLastCommittedUrl(tabId) || undefined
      const stagingRootPath = getEmbeddedBrowserDownloadStagingRoot()
      const stageResource = async (
        resource: EmbeddedBrowserExtractedResourceFile,
        outputFileName = resource.fileName,
        outputPath?: string,
      ) => {
        throwIfAborted()
        const targetPath = outputPath || await createMseDownloadStagingPath({
          fileName: outputFileName,
          stagingRootPath,
        })
        await stageMseDownloadResource({
          emitCompleted: () => emitMseDownloadCompleted({
            emitDownload: emitEmbeddedBrowserDownload,
            fileName: outputFileName,
            filePath: targetPath,
            mimeType: resource.mimeType,
            pageUrl,
            resourceKey: resource.resourceKey || 'mse-stream:captured',
            streamType: resource.streamType,
            tabId,
            url: resource.url,
          }),
          filePath: targetPath,
          resource,
          signal: options.signal,
          writeResource: !outputPath,
          writeResourceToFile: async (resourceToWrite, stagedPath) => {
            await saveEmbeddedBrowserExtractedResourceFile(resourceToWrite, stagedPath, {
              signal: options.signal,
            })
          },
        })
      }

      const stagePair = async (videoResource: EmbeddedBrowserExtractedResourceFile, audioResource: EmbeddedBrowserExtractedResourceFile) => {
        const mergedFileName = deriveEmbeddedBrowserMergedFileName(
          videoResource.fileName,
          audioResource.fileName,
        )
        const mergedOutputPath = await createMseDownloadStagingPath({
          fileName: mergedFileName,
          stagingRootPath,
        })
        try {
          throwIfAborted()
          await mergeEmbeddedBrowserResourceTracks({
            audio: audioResource,
            outputPath: mergedOutputPath,
            signal: options.signal,
            video: videoResource,
          })
          await stageResource({
            fileName: mergedFileName,
            filePath: mergedOutputPath,
            mimeType: 'video/mp4',
            resourceKey: 'mse-stream:merged',
            streamType: 'video',
          }, mergedFileName, mergedOutputPath)
          return true
        } catch (error) {
          await rm(mergedOutputPath, { force: true }).catch(() => undefined)
          if (isEmbeddedBrowserAbortError(error)) {
            throw error
          }
          runtimeLogger.warn('embedded browser MSE track merge failed; falling back to per-track output', {
            error: error instanceof Error ? error.message : String(error),
            tabId,
          })
        }
        return false
      }

      let downloaded = false
      // Use the main-owned resource registry to group tracks. Unattributed tracks stay independent.
      const extractedByKey = new Map(extractedResources.map(resource => [resource.resourceKey, resource]))
      for (const group of groups) {
        if (group.some(({ resource }) => {
          const current = getRuntime()?.getMseTrack(tabId, resource.id)
          return !current || current.mseWriteFailure
        })) continue
        const files = group.map(track => extractedByKey.get(track.key))
        const audio = files.find(file => file?.streamType === 'audio')
        const video = files.find(file => file?.streamType === 'video')
        let savedAll = true
        if (group.length === 2 && group[0]?.resource.mseGroupId
          && audio && video && !files.some(file => file?.mseReinitialized && !file.mseExportOffset) && await stagePair(video, audio)) {
          downloaded = true
        } else {
          for (const file of files) {
            if (!file) {
              savedAll = false
              continue
            }
            try {
              throwIfAborted()
              await stageResource(file, deriveEmbeddedBrowserExtractedResourceOutputFileName(file.fileName))
              downloaded = true
            } catch (error) {
              if (isEmbeddedBrowserAbortError(error)) throw error
              savedAll = false
              runtimeLogger.warn('embedded browser MSE resource staging failed', { error: String(error), resourceKey: file.resourceKey, tabId })
            }
          }
        }
        throwIfAborted()
        if (savedAll && !options.checkpoint) await acknowledgeSavedMseTracks(view, files.filter((file): file is EmbeddedBrowserExtractedResourceFile => Boolean(file)), options.periodic)
      }
      throwIfAborted()
      return downloaded
    } finally {
      await releaseMseSnapshots(extractedResources)
    }
  }

  async function runEmbeddedBrowserMseDownloadTask(
    tabId: string,
    view: WebContentsView,
    options: { checkpoint?: number; periodic?: boolean; triggerKey?: string } = {},
  ) {
    return runRegisteredEmbeddedBrowserTransfer(
      tabId,
      (signal) => downloadEmbeddedBrowserMseResourcesToDownloads(tabId, view, {
        ...options,
        signal,
      }),
      'mse-download',
    )
  }

  return runEmbeddedBrowserMseDownloadTask
}

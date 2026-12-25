import { shell } from 'electron'
import path from 'node:path'
import { readFile } from 'node:fs/promises'
import { getTranslator, DEFAULT_LOCALE, type AppLocale } from '../../../../src/shared/i18n'
import { createBufferedTrackPreviewScript } from '../../embeddedBrowserResourcePageBridge'
import { runEmbeddedBrowserResourceProbeAction } from '../../embeddedBrowserResourceActionService'
import { runtimeLogger } from '../../../runtimeLogger'
import type { EmbeddedBrowserExtractedResourceFile } from '../../embeddedBrowserResourceMergeService'
import { type CaptureFrames, getEmbeddedBrowserFrameList } from './capture-frames'

type PageFiles = Pick<CaptureFrames,
  'withEmbeddedBrowserView' | 'extractEmbeddedBrowserMseResourceFromFrames'
  | 'extractEmbeddedBrowserResourceFromFrames' | 'releaseMseSnapshots'>

export function createPageResources(
  files: PageFiles,
  resolveKey: (tabId: string, resourceId: string) => string | null | undefined,
  save: (tabId: string, payload: { resourceId: string }) => Promise<{ ok: boolean }>,
  locale: (tabId: string) => AppLocale | undefined,
  lastUrl: (tabId: string) => string | undefined,
) {
  const msePreviewExpiryTimers = new Set<ReturnType<typeof setTimeout>>()

  function previewLabels(tabId: string) {
    const t = getTranslator(locale(tabId) || DEFAULT_LOCALE)
    return { closeLabel: t('capture.preview.close'), errorLabel: t('capture.card.previewFailed') }
  }

  function schedulePreviewExpiry(resource: EmbeddedBrowserExtractedResourceFile) {
    // No player-close callback exists for a system application. Give
    // it time to read/seek, then release even if OmniFlow stays open.
    const timer = setTimeout(() => {
      msePreviewExpiryTimers.delete(timer)
      void files.releaseMseSnapshots([resource])
    }, 12 * 60 * 60 * 1000)
    timer.unref()
    msePreviewExpiryTimers.add(timer)
  }

  async function runPageAction(tabId: string, resourceId: string, action: 'openResource' | 'exportResource') {
    const resolvedResourceKey = resolveKey(tabId, resourceId)
    if (!resolvedResourceKey) return false
    const buffered = resolvedResourceKey.startsWith('mse-stream:')
    if (buffered && action === 'exportResource') return (await save(tabId, { resourceId })).ok
    return files.withEmbeddedBrowserView(tabId, async view => {
      try {
        if (buffered) {
          const resource = await files.extractEmbeddedBrowserMseResourceFromFrames(
            String(tabId || '').trim(), view, resolvedResourceKey, 'original',
          )
          if (resource?.base64) {
            const script = createBufferedTrackPreviewScript({ ...resource, base64: resource.base64 }, previewLabels(tabId))
            return Boolean(await view.webContents.executeJavaScript(script, true))
          }
          if (resource && 'filePath' in resource && resource.filePath) {
            let opened = false
            try {
              if (path.extname(resource.filePath) === '.bin') return false
              opened = !(await shell.openPath(resource.filePath))
              return opened
            } finally {
              if (!opened) await files.releaseMseSnapshots([resource])
              else if (resource.mseSnapshotLeaseId) schedulePreviewExpiry(resource)
            }
          }
          return false
        }
        const frames = getEmbeddedBrowserFrameList(view)
        if (!frames.length) {
          return await runEmbeddedBrowserResourceProbeAction(
            (script) => view.webContents.executeJavaScript(script, true),
            action,
            resolvedResourceKey,
          )
        }
        const results = await Promise.all(frames.map(async (frame) => {
          try {
            return await runEmbeddedBrowserResourceProbeAction(
              (script) => frame.executeJavaScript(script, true),
              action,
              resolvedResourceKey,
            )
          } catch {
            return false
          }
        }))
        return results.some(Boolean)
      } catch (error) {
        runtimeLogger.warn('embedded browser resource probe action failed', {
          action,
          error: error instanceof Error ? error.message : String(error),
          resourceId: String(resourceId || '').trim(),
          tabId: String(tabId || '').trim(),
          url: view.webContents.getURL() || lastUrl(String(tabId || '').trim()) || '',
        })
        return false
      }
    }).then((result) => Boolean(result))
  }

  async function handleReadResource(tabId: string, resourceId: string) {
    const resolvedResourceKey = resolveKey(tabId, resourceId)
    if (!resolvedResourceKey) return null
    return files.withEmbeddedBrowserView(tabId, async (view) => {
      const snapshots: EmbeddedBrowserExtractedResourceFile[] = []
      try {
        const resource = await files.extractEmbeddedBrowserResourceFromFrames(String(tabId || '').trim(), view, resolvedResourceKey)
        if (!resource) {
          return null
        }
        snapshots.push(resource)
        if (typeof resource.base64 === 'string') {
          return {
            base64: resource.base64,
            fileName: resource.fileName,
            manifestBaseUrl: 'manifestBaseUrl' in resource ? resource.manifestBaseUrl : undefined,
            pageUrl: view.webContents.getURL(),
            mimeType: resource.mimeType,
            streamType: resource.streamType,
          }
        }
        if (!('filePath' in resource) || !resource.filePath) {
          return null
        }
        const fileBuffer = await readFile(resource.filePath)
        return {
          base64: fileBuffer.toString('base64'),
          fileName: resource.fileName,
          pageUrl: view.webContents.getURL(),
          mimeType: resource.mimeType,
          streamType: resource.streamType,
        }
      } catch (error) {
        runtimeLogger.warn('embedded browser resource read failed', {
          error: error instanceof Error ? error.message : String(error),
          resourceId: String(resourceId || '').trim(),
          tabId: String(tabId || '').trim(),
          url: view.webContents.getURL() || lastUrl(String(tabId || '').trim()) || '',
        })
        return null
      } finally {
        await files.releaseMseSnapshots(snapshots)
      }
    })
  }

  return {
    handleOpenResource: (tabId: string, resourceId: string) => runPageAction(tabId, resourceId, 'openResource'),
    handleExportResource: (tabId: string, resourceId: string) => runPageAction(tabId, resourceId, 'exportResource'),
    handleReadResource,
    dispose() {
      for (const timer of msePreviewExpiryTimers) clearTimeout(timer)
      msePreviewExpiryTimers.clear()
    },
  }
}

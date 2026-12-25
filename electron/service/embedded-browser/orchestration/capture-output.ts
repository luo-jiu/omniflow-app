import path from 'node:path'
import { access, mkdir } from 'node:fs/promises'
import { app, type BrowserWindow, dialog } from 'electron'
import { runtimeLogger } from '../../../runtimeLogger'
import type { EmbeddedBrowserExtractedResourceFile } from '../../embeddedBrowserResourceMergeService'
import { saveEmbeddedBrowserExtractedResourceFile } from '../../embeddedBrowserResourceFileSaveService'
import { StreamingTransfer } from '../processing/streaming-transfer'
import { getDesktopMediaOutputStore, type StagedOutputLeaseStore } from '../processing/staged-output-lease'
import { publishStagedOutput } from '../processing/staged-output-publisher'
import { createEmbeddedBrowserAbortError, runRegisteredEmbeddedBrowserTransfer } from './embedded-browser-transfer'

export function sanitizeEmbeddedBrowserOutputFileName(input: string) {
  return String(input || '')
    .trim()
    .replace(/[\\/:*?"<>|]+/g, '_')
    || 'download'
}

async function deriveEmbeddedBrowserPreferredOutputPath(
  directoryPath: string,
  fileName: string,
) {
  const normalizedDirectory = path.resolve(String(directoryPath || '').trim())
  if (!normalizedDirectory) {
    throw new Error('无效的输出目录')
  }
  await mkdir(normalizedDirectory, { recursive: true })
  const parsedName = path.parse(sanitizeEmbeddedBrowserOutputFileName(fileName))
  const extension = parsedName.ext || ''
  const baseName = parsedName.name || parsedName.base || 'download'

  for (let attempt = 0; attempt < 5000; attempt += 1) {
    const suffix = attempt === 0 ? '' : ` (${attempt})`
    const candidatePath = path.join(normalizedDirectory, `${baseName}${suffix}${extension}`)
    const exists = await access(candidatePath)
      .then(() => true)
      .catch(() => false)
    if (!exists) {
      return candidatePath
    }
  }
  return path.join(normalizedDirectory, `${baseName}-${Date.now()}${extension}`)
}

export function savingToDirectory(payload: { outputDirectoryPath?: string; useSystemSaveDialog?: boolean }) {
  return payload.useSystemSaveDialog === false || Boolean(payload.outputDirectoryPath?.trim())
}

export function deriveEmbeddedBrowserDirectFileName(url: string, fallbackName: string) {
  try {
    const fileName = decodeURIComponent(path.basename(new URL(url).pathname)).trim()
    if (fileName) {
      return sanitizeEmbeddedBrowserOutputFileName(fileName)
    }
  } catch {
    // Fall through to fallback.
  }
  return sanitizeEmbeddedBrowserOutputFileName(fallbackName)
}

export type CaptureOutput = ReturnType<typeof createCaptureOutput>

export function createCaptureOutput(browserWindowForTab: (tabId: string) => BrowserWindow | null) {
  const embeddedBrowserStreamingTransfer = new StreamingTransfer()
  let embeddedBrowserStagedOutputLeaseStore: StagedOutputLeaseStore | null = null

  function getEmbeddedBrowserStagedOutputLeaseStore() {
    if (!embeddedBrowserStagedOutputLeaseStore) {
      embeddedBrowserStagedOutputLeaseStore = getDesktopMediaOutputStore(app.getPath('userData'))
      void embeddedBrowserStagedOutputLeaseStore.ensureReady().catch((error) => {
        runtimeLogger.warn('embedded browser staged output lease reap failed', {
          error: error instanceof Error ? error.message : String(error),
        })
      })
    }
    return embeddedBrowserStagedOutputLeaseStore
  }

  function disposeStagedOutput() {
    return embeddedBrowserStagedOutputLeaseStore?.dispose().catch((error) => {
      runtimeLogger.warn('embedded browser staged output lease shutdown cleanup failed', {
        error: error instanceof Error ? error.message : String(error),
      })
    })
  }

  async function resolveEmbeddedBrowserOutputPath(tabId: string, payload: {
    defaultFileName: string
    filters?: Array<{ extensions: string[]; name: string }>
    outputDirectoryPath?: string
    useSystemSaveDialog?: boolean
  }): Promise<string | null> {
    const defaultFileName = sanitizeEmbeddedBrowserOutputFileName(payload.defaultFileName)
    const preferredDirectory = String(payload.outputDirectoryPath || '').trim()
    if (savingToDirectory(payload)) {
      const targetDirectory = preferredDirectory || app.getPath('downloads')
      return deriveEmbeddedBrowserPreferredOutputPath(targetDirectory, defaultFileName)
    }

    const targetWindow = browserWindowForTab(tabId)
    if (!targetWindow || targetWindow.isDestroyed()) return null
    const saveDialogOptions = {
      defaultPath: path.join(app.getPath('downloads'), defaultFileName),
      filters: payload.filters,
      showsTagField: false,
    }
    const saveResult = await dialog.showSaveDialog(targetWindow, saveDialogOptions)
    if (saveResult.canceled || !saveResult.filePath) {
      return null
    }
    return saveResult.filePath
  }

  async function publishEmbeddedBrowserExtractedResource(
    tabId: string,
    resource: EmbeddedBrowserExtractedResourceFile,
    targetPath: string,
    purpose: string,
    requestId?: string,
  ) {
    return runRegisteredEmbeddedBrowserTransfer(tabId, async (signal, taskId) => {
      const published = await publishStagedOutput({
        fileName: path.basename(targetPath),
        mimeType: resource.mimeType,
        ownerTaskId: taskId,
        purpose,
        store: getEmbeddedBrowserStagedOutputLeaseStore(),
        targetPath,
        write: async (stagedPath) => {
          if (signal.aborted) {
            throw createEmbeddedBrowserAbortError()
          }
          await saveEmbeddedBrowserExtractedResourceFile(resource, stagedPath, { signal })
          if (signal.aborted) {
            throw createEmbeddedBrowserAbortError()
          }
        },
      })
      return published.outputPath
    }, undefined, requestId)
  }

  return {
    resolveEmbeddedBrowserOutputPath, publishEmbeddedBrowserExtractedResource,
    embeddedBrowserStreamingTransfer, getEmbeddedBrowserStagedOutputLeaseStore, disposeStagedOutput,
  }
}

import { app } from 'electron'
import { rmdir } from 'node:fs/promises'
import path from 'node:path'
import type {
  EmbeddedBrowserHlsTaskEventInput,
  EmbeddedBrowserHlsPlanDownloadPayload,
} from '../../embeddedBrowserMainTypes'
import type { EmbeddedBrowserTabOwners } from '../../embeddedBrowserTabOwners'
import { resolveTempImportStagingRoot } from '../../stagedFilePolicy'
import type { CaptureSaveOutput } from '../processing/capture-save-output'
import type { CaptureStreamUploads } from '../processing/capture-stream-upload'
import type { HlsLiveCapture } from '../processing/hls-live-capture'
import {
  createEmbeddedBrowserHlsHostLifecycle,
  EmbeddedBrowserHlsSessionOwner,
} from '../processing/hls-session-owner'
import type { ManifestHost } from './manifest-output'

export type HlsDelivery = {
  tabOwners: Pick<EmbeddedBrowserTabOwners, 'get' | 'origin'>
  uploads: Pick<CaptureStreamUploads, 'run'>
  forgetDownload: (requestId: string) => void
}

export type HlsPlan = EmbeddedBrowserHlsPlanDownloadPayload['plan']

export type HlsRetry = {
  captureOutput?: CaptureSaveOutput
  uniqueName: boolean
  onDiscard?: () => Promise<void>
  audioPlan?: HlsPlan
  failedFragments: number[]
  ffmpegPath?: string
  manualKeyBase64?: string
  outputPath: string
  plan: HlsPlan
  resourceId?: string
  requestId: string
  tabId: string
  workDirectoryPath: string
}

export type HlsRecording = {
  uniqueName: boolean
  ffmpegPath?: string
  manifestUrl: string
  outputPath: string
  recorder: HlsLiveCapture
  ffprobePath?: string
  onDiscard?: () => Promise<void>
  stopping?: boolean
  requestId: string
  tabId: string
  workDirectoryPath?: string
}

export type HlsSessions = ReturnType<typeof createHlsSessions>

export function createHlsSessions(host: ManifestHost, delivery: HlsDelivery) {
  const owner = new EmbeddedBrowserHlsSessionOwner<HlsRetry, HlsRecording>()
  const lifecycle = createEmbeddedBrowserHlsHostLifecycle(owner)

  function emit(payload: EmbeddedBrowserHlsTaskEventInput) {
    const snapshot = owner.recordTaskEvent(payload)
    if (snapshot) host.sendTaskEvent(snapshot.tabId, 'embedded-browser:hls-task', snapshot)
  }

  async function clearRetry(filter: Parameters<typeof owner.clearRetry>[0]) {
    await owner.clearRetry(filter)
  }

  async function releaseDestination(renderer: Electron.WebContents | undefined | null, tabId: string, requestId: string, directory: string) {
    if (path.dirname(directory) === resolveTempImportStagingRoot(app.getPath('temp')) && /^job-/.test(path.basename(directory))) {
      await rmdir(directory).catch(() => undefined)
    }
    if (renderer && delivery.tabOwners.origin(tabId)?.sender === renderer) {
      host.sendTaskEvent(tabId, 'embedded-browser:hls-retry-released', { requestId, tabId })
    }
  }

  return { owner, lifecycle, emit, clearRetry, releaseDestination }
}

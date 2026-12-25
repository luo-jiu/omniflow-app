import { createHash } from 'node:crypto'
import type { HlsSaveMode } from '../../../../src/shared/browser-transfer-buffer'
import type {
  EmbeddedBrowserHlsDownloadPayload,
  EmbeddedBrowserHlsTrackMergePayload,
  EmbeddedBrowserHlsTrackMergeResponse,
  EmbeddedBrowserHlsDownloadResponse,
} from '../../embeddedBrowserMainTypes'
import { isServiceWorkerTimingResource } from '../contracts/captured-resource'
import {
  resolveHlsCapturedMediaPlan,
  resolveHlsManifestAuthority,
  resolveHlsTrackAuthorities,
} from '../integrations/hls-manifest-authority'
import type { CaptureSaveOutput } from '../processing/capture-save-output'
import { resolveHlsMediaSelection, projectHlsFragmentListTrack } from '../processing/hls-media-selection'
import { HlsPreviewSessions } from '../processing/hls-preview'
import { isEmbeddedBrowserAbortError, runRegisteredEmbeddedBrowserTransfer } from './embedded-browser-transfer'
import { createHlsPlanDownload } from './hls-plan'
import { createHlsRecording } from './hls-recording'
import { createHlsRetry } from './hls-retry'
import { type HlsDelivery, createHlsSessions } from './hls-sessions'
import type { ManifestHost } from './manifest-output'

type HlsPreviewPage = {
  readResource: (tabId: string, resourceId: string) => Promise<{ base64?: string } | null | undefined>
  getPageUrl: (tabId: string) => string | undefined
}

export function createHlsOperations(host: ManifestHost, delivery: HlsDelivery, page: HlsPreviewPage) {
  const sessions = createHlsSessions(host, delivery)
  const { owner, emit } = sessions
  const hlsPreviews = new HlsPreviewSessions()
  const handleEmbeddedBrowserHlsPlanDownload = createHlsPlanDownload(host, delivery, sessions)
  const retryEmbeddedBrowserHlsPlanFailedFragments = createHlsRetry(host, delivery, sessions)
  const recording = createHlsRecording(host, delivery, sessions, readCapturedHlsSelection)

  async function openHlsPreview(tabId: string, resourceId: string) {
    const snapshot = host.capture()?.getSnapshot(tabId)
    const resource = snapshot?.status === 'active' && snapshot.resources.find(item => item.id === resourceId)
    if (!resource || resource.kind !== 'manifest' || isServiceWorkerTimingResource(resource)
      || (resource.method && resource.method.toUpperCase() !== 'GET')) throw new Error('HLS_CAPTURE_EXPIRED')
    const pageKey = host.capture()?.resolvePageResourceKey(tabId, resourceId)
    const hasAuthority = () => pageKey
      ? host.capture()?.resolvePageResourceKey(tabId, resourceId) === pageKey
      : !!host.capture()?.access.redeem({ tabId, resourceId, purpose: 'resource-inspection' })
    if (!hasAuthority()) throw new Error('HLS_CAPTURE_EXPIRED')
    const capturedFetch = host.capturedFetch(tabId, resourceId, true)
    return hlsPreviews.open(tabId, resource.url, async (url, init) => {
      if (url === resource.url && pageKey) {
        const result = await page.readResource(tabId, resourceId)
        if (!result?.base64 || result.base64.length > 6 * 1024 * 1024) throw new Error('HLS_INVALID_PLAYLIST')
        const response = new Response(Buffer.from(result.base64, 'base64'))
        const baseUrl = /^https?:/i.test(url) ? url : page.getPageUrl(tabId)
        if (baseUrl) Object.defineProperty(response, 'url', { value: baseUrl })
        return response
      }
      return capturedFetch(url, init)
    }, hasAuthority)
  }

  async function readCapturedHlsSelection(tabId: string, payload: EmbeddedBrowserHlsDownloadPayload, signal?: AbortSignal) {
    const authority = resolveHlsManifestAuthority(host.capture()?.access || null, { resourceId: payload.resourceId, tabId })
    if (!authority) throw new Error('HLS_CAPTURE_EXPIRED')
    return resolveHlsMediaSelection({
      audioRenditionUrl: payload.audioRenditionUrl,
      fetch: host.capturedFetch(tabId, authority.resourceId),
      manifestUrl: authority.manifestUrl,
      segmentQuery: payload.segmentQuery,
      signal,
      variantUrl: payload.variantUrl,
    })
  }

  async function inspectEmbeddedBrowserHlsSelection(tabId: string, payload: EmbeddedBrowserHlsDownloadPayload) {
    try {
      const { video, audio } = await runRegisteredEmbeddedBrowserTransfer(tabId, signal => readCapturedHlsSelection(tabId, payload, signal))
      const tracks = [projectHlsFragmentListTrack('primary', video)]
      if (audio) tracks.push(projectHlsFragmentListTrack('audio', audio))
      return { isLive: video.isLive || Boolean(audio?.isLive), durationSeconds: video.durationSeconds, tracks }
    } catch (error) {
      return { error: error instanceof Error ? error.message : String(error) }
    }
  }

  const quickHlsSaves = new Map<string, Promise<EmbeddedBrowserHlsDownloadResponse>>()
  function runQuickHlsSave(tabId: string, requestId: string, run: () => Promise<EmbeddedBrowserHlsDownloadResponse>) {
    const key = JSON.stringify([tabId, requestId])
    const active = quickHlsSaves.get(key)
    if (active) return active
    const task = run().finally(() => quickHlsSaves.delete(key))
    quickHlsSaves.set(key, task)
    return task
  }

  function downloadEmbeddedBrowserHlsResource(tabId: string, payload: EmbeddedBrowserHlsDownloadPayload) {
    if (payload.requestId) return saveCapturedHlsResource(tabId, payload)
    const authority = resolveHlsManifestAuthority(host.capture()?.access || null, { resourceId: payload.resourceId, tabId })
    if (!authority) {
      return Promise.resolve({ ok: false, error: 'HLS_CAPTURE_EXPIRED' } satisfies EmbeddedBrowserHlsDownloadResponse)
    }
    const destination = [tabId, payload.resourceId, payload.outputDirectoryPath, payload.suggestedFileName,
      payload.variantUrl, payload.audioRenditionUrl, payload.segmentQuery, payload.useSystemSaveDialog]
    const requestId = 'hls-save-' + createHash('sha256').update(JSON.stringify(destination)).digest('hex')
    return runQuickHlsSave(tabId, requestId, async () => {
      if (owner.getRetry(requestId, tabId)) {
        return retryEmbeddedBrowserHlsPlanFailedFragments(tabId, { requestId })
      }
      const previousRevision = owner.listTaskSnapshots({ tabId, requestId })[0]?.revision
      const result = await saveCapturedHlsResource(tabId, { ...payload, requestId })
      // Manifest resolution and tool discovery can fail before any fragment task exists.
      if (!result.ok && !result.cancelled && delivery.tabOwners.get(tabId)
          && owner.listTaskSnapshots({ tabId, requestId })[0]?.revision === previousRevision) {
        owner.clearTaskSnapshots({ tabId, requestId })
        emit({
          canRetry: false, displayName: payload.suggestedFileName, error: result.error,
          manifestUrl: authority.manifestUrl, mode: 'local-plan', requestId, stage: 'error', status: 'error', tabId,
        })
      }
      return result
    })
  }

  async function saveCapturedHlsResource(
    tabId: string,
    payload: EmbeddedBrowserHlsDownloadPayload,
    captureOutput?: CaptureSaveOutput,
    hlsMode?: HlsSaveMode,
  ): Promise<EmbeddedBrowserHlsDownloadResponse> {
    try {
      captureOutput?.signal.throwIfAborted()
      const { video, audio } = await runRegisteredEmbeddedBrowserTransfer(tabId,
        signal => readCapturedHlsSelection(tabId, payload, signal), undefined, captureOutput?.requestId)
      captureOutput?.signal.throwIfAborted()
      if (video.isLive || audio?.isLive) return { ok: false, error: 'HLS_LIVE_RECORDING_REQUIRED' }
      if (audio && payload.manualKeyBase64) return { ok: false, error: 'HLS_DUAL_ADVANCED' }
      return handleEmbeddedBrowserHlsPlanDownload(tabId, { ...payload, plan: video }, audio, captureOutput, hlsMode)
    } catch (error) {
      if (isEmbeddedBrowserAbortError(error)) return { cancelled: true, ok: false }
      return { ok: false, error: error instanceof Error ? error.message : String(error) }
    }
  }

  async function downloadEmbeddedBrowserHlsTracksResource(
    tabId: string,
    payload: EmbeddedBrowserHlsTrackMergePayload,
  ): Promise<EmbeddedBrowserHlsTrackMergeResponse> {
    const access = host.capture()?.access || null
    const authorities = resolveHlsTrackAuthorities(access, { ...payload, tabId })
    if (!authorities) return { ok: false, error: '视频或音轨 manifest 未被当前页面捕捉，或捕捉记录已过期' }
    if (payload.sourceResourceId) {
      return downloadEmbeddedBrowserHlsResource(tabId, {
        ...payload,
        audioRenditionUrl: authorities.audio.manifestUrl,
        resourceId: payload.sourceResourceId,
        variantUrl: authorities.video.manifestUrl,
      })
    }
    try {
      const [video, audio] = await runRegisteredEmbeddedBrowserTransfer(tabId, signal => Promise.all([
        resolveHlsCapturedMediaPlan(access, { ...payload, resourceId: authorities.video.resourceId, signal, tabId }),
        resolveHlsCapturedMediaPlan(access, { ...payload, resourceId: authorities.audio.resourceId, signal, tabId }),
      ]))
      if (!video || !audio) return { ok: false, error: '视频或音轨 manifest 捕捉资源已过期' }
      if (video.plan.isLive || audio.plan.isLive) return { ok: false, error: 'HLS_LIVE_RECORDING_REQUIRED' }
      return handleEmbeddedBrowserHlsPlanDownload(tabId, {
        ...payload, resourceId: authorities.video.resourceId, plan: video.plan,
      }, audio.plan)
    } catch (error) {
      if (isEmbeddedBrowserAbortError(error)) return { cancelled: true, ok: false }
      return { ok: false, error: error instanceof Error ? error.message : String(error) }
    }
  }

  const tasks: Pick<typeof owner, 'hasDocumentWork' | 'listTaskSnapshots'> = owner
  const previews: Pick<HlsPreviewSessions, 'read' | 'release' | 'hasTab'> = hlsPreviews
  return {
    embeddedBrowserHlsSessionOwner: tasks,
    embeddedBrowserHlsHostLifecycle: sessions.lifecycle,
    clearEmbeddedBrowserHlsRetrySessions: sessions.clearRetry,
    hlsPreviews: previews,
    openHlsPreview,
    inspectEmbeddedBrowserHlsSelection,
    runQuickHlsSave,
    downloadEmbeddedBrowserHlsResource,
    saveCapturedHlsResource,
    downloadEmbeddedBrowserHlsTracksResource,
    handleEmbeddedBrowserHlsPlanDownload,
    retryEmbeddedBrowserHlsPlanFailedFragments,
    ...recording,
  }
}

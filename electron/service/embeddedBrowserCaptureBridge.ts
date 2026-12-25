import { fetchUncapturedHlsPreviewUrl } from './embedded-browser/processing/hls-preview'
import type { WebContentsView } from 'electron'
import { runtimeLogger } from '../runtimeLogger'
import { getEmbeddedBrowserSession } from './embeddedBrowserService'
import { listEmbeddedBrowserCaptureSettings } from './embedded-browser/integrations/capture-settings-store'
import { EmbeddedBrowserCaptureRuntime, type EmbeddedBrowserCaptureRuntimeOptions } from './embedded-browser/orchestration/embedded-browser-capture-runtime'
import { compileOmniFlowCaptureSettings } from './embedded-browser/capture/policy/omniflow-capture-policy'
import type { ResourceStateChange } from './embedded-browser/contracts/captured-resource'
import type { EmbeddedBrowserFragmentFetch } from './embedded-browser/cat-catch-port/processing/transfer-engine'
import type { MseSpoolStore } from './embedded-browser/processing/mse-spool'
import { authorizeMseControlPayload, queueMseTrackFlush } from './embedded-browser/capture/adapters/mse-main-relay'
import type { createMseQueues } from './embedded-browser/orchestration/mse-queues'

type ProbeActions = {
  runtime(): EmbeddedBrowserCaptureRuntime | null
  getView(tabId: string): WebContentsView | null
  pageTitle(tabId: string): string | undefined
  refreshPlayer(tabId: string, view: WebContentsView): void
  requestActivity: EmbeddedBrowserCaptureRuntimeOptions['onRequestActivity']
  emitChange(change: ResourceStateChange): void
}

type MseQueue = Pick<ReturnType<typeof createMseQueues>, 'enqueueEmbeddedBrowserMseControl' | 'pendingMseWrites' | 'enqueueMseSave' | 'clearEmbeddedBrowserMseSpoolFiles'>

export function createBrowserCaptureRuntime(
  browserSession: ReturnType<typeof getEmbeddedBrowserSession>,
  probe: ProbeActions,
  spool: MseSpoolStore,
  queue: MseQueue,
  save: (tabId: string, options: { periodic: boolean; checkpoint?: number; triggerKey: string }) => Promise<unknown>,
) {
  return new EmbeddedBrowserCaptureRuntime({
    onRequestActivity: probe.requestActivity,
    resourceStateOptions: { getPageTitle: probe.pageTitle },
    captureSettings: compileOmniFlowCaptureSettings(
      listEmbeddedBrowserCaptureSettings(),
    ),
    emitChange: probe.emitChange,
    fetch: (url, init) => browserSession.fetch(url, init),
    onProbeControlPayload: (tabId, payload) => {
      if (payload.event === 'mse-player-change') {
        const view = probe.getView(tabId)
        if (view) probe.refreshPlayer(tabId, view)
        return
      }
      const controlPayload = authorizeMseControlPayload({
        payload,
        resolveResourceKey: (currentTabId, resourceKey) => (
          probe.runtime()?.resolvePageResourceKey(currentTabId, resourceKey) || null
        ),
        tabId,
      })
      if (!controlPayload) {
        runtimeLogger.warn('embedded browser MSE control payload rejected', {
          event: typeof payload.event === 'string' ? payload.event : '',
          resourceKey: typeof payload.resourceKey === 'string' ? payload.resourceKey : '',
          tabId,
        })
        return
      }
      const runtime = probe.runtime()
      if (!runtime) return
      if (controlPayload.event === 'mse-flush') {
        void queueMseTrackFlush(runtime, spool, tabId, controlPayload,
          write => queue.enqueueEmbeddedBrowserMseControl(tabId, write),
          failure => runtimeLogger.warn('embedded browser MSE spool append failed', { ...failure, resourceKey: controlPayload.resourceKey, tabId }),
        )
        return
      }
      if (controlPayload.event === 'mse-complete' || controlPayload.event === 'mse-save') {
        const track = runtime.getMseTrack(tabId, controlPayload.resourceKey)
        if (!track || track.mseWriteFailure) return
        // Export may wait for a newer flush or run FFmpeg. Neither should
        // block the append queue that has to satisfy that very snapshot.
        const pendingWrites = queue.pendingMseWrites(tabId)
        void queue.enqueueMseSave(tabId, async () => {
          await pendingWrites
          const current = runtime.getMseTrack(tabId, track.id)
          if (!current || current.mseWriteFailure) return
          await save(tabId, {
            periodic: controlPayload.event === 'mse-save',
            checkpoint: controlPayload.checkpoint,
            triggerKey: controlPayload.resourceKey,
          })
        }).catch((error) => {
          runtimeLogger.warn('embedded browser MSE automatic save failed', { error: String(error), tabId, resourceKey: controlPayload.resourceKey })
        })
        return
      }
      if (controlPayload.event === 'mse-reset') {
        if (controlPayload.removed) probe.runtime()?.removeMseTrack(tabId, controlPayload.resourceKey)
        void queue.enqueueEmbeddedBrowserMseControl(tabId, async () => {
          await queue.clearEmbeddedBrowserMseSpoolFiles({
            resourceKey: controlPayload.resourceKey,
            tabId,
          })
        })
      }
    },
    onProbeError: (tabId, error) => {
      runtimeLogger.warn('embedded browser resource probe payload rejected', {
        error: error instanceof Error ? error.message : String(error),
        tabId,
      })
    },
    pageUrlPolicy: { damn: true },
    webRequest: browserSession.webRequest,
  })
}

export function createBrowserResourceFetch(getRuntime: () => EmbeddedBrowserCaptureRuntime | null) {
  function createEmbeddedBrowserCapturedResourceFetch(tabId: string, seedResourceId?: string, preview = false): EmbeddedBrowserFragmentFetch {
    const browserSession = getEmbeddedBrowserSession()
    const normalizedSeedResourceId = String(seedResourceId || '').trim()
    return async (input, init) => {
      const resourceUrl = String(input || '').trim()
      // A web manifest may refer to inline media, but cannot authorize a local file or app protocol.
      if (!/^(?:https?:\/\/|data:|blob:)/i.test(resourceUrl)) return new Response(null, { status: 400 })
      const captureRuntime = getRuntime()
      let resourceId = captureRuntime?.resolveResourceIdByUrl(tabId, resourceUrl)
      if (!resourceId && normalizedSeedResourceId && captureRuntime) {
        const seedGrant = captureRuntime.access.redeem({
          purpose: 'resource-download',
          resourceId: normalizedSeedResourceId,
          tabId,
        })
        if (seedGrant?.resource.url === resourceUrl) {
          resourceId = normalizedSeedResourceId
        }
      }
      if (resourceId && captureRuntime) {
        const range = new Headers(init?.headers).get('range') || undefined
        if (preview) {
          const capturedMethod = captureRuntime.access.redeem({ purpose: 'resource-download', resourceId, tabId })?.resource.method
          if (capturedMethod && capturedMethod.toUpperCase() !== 'GET') return new Response(null, { status: 405 })
        }
        const accessResult = await captureRuntime.access.fetch({
          cache: init?.cache,
          mediaPreview: preview,
          purpose: 'resource-download',
          range,
          resourceId,
          signal: init?.signal || undefined,
          tabId,
        })
        if (preview && !accessResult.response.url) Object.defineProperty(accessResult.response, 'url', { value: accessResult.finalUrl })
        return accessResult.response
      }
      if (preview) return fetchUncapturedHlsPreviewUrl(resourceUrl, init || {}, (url, options) => browserSession.fetch(url, options))
      const fallbackHeaders = new Headers()
      const rendererHeaders = new Headers(init?.headers)
      for (const headerName of ['accept', 'range']) {
        const headerValue = rendererHeaders.get(headerName)
        if (headerValue) {
          fallbackHeaders.set(headerName, headerValue)
        }
      }
      return browserSession.fetch(input, {
        ...init,
        headers: fallbackHeaders,
      })
    }
  }
  return createEmbeddedBrowserCapturedResourceFetch
}

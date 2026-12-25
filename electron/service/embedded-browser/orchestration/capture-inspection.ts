import type { WebContentsView } from 'electron'
import type { EmbeddedBrowserCaptureRuntime } from './embedded-browser-capture-runtime'
import type { EmbeddedBrowserFragmentFetch } from '../cat-catch-port/processing/transfer-engine'
import { isHlsResource, getCapturedTrackRole, isServiceWorkerTimingResource } from '../contracts/captured-resource'
import { probeCapturedVideoSize } from '../processing/captured-video-size'
import { DEFAULT_MAX_INSPECTION_BYTES, projectPageBlobPreview } from '../integrations/captured-resource-inspection'
import { readEmbeddedBrowserPageBlob } from '../../embeddedBrowserPageDragService'
import { runRegisteredEmbeddedBrowserTransfer } from './embedded-browser-transfer'

export function createCaptureInspection(
  getRuntime: () => Pick<EmbeddedBrowserCaptureRuntime, 'access' | 'getSnapshot' | 'resolvePageResourceKey' | 'inspection'> | null,
  getView: (tabId: string) => WebContentsView | null,
  previewFetch: (tabId: string, resourceId: string) => EmbeddedBrowserFragmentFetch,
) {
  async function probeEmbeddedBrowserVideoSize(tabId: string, resourceId: string, requestId: string) {
    const runtime = getRuntime()
    if (!runtime || typeof requestId !== 'string' || !requestId || requestId.length > 128) return null
    const access = { tabId, resourceId, purpose: 'resource-inspection' as const }
    const resource = runtime.access.redeem(access)?.resource
    if (!resource || resource.source !== 'network' || (resource.method && resource.method.toUpperCase() !== 'GET')) return null
    const playlist = isHlsResource(resource)
    const role = getCapturedTrackRole(resource)
    if (!playlist && (role === 'audio' || (role !== 'video' && resource.kind !== 'media'))) return null

    const fetchChild = previewFetch(tabId, resourceId)
    return runRegisteredEmbeddedBrowserTransfer(tabId, async signal => {
      const stillOwned = () => runtime.access.redeem(access)?.resource.url === resource.url
      const size = await probeCapturedVideoSize({
        url: resource.url, playlist, signal,
        fetch: async (url, init) => {
          if (!stillOwned()) throw new Error('CAPTURE_PREVIEW_EXPIRED')
          if (url !== resource.url) return fetchChild(url, init)
          const response = await runtime.access.fetch({
            ...access, mediaPreview: true, cache: init.cache, signal: init.signal || undefined,
            range: new Headers(init.headers).get('range') || undefined,
          })
          if (!response.response.url) Object.defineProperty(response.response, 'url', { value: response.finalUrl })
          return response.response
        },
      })
      return !signal.aborted && stillOwned() ? size : null
    }, 'capture-inline-preview', requestId)
  }

  async function inspectEmbeddedBrowserCapturedResource(
    tabId: string,
    resourceId: string,
    encoding: 'base64' | 'utf8',
    previewRequestId?: string,
  ) {
    const runtime = getRuntime()
    if (!runtime) throw new Error('资源捕捉尚未初始化')
    if (!previewRequestId) return runtime.inspection.inspect({ encoding, resourceId, tabId })
    return runRegisteredEmbeddedBrowserTransfer(tabId, async signal => {
      const snapshot = runtime.getSnapshot(tabId)
      const resource = snapshot?.status === 'active' && snapshot.resources.find(item => item.id === resourceId)
      if (!resource || isServiceWorkerTimingResource(resource) || (resource.method && resource.method.toUpperCase() !== 'GET')) {
        throw new Error('CAPTURE_PREVIEW_UNAVAILABLE')
      }
      if (resource.source === 'probe' && resource.url.startsWith('blob:')) {
        const view = getView(tabId)
        const pageKey = runtime.resolvePageResourceKey(tabId, resourceId)
        if (!pageKey || !view || resource.resourceType === 'mse-stream' || (resource.contentLength ?? 0) > DEFAULT_MAX_INSPECTION_BYTES) {
          throw new Error('CAPTURE_PREVIEW_UNAVAILABLE')
        }
        const sample = await readEmbeddedBrowserPageBlob(view, resource.url, DEFAULT_MAX_INSPECTION_BYTES)
        if (signal.aborted || runtime.resolvePageResourceKey(tabId, resourceId) !== pageKey) throw new Error('CAPTURE_PREVIEW_EXPIRED')
        return projectPageBlobPreview(sample, resource, encoding)
      }
      if (resource.kind !== 'subtitle' || encoding !== 'utf8') throw new Error('CAPTURE_PREVIEW_UNAVAILABLE')
      return runtime.inspection.inspect({ encoding, resourceId, tabId, signal })
    }, 'capture-inline-preview', previewRequestId)
  }

  return { probeEmbeddedBrowserVideoSize, inspectEmbeddedBrowserCapturedResource }
}

import type { FileTransferDownloadUrlBroker } from '../../fileTransferDownloadUrlBroker'
import { getCapturedTrackRole, type ResourceStateChange } from '../contracts/captured-resource'
import type { CapturedResourceAccessService } from '../integrations/captured-resource-access'

export interface CapturedMediaPreviewBridge {
  openCapturedMediaPreview(tabId: string, resourceId: string): Promise<{ sessionId: string; url: string }>
  closeCapturedMediaPreview(tabId: string, sessionId: string): Promise<void>
}

export class CapturedMediaPreviewSessions {
  private readonly active = new Map<string, { sessionId: string; resourceId: string; release: () => void }>()

  constructor(private readonly getBroker: () => FileTransferDownloadUrlBroker | null) {}

  open(tabId: string, resourceId: string, access: CapturedResourceAccessService) {
    const input = { tabId, resourceId, purpose: 'resource-inspection' as const, requireContext: true }
    const grant = access.redeem(input)
    const resource = grant?.resource
    if (!grant || !resource || (resource.method && resource.method.toUpperCase() !== 'GET')
      || (resource.kind !== 'media' && !getCapturedTrackRole(resource)) || resource.kind === 'manifest' || resource.kind === 'key') {
      throw new Error('CAPTURE_PREVIEW_UNAVAILABLE')
    }
    const broker = this.getBroker()
    if (!broker) throw new Error('CAPTURE_PREVIEW_UNAVAILABLE')
    const mimeType = resource.mimeType && /^(audio|video)\//i.test(resource.mimeType) ? resource.mimeType : undefined
    const source = broker.createMediaPreviewSource(async (range, signal) => {
      const result = await access.fetch({ ...input, mediaPreview: true, range, signal })
      return result.response
    }, mimeType)
    this.close(tabId)
    this.active.set(tabId, { resourceId, sessionId: source.sessionId, release: source.release })
    return { sessionId: source.sessionId, url: source.url }
  }

  hasTab(tabId: string) { return this.active.has(tabId) }

  close(tabId: string, sessionId?: string) {
    const current = this.active.get(tabId)
    if (!current || (sessionId !== undefined && sessionId !== current.sessionId)) return
    this.active.delete(tabId)
    current.release()
  }

  resourceChanged(change: ResourceStateChange) {
    const current = this.active.get(change.tabId)
    if (!current) return
    if (change.type === 'reset' || (change.type === 'remove' && change.resourceIds.includes(current.resourceId))
      || (change.type === 'upsert' && change.resources.some(
        item => item.id === current.resourceId && !item.context?.headerNames.length,
      ))) this.close(change.tabId)
  }

  dispose() {
    for (const tabId of this.active.keys()) this.close(tabId)
  }
}

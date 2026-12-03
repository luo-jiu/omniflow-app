import crypto from 'node:crypto'
import type { DocumentTimingResource } from './service-worker-timing'

import {
  classifyConfiguredProbeResource,
  classifyOmniFlowProbeResourceKind,
  type CompiledOmniFlowCaptureSettings,
} from '../policy/omniflow-capture-policy'
import {
  type ResourceStateChange,
  type ResourceStateStore,
  type ResourceWriteResult,
  type TabCaptureBinding,
} from '../state/resource-state-store'

const MAX_RESOURCE_KEY_LENGTH = 1_024
const MAX_RESOURCE_URL_LENGTH = 64 * 1_024

export type PageProbeCaptureAdapterOptions = {
  binding: TabCaptureBinding
  emitChange: (change: ResourceStateChange) => void
  getCaptureSettings?: () => CompiledOmniFlowCaptureSettings | undefined
  now?: () => number
  store: ResourceStateStore
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function readBoundedString(value: unknown, maxLength: number) {
  if (typeof value !== 'string') return undefined
  const normalized = value.trim()
  return normalized && normalized.length <= maxLength ? normalized : undefined
}

function readNonNegativeNumber(value: unknown) {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
    ? value
    : undefined
}

function deriveResourceKey(
  payload: Record<string, unknown>,
  resourceType: string | undefined,
  url: string,
) {
  if (Object.prototype.hasOwnProperty.call(payload, 'resourceKey')) {
    return readBoundedString(payload.resourceKey, MAX_RESOURCE_KEY_LENGTH)
  }
  const source = readBoundedString(payload.source, 128) || 'probe'
  const digest = crypto.createHash('sha256')
    .update(JSON.stringify([source, resourceType || '', url]))
    .digest('base64url')
  return `discovered:${digest}`
}

function rejectInvalid(): ResourceWriteResult {
  return { change: null, decision: 'invalid', resource: null }
}

/**
 * Main ingress for page-probe discovery events. The binding belongs to the
 * document that installed the probe, while tab ids and timestamps never come
 * from the page payload.
 */
export class PageProbeCaptureAdapter {
  private readonly binding: TabCaptureBinding
  private readonly emitChange: (change: ResourceStateChange) => void
  private readonly getCaptureSettings?: PageProbeCaptureAdapterOptions['getCaptureSettings']
  private readonly now: () => number
  private readonly store: ResourceStateStore

  constructor(options: PageProbeCaptureAdapterOptions) {
    this.binding = { ...options.binding }
    this.emitChange = options.emitChange
    this.getCaptureSettings = options.getCaptureSettings
    this.now = options.now || Date.now
    this.store = options.store
  }

  capture(payload: unknown): ResourceWriteResult {
    return this.write(payload, false)
  }

  captureDocumentTiming(resource: DocumentTimingResource): ResourceWriteResult {
    return this.write({ ...resource, resourceType: 'service-worker' }, true)
  }

  private write(payload: unknown, documentTiming: boolean): ResourceWriteResult {
    if (!isRecord(payload)) return rejectInvalid()
    const url = readBoundedString(payload.url, MAX_RESOURCE_URL_LENGTH)
    if (!url || /^javascript:/i.test(url)) return rejectInvalid()

    const ext = readBoundedString(payload.ext, 32)?.replace(/^\./, '').toLowerCase()
    const mimeType = readBoundedString(payload.mimeType, 256)?.toLowerCase()
    const resourceType = readBoundedString(payload.resourceType, 128)?.toLowerCase()
    if (resourceType === 'service-worker' && !documentTiming) return rejectInvalid()
    const signal = {
      declaredKind: typeof payload.kind === 'string' ? payload.kind : undefined,
      extension: ext,
      mimeType,
      resourceType,
      url,
    }
    const settings = this.getCaptureSettings?.()
    const accepted = settings
      ? classifyConfiguredProbeResource(signal, settings, this.binding.pageOrigin)
      : signal
    if (!accepted) return { change: null, decision: 'filtered', resource: null }
    // Configured URL patterns may extract a link, but timing can only attest the original URL.
    const capturedUrl = documentTiming ? url : accepted.url
    const key = deriveResourceKey(payload, resourceType, capturedUrl)
    if (!key || (!documentTiming && key.startsWith('document-timing:'))) return rejectInvalid()
    const resourceKey = documentTiming ? `document-timing:${key}` : key
    const streamType = payload.streamType === 'audio' || payload.streamType === 'video'
      ? payload.streamType
      : undefined
    const result = this.store.upsertProbeResource({
      documentTiming,
      binding: this.binding,
      metadata: {
        capturedAt: this.now(),
        contentLength: readNonNegativeNumber(payload.contentLength),
        ext: accepted.extension,
        kind: classifyOmniFlowProbeResourceKind(accepted),
        mimeType,
        resourceKey,
        resourceType,
        mseGroupId: resourceType === 'mse-stream' && typeof payload.mseGroupId === 'string' && /^[a-z0-9_-]{1,128}$/i.test(payload.mseGroupId) ? payload.mseGroupId : undefined,
        mseComplete: resourceType === 'mse-stream' && typeof payload.mseComplete === 'boolean' ? payload.mseComplete : undefined,
        streamType,
        url: capturedUrl,
      },
    })
    if (result.change) this.emitChange(result.change)
    return result
  }
}

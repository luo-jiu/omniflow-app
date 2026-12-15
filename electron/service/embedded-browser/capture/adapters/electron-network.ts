import { isCaptureFeatureEnabled } from '../../contracts/captured-resource'
import { isFaviconPageRequest } from '../../favicon-page-requests'
import {
  evaluateCatCatchPageUrlPolicy,
  isCatCatchSpecialPageUrl,
  type CompiledCatCatchUrlFilterRule,
} from '../../cat-catch-port/network/request-url-helpers'
import {
  compileCatCatchRules,
  type CatCatchCompiledRules,
} from '../../cat-catch-port/network/rules'
import {
  classifyOmniFlowNetworkResource,
  type CompiledOmniFlowCaptureSettings,
  type OmniFlowNetworkResourceClassification,
} from '../policy/omniflow-capture-policy'
import {
  NETWORK_CONTEXT_PURPOSES,
  type NetworkContextProjection,
  type NetworkContextVault,
} from '../state/network-context-vault'
import {
  type CapturedResourceMetadataInput,
  type ResourceStateChange,
  type ResourceStateStore,
  type TabCaptureBinding,
} from '../state/resource-state-store'

const DEFAULT_MAX_PENDING_EVENTS = 1_024

type RequestDetails = {
  id: number
  method: string
  requestHeaders: Record<string, string>
  resourceType: string
  url: string
  webContentsId?: number
}

type ResponseDetails = {
  id: number
  method: string
  resourceType: string
  responseHeaders?: Record<string, string[]>
  statusCode: number
  url: string
  webContentsId?: number
}

type TerminalDetails = {
  id: number
  webContentsId?: number
}

export type ElectronNetworkWebRequestRegistrar = {
  onBeforeSendHeaders?(listener: ((
    details: RequestDetails & { uploadData?: readonly unknown[] },
    resume: (changes: Record<string, never>) => void,
  ) => void) | null): void
  onBeforeRedirect(listener: ((details: TerminalDetails) => void) | null): void
  onCompleted(listener: ((details: TerminalDetails) => void) | null): void
  onErrorOccurred(listener: ((details: TerminalDetails) => void) | null): void
  onResponseStarted(listener: ((details: ResponseDetails) => void) | null): void
  onSendHeaders(listener: ((details: RequestDetails) => void) | null): void
}

export type BrowserRequestActivity = 'document-read' | 'document-write' | 'write' | 'done'

export type ElectronNetworkCaptureAdapterOptions = {
  onRequestActivity?: (webContentsId: number, requestId: number, activity: BrowserRequestActivity) => void
  captureSettings?: CompiledOmniFlowCaptureSettings
  emitChange: (change: ResourceStateChange) => void
  maxPendingEvents?: number
  now?: () => number
  pageUrlPolicy?: {
    blockUrlWhite?: boolean
    damn?: boolean
    forcedBlockPatterns?: readonly RegExp[]
    rules?: readonly CompiledCatCatchUrlFilterRule[]
  }
  resolveBindingByWebContentsId: (webContentsId: number) => TabCaptureBinding | null
  resolvePageUrlByWebContentsId: (webContentsId: number) => string | null
  rules?: CatCatchCompiledRules
  store: ResourceStateStore
  vault: NetworkContextVault
  webRequest: ElectronNetworkWebRequestRegistrar
}

type PendingEvent = {
  binding: TabCaptureBinding
  blocked: boolean
  browserMediaDestination?: 'audio' | 'video' | 'media'
  bodylessPost?: boolean
  method: string
  requestId: string
  resourceType: string
  url: string
  webContentsId: number
}

type CapturedClassification = OmniFlowNetworkResourceClassification & { decision: 'capture' }

function isCapturedClassification(
  classification: OmniFlowNetworkResourceClassification,
): classification is CapturedClassification {
  return classification.decision === 'capture'
}

function normalizeWebContentsId(value: unknown) {
  const webContentsId = Number(value)
  return Number.isInteger(webContentsId) && webContentsId > 0 ? webContentsId : null
}

function normalizeRequestId(value: unknown) {
  const requestId = String(value ?? '').trim()
  return requestId || null
}

function browserMediaDestination(details: RequestDetails) {
  if (details.resourceType !== 'media') return undefined
  const destination = Object.entries(details.requestHeaders).find(([name]) => name.toLowerCase() === 'sec-fetch-dest')?.[1]
  return destination === 'audio' || destination === 'video' ? destination : 'media'
}

function requestKey(webContentsId: number, requestId: string) {
  return `${webContentsId}\u0000${requestId}`
}

function getHeaderValue(
  headers: Record<string, string[] | undefined> | undefined,
  targetName: string,
) {
  if (!headers) return ''
  const normalizedTarget = targetName.toLowerCase()
  for (const [name, values] of Object.entries(headers)) {
    if (name.toLowerCase() === normalizedTarget) return String(values?.[0] || '')
  }
  return ''
}

function normalizeMimeType(value: string) {
  return value.split(';')[0]?.trim().toLowerCase() || ''
}

function parseContentLength({ responseHeaders, statusCode }: Partial<Pick<ResponseDetails, 'responseHeaders' | 'statusCode'>>) {
  const contentRange = getHeaderValue(responseHeaders, 'content-range')
  const raw = contentRange || statusCode === 206
    ? contentRange.match(/\/(\d+)\s*$/)?.[1]
    : getHeaderValue(responseHeaders, 'content-length').trim()
  if (!raw || !/^\d+$/.test(raw)) return undefined
  const value = Number(raw)
  return Number.isSafeInteger(value) ? value : undefined
}

function inferStreamType(input: { mimeType?: string; url: string }) {
  if (input.mimeType?.startsWith('audio/')) return 'audio' as const
  if (input.mimeType?.startsWith('video/')) return 'video' as const
  const pathname = URL.parse(input.url)?.pathname.toLowerCase() || ''
  if (/(^|[/_.-])audio([/_.-]|$)/.test(pathname)) return 'audio' as const
  if (/(^|[/_.-])video([/_.-]|$)/.test(pathname)) return 'video' as const
  return undefined
}

function toMetadata(
  classification: CapturedClassification,
  details: Pick<RequestDetails, 'method' | 'resourceType'> & Partial<Pick<ResponseDetails, 'responseHeaders' | 'statusCode'>>,
  capturedAt: number,
): CapturedResourceMetadataInput {
  return {
    capturedAt,
    contentLength: parseContentLength(details),
    ext: classification.extension,
    kind: classification.kind || 'other',
    method: details.method,
    mimeType: classification.mimeType,
    name: classification.name,
    resourceType: details.resourceType,
    statusCode: details.statusCode,
    streamType: inferStreamType(classification),
    url: classification.url,
  }
}

/**
 * Electron adaptation of Cat Catch's onSendHeaders -> onResponseStarted lifecycle.
 * EmbeddedBrowserCaptureRuntime registers this as the single production owner
 * for the embedded browser session's webRequest events.
 */
export class ElectronNetworkCaptureAdapter {
  private captureSettings: CompiledOmniFlowCaptureSettings | undefined
  private disposed = false
  private readonly maxPendingEvents: number
  private readonly now: () => number
  private readonly options: ElectronNetworkCaptureAdapterOptions
  private readonly pendingEvents = new Map<string, PendingEvent>()
  private readonly bodylessPosts = new Map<string, { binding: TabCaptureBinding; url: string }>()
  private rules: CatCatchCompiledRules
  private readonly unsubscribeInvalidations: () => void

  constructor(options: ElectronNetworkCaptureAdapterOptions) {
    this.options = options
    this.captureSettings = options.captureSettings
    this.maxPendingEvents = Number.isInteger(options.maxPendingEvents)
      && Number(options.maxPendingEvents) > 0
      ? Number(options.maxPendingEvents)
      : DEFAULT_MAX_PENDING_EVENTS
    this.now = options.now || Date.now
    this.rules = options.captureSettings?.rules || options.rules || compileCatCatchRules()
    this.unsubscribeInvalidations = options.vault.subscribeContextInvalidations(({ contextRef }) => {
      for (const change of options.store.invalidateContext(contextRef)) options.emitChange(change)
    })

    options.webRequest.onBeforeSendHeaders?.((details, resume) => {
      try {
        // One webRequest owner per session. Publish only the activity class, never the body or URL.
        const method = details.method.toUpperCase()
        if (details.webContentsId && method !== 'GET' && method !== 'HEAD' && method !== 'OPTIONS') {
          options.onRequestActivity?.(details.webContentsId, details.id, details.resourceType === 'mainFrame' ? 'document-write' : 'write')
        }
        if (method !== 'POST' || !details.webContentsId) return
        const key = requestKey(details.webContentsId, String(details.id))
        this.bodylessPosts.delete(key)
        // Electron omits uploadData for a null request body. A present entry can
        // represent bytes, a file, a blob or a stream; never inspect its contents.
        if (details.uploadData !== undefined && !(Array.isArray(details.uploadData) && details.uploadData.length === 0)) return
        const binding = options.resolveBindingByWebContentsId(details.webContentsId)
        if (!binding || !isCaptureFeatureEnabled(options.store.getCaptureMode(binding.tabId), 'network')) return
        if (this.bodylessPosts.size >= this.maxPendingEvents) {
          const oldest = this.bodylessPosts.keys().next()
          if (!oldest.done) this.bodylessPosts.delete(oldest.value)
        }
        this.bodylessPosts.set(key, { binding, url: details.url })
      } finally {
        resume({})
      }
    })
    options.webRequest.onSendHeaders(this.handleSendHeaders)
    options.webRequest.onResponseStarted(this.handleResponseStarted)
    options.webRequest.onBeforeRedirect(this.handleTerminal)
    options.webRequest.onCompleted(this.handleTerminal)
    options.webRequest.onErrorOccurred(this.handleTerminal)
  }

  dispose() {
    if (this.disposed) return
    this.disposed = true
    this.options.webRequest.onBeforeSendHeaders?.(null)
    this.bodylessPosts.clear()
    this.options.webRequest.onSendHeaders(null)
    this.options.webRequest.onResponseStarted(null)
    this.options.webRequest.onBeforeRedirect(null)
    this.options.webRequest.onCompleted(null)
    this.options.webRequest.onErrorOccurred(null)
    for (const pending of this.pendingEvents.values()) {
      this.options.vault.finishRequest(pending)
    }
    this.pendingEvents.clear()
    this.options.vault.clear()
    this.unsubscribeInvalidations()
  }

  updateCaptureSettings(captureSettings: CompiledOmniFlowCaptureSettings) {
    if (this.disposed) return false
    this.captureSettings = captureSettings
    this.rules = captureSettings.rules
    return true
  }

  discardPendingForTab(tabId: string) {
    for (const [key, post] of this.bodylessPosts) {
      if (post.binding.tabId === tabId) this.bodylessPosts.delete(key)
    }
    for (const [key, pending] of this.pendingEvents) {
      if (pending.binding.tabId !== tabId) continue
      this.pendingEvents.delete(key)
      this.options.vault.finishRequest(pending)
    }
  }

  getCaptureSettings() {
    return this.captureSettings
  }

  sweepExpired() {
    this.options.vault.sweepExpired()
    for (const change of this.options.store.sweepExpired()) this.options.emitChange(change)
  }

  private readonly handleSendHeaders = (details: RequestDetails) => {
    if (this.disposed) return
    const webContentsId = normalizeWebContentsId(details.webContentsId)
    const requestId = normalizeRequestId(details.id)
    if (webContentsId === null || !requestId || isFaviconPageRequest(webContentsId, details.url)) return
    const key = requestKey(webContentsId, requestId)
    const bodylessPost = this.bodylessPosts.get(key)
    this.bodylessPosts.delete(key)
    const previous = this.pendingEvents.get(key)
    if (previous) this.options.vault.finishRequest(previous)
    this.pendingEvents.delete(key)

    if (details.method.toUpperCase() === 'OPTIONS' || isCatCatchSpecialPageUrl(details.url)) return
    const binding = this.options.resolveBindingByWebContentsId(webContentsId)
    const pageUrl = this.options.resolvePageUrlByWebContentsId(webContentsId)
    if (!binding || binding.webContentsId !== webContentsId || !pageUrl || !isCaptureFeatureEnabled(this.options.store.getCaptureMode(binding.tabId), 'network')) return
    if (this.captureSettings && !this.captureSettings.allowsResourceUrl({
      pageUrl,
      url: details.url,
    })) {
      return
    }
    const pageDecision = evaluateCatCatchPageUrlPolicy({
      blockUrlWhite: this.options.pageUrlPolicy?.blockUrlWhite,
      damn: this.options.pageUrlPolicy?.damn,
      forcedBlockPatterns: this.options.pageUrlPolicy?.forcedBlockPatterns,
      rules: this.options.pageUrlPolicy?.rules || [],
      url: pageUrl,
    })
    if (pageDecision.decision === 'block' || !binding.pageOrigin) return

    const classification = classifyOmniFlowNetworkResource({
      resourceType: details.resourceType,
      stage: 'request',
      url: details.url,
    }, this.rules, this.captureSettings)
    const pending: PendingEvent = {
      binding,
      blocked: classification.decision === 'reject',
      browserMediaDestination: browserMediaDestination(details),
      bodylessPost: details.method === 'POST' && bodylessPost?.url === details.url
        && bodylessPost.binding.tabId === binding.tabId
        && bodylessPost.binding.incarnation === binding.incarnation
        && bodylessPost.binding.navigationGeneration === binding.navigationGeneration,
      method: details.method,
      requestId,
      resourceType: details.resourceType,
      url: details.url,
      webContentsId,
    }
    this.rememberPending(key, pending)
    this.options.vault.recordRequest({
      navigationGeneration: binding.navigationGeneration,
      observedRequestUrl: details.url,
      pageOrigin: binding.pageOrigin,
      requestHeaders: details.requestHeaders,
      requestId,
      sourceResourceType: details.resourceType,
      tabId: binding.tabId,
      webContentsId,
    })

    if (isCapturedClassification(classification)) {
      this.pendingEvents.delete(key)
      const context = this.promoteContext(pending, classification.url)
      this.writeResource(pending, classification, context)
    } else if (classification.decision === 'reject') {
      this.options.vault.finishRequest(pending)
    }
  }

  private readonly handleResponseStarted = (details: ResponseDetails) => {
    if (this.disposed) return
    const webContentsId = normalizeWebContentsId(details.webContentsId)
    const requestId = normalizeRequestId(details.id)
    if (webContentsId === null || !requestId) return
    if (details.resourceType === 'mainFrame') {
      this.options.onRequestActivity?.(webContentsId, details.id, details.method === 'GET' ? 'document-read' : 'document-write')
    }
    const key = requestKey(webContentsId, requestId)
    const pending = this.pendingEvents.get(key)
    this.pendingEvents.delete(key)
    if (!pending) {
      this.options.vault.finishRequest({ requestId, webContentsId })
      return
    }
    if (
      pending.blocked
      || pending.method !== details.method
      || pending.resourceType !== details.resourceType
      || pending.url !== details.url
    ) {
      this.options.vault.finishRequest(pending)
      return
    }

    const mimeType = normalizeMimeType(getHeaderValue(details.responseHeaders, 'content-type'))
    const classification = classifyOmniFlowNetworkResource({
      browserMediaDestination: pending.browserMediaDestination,
      contentDisposition: getHeaderValue(details.responseHeaders, 'content-disposition'),
      mimeType,
      resourceType: details.resourceType,
      size: parseContentLength(details),
      stage: 'response',
      url: details.url,
    }, this.rules, this.captureSettings)
    if (!isCapturedClassification(classification)) {
      this.options.vault.finishRequest(pending)
      return
    }
    const context = this.promoteContext(pending, classification.url)
    this.writeResource(pending, classification, context, details)
  }

  private readonly handleTerminal = (details: TerminalDetails) => {
    if (this.disposed) return
    const requestId = normalizeRequestId(details.id)
    const webContentsId = normalizeWebContentsId(details.webContentsId)
    if (!requestId) return
    if (webContentsId !== null) {
      this.options.onRequestActivity?.(webContentsId, details.id, 'done')
      const key = requestKey(webContentsId, requestId)
      this.bodylessPosts.delete(key)
      const pending = this.pendingEvents.get(key)
      this.pendingEvents.delete(key)
      this.options.vault.finishRequest(pending || { requestId, webContentsId })
      return
    }
    for (const key of this.bodylessPosts.keys()) {
      if (key.endsWith('\u0000' + requestId)) this.bodylessPosts.delete(key)
    }
    for (const [key, pending] of this.pendingEvents) {
      if (pending.requestId !== requestId) continue
      this.pendingEvents.delete(key)
      this.options.vault.finishRequest(pending)
    }
  }

  private rememberPending(key: string, pending: PendingEvent) {
    while (this.pendingEvents.size >= this.maxPendingEvents) {
      const oldest = this.pendingEvents.entries().next()
      if (oldest.done) break
      this.pendingEvents.delete(oldest.value[0])
      this.options.vault.finishRequest(oldest.value[1])
    }
    this.pendingEvents.set(key, pending)
  }

  private promoteContext(pending: PendingEvent, resourceUrl: string) {
    return this.options.vault.promoteRequest({
      navigationGeneration: pending.binding.navigationGeneration,
      observedRequestUrl: pending.url,
      purposes: NETWORK_CONTEXT_PURPOSES,
      requestId: pending.requestId,
      resourceUrl,
      sourceResourceType: pending.resourceType,
      tabId: pending.binding.tabId,
      webContentsId: pending.webContentsId,
    })
  }

  private writeResource(
    pending: PendingEvent,
    classification: CapturedClassification,
    context: NetworkContextProjection | null,
    response?: ResponseDetails,
  ) {
    const result = this.options.store.recordNetworkResource({
      binding: pending.binding,
      bodylessPost: pending.bodylessPost && !!response && response.statusCode >= 200 && response.statusCode < 300
        && classification.url === pending.url,
      context: context || undefined,
      metadata: toMetadata(classification, response || pending, this.now()),
    })
    if (result.change) this.options.emitChange(result.change)
  }
}

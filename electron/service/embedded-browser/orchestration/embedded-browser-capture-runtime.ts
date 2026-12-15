import { PageProbeCaptureAdapter } from '../capture/adapters/page-probe'
import type { ObservedPlayers } from '../contracts/resource-players'
import type { DocumentTimingResource } from '../capture/adapters/service-worker-timing'
import type { CatCatchCompiledRules } from '../cat-catch-port/network/rules'
import {
  ElectronNetworkCaptureAdapter,
  type ElectronNetworkCaptureAdapterOptions,
  type ElectronNetworkWebRequestRegistrar,
} from '../capture/adapters/electron-network'
import type { CompiledOmniFlowCaptureSettings } from '../capture/policy/omniflow-capture-policy'
import {
  ElectronPageProbeEventAdapter,
  type BoundPageProbeDocument,
  type ElectronPageProbeWebContents,
} from '../capture/adapters/electron-page-probe'
import {
  NetworkContextVault,
  type NetworkContextVaultOptions,
} from '../capture/state/network-context-vault'
import {
  ResourceStateStore,
  type CaptureMode,
  type ResourceStateStoreOptions,
  type TabCaptureBinding,
} from '../capture/state/resource-state-store'
import { hasPageCapture, isCaptureFeatureEnabled, isServiceWorkerTimingResource, type MseWriteFailure, type ResourceStateChange, type ResourceStateSnapshot } from '../contracts/captured-resource'
import {
  CapturedResourceAccessService,
  type CapturedResourceFetch,
} from '../integrations/captured-resource-access'
import { CapturedResourceInspectionService } from '../integrations/captured-resource-inspection'
import {
  EmbeddedBrowserLifecycle,
  type EmbeddedBrowserLifecycleWebContents,
} from '../shell/embedded-browser-lifecycle'

export type EmbeddedBrowserCaptureWebContents =
  EmbeddedBrowserLifecycleWebContents
  & ElectronPageProbeWebContents

export type RegisterEmbeddedBrowserCaptureViewInput = {
  clearResourcesOnNavigation?: boolean
  pageUrl?: string
  tabId: string
  webContents: EmbeddedBrowserCaptureWebContents
}

export type EmbeddedBrowserCaptureRuntimeOptions = {
  onRequestActivity?: ElectronNetworkCaptureAdapterOptions['onRequestActivity']
  captureSettings?: CompiledOmniFlowCaptureSettings
  createDocumentToken?: () => string
  emitChange: (change: ResourceStateChange) => void
  fetch: CapturedResourceFetch
  maxPendingEvents?: number
  networkContextOptions?: NetworkContextVaultOptions
  onProbeControlPayload?: (tabId: string, payload: Record<string, unknown>) => void
  onProbeError?: (tabId: string, error: unknown) => void
  pageUrlPolicy?: ElectronNetworkCaptureAdapterOptions['pageUrlPolicy']
  resourceStateOptions?: Omit<ResourceStateStoreOptions, 'releaseContext'>
  rules?: CatCatchCompiledRules
  webRequest: ElectronNetworkWebRequestRegistrar
}

type ProbeRegistration = {
  adapter: ElectronPageProbeEventAdapter
  destroyedListener: () => void
  tabId: string
  webContents: EmbeddedBrowserCaptureWebContents
}

function normalizeTabId(value: unknown) {
  const tabId = String(value ?? '').trim()
  return tabId || null
}

function normalizeWebContentsId(value: unknown) {
  const webContentsId = Number(value)
  return Number.isInteger(webContentsId) && webContentsId > 0 ? webContentsId : null
}

/**
 * Main-only composition root for the network-capture unit. Constructing this
 * runtime claims the embedded browser session's webRequest listeners, so it
 * must only be created at the production cutover boundary.
 */
export class EmbeddedBrowserCaptureRuntime {
  readonly access: CapturedResourceAccessService
  readonly inspection: CapturedResourceInspectionService

  private disposed = false
  private readonly lifecycle: EmbeddedBrowserLifecycle
  private readonly networkAdapter: ElectronNetworkCaptureAdapter
  private readonly options: EmbeddedBrowserCaptureRuntimeOptions
  private readonly probeRegistrationsByTabId = new Map<string, ProbeRegistration>()
  private readonly probeRegistrationsByWebContentsId = new Map<number, ProbeRegistration>()
  private readonly store: ResourceStateStore
  private readonly vault: NetworkContextVault

  constructor(options: EmbeddedBrowserCaptureRuntimeOptions) {
    this.options = options
    this.vault = new NetworkContextVault(options.networkContextOptions)
    this.store = new ResourceStateStore({
      ...options.resourceStateOptions,
      releaseContext: contextRef => this.vault.release(contextRef),
    })
    this.lifecycle = new EmbeddedBrowserLifecycle({
      getCaptureSettings: () => this.networkAdapter.getCaptureSettings(),
      emitChange: options.emitChange,
      store: this.store,
      vault: this.vault,
    })

    this.networkAdapter = new ElectronNetworkCaptureAdapter({
      onRequestActivity: options.onRequestActivity,
      captureSettings: options.captureSettings,
      emitChange: options.emitChange,
      maxPendingEvents: options.maxPendingEvents,
      pageUrlPolicy: options.pageUrlPolicy,
      resolveBindingByWebContentsId: webContentsId => (
        this.lifecycle.resolveBindingByWebContentsId(webContentsId)
      ),
      resolvePageUrlByWebContentsId: webContentsId => (
        this.lifecycle.resolvePageUrlByWebContentsId(webContentsId)
      ),
      rules: options.rules,
      store: this.store,
      vault: this.vault,
      webRequest: options.webRequest,
    })
    this.lifecycle.attachNetworkAdapter(this.networkAdapter)

    this.access = new CapturedResourceAccessService({
      fetch: options.fetch,
      store: this.store,
      vault: this.vault,
    })
    this.inspection = new CapturedResourceInspectionService({ access: this.access })
  }

  registerView(input: RegisterEmbeddedBrowserCaptureViewInput): TabCaptureBinding | null {
    if (this.disposed) return null
    const binding = this.lifecycle.registerView(input)
    if (!binding) return null

    const existingForTab = this.probeRegistrationsByTabId.get(binding.tabId)
    if (existingForTab?.webContents.id === binding.webContentsId) return binding
    if (existingForTab) this.detachProbeRegistration(existingForTab)

    const existingForWebContents = this.probeRegistrationsByWebContentsId.get(
      binding.webContentsId,
    )
    if (existingForWebContents) this.detachProbeRegistration(existingForWebContents)

    let registration: ProbeRegistration | null = null
    const adapter = new ElectronPageProbeEventAdapter({
      createDocumentToken: this.options.createDocumentToken,
      lifecycle: this.lifecycle,
      getCaptureMode: () => this.store.getCaptureMode(binding.tabId),
      onControlPayload: payload => this.options.onProbeControlPayload?.(binding.tabId, payload),
      onError: error => this.options.onProbeError?.(binding.tabId, error),
      tabId: binding.tabId,
      webContents: input.webContents,
    })
    const destroyedListener = () => {
      if (registration) this.detachProbeRegistration(registration)
    }
    registration = {
      adapter,
      destroyedListener,
      tabId: binding.tabId,
      webContents: input.webContents,
    }
    this.probeRegistrationsByTabId.set(binding.tabId, registration)
    this.probeRegistrationsByWebContentsId.set(binding.webContentsId, registration)
    input.webContents.once('destroyed', destroyedListener)
    return binding
  }

  bindPlayerDocument(webContentsId: number) {
    const binding = this.lifecycle.resolveBindingByWebContentsId(webContentsId)
    if (this.disposed || !binding?.pageOrigin) return null
    return (report: ObservedPlayers) => {
      const change = this.store.updatePlayerAttribution(binding, report)
      if (change) this.options.emitChange(change)
    }
  }

  bindServiceWorkerTimingDocument(webContentsId: number) {
    const binding = this.lifecycle.resolveBindingByWebContentsId(webContentsId)
    if (this.disposed || !binding?.pageOrigin) return null
    const adapter = new PageProbeCaptureAdapter({
      binding,
      emitChange: this.options.emitChange,
      getCaptureSettings: () => this.networkAdapter.getCaptureSettings(),
      store: this.store,
    })
    return (resource: DocumentTimingResource) => adapter.captureDocumentTiming(resource)
  }

  bindProbeDocument(tabId: string): BoundPageProbeDocument | null {
    if (this.disposed) return null
    const normalizedTabId = normalizeTabId(tabId)
    if (!normalizedTabId) return null
    if (!hasPageCapture(this.store.getCaptureMode(normalizedTabId))) return null
    return this.probeRegistrationsByTabId.get(normalizedTabId)?.adapter.bindCurrentDocument()
      || null
  }

  prepareNextProbeDocument(tabId: string): BoundPageProbeDocument | null {
    if (this.disposed) return null
    const normalizedTabId = normalizeTabId(tabId)
    if (!normalizedTabId) return null
    if (!hasPageCapture(this.store.getCaptureMode(normalizedTabId))) return null
    return this.probeRegistrationsByTabId.get(normalizedTabId)?.adapter.prepareNextDocument()
      || null
  }

  hasCapture(tabId: string) {
    // Stopping capture keeps the guest's request contexts and buffered tracks available for export.
    return this.store.getCaptureMode(tabId) !== 'off' || this.store.hasResources(tabId)
  }

  getSnapshot(tabId: string): ResourceStateSnapshot | null {
    if (this.disposed) return null
    return this.store.getSnapshot(tabId)
  }

  getNavigationGeneration(tabId: string) {
    return this.store.getCaptureBinding(tabId)?.navigationGeneration
  }

  private getCurrentProbeResource(tabId: string, resourceId: string) {
    if (this.disposed) return null
    const normalizedTabId = normalizeTabId(tabId)
    const normalizedResourceId = String(resourceId ?? '').trim()
    if (!normalizedTabId || !normalizedResourceId) return null
    const binding = this.store.getCaptureBinding(normalizedTabId)
    const resource = this.store.getOwnedResource(normalizedTabId, normalizedResourceId)
      || this.store.getOwnedResourceByResourceKey(normalizedTabId, normalizedResourceId)
    if (
      !binding
      || !resource
      || resource.source !== 'probe'
      || isServiceWorkerTimingResource(resource)
      || !resource.resourceKey
      || resource.capturedIncarnation !== binding.incarnation
      || resource.capturedNavigationGeneration !== binding.navigationGeneration
      || resource.capturedPageOrigin !== binding.pageOrigin
      || resource.capturedWebContentsId !== binding.webContentsId
    ) {
      return null
    }
    return resource
  }

  resolvePageResourceKey(tabId: string, resourceId: string): string | null {
    return this.getCurrentProbeResource(tabId, resourceId)?.resourceKey || null
  }

  getMseTrack(tabId: string, idOrKey: string) {
    const resource = this.getCurrentProbeResource(tabId, idOrKey)
    return resource?.resourceType === 'mse-stream' ? resource : null
  }

  updateMseWrite(tabId: string, resourceId: string, result: 'pending' | 'committed' | MseWriteFailure) {
    if (this.disposed) return
    const change = this.store.updateMseWrite(tabId, resourceId, result)
    if (change) this.options.emitChange(change)
  }

  resolvePageResourceId(tabId: string, resourceKey: string): string | null {
    return this.getCurrentProbeResource(tabId, resourceKey)?.id || null
  }

  resolveResourceIdByUrl(tabId: string, url: string): string | null {
    if (this.disposed) return null
    const normalizedTabId = normalizeTabId(tabId)
    const normalizedUrl = String(url ?? '').trim()
    if (!normalizedTabId || !normalizedUrl) return null
    return this.store.getOwnedResourceByUrl(normalizedTabId, normalizedUrl)?.id || null
  }

  setCaptureMode(tabId: string, captureMode: CaptureMode) {
    if (this.disposed) return null
    if (!isCaptureFeatureEnabled(captureMode, 'network')) this.networkAdapter.discardPendingForTab(tabId)
    return this.lifecycle.setCaptureMode(tabId, captureMode)
  }

  updateCaptureSettings(captureSettings: CompiledOmniFlowCaptureSettings) {
    if (this.disposed) return false
    return this.networkAdapter.updateCaptureSettings(captureSettings)
  }

  removeMseTrack(tabId: string, resourceKey: string) {
    if (this.disposed) return
    const change = this.store.removeMseTrack(tabId, resourceKey)
    if (change) this.options.emitChange(change)
  }

  clearResources(tabId: string) {
    if (this.disposed) return null
    this.networkAdapter.discardPendingForTab(tabId)
    return this.lifecycle.clearResources(tabId)
  }

  closeTab(tabId: string) {
    if (this.disposed) return false
    const normalizedTabId = normalizeTabId(tabId)
    if (!normalizedTabId) return false
    const registration = this.probeRegistrationsByTabId.get(normalizedTabId)
    if (registration) this.detachProbeRegistration(registration)
    return this.lifecycle.closeTab(normalizedTabId)
  }

  disposeWebContents(webContentsId: number) {
    if (this.disposed) return false
    const normalizedWebContentsId = normalizeWebContentsId(webContentsId)
    if (normalizedWebContentsId === null) return false
    const registration = this.probeRegistrationsByWebContentsId.get(normalizedWebContentsId)
    if (registration) this.detachProbeRegistration(registration)
    return this.lifecycle.disposeWebContents(normalizedWebContentsId)
  }

  closeAll() {
    if (this.disposed) return 0
    for (const registration of Array.from(this.probeRegistrationsByTabId.values())) {
      this.detachProbeRegistration(registration)
    }
    return this.lifecycle.closeAll()
  }

  sweepExpired() {
    if (!this.disposed) this.lifecycle.sweepExpired()
  }

  dispose() {
    if (this.disposed) return
    this.disposed = true
    for (const registration of Array.from(this.probeRegistrationsByTabId.values())) {
      this.detachProbeRegistration(registration)
    }
    this.lifecycle.dispose()
  }

  private detachProbeRegistration(registration: ProbeRegistration) {
    registration.adapter.dispose()
    registration.webContents.removeListener('destroyed', registration.destroyedListener)
    if (this.probeRegistrationsByTabId.get(registration.tabId) === registration) {
      this.probeRegistrationsByTabId.delete(registration.tabId)
    }
    if (
      this.probeRegistrationsByWebContentsId.get(registration.webContents.id) === registration
    ) {
      this.probeRegistrationsByWebContentsId.delete(registration.webContents.id)
    }
  }
}

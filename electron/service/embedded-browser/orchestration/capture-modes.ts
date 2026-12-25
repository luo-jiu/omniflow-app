import type { WebContentsView } from 'electron'
import {
  type CaptureMode,
  type ResourceStateSnapshot,
  isCaptureFeatureEnabled,
  hasPageCapture,
  type CaptureFeature,
  changeCaptureFeature,
  type DeepSearchReloadResult,
} from '../contracts/captured-resource'
import {
  installEmbeddedBrowserResourceProbe,
  suspendEmbeddedBrowserResourceProbe,
} from '../../embeddedBrowserViewLifecycle'
import { runtimeLogger } from '../../../runtimeLogger'
import type { EmbeddedBrowserCaptureRuntime } from './embedded-browser-capture-runtime'
import type { EmbeddedBrowserViewHosts } from '../../embeddedBrowserViewHosts'
import type { createBufferedPlayers } from './buffered-players'

type CapturePage = {
  getView: (tabId: string) => WebContentsView | null
  createWaitingView: (tabId: string) => WebContentsView | null
  hosts: Pick<EmbeddedBrowserViewHosts, 'host' | 'revision' | 'activeTab'>
  syncObservers: (view: WebContentsView, attribution: boolean, timing: boolean) => void
  reload: (tabId: string, useHttpCache?: boolean) => Promise<void>
}

type CaptureWork = {
  pendingMseWrites: (tabId: string) => Promise<void> | undefined
  hasStreamWork: (tabId: string) => boolean
  hasDocumentWork: (tabId: string) => boolean
}

export function createCaptureModes(
  getRuntime: () => Pick<EmbeddedBrowserCaptureRuntime, 'bindProbeDocument' | 'prepareNextProbeDocument'
    | 'getSnapshot' | 'setCaptureMode' | 'getNavigationGeneration' | 'clearResources'> | null,
  page: CapturePage,
  players: Pick<ReturnType<typeof createBufferedPlayers>, 'forgetBufferedPlayer' | 'startBufferedPlayer' | 'startBufferedPlayerAfterNavigation'>,
  work: CaptureWork,
) {
  const suspendingProbeViews = new WeakSet<WebContentsView>()
  const captureModeTransitions = new Map<string, Promise<unknown>>()

  function queueCaptureTransition<T>(tabId: string, apply: () => Promise<T>) {
    const prior = captureModeTransitions.get(tabId)
    const result = prior ? prior.then(apply, apply) : apply()
    captureModeTransitions.set(tabId, result)
    const cleanup = () => {
      if (captureModeTransitions.get(tabId) === result) captureModeTransitions.delete(tabId)
    }
    void result.then(cleanup, cleanup)
    return result
  }

  function changeResourceCaptureMode(tabId: string, selectMode: (current: CaptureMode) => CaptureMode) {
    return queueCaptureTransition(tabId, () => applyCaptureMode(tabId, selectMode))
  }

  async function tryInstallEmbeddedBrowserResourceProbe(tabId: string, view: WebContentsView, requireDocumentStart = false) {
    return installEmbeddedBrowserResourceProbe(tabId, view, () => {
      if (suspendingProbeViews.has(view)) return null
      const current = getRuntime()?.bindProbeDocument(tabId)
      const next = getRuntime()?.prepareNextProbeDocument(tabId)
      return current && next ? { current, next } : null
    }, requireDocumentStart)
  }

  function getEmbeddedBrowserCaptureSnapshot(tabId: string): ResourceStateSnapshot | null {
    return getRuntime()?.getSnapshot(String(tabId || '').trim()) || null
  }

  function setEmbeddedBrowserCaptureMode(
    tabId: string,
    mode: CaptureMode,
  ): ResourceStateSnapshot | null {
    const normalizedTabId = String(tabId || '').trim()
    if (!normalizedTabId || !getRuntime()?.setCaptureMode(normalizedTabId, mode)) {
      return getEmbeddedBrowserCaptureSnapshot(normalizedTabId)
    }
    const view = page.getView(normalizedTabId)
    if (view) {
      const network = isCaptureFeatureEnabled(mode, 'network')
      page.syncObservers(view, network || isCaptureFeatureEnabled(mode, 'search'), network)
      if (!isCaptureFeatureEnabled(mode, 'buffered')) players.forgetBufferedPlayer(view)
    }
    return getEmbeddedBrowserCaptureSnapshot(normalizedTabId)
  }

  async function applyCaptureMode(tabId: string, selectMode: (current: CaptureMode) => CaptureMode) {
    let before = getEmbeddedBrowserCaptureSnapshot(tabId)
    if (!before && selectMode('off') === 'network') {
      // Register the request listener before the first URL, while the DOM start page is visible.
      if (page.createWaitingView(tabId)) before = getEmbeddedBrowserCaptureSnapshot(tabId)
    }
    if (before?.status !== 'active') return before
    const mode = selectMode(before.captureMode)
    if (mode === before.captureMode) return before
    const view = page.getView(tabId)
    if (!view) return setEmbeddedBrowserCaptureMode(tabId, mode)
    const buffered = isCaptureFeatureEnabled(mode, 'buffered')
    const wasBuffered = isCaptureFeatureEnabled(before.captureMode, 'buffered')
    const bufferingChanged = buffered !== wasBuffered
    const search = isCaptureFeatureEnabled(mode, 'search')
    const searchChanged = search !== isCaptureFeatureEnabled(before.captureMode, 'search')
    const probeChanged = bufferingChanged || searchChanged
    const startingNetwork = isCaptureFeatureEnabled(mode, 'network') && !isCaptureFeatureEnabled(before.captureMode, 'network')

    if (probeChanged && (!hasPageCapture(mode) || (bufferingChanged && !buffered))) {
      suspendingProbeViews.add(view)
      try {
        await suspendEmbeddedBrowserResourceProbe(view, search)
      } catch (error) {
        runtimeLogger.warn('embedded browser page capture suspension failed', { error: String(error), tabId })
      }
      try {
        // Finish already accepted writes before the new mode closes the MSE control route.
        await work.pendingMseWrites(tabId)
      } finally {
        suspendingProbeViews.delete(view)
      }
    }
    if (page.getView(tabId) !== view) return getEmbeddedBrowserCaptureSnapshot(tabId)
    let current = setEmbeddedBrowserCaptureMode(tabId, mode)
    if (current?.status !== 'active' || current.captureMode !== mode) return current
    if (probeChanged && hasPageCapture(mode)) {
      await tryInstallEmbeddedBrowserResourceProbe(tabId, view)
      current = getEmbeddedBrowserCaptureSnapshot(tabId)
      if (current?.status !== 'active' || page.getView(tabId) !== view) return current
    }
    const contents = view.webContents
    const url = contents.getURL()
    const startBufferOnPage = bufferingChanged && buffered && !!url
    const replayNetworkRequests = startingNetwork && !wasBuffered && /^https?:\/\//i.test(url)
    // Navigation discards document-owned tracks, retry files and in-flight jobs.
    const waitingForResponse = contents.isWaitingForResponse()
    const shouldReload = (startBufferOnPage || replayNetworkRequests) && !waitingForResponse
      && !current.resources.some(resource => resource.source === 'probe' && resource.resourceType === 'mse-stream')
      && !work.hasStreamWork(tabId)
    if (bufferingChanged && buffered) {
      if (shouldReload || waitingForResponse) players.startBufferedPlayerAfterNavigation(tabId, view, shouldReload ? url : undefined)
      else players.startBufferedPlayer(tabId, view)
    }
    if (shouldReload) await page.reload(tabId)
    return current
  }

  function setCaptureFeature(tabId: string, feature: CaptureFeature, enabled: boolean) {
    return changeResourceCaptureMode(tabId, current => changeCaptureFeature(current, feature, enabled))
  }

  async function reloadWithDeepSearch(tabId: string, url: string): Promise<DeepSearchReloadResult> {
    const view = page.getView(tabId)
    const host = page.hosts.host(tabId)
    const generation = getRuntime()?.getNavigationGeneration(tabId)
    if (!view || !host || generation === undefined || !/^https?:\/\//i.test(url) || captureModeTransitions.has(tabId)) return 'unavailable'
    const revision = page.hosts.revision(host)
    const checkPage = (current: ResourceStateSnapshot | null): Exclude<DeepSearchReloadResult, 'reloaded'> | undefined => {
      if (current?.status !== 'active' || page.hosts.host(tabId) !== host || page.hosts.revision(host) !== revision
        || page.hosts.activeTab(host) !== tabId || page.getView(tabId) !== view || view.webContents.isDestroyed()
        || view.webContents.getURL() !== url || view.webContents.isLoadingMainFrame()
        || getRuntime()?.getNavigationGeneration(tabId) !== generation) return 'unavailable'
      if (isCaptureFeatureEnabled(current.captureMode, 'buffered') || current.resources.some(item => item.resourceType === 'mse-stream')
        || work.hasDocumentWork(tabId)) return 'protected'
    }
    return queueCaptureTransition<DeepSearchReloadResult>(tabId, async () => {
      const current = getEmbeddedBrowserCaptureSnapshot(tabId)
      if (current?.status !== 'active') return 'unavailable'
      const blocked = checkPage(current)
      if (blocked) return blocked
      if (!isCaptureFeatureEnabled(current.captureMode, 'search')) {
        setEmbeddedBrowserCaptureMode(tabId, changeCaptureFeature(current.captureMode, 'search', true))
      }
      const installed = await tryInstallEmbeddedBrowserResourceProbe(tabId, view, true)
      const afterInstall = checkPage(getEmbeddedBrowserCaptureSnapshot(tabId))
      if (afterInstall) return afterInstall
      if (!installed) return 'unavailable'
      await page.reload(tabId, true)
      return 'reloaded'
    })
  }

  function clearEmbeddedBrowserCaptureResources(tabId: string): ResourceStateSnapshot | null {
    const normalizedTabId = String(tabId || '').trim()
    getRuntime()?.clearResources(normalizedTabId)
    return getEmbeddedBrowserCaptureSnapshot(normalizedTabId)
  }

  return {
    getEmbeddedBrowserCaptureSnapshot, setEmbeddedBrowserCaptureMode, changeResourceCaptureMode,
    tryInstallEmbeddedBrowserResourceProbe, setCaptureFeature, reloadWithDeepSearch, clearEmbeddedBrowserCaptureResources,
    isSuspending: (view: WebContentsView) => suspendingProbeViews.has(view),
    hasTransition: (tabId: string) => captureModeTransitions.has(tabId),
  }
}

import { EmbeddedBrowserMemorySaver } from './embeddedBrowserMemorySaver'
import { restoreIdlePage } from './embeddedBrowserPageResume'
import { EmbeddedBrowserMedia } from './embeddedBrowserMedia'
import type { BrowserWorkspaceHost } from '../../src/shared/browser-workspace-host'
import { BROWSER_PAGE_TAB, type BrowserPageTabEvent } from '../../src/shared/browser-page-tab'
import { isWorkspaceChildId } from '../../src/shared/workspace-tab-window'
import { bindGoogleSignInRefusal } from './embeddedBrowserGoogleSignIn'
import { openEmbeddedBrowserSiteInChrome } from '../platform/openInChrome'
import { EmbeddedBrowserTabOwners } from './embeddedBrowserTabOwners'
import { ownsWorkspaceLibrary } from './workspaceLibraryRoute'
import { cancelWorkspaceMediaTasks } from './embedded-browser/processing/workspace-media-tasks'
import { EmbeddedBrowserViewHosts } from './embeddedBrowserViewHosts'
import path from 'node:path'
import { BrowserSiteCertificates } from './browserSiteCertificate'
import { bindBrowserSiteSecurity } from './browserSiteSecurity'
import { EmbeddedBrowserHistory } from './embeddedBrowserHistory'
import { installBrowserAddressPopup } from './browserAddressPopup'
import { BrowserHistoryStore } from './embeddedBrowserHistoryStore'
import { randomUUID } from 'node:crypto'
import { app, BrowserWindow, WebContentsView } from 'electron'
import { runtimeLogger } from '../runtimeLogger'
import { bindEmbeddedBrowserCredentialPage } from './embeddedBrowserCredentialPage'
import type { EmbeddedBrowserCapturedCredentialEvent } from './embeddedBrowserPasswordTypes'
import {
  type EmbeddedBrowserBounds,
  type EmbeddedBrowserMainControllerOptions,
  type EmbeddedBrowserStatePayload,
} from './embeddedBrowserMainTypes'
import { EmbeddedBrowserOpenFileFlow } from './embeddedBrowserOpenFileFlow'
import { setLastEmbeddedBrowserDownload } from './embeddedBrowserService'
import { clearEmbeddedBrowserPageDragSources, recordEmbeddedBrowserPageDragSource } from './embeddedBrowserPageDragService'
import { createEmbeddedBrowserView as createEmbeddedBrowserManagedView } from './embeddedBrowserViewLifecycle'
import { bindPlayerAttribution } from './embedded-browser/capture/adapters/player-attribution'
import { bindServiceWorkerTiming } from './embedded-browser/capture/adapters/service-worker-timing'
import type { EmbeddedBrowserCaptureRuntime } from './embedded-browser/orchestration/embedded-browser-capture-runtime'
import {
  handleEmbeddedBrowserInputShortcut,
  toggleEmbeddedBrowserDevTools,
} from './embeddedBrowserInputShortcuts'

type TabWindowOptions = Omit<EmbeddedBrowserMainControllerOptions, 'getPasswordRevealReason'>

type DocumentActions = {
  getCaptureRuntime(): EmbeddedBrowserCaptureRuntime | null
  canRelease(tabId: string): boolean
  isProbeSuspended(view: WebContentsView): boolean
  installProbe(tabId: string, view: WebContentsView): Promise<boolean>
  onFileDrop(tabId: string, payload: Record<string, unknown>): void
  cancelFileDrop(tabId: string): void
  onDocumentNavigated(tabId: string): void
  onViewDestroyed(tabId: string, view: WebContentsView): void
  onViewRenderProcessGone(tabId: string): void
}

type TabCloseActions = {
  begin(tabId: string): { transferCleanupPromise: Promise<unknown>; hlsCleanupPromise: Promise<unknown> }
  forgetPlayer(view: WebContentsView): void
  closePreview(tabId: string): void
  clearSpool(tabId: string): Promise<void>
}

export function createEmbeddedBrowserTabViews(
  options: TabWindowOptions,
  documents: DocumentActions,
  closing: TabCloseActions,
) {
  const certificates = new BrowserSiteCertificates()
  const siteSecurity = new WeakMap<Electron.WebContents, ReturnType<typeof bindBrowserSiteSecurity>>()
  const addressPopups = new WeakMap<Electron.WebContents, ReturnType<typeof installBrowserAddressPopup>>()
  const backend = new URL(__OMNIFLOW_API_BASE_URL__)
  const history = new EmbeddedBrowserHistory(new BrowserHistoryStore(() => path.join(app.getPath('userData'), 'browser-history.sqlite3')),
    backend.origin + backend.pathname.replace(/\/+$/, ''), (owner, sessionEnded) => {
      addressPopups.get(owner)?.dismiss()
      memorySaver.configure(owner, null, [])
      if (sessionEnded) {
        for (const [id, view] of embeddedBrowserViews) {
          const origin = tabOwners.origin(id)
          if (origin?.sender === owner && view.webContents) {
            certificates.clear(origin)
            siteSecurity.get(view.webContents)?.release()
          }
        }
        void tabOwners.closeAll(owner)
        void cancelWorkspaceMediaTasks({ owner })
      }
    })

  const historyRecorders = new Map<string, ReturnType<EmbeddedBrowserHistory['createRecorder']>>()
  const embeddedBrowserViews = new Map<string, WebContentsView>()
  const viewsAwaitingFirstNavigation = new WeakSet<WebContentsView>()
  const playerAttributionModes = new WeakMap<WebContentsView, (enabled: boolean) => void>()
  const serviceWorkerTimingModes = new WeakMap<WebContentsView, (enabled: boolean) => void>()
  const embeddedBrowserLastCommittedUrls = new Map<string, string>()
  const embeddedBrowserIconUrls = new Map<string, string>()
  const embeddedBrowserIconSourceUrls = new Map<string, string>()
  const browserMedia = new EmbeddedBrowserMedia(owner => history.accountScope(owner), id => embeddedBrowserIconUrls.get(id))
  const openFiles = new EmbeddedBrowserOpenFileFlow(tabId => embeddedBrowserLastCommittedUrls.get(tabId))
  const tabPopups = new Map<string, Set<BrowserWindow>>()
  const parkedPopups = new WeakSet<BrowserWindow>()
  const tabOwners = new EmbeddedBrowserTabOwners(closeEmbeddedBrowserTab, tabId => {
    const host = viewHosts.host(tabId)
    if (host) viewHosts.deactivate(host)
    for (const popup of tabPopups.get(tabId) ?? []) {
      if (!popup.isDestroyed() && popup.isVisible()) {
        parkedPopups.add(popup)
        popup.hide()
      }
    }
  })
  const viewHosts = new EmbeddedBrowserViewHosts(tabId => {
    memorySaver.visibilityChanged(tabId)
    documents.cancelFileDrop(tabId)
    const owner = tabOwners.get(tabId)
    if (owner) addressPopups.get(owner)?.dismiss(tabId)
  }, tabId => {
    memorySaver.visibilityChanged(tabId)
    if (historyRecorders.get(tabId)?.hasSession()) sendTabEvent(tabId, 'embedded-browser:site-security:changed', tabId)
  })

  function ownsTab(sender: Electron.WebContents, tabId: string) {
    return tabOwners.get(tabId) === sender
  }

  function activeSiteSecurity(sender: Electron.WebContents, tabId: string) {
    if (!ownsTab(sender, tabId) || !historyRecorders.get(tabId)?.hasSession()) return null
    const host = viewHosts.host(tabId)
    const contents = getEmbeddedBrowserView(tabId)?.webContents
    if (!host || host.isDestroyed() || !contents || viewHosts.activeTab(host) !== tabId) return null
    const security = siteSecurity.get(contents)
    return security ? { host, revision: viewHosts.revision(host), security } : null
  }

  async function readSiteCookieCount(sender: Electron.WebContents, tabId: string) {
    const site = activeSiteSecurity(sender, tabId)
    if (!site) return null
    const result = await site.security.readCookieCount()
    const current = activeSiteSecurity(sender, tabId)
    return current?.security === site.security && current.host === site.host && current.revision === site.revision ? result : null
  }

  function installAddressPopup(owner: BrowserWindow, documentUrl: string) {
    const sender = owner.webContents
    const popup = installBrowserAddressPopup(owner, documentUrl, tabId => {
      if (!history.hasSession(sender) || !ownsTab(sender, tabId)) return null
      const parent = viewHosts.host(tabId)
      const page = getEmbeddedBrowserView(tabId)?.webContents
      return parent && page && viewHosts.activeTab(parent) === tabId ? { parent, page } : null
    })
    addressPopups.set(sender, popup)
    return popup.handlePopup
  }
  const memorySaver = new EmbeddedBrowserMemorySaver({
    isAttached: tabId => !!viewHosts.host(tabId),
    ownsPage(tabId, contents, owner) {
      const view = embeddedBrowserViews.get(tabId)
      return !!view && view.webContents === contents && ownsTab(owner, tabId)
        && history.hasSession(owner) && !viewsAwaitingFirstNavigation.has(view)
    },
    canRelease(tabId) {
      return !tabPopups.has(tabId) && !browserMedia.hasPlayer(tabId) && !openFiles.hasTab(tabId)
        && documents.canRelease(tabId)
    },
    released(tabId) {
      // Native destruction already released the player and capture registration.
      // Remove the exact guest before any script-close listener sees the destroyed event.
      embeddedBrowserViews.delete(tabId)
      clearEmbeddedBrowserPageDragSources(tabId)
    },
    markDiscarded(tabId) {
      // sendTabEvent requires this tab's original library to be current.
      emitEmbeddedBrowserState({ tabId, state: 'idle', details: 'memory-release', isLoading: false })
    },
    wake(tabId) {
      const host = viewHosts.host(tabId)
      if (host) activateEmbeddedBrowserTab(host, tabId)
    },
  })

  function sendTabEvent(tabId: string | undefined, channel: string, payload: unknown) {
    const owner = tabOwners.get(tabId)
    if (!owner || owner.isDestroyed()) return false
    owner.send(channel, payload)
    return true
  }

  function emitEmbeddedBrowserState(payload: EmbeddedBrowserStatePayload) {
    sendTabEvent(payload.tabId, 'embedded-browser:state', payload)
  }

  function resolveBrowserHost(sender: Electron.WebContents, host?: BrowserWorkspaceHost) {
    const owner = options.resolveOwner ? options.resolveOwner(sender) : options.getMainWindow()
    if (!owner || owner.isDestroyed() || owner.webContents !== sender) return null
    if (host === undefined) return owner
    if (!host || !ownsWorkspaceLibrary(sender, host.libraryId)) return null
    if (host.windowId === 'main') return owner
    return isWorkspaceChildId(host.windowId) ? options.getLayoutWindow?.(owner, host.windowId, host.libraryId) ?? null : null
  }

  function browserWindowForTab(tabId: string) {
    const owner = tabOwners.get(tabId)
    return viewHosts.host(tabId) ?? (owner && !owner.isDestroyed() ? resolveBrowserHost(owner) : null)
  }

  function emitCredentialCaptured(payload: EmbeddedBrowserCapturedCredentialEvent) {
    sendTabEvent(payload.tabId, 'embedded-browser:credential-captured', payload)
  }

  function emitCredentialAutoFilled(payload: {
    documentId: string
    tabId: string
    domain: string
    filledUsername: string
    alternatives: Array<{ id: string; username: string }>
  }) {
    sendTabEvent(payload.tabId, 'embedded-browser:credential-autofilled', payload)
  }

  function resolveEmbeddedBrowserTabIdByWebContents(targetContents: Electron.WebContents) {
    for (const [tabId, view] of embeddedBrowserViews.entries()) {
      if (view.webContents === targetContents) {
        return tabId
      }
    }
    return null
  }

  function getEmbeddedBrowserTitle(view: WebContentsView) {
    const runtimeTitle = view.webContents.getTitle()
    if (runtimeTitle.trim()) {
      return runtimeTitle
    }
    return undefined
  }

  function emitEmbeddedBrowserTabState(
    tabId: string,
    view: WebContentsView,
    payload: Omit<EmbeddedBrowserStatePayload, 'tabId' | 'title' | 'url'> & {
      iconSourceUrl?: string
      iconUrl?: string
      title?: string
      url?: string
    },
  ) {
    if (!view.webContents || view.webContents.isDestroyed() || embeddedBrowserViews.get(tabId) !== view) return
    const currentDocument = !payload.url || payload.url === view.webContents.getURL()
    const title = payload.title ?? getEmbeddedBrowserTitle(view)
    if (currentDocument && payload.details === 'page-favicon-updated') browserMedia.updateFavicon(tabId)
    emitEmbeddedBrowserState({
      canGoBack: view.webContents.canGoBack(),
      canGoForward: view.webContents.canGoForward(),
      iconSourceUrl: currentDocument ? embeddedBrowserIconSourceUrls.get(tabId) : '',
      iconUrl: currentDocument ? embeddedBrowserIconUrls.get(tabId) : '',
      tabId,
      title,
      titleSource: title ? 'page' : undefined,
      ...payload,
    })
  }

  function emitEmbeddedBrowserTabSnapshot(
    tabId: string,
    view: WebContentsView,
    payload?: Omit<EmbeddedBrowserStatePayload, 'tabId' | 'title' | 'url'> & {
      iconSourceUrl?: string
      iconUrl?: string
      title?: string
      url?: string
    },
  ) {
    emitEmbeddedBrowserTabState(tabId, view, {
      state: 'ready',
      url: payload?.url ?? (embeddedBrowserLastCommittedUrls.get(tabId) || view.webContents.getURL() || undefined),
      ...payload,
    })
  }

  function getEmbeddedBrowserView(tabId: string) {
    const view = embeddedBrowserViews.get(tabId)
    if (!view) return null
    if (!view.webContents || view.webContents.isDestroyed()) {
      embeddedBrowserViews.delete(tabId)
      embeddedBrowserLastCommittedUrls.delete(tabId)
      embeddedBrowserIconUrls.delete(tabId)
      embeddedBrowserIconSourceUrls.delete(tabId)
      if (view?.webContents) documents.getCaptureRuntime()?.disposeWebContents(view.webContents.id)
      return null
    }
    return view
  }

  function handleActiveViewInputShortcut(input: Electron.Input, window = options.getMainWindow()) {
    const tabId = viewHosts.activeTab(window)
    const view = tabId && getEmbeddedBrowserView(tabId)
    return view ? handleEmbeddedBrowserInputShortcut(view.webContents, input) : false
  }

  function toggleActiveViewDevTools() {
    const tabId = viewHosts.activeTab(BrowserWindow.getFocusedWindow())
    const view = tabId && getEmbeddedBrowserView(tabId)
    if (!view) return false
    toggleEmbeddedBrowserDevTools(view.webContents)
    return true
  }

  function openPageTab(sourceTabId: string, view: WebContentsView, url: string, background: boolean, openerSite?: string) {
    const owner = tabOwners.get(sourceTabId)
    const tabId = `browser-tab:${randomUUID()}`
    if (!owner || !tabOwners.claim(owner, tabId)) return false
    try {
      if (createEmbeddedBrowserView(tabId, view, openerSite) === view && sendTabEvent(tabId, BROWSER_PAGE_TAB, {
        type: 'open', tabId, sourceTabId, url, background,
      } satisfies BrowserPageTabEvent)) {
        // Only script-initiated closes leave this exact view registered. A reset
        // or a workspace close has already removed it before destroying the guest.
        view.webContents.once('destroyed', () => {
          if (embeddedBrowserViews.get(tabId) !== view) return
          sendTabEvent(tabId, BROWSER_PAGE_TAB, { type: 'close', tabId } satisfies BrowserPageTabEvent)
          void closeEmbeddedBrowserTab(tabId)
        })
        return true
      }
    } catch {
      runtimeLogger.warn('embedded browser page tab registration failed', { tabId, sourceTabId })
    }
    // Leave native disposal to createWindow after it returns the rejected guest.
    embeddedBrowserViews.delete(tabId)
    void closeEmbeddedBrowserTab(tabId)
    return false
  }

  function createEmbeddedBrowserView(tabId: string, adoptedView?: WebContentsView, openerSite?: string): WebContentsView | null {
    const owner = tabOwners.get(tabId)
    if (!owner || owner.isDestroyed()) return null
    const recorder = historyRecorders.get(tabId) ?? history.createRecorder(owner)
    historyRecorders.set(tabId, recorder)
    const getPopupParent = () => browserWindowForTab(tabId)
    const initiatingSites = new WeakMap<Electron.WebContents, () => string>()
    const googleSignIn = { getLocale: () => options.getLocale?.(owner), openInChrome: openEmbeddedBrowserSiteInChrome }
    const view = createEmbeddedBrowserManagedView({
      adoptedView,
      pageTabs: {
        preload: options.credentialPreloadPath,
        canOpen: () => viewHosts.activeTab(viewHosts.host(tabId) ?? null) === tabId,
        open: (child, url, background) => openPageTab(tabId, child, url, background, initiatingSites.get(view.webContents)?.()),
      },
      getPopupParent,
      history: {
        start: () => historyRecorders.get(tabId)?.start(),
        commit: (...args) => historyRecorders.get(tabId)?.commit(...args),
        title: (...args) => historyRecorders.get(tabId)?.title(...args),
        favicon: (...args) => historyRecorders.get(tabId)?.favicon(...args),
      },
      historyMappedUrl: () => openFiles.pendingPageUrl(tabId),
      onOpenHistory: () => {
        const host = viewHosts.host(tabId)
        return Boolean(host && viewHosts.activeTab(host) === tabId && sendTabEvent(tabId, 'embedded-browser:history:open', tabId))
      },
      onPopupCreated: (popup, source) => {
        const popups = tabPopups.get(tabId) ?? new Set<BrowserWindow>()
        tabPopups.set(tabId, popups)
        popups.add(popup)
        popup.once('closed', () => {
          popups.delete(popup)
          if (!popups.size && tabPopups.get(tabId) === popups) tabPopups.delete(tabId)
        })
        const getSite = bindGoogleSignInRefusal(popup.webContents, {
          ...googleSignIn, siteUrl: initiatingSites.get(source)?.() ?? source.getURL(), getParent: () => popup,
        })
        initiatingSites.set(popup.webContents, getSite)
      },
      bindCurrentProbeFrame: (frameTabId, frameView, frame) => {
        if (documents.isProbeSuspended(frameView)) return
        const doc = documents.getCaptureRuntime()?.bindProbeDocument(frameTabId)
        if (doc) void frame.executeJavaScript(doc.script, true).catch(() => undefined)
      },
      createIfMissingProbe: documents.installProbe,
      currentUrls: embeddedBrowserLastCommittedUrls,
      debugEnabled: options.debugEnabled,
      emitTabState: emitEmbeddedBrowserTabState,
      getOwner: () => tabOwners.get(tabId) ?? null,
      iconSourceUrls: embeddedBrowserIconSourceUrls,
      iconUrls: embeddedBrowserIconUrls,
      credentialPreloadPath: options.credentialPreloadPath,
      onDocumentNavigated: documents.onDocumentNavigated,
      onLibraryFileDropPayload: documents.onFileDrop,
      onPageDragPayload: (pageDragTabId, payload) => {
        const sourceUrl = typeof payload.sourceUrl === 'string' ? payload.sourceUrl : ''
        const resourceId = documents.getCaptureRuntime()?.resolveResourceIdByUrl(pageDragTabId, sourceUrl)
        recordEmbeddedBrowserPageDragSource(
          pageDragTabId,
          resourceId ? { ...payload, resourceId } : payload,
        )
      },
      onViewDestroyed: destroyedTabId => documents.onViewDestroyed(destroyedTabId, view),
      onViewRenderProcessGone: documents.onViewRenderProcessGone,
      tabId,
      tryDispatchPendingOpenFile: async (targetTabId, view) => openFiles.tryDispatch(targetTabId, view),
      views: embeddedBrowserViews,
    })
    initiatingSites.set(view.webContents, bindGoogleSignInRefusal(view.webContents, {
      ...googleSignIn,
      openerSite,
      getParent: () => {
        const host = getPopupParent()
        return host && viewHosts.activeTab(host) === tabId ? host : null
      },
    }))
    bindEmbeddedBrowserCredentialPage(view.webContents, tabId,
      () => Boolean(tabOwners.get(tabId) && view.webContents && !view.webContents.isDestroyed() && embeddedBrowserViews.get(tabId) === view),
      emitCredentialCaptured, emitCredentialAutoFilled)
    const binding = documents.getCaptureRuntime()?.registerView({
      pageUrl: embeddedBrowserLastCommittedUrls.get(tabId) || view.webContents.getURL(),
      tabId,
      webContents: view.webContents,
    })
    if (!binding) {
      embeddedBrowserViews.delete(tabId)
      if (!adoptedView && !view.webContents.isDestroyed()) {
        view.webContents.close({ waitForBeforeUnload: false })
      }
      runtimeLogger.error('embedded browser capture owner registration failed', { tabId })
      return null
    }
    const origin = tabOwners.origin(tabId)
    if (origin) {
      browserMedia.bind(tabId, origin.libraryId, owner, view.webContents, () => (
        embeddedBrowserViews.get(tabId) === view && tabOwners.origin(tabId) === origin
      ))
    }
    if (origin && !siteSecurity.has(view.webContents)) {
      siteSecurity.set(view.webContents, bindBrowserSiteSecurity(view.webContents, () => {
        if (historyRecorders.get(tabId)?.hasSession()) sendTabEvent(tabId, 'embedded-browser:site-security:changed', tabId)
      }, certificates, origin, () => tabOwners.origin(tabId) === origin && !!history.accountScope(owner)))
    }
    playerAttributionModes.set(view, bindPlayerAttribution(view.webContents, () => documents.getCaptureRuntime()?.bindPlayerDocument(view.webContents.id) ?? null))
    serviceWorkerTimingModes.set(view, bindServiceWorkerTiming(
      view.webContents,
      () => documents.getCaptureRuntime()?.bindServiceWorkerTimingDocument(view.webContents.id) ?? null,
    ))
    memorySaver.track(tabId, owner, view.webContents)
    return view
  }

  function activateEmbeddedBrowserTab(
    targetWindow: BrowserWindow | null,
    tabId: string | null,
    activateOptions: { createIfMissing?: boolean } = {},
  ) {
    if (!targetWindow || targetWindow.isDestroyed()) {
      return null
    }
    if (!tabId) {
      viewHosts.deactivate(targetWindow)
      return null
    }
    const owner = tabOwners.get(tabId)
    if (!owner) return null
    if (historyRecorders.has(tabId) && !historyRecorders.get(tabId)?.hasSession()) {
      historyRecorders.set(tabId, history.createRecorder(owner))
    }
    // Explicit navigation supersedes an old document. Ordinary tab selection wakes it.
    const resume = memorySaver.resumeState(tabId, owner)
    const deferredUrl = resume && 'navigateTo' in resume && !activateOptions.createIfMissing ? resume.navigateTo : undefined
    const retainedView = getEmbeddedBrowserView(tabId)
    const nextView = retainedView
      ?? (resume || activateOptions.createIfMissing ? createEmbeddedBrowserView(tabId) : null)
    if (resume && nextView) {
      memorySaver.clearResumeState(tabId)
      if (!activateOptions.createIfMissing && !('navigateTo' in resume)) {
        restoreIdlePage(nextView.webContents, resume)
      } else if (!retainedView) {
        // A beforeunload veto retains the document and its metadata until the new navigation commits.
        embeddedBrowserLastCommittedUrls.delete(tabId)
        embeddedBrowserIconUrls.delete(tabId)
        embeddedBrowserIconSourceUrls.delete(tabId)
      }
    }
    if (nextView && viewsAwaitingFirstNavigation.has(nextView)) {
      if (!activateOptions.createIfMissing && !deferredUrl) {
        viewHosts.show(targetWindow, tabId, null)
        return null
      }
      viewsAwaitingFirstNavigation.delete(nextView)
    }
    viewHosts.show(targetWindow, tabId, nextView)
    if (nextView && deferredUrl) {
      // The original IPC already returned while close was pending. Load errors still reach the tab via state events.
      void navigateEmbeddedBrowserView(tabId, nextView, deferredUrl, 'navigate-exception').catch(() => undefined)
    }
    for (const popup of tabPopups.get(tabId) ?? []) {
      if (parkedPopups.delete(popup) && !popup.isDestroyed()) popup.showInactive()
    }
    return nextView
  }

  async function navigateEmbeddedBrowserView(
    normalizedTabId: string,
    view: WebContentsView,
    normalizedUrl: string,
    errorDetails: 'open-exception' | 'navigate-exception',
  ) {
    setLastEmbeddedBrowserDownload(view.webContents)
    emitEmbeddedBrowserTabState(normalizedTabId, view, {
      details: 'load-url',
      state: 'loading',
      url: normalizedUrl,
    })
    try {
      await view.webContents.loadURL(normalizedUrl)
    } catch (error) {
      // Electron includes the entire attempted URL in loadURL errors, including secrets.
      // Rejected IPC handlers are automatically printed in the main process.
      const message = String(error instanceof Error ? error.message : error).match(/^(?:Error: )?(ERR_[A-Z_]+)/)?.[1] ?? 'ERR_FAILED'
      if (message === 'ERR_ABORTED') return
      if (embeddedBrowserViews.get(normalizedTabId) === view && !view.webContents.isDestroyed()) {
        emitEmbeddedBrowserTabState(normalizedTabId, view, {
          details: errorDetails,
          ...(view.webContents.isLoading() ? {} : { isLoading: false }),
          state: 'error',
          message: `页面加载失败：${message}`,
          url: normalizedUrl,
        })
      }
      throw new Error(message)
    }
  }

  async function closeEmbeddedBrowserTab(tabId: string, forgetOwner = true) {
    const normalizedTabId = String(tabId || '').trim()
    if (!normalizedTabId) {
      return
    }
    memorySaver.forget(normalizedTabId)
    browserMedia.release(normalizedTabId)
    const { transferCleanupPromise, hlsCleanupPromise } = closing.begin(normalizedTabId)
    const host = viewHosts.host(normalizedTabId)
    if (host) viewHosts.deactivate(host)
    const view = getEmbeddedBrowserView(normalizedTabId)
    if (view) closing.forgetPlayer(view)
    embeddedBrowserViews.delete(normalizedTabId)
    embeddedBrowserLastCommittedUrls.delete(normalizedTabId)
    embeddedBrowserIconUrls.delete(normalizedTabId)
    embeddedBrowserIconSourceUrls.delete(normalizedTabId)
    clearEmbeddedBrowserPageDragSources(normalizedTabId)
    closing.closePreview(normalizedTabId)
    documents.getCaptureRuntime()?.closeTab(normalizedTabId)
    if (forgetOwner) {
      historyRecorders.delete(normalizedTabId)
      tabOwners.forget(normalizedTabId)
    }
    openFiles.resetTab(normalizedTabId)
    // Closing the guest releases its native media session even if spool cleanup stalls.
    const contents = view?.webContents
    if (contents && !contents.isDestroyed()) contents.close({ waitForBeforeUnload: false })
    await closing.clearSpool(normalizedTabId)
    await transferCleanupPromise
    await hlsCleanupPromise
  }

  function handleSetBounds(sender: Electron.WebContents, bounds: EmbeddedBrowserBounds, host?: BrowserWorkspaceHost) {
    const targetWindow = resolveBrowserHost(sender, host)
    if (!targetWindow || !bounds || ![bounds.x, bounds.y, bounds.width, bounds.height].every(Number.isFinite)) return
    const zoom = targetWindow.webContents.getZoomFactor()
    const toDip = (value: number) => Math.min(0x7fffffff, Math.max(0, Math.round(value * zoom)))
    const width = toDip(bounds.width)
    const height = toDip(bounds.height)
    const radius = typeof bounds.bottomRadius === 'number' && Number.isFinite(bounds.bottomRadius)
      ? Math.min(toDip(bounds.bottomRadius), Math.floor(Math.min(width, height) / 2)) : 0
    viewHosts.setBounds(targetWindow, {
      x: toDip(bounds.x), y: toDip(bounds.y), width, height,
    }, radius, bounds.squareRight === true)
  }

  async function handleCloseTab(sender: Electron.WebContents, tabId: string) {
    if (ownsTab(sender, tabId)) await closeEmbeddedBrowserTab(tabId)
  }

  function handleDeactivate(sender: Electron.WebContents, host?: BrowserWorkspaceHost) {
    const targetWindow = resolveBrowserHost(sender, host)
    if (targetWindow) viewHosts.deactivate(targetWindow)
  }

  function getLastCommittedUrl(tabId: string) {
    return embeddedBrowserLastCommittedUrls.get(tabId)
  }

  async function handleReload(tabId: string, useHttpCache = false) {
    const normalizedTabId = String(tabId || '').trim()
    if (!normalizedTabId) {
      return
    }
    const view = getEmbeddedBrowserView(normalizedTabId)
    if (!view || view.webContents.isDestroyed()) {
      return
    }
    emitEmbeddedBrowserTabState(normalizedTabId, view, {
      details: 'reload',
      state: 'loading',
      url: embeddedBrowserLastCommittedUrls.get(normalizedTabId) || view.webContents.getURL() || undefined,
    })
    if (useHttpCache) view.webContents.reload()
    else view.webContents.reloadIgnoringCache()
    emitEmbeddedBrowserTabSnapshot(normalizedTabId, view, {
      details: 'reload-requested',
    })
  }

  return {
    history, browserMedia, sendTabEvent, installAddressPopup, handleActiveViewInputShortcut, toggleActiveViewDevTools,
    pageTitle(tabId: string) {
      const view = getEmbeddedBrowserView(tabId)
      return view && !view.webContents.isDestroyed() ? getEmbeddedBrowserTitle(view) : undefined
    },
    capturePage: {
      getView: getEmbeddedBrowserView,
      hosts: viewHosts,
      reload: handleReload,
      createWaitingView(tabId: string) {
        const view = createEmbeddedBrowserView(tabId)
        if (view) viewsAwaitingFirstNavigation.add(view)
        return view
      },
      syncObservers(view: WebContentsView, attribution: boolean, timing: boolean) {
        playerAttributionModes.get(view)?.(attribution)
        serviceWorkerTimingModes.get(view)?.(timing)
      },
    },
    permissions: { certificates, activeSiteSecurity, resolveEmbeddedBrowserTabIdByWebContents, browserWindowForTab },
    navigation: {
      resolveBrowserHost, tabOwners, ownsTab, viewHosts, openFiles, memorySaver,
      getEmbeddedBrowserView, createEmbeddedBrowserView, activateEmbeddedBrowserTab, closeEmbeddedBrowserTab,
      navigateEmbeddedBrowserView, emitEmbeddedBrowserState, emitEmbeddedBrowserTabState, emitEmbeddedBrowserTabSnapshot,
      getLastCommittedUrl,
      isCurrent: (tabId: string, view: WebContentsView) => embeddedBrowserViews.get(tabId) === view,
      markNavigating: (view: WebContentsView) => viewsAwaitingFirstNavigation.delete(view),
    },
    readSiteCookieCount, handleSetBounds, handleCloseTab, handleDeactivate,
  }
}

import type { BrowserWorkspaceHost } from '../../src/shared/browser-workspace-host'
import type { BrowserWindow, WebContentsView } from 'electron'
import { matchesLastEmbeddedBrowserDownload, setLastEmbeddedBrowserDownload } from './embeddedBrowserService'
import { hasPageCapture, isCaptureFeatureEnabled, type CaptureMode, type ResourceStateSnapshot } from './embedded-browser/contracts/captured-resource'
import { stageEmbeddedBrowserOpenFile } from './embeddedBrowserOpenFile'
import type { createEmbeddedBrowserTabViews } from './embeddedBrowserTabViews'

type TabAccess = ReturnType<typeof createEmbeddedBrowserTabViews>['navigation']
type NavigationTabs = Omit<TabAccess, 'tabOwners' | 'viewHosts' | 'memorySaver' | 'openFiles'> & {
  tabOwners: Pick<TabAccess['tabOwners'], 'claim' | 'get'>
  viewHosts: Pick<TabAccess['viewHosts'], 'host'>
  memorySaver: Pick<TabAccess['memorySaver'], 'deferNavigation'>
  openFiles: Pick<TabAccess['openFiles'], 'version' | 'resetTab' | 'bind' | 'tryDispatch'>
}

interface NavigationCapture {
  getSnapshot(tabId: string): ResourceStateSnapshot | null
  setMode(tabId: string, mode: CaptureMode): void
  startBufferedPlayer(tabId: string, view: WebContentsView): void
  installProbe(tabId: string, view: WebContentsView): Promise<boolean>
}

export function createEmbeddedBrowserNavigation(
  tabs: NavigationTabs,
  capture: NavigationCapture,
  releaseDrops: (tabId: string) => void,
  matchesDownloadNavigation: (tabId: string, url: string) => Promise<boolean>,
) {
  const {
    resolveBrowserHost, tabOwners, viewHosts, openFiles, memorySaver,
    getEmbeddedBrowserView, createEmbeddedBrowserView, activateEmbeddedBrowserTab, closeEmbeddedBrowserTab,
    navigateEmbeddedBrowserView, emitEmbeddedBrowserState, emitEmbeddedBrowserTabState, emitEmbeddedBrowserTabSnapshot,
    getLastCommittedUrl,
  } = tabs

  async function loadEmbeddedBrowserUrl(
    targetWindow: BrowserWindow | null,
    tabId: string,
    url: string,
    errorDetails: 'open-exception' | 'navigate-exception',
    activateOnly = false,
  ) {
    if (!targetWindow || targetWindow.isDestroyed()) {
      return
    }
    const normalizedTabId = String(tabId || '').trim()
    if (!normalizedTabId) {
      return
    }
    const view = activateEmbeddedBrowserTab(targetWindow, normalizedTabId, { createIfMissing: true })
    if (!view || view.webContents.isDestroyed()) {
      return
    }
    const normalizedUrl = String(url || '').trim()
    if (!normalizedUrl) {
      emitEmbeddedBrowserTabState(normalizedTabId, view, {
        isLoading: false,
        state: 'ready',
        url: getLastCommittedUrl(normalizedTabId) || undefined,
      })
      return
    }
    const currentUrl = getLastCommittedUrl(normalizedTabId) || view.webContents.getURL()
    if (activateOnly) {
      let matchesDownload = matchesLastEmbeddedBrowserDownload(view.webContents, normalizedUrl)
      if (!matchesDownload && (!currentUrl || currentUrl === 'about:blank')) {
        const version = openFiles.version(normalizedTabId)
        matchesDownload = await matchesDownloadNavigation(normalizedTabId, normalizedUrl)
          .catch(() => false)
        if (!tabs.isCurrent(normalizedTabId, view) || view.webContents.isDestroyed()
          || openFiles.version(normalizedTabId) !== version) return
        if (matchesDownload) setLastEmbeddedBrowserDownload(view.webContents, [normalizedUrl])
      }
      if (matchesDownload) {
        emitEmbeddedBrowserTabState(normalizedTabId, view, {
          details: 'download-handoff', isLoading: false, state: 'ready', url: normalizedUrl,
        })
        return
      }
    }
    if (activateOnly && currentUrl === normalizedUrl) {
      emitEmbeddedBrowserTabState(normalizedTabId, view, {
        isLoading: view.webContents.isLoading(),
        state: 'ready',
        url: currentUrl || undefined,
      })
      return
    }
    if (!activateOnly && memorySaver.deferNavigation(normalizedTabId, view.webContents, normalizedUrl)) return
    await navigateEmbeddedBrowserView(normalizedTabId, view, normalizedUrl, errorDetails)
  }

  async function handleOpenTab(sender: Electron.WebContents, tabId: string, url?: string, host?: BrowserWorkspaceHost) {
    const targetWindow = resolveBrowserHost(sender, host)
    if (!targetWindow || !tabOwners.claim(sender, tabId)) return
    const normalizedTabId = String(tabId || '').trim()
    const retained = activateEmbeddedBrowserTab(targetWindow, normalizedTabId)
    if (retained) {
      const handoff = url && matchesLastEmbeddedBrowserDownload(retained.webContents, url)
      emitEmbeddedBrowserTabSnapshot(normalizedTabId, retained, {
        state: 'ready', isLoading: retained.webContents.isLoading(), ...(handoff ? { url, details: 'download-handoff' } : {}),
      })
      return
    }
    openFiles.resetTab(normalizedTabId)
    const normalizedUrl = String(url || '').trim()
    if (!normalizedUrl) {
      activateEmbeddedBrowserTab(targetWindow, normalizedTabId, { createIfMissing: false })
      emitEmbeddedBrowserState({
        canGoBack: false,
        canGoForward: false,
        isLoading: false,
        state: 'ready',
        tabId: normalizedTabId,
        titleSource: 'system',
      })
      return
    }
    await loadEmbeddedBrowserUrl(targetWindow, normalizedTabId, normalizedUrl, 'open-exception', true)
  }

  function handleActivateTab(sender: Electron.WebContents, tabId: string | null, host?: BrowserWorkspaceHost) {
    const targetWindow = resolveBrowserHost(sender, host)
    if (!targetWindow || (tabId !== null && !tabOwners.claim(sender, tabId))) return
    const retained = activateEmbeddedBrowserTab(targetWindow, tabId, { createIfMissing: false })
    if (retained && tabId) emitEmbeddedBrowserTabSnapshot(tabId, retained, { state: 'ready', isLoading: retained.webContents.isLoading() })
  }

  async function handleNavigate(sender: Electron.WebContents, tabId: string, url: string, host?: BrowserWorkspaceHost) {
    const targetWindow = resolveBrowserHost(sender, host)
    if (!targetWindow || !tabOwners.claim(sender, tabId)) return
    const normalizedTabId = String(tabId || '').trim()
    releaseDrops(normalizedTabId)
    openFiles.resetTab(normalizedTabId)
    await loadEmbeddedBrowserUrl(targetWindow, normalizedTabId, url, 'navigate-exception')
  }

  async function handleOpenMappedFile(
    sender: Electron.WebContents,
    tabId: string,
    pageUrl: string,
    sourceUrl: string,
    fileName: string,
    host?: BrowserWorkspaceHost,
  ) {
    const targetWindow = resolveBrowserHost(sender, host)
    if (!targetWindow || !tabOwners.claim(sender, tabId)) return
    const normalizedTabId = String(tabId || '').trim()
    const normalizedPageUrl = String(pageUrl || '').trim()
    const normalizedSourceUrl = String(sourceUrl || '').trim()
    const normalizedFileName = String(fileName || '').trim() || 'file'
    if (!normalizedTabId || !normalizedPageUrl || !normalizedSourceUrl) {
      return
    }

    releaseDrops(normalizedTabId)

    const requestVersion = openFiles.resetTab(normalizedTabId)
    if (requestVersion === undefined) return
    // Bind the view while this action is authorized. Finishing the staging copy in
    // another workspace must neither attach A over B nor drop the file-open request.
    const view = getEmbeddedBrowserView(normalizedTabId) ?? createEmbeddedBrowserView(normalizedTabId)
    if (!view) return
    const stagedPath = await stageEmbeddedBrowserOpenFile(normalizedSourceUrl, normalizedFileName)
    if (!openFiles.bind(normalizedTabId, requestVersion, normalizedPageUrl, stagedPath)) return

    if (tabs.ownsTab(sender, normalizedTabId) && !targetWindow.isDestroyed()) {
      await loadEmbeddedBrowserUrl(targetWindow, normalizedTabId, normalizedPageUrl, 'navigate-exception')
    } else if (getEmbeddedBrowserView(normalizedTabId) === view) {
      tabs.markNavigating(view)
      // The page is parked. Its normal load listeners deliver the staged file.
      await view.webContents.loadURL(normalizedPageUrl).catch(() => { throw new Error('ERR_FAILED') })
    }
    if (openFiles.version(normalizedTabId) !== requestVersion) return

    if (getEmbeddedBrowserView(normalizedTabId) === view) {
      void openFiles.tryDispatch(normalizedTabId, view)
    }
  }

  async function handleClearCacheAndReload(tabId: string) {
    const normalizedTabId = String(tabId || '').trim()
    if (!normalizedTabId) {
      return false
    }
    const view = getEmbeddedBrowserView(normalizedTabId)
    if (!view || view.webContents.isDestroyed()) {
      return false
    }
    const browserSession = view.webContents.session
    await browserSession.clearCache()
    await browserSession.clearStorageData({
      storages: ['cachestorage', 'serviceworkers'],
    }).catch(() => undefined)
    const clearHostResolverCache = (browserSession as Electron.Session & { clearHostResolverCache?: () => Promise<void> }).clearHostResolverCache
    if (typeof clearHostResolverCache === 'function') {
      await clearHostResolverCache.call(browserSession).catch(() => undefined)
    }
    if (getEmbeddedBrowserView(normalizedTabId) !== view) return false
    emitEmbeddedBrowserTabState(normalizedTabId, view, {
      details: 'clear-cache-reload',
      state: 'loading',
      url: getLastCommittedUrl(normalizedTabId) || view.webContents.getURL() || undefined,
    })
    view.webContents.reloadIgnoringCache()
    emitEmbeddedBrowserTabSnapshot(normalizedTabId, view, {
      details: 'clear-cache-reload-requested',
    })
    return true
  }

  async function handleResetPageStorageAndReload(tabId: string) {
    const normalizedTabId = String(tabId || '').trim()
    if (!normalizedTabId) {
      return false
    }
    const currentView = getEmbeddedBrowserView(normalizedTabId)
    if (!currentView || currentView.webContents.isDestroyed()) {
      return false
    }
    const owner = tabOwners.get(normalizedTabId)
    const targetWindow = viewHosts.host(normalizedTabId) ?? (owner && resolveBrowserHost(owner))
    if (!targetWindow || targetWindow.isDestroyed()) {
      return false
    }
    const reloadUrl = getLastCommittedUrl(normalizedTabId) || currentView.webContents.getURL() || ''
    if (!reloadUrl) {
      return false
    }
    let reloadOrigin = ''
    try {
      const parsedUrl = new URL(reloadUrl)
      reloadOrigin = parsedUrl.origin === 'null' ? '' : parsedUrl.origin
    } catch {
      reloadOrigin = ''
    }
    if (!reloadOrigin) {
      return false
    }
    const previousCaptureSnapshot = capture.getSnapshot(normalizedTabId)
    const previousCaptureMode = previousCaptureSnapshot?.status === 'active'
      ? previousCaptureSnapshot.captureMode
      : 'off'
    const browserSession = currentView.webContents.session
    await browserSession.clearStorageData({
      origin: reloadOrigin,
      storages: ['cachestorage', 'serviceworkers', 'indexdb'],
    }).catch(() => undefined)
    emitEmbeddedBrowserTabState(normalizedTabId, currentView, {
      details: 'reset-page-storage',
      state: 'loading',
      url: reloadUrl,
    })
    await closeEmbeddedBrowserTab(normalizedTabId, false)
    if (!owner || !tabs.ownsTab(owner, normalizedTabId)) return false
    const nextView = activateEmbeddedBrowserTab(targetWindow, normalizedTabId, { createIfMissing: true })
    if (!nextView) {
      return false
    }
    capture.setMode(normalizedTabId, previousCaptureMode)
    if (isCaptureFeatureEnabled(previousCaptureMode, 'buffered')) capture.startBufferedPlayer(normalizedTabId, nextView)
    if (hasPageCapture(previousCaptureMode)) {
      await capture.installProbe(normalizedTabId, nextView)
    }
    await loadEmbeddedBrowserUrl(targetWindow, normalizedTabId, reloadUrl, 'navigate-exception')
    return true
  }

  async function handleGoBack(tabId: string) {
    const normalizedTabId = String(tabId || '').trim()
    if (!normalizedTabId) {
      return
    }
    const view = getEmbeddedBrowserView(normalizedTabId)
    if (!view || view.webContents.isDestroyed()) {
      return
    }
    if (view.webContents.canGoBack()) {
      view.webContents.goBack()
    }
    emitEmbeddedBrowserTabSnapshot(normalizedTabId, view, {
      details: 'history-back',
    })
  }

  async function handleGoForward(tabId: string) {
    const normalizedTabId = String(tabId || '').trim()
    if (!normalizedTabId) {
      return
    }
    const view = getEmbeddedBrowserView(normalizedTabId)
    if (!view || view.webContents.isDestroyed()) {
      return
    }
    if (view.webContents.canGoForward()) {
      view.webContents.goForward()
    }
    emitEmbeddedBrowserTabSnapshot(normalizedTabId, view, {
      details: 'history-forward',
    })
  }

  return {
    handleOpenTab, handleActivateTab, handleNavigate, handleOpenMappedFile,
    handleClearCacheAndReload, handleResetPageStorageAndReload, handleGoBack, handleGoForward,
  }
}

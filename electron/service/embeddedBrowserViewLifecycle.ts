import crypto from 'node:crypto'
import { WebContentsView, type WebContents } from 'electron'
import { runtimeLogger } from '../runtimeLogger'
import {
  EMBEDDED_BROWSER_PARTITION,
} from './embeddedBrowserService'
import {
  collectEmbeddedBrowserDebugMeta,
} from './embeddedBrowserMainSupport'
import { bindEmbeddedBrowserTabFavicon } from './embeddedBrowserTabFavicon'
import { type EmbeddedBrowserStatePayload } from './embeddedBrowserMainTypes'
import {
  type BoundPageProbeDocument,
} from './embedded-browser/capture/adapters/electron-page-probe'
import {
  EMBEDDED_BROWSER_AUTOFILL_CONSOLE_PREFIX,
  EMBEDDED_BROWSER_CREDENTIAL_CONSOLE_PREFIX,
  createCredentialDetectionScript,
} from './embeddedBrowserCredentialDetectionScript'
import {
  EMBEDDED_BROWSER_PAGE_DRAG_CONSOLE_PREFIX,
  createEmbeddedBrowserPageDragSourceScript,
} from './embeddedBrowserPageDragSourceScript'
import {
  EMBEDDED_BROWSER_LIBRARY_FILE_DROP_CONSOLE_PREFIX,
  EMBEDDED_BROWSER_LIBRARY_FILE_DROP_WORLD_ID,
  createEmbeddedBrowserLibraryFileDropScript,
} from './embeddedBrowserLibraryFileDropScript'
import {
  handleEmbeddedBrowserInputShortcut,
  isDevToolsToggleShortcut,
  showEmbeddedBrowserContextMenu,
} from './embeddedBrowserInputShortcuts'

const embeddedBrowserProbeNewDocumentScriptIds = new WeakMap<WebContents, string>()
const EMBEDDED_BROWSER_POPUP_PLACEHOLDER_URLS = new Set(['', 'about:blank'])

type CreateEmbeddedBrowserViewOptions = {
  createIfMissingProbe: (tabId: string, view: WebContentsView) => Promise<boolean>
  currentUrls: Map<string, string>
  debugEnabled: boolean
  emitTabState: (
    tabId: string,
    view: WebContentsView,
    payload: Omit<EmbeddedBrowserStatePayload, 'tabId' | 'title' | 'url'> & {
      iconSourceUrl?: string
      iconUrl?: string
      title?: string
      url?: string
    },
  ) => void
  getOwner: () => WebContents | null
  iconSourceUrls: Map<string, string>
  iconUrls: Map<string, string>
  onAutoFillReady: (tabId: string, domain: string) => void
  onCredentialPayload: (tabId: string, payload: Record<string, unknown>) => void
  onDocumentNavigated: (tabId: string, url: string) => void
  onLibraryFileDropPayload: (tabId: string, payload: Record<string, unknown>) => void
  onPageDragPayload: (tabId: string, payload: Record<string, unknown>) => void
  onViewDestroyed: (tabId: string) => void
  onViewRenderProcessGone: (tabId: string) => void
  tabId: string
  tryDispatchPendingOpenFile: (tabId: string, view: WebContentsView) => Promise<boolean>
  views: Map<string, WebContentsView>
}

function isEmbeddedBrowserPopupPlaceholderUrl(url: string) {
  return EMBEDDED_BROWSER_POPUP_PLACEHOLDER_URLS.has(String(url || '').trim().toLowerCase())
}

function isEmbeddedBrowserPopupNavigableUrl(url: string) {
  const normalizedUrl = String(url || '').trim()
  if (!normalizedUrl || isEmbeddedBrowserPopupPlaceholderUrl(normalizedUrl)) {
    return false
  }
  return !normalizedUrl.toLowerCase().startsWith('javascript:')
}

export function createEmbeddedBrowserView(
  options: CreateEmbeddedBrowserViewOptions,
) {
  const existingView = options.views.get(options.tabId)
  if (existingView?.webContents && !existingView.webContents.isDestroyed()) {
    return existingView
  }

  const view = new WebContentsView({
    webPreferences: {
      devTools: true,
      navigateOnDragDrop: false,
      partition: EMBEDDED_BROWSER_PARTITION,
    },
  })
  // Electron can clear view.webContents as soon as the native surface is destroyed.
  const contents = view.webContents
  const isCurrentView = () => options.views.get(options.tabId) === view && !contents.isDestroyed()
  const libraryFileDropNonce = crypto.randomBytes(32).toString('hex')
  const installLibraryFileDropScript = () => contents.executeJavaScriptInIsolatedWorld(
    EMBEDDED_BROWSER_LIBRARY_FILE_DROP_WORLD_ID,
    [{ code: createEmbeddedBrowserLibraryFileDropScript(libraryFileDropNonce) }],
    true,
  )
  contents.setZoomFactor(1)
  const currentUserAgent = contents.getUserAgent()
  if (currentUserAgent.includes('Electron')) {
    contents.setUserAgent(
      currentUserAgent.replace(/\sElectron\/[^\s]+/g, ''),
    )
  }
  options.views.set(options.tabId, view)

  contents.on('before-input-event', (event, input) => {
    if (handleEmbeddedBrowserInputShortcut(contents, input)) {
      event.preventDefault()
    }
  })
  contents.on('context-menu', (_event, params) => {
    showEmbeddedBrowserContextMenu(contents, params)
  })

  let removeDevToolsInputListener: (() => void) | null = null
  const cleanupDevToolsInputListener = () => {
    removeDevToolsInputListener?.()
    removeDevToolsInputListener = null
  }
  contents.on('devtools-opened', () => {
    cleanupDevToolsInputListener()
    const devToolsWebContents = contents.devToolsWebContents
    if (!devToolsWebContents || devToolsWebContents.isDestroyed()) {
      return
    }
    const handleDevToolsInput = (event: Electron.Event, input: Electron.Input) => {
      if (!isDevToolsToggleShortcut(input)) {
        return
      }
      event.preventDefault()
      if (!contents.isDestroyed()) {
        contents.closeDevTools()
      }
    }
    devToolsWebContents.on('before-input-event', handleDevToolsInput)
    removeDevToolsInputListener = () => {
      devToolsWebContents.removeListener('before-input-event', handleDevToolsInput)
    }
  })

  const resetFavicon = bindEmbeddedBrowserTabFavicon(contents, isCurrentView, options.getOwner, (source, pixels) => {
    options.iconSourceUrls.set(options.tabId, source)
    options.iconUrls.set(options.tabId, pixels)
    options.emitTabState(options.tabId, view, {
      details: 'page-favicon-updated',
      iconSourceUrl: source,
      iconUrl: pixels,
      state: 'ready',
      url: contents.getURL(),
    })
  })
  let loadingRevision = 0
  contents.on('did-start-loading', () => {
    if (!isCurrentView()) return
    loadingRevision += 1
    options.emitTabState(options.tabId, view, {
      details: 'did-start-loading',
      isLoading: true,
      state: 'loading',
      url: contents.getURL() || options.currentUrls.get(options.tabId) || undefined,
    })
  })
  contents.on('dom-ready', () => {
    if (!isCurrentView()) return
    void options.createIfMissingProbe(options.tabId, view)
    contents.executeJavaScript(createCredentialDetectionScript(), true).catch(() => {})
    contents.executeJavaScript(
      createEmbeddedBrowserPageDragSourceScript(options.tabId),
      true,
    ).catch(() => {})
    installLibraryFileDropScript().catch(() => {})
  })
  contents.on(
    'did-frame-finish-load',
    (_event, _isMainFrame, frameProcessId, frameRoutingId) => {
      if (!isCurrentView()) return
      const frame = [contents.mainFrame, ...contents.mainFrame.framesInSubtree]
        .find((candidate) => (
          candidate.processId === frameProcessId
          && candidate.routingId === frameRoutingId
        ))
      frame?.executeJavaScript(
        createEmbeddedBrowserPageDragSourceScript(options.tabId),
        true,
      ).catch(() => {})
    },
  )
  contents.on('did-stop-loading', async () => {
    if (!isCurrentView()) return
    const stoppedRevision = ++loadingRevision
    const committedUrl = contents.getURL() || ''
    options.currentUrls.set(options.tabId, committedUrl)
    if (!contents.isLoading()) {
      options.emitTabState(options.tabId, view, { isLoading: false })
    }
    const isCurrentStop = () => (
      stoppedRevision === loadingRevision
      && isCurrentView()
      && !contents.isLoading()
      && contents.getURL() === committedUrl
    )
    await options.tryDispatchPendingOpenFile(options.tabId, view)
    if (!isCurrentStop()) return
    const meta = await collectEmbeddedBrowserDebugMeta(view, options.debugEnabled)
    if (!isCurrentStop()) return
    options.emitTabState(options.tabId, view, {
      details: 'did-stop-loading',
      ...(meta.length ? { meta } : {}),
      state: 'ready',
      url: committedUrl || undefined,
    })
  })
  contents.on('did-navigate', (_event, url) => {
    if (!isCurrentView()) return
    resetFavicon()
    options.iconSourceUrls.delete(options.tabId)
    options.iconUrls.delete(options.tabId)
    options.onDocumentNavigated(options.tabId, url)
    options.currentUrls.set(options.tabId, url)
    options.emitTabState(options.tabId, view, { details: 'did-navigate', iconSourceUrl: '', iconUrl: '', state: 'ready', url })
    void options.tryDispatchPendingOpenFile(options.tabId, view)
  })
  contents.on('did-navigate-in-page', (_event, url) => {
    if (!isCurrentView()) return
    options.currentUrls.set(options.tabId, url)
    options.emitTabState(options.tabId, view, { details: 'did-navigate-in-page', state: 'ready', url })
    void options.tryDispatchPendingOpenFile(options.tabId, view)
  })
  contents.on('page-title-updated', (_event, title) => {
    if (!isCurrentView()) return
    options.emitTabState(options.tabId, view, {
      details: 'page-title-updated',
      state: 'ready',
      title: title || undefined,
      url: options.currentUrls.get(options.tabId) || contents.getURL() || undefined,
    })
  })
  contents.on('did-fail-load', (_event, errorCode, errorDescription, validatedURL, isMainFrame) => {
    if (errorCode === -3 || !isMainFrame || !isCurrentView()) {
      return
    }
    loadingRevision += 1
    options.emitTabState(options.tabId, view, {
      details: `did-fail-load(${errorCode})`,
      isLoading: false,
      state: 'error',
      message: `页面加载失败：${errorDescription || '未知错误'}`,
      url: validatedURL,
    })
  })
  contents.on('render-process-gone', (_event, details) => {
    if (!isCurrentView()) return
    options.onViewRenderProcessGone(options.tabId)
    loadingRevision += 1
    options.emitTabState(options.tabId, view, {
      details: `render-process-gone:${details.reason}`,
      isLoading: false,
      state: 'error',
      message: `页面渲染进程异常退出：${details.reason}`,
      url: options.currentUrls.get(options.tabId) || contents.getURL() || undefined,
    })
  })
  contents.debugger.on('detach', () => {
    embeddedBrowserProbeNewDocumentScriptIds.delete(contents)
  })
  contents.on('devtools-closed', () => {
    cleanupDevToolsInputListener()
    if (isCurrentView()) {
      void options.createIfMissingProbe(options.tabId, view)
    }
  })
  contents.once('destroyed', () => {
    cleanupDevToolsInputListener()
    const replacement = options.views.get(options.tabId)
    if (!replacement || replacement === view) options.onViewDestroyed(options.tabId)
  })
  contents.on('console-message', (_event, level, message, line, sourceId) => {
    if (!isCurrentView()) return
    if (typeof message === 'string' && message.startsWith(EMBEDDED_BROWSER_CREDENTIAL_CONSOLE_PREFIX)) {
      try {
        options.onCredentialPayload(options.tabId, JSON.parse(message.slice(EMBEDDED_BROWSER_CREDENTIAL_CONSOLE_PREFIX.length)))
      } catch {
        // Malformed credential payload — ignore silently.
      }
      return
    }
    if (typeof message === 'string' && message.startsWith(EMBEDDED_BROWSER_AUTOFILL_CONSOLE_PREFIX)) {
      try {
        const payload = JSON.parse(message.slice(EMBEDDED_BROWSER_AUTOFILL_CONSOLE_PREFIX.length)) as Record<string, unknown>
        const domain = typeof payload.domain === 'string' ? payload.domain.trim() : ''
        if (domain) {
          options.onAutoFillReady(options.tabId, domain)
        }
      } catch {
        // Malformed autofill-ready payload.
      }
      return
    }
    if (typeof message === 'string' && message.startsWith(EMBEDDED_BROWSER_PAGE_DRAG_CONSOLE_PREFIX)) {
      try {
        options.onPageDragPayload(
          options.tabId,
          JSON.parse(message.slice(EMBEDDED_BROWSER_PAGE_DRAG_CONSOLE_PREFIX.length)),
        )
      } catch {
        // Malformed page drag payload — ignore silently.
      }
      return
    }
    if (typeof message === 'string' && message.startsWith(EMBEDDED_BROWSER_LIBRARY_FILE_DROP_CONSOLE_PREFIX)) {
      try {
        const payload = JSON.parse(
          message.slice(EMBEDDED_BROWSER_LIBRARY_FILE_DROP_CONSOLE_PREFIX.length),
        ) as Record<string, unknown>
        if (payload.nonce !== libraryFileDropNonce) return
        options.onLibraryFileDropPayload(
          options.tabId,
          payload,
        )
      } catch {
        // Malformed library file drop payload - ignore silently.
      }
      return
    }
    if (options.debugEnabled && level >= 2) {
      options.emitTabState(options.tabId, view, {
        details: `console:${sourceId}:${line}`,
        state: 'ready',
        message,
        meta: [`console-level=${level}`],
        url: options.currentUrls.get(options.tabId) || contents.getURL() || undefined,
      })
    }
  })
  const loadPopupUrlInCurrentTab = (url: string, details: string) => {
    const normalizedUrl = String(url || '').trim()
    if (!isEmbeddedBrowserPopupNavigableUrl(normalizedUrl) || !isCurrentView()) {
      return false
    }
    options.currentUrls.set(options.tabId, normalizedUrl)
    options.emitTabState(options.tabId, view, {
      details,
      state: 'loading',
      url: normalizedUrl,
    })
    void contents.loadURL(normalizedUrl).catch((error) => {
      runtimeLogger.warn('embedded browser popup navigation failed', {
        error: error instanceof Error ? error.message : String(error),
        tabId: options.tabId,
        url: normalizedUrl,
      })
    })
    return true
  }

  contents.setWindowOpenHandler(({ url }) => {
    if (isEmbeddedBrowserPopupPlaceholderUrl(url)) {
      return {
        action: 'allow',
        overrideBrowserWindowOptions: {
          frame: false,
          show: false,
          skipTaskbar: true,
        },
      }
    }
    loadPopupUrlInCurrentTab(url, 'window-open')
    return { action: 'deny' }
  })
  contents.on('did-create-window', (popupWindow, details) => {
    const popupContents = popupWindow.webContents
    let closeTimer: ReturnType<typeof setTimeout> | null = null
    const cleanupPopup = () => {
      if (closeTimer) {
        clearTimeout(closeTimer)
        closeTimer = null
      }
      if (!popupContents.isDestroyed()) {
        popupContents.removeListener('will-navigate', handlePopupNavigation)
        popupContents.removeListener('did-start-navigation', handlePopupNavigation)
      }
      popupWindow.removeListener('closed', cleanupPopup)
    }
    const closePopup = () => {
      cleanupPopup()
      if (!popupWindow.isDestroyed()) {
        popupWindow.close()
      }
    }
    const handlePopupNavigation = (
      event: Electron.Event & { isMainFrame?: boolean; url?: string },
      url?: string,
      _isInPlace?: boolean,
      isMainFrame?: boolean,
    ) => {
      const targetIsMainFrame = typeof event.isMainFrame === 'boolean' ? event.isMainFrame : isMainFrame
      if (targetIsMainFrame === false) {
        return
      }
      const targetUrl = String(event.url || url || '').trim()
      if (!loadPopupUrlInCurrentTab(targetUrl, 'window-open-placeholder')) {
        return
      }
      event.preventDefault()
      closePopup()
    }

    popupWindow.on('closed', cleanupPopup)
    popupWindow.webContents.on('will-navigate', handlePopupNavigation)
    popupWindow.webContents.on('did-start-navigation', handlePopupNavigation)
    closeTimer = setTimeout(closePopup, 15000)

    if (loadPopupUrlInCurrentTab(details.url, 'window-open-created')) {
      closePopup()
    }
  })

  return view
}

export async function installEmbeddedBrowserResourceProbe(
  tabId: string,
  view: WebContentsView,
  documents: {
    current: BoundPageProbeDocument
    next: BoundPageProbeDocument
  } | null,
) {
  const contents = view.webContents
  if (!documents || !contents || contents.isDestroyed()) {
    return false
  }
  try {
    if (!contents.debugger.isAttached()) {
      contents.debugger.attach('1.3')
    }
    const existingScriptId = embeddedBrowserProbeNewDocumentScriptIds.get(contents)
    if (existingScriptId) {
      try {
        await contents.debugger.sendCommand('Page.removeScriptToEvaluateOnNewDocument', {
          identifier: existingScriptId,
        })
      } catch {
        // The previous script may belong to a detached or already reset debugger session.
      }
      embeddedBrowserProbeNewDocumentScriptIds.delete(contents)
    }
    await contents.debugger.sendCommand('Page.enable')
    const result = await contents.debugger.sendCommand('Page.addScriptToEvaluateOnNewDocument', {
      source: documents.next.script,
    }) as { identifier?: string }
    if (result.identifier) {
      embeddedBrowserProbeNewDocumentScriptIds.set(contents, result.identifier)
    }
  } catch (error) {
    if (contents.isDestroyed()) return false
    runtimeLogger.warn('embedded browser resource probe document-start install failed', {
      error: error instanceof Error ? error.message : String(error),
      tabId,
      url: contents.getURL() || '',
    })
  }
  try {
    if (contents.isDestroyed()) return false
    const mainFrame = contents.mainFrame
    const frames = mainFrame
      ? [mainFrame, ...mainFrame.framesInSubtree.filter((frame) => frame !== mainFrame)]
      : []
    if (frames.length) {
      await Promise.all(frames.map(async (frame) => {
        try {
          await frame.executeJavaScript(documents.current.script, true)
        } catch {
          // Cross-origin or transient frames can disappear during injection.
        }
      }))
    } else {
      await contents.executeJavaScript(documents.current.script, true)
    }
    return true
  } catch (error) {
    if (contents.isDestroyed()) return false
    runtimeLogger.warn('embedded browser resource probe install failed', {
      error: error instanceof Error ? error.message : String(error),
      tabId,
      url: contents.getURL() || '',
    })
    return false
  }
}

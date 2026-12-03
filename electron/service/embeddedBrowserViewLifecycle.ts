import crypto from 'node:crypto'
import { WebContentsView, type BrowserWindow, type WebContents } from 'electron'
import { runtimeLogger } from '../runtimeLogger'
import {
  EMBEDDED_BROWSER_PARTITION,
} from './embeddedBrowserService'
import {
  collectEmbeddedBrowserDebugMeta,
} from './embeddedBrowserMainSupport'
import { bindEmbeddedBrowserPopups } from './embeddedBrowserPopups'
import { bindEmbeddedBrowserTabFavicon } from './embeddedBrowserTabFavicon'
import { type EmbeddedBrowserStatePayload } from './embeddedBrowserMainTypes'
import {
  type BoundPageProbeDocument,
} from './embedded-browser/capture/adapters/electron-page-probe'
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

const embeddedBrowserProbeScripts = new WeakMap<WebContents, { id: string; script: string }>()

type CreateEmbeddedBrowserViewOptions = {
  bindCurrentProbeFrame?: (tabId: string, view: WebContentsView, frame: Electron.WebFrameMain) => void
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
  getPopupParent?: () => BrowserWindow | null
  onPopupCreated?: (popup: BrowserWindow, source: WebContents) => void
  iconSourceUrls: Map<string, string>
  iconUrls: Map<string, string>
  credentialPreloadPath: string
  onDocumentNavigated: (tabId: string, url: string) => void
  onLibraryFileDropPayload: (tabId: string, payload: Record<string, unknown>) => void
  onPageDragPayload: (tabId: string, payload: Record<string, unknown>) => void
  onViewDestroyed: (tabId: string) => void
  onViewRenderProcessGone: (tabId: string) => void
  tabId: string
  tryDispatchPendingOpenFile: (tabId: string, view: WebContentsView) => Promise<boolean>
  views: Map<string, WebContentsView>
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
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      preload: options.credentialPreloadPath,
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
    contents.executeJavaScript(
      createEmbeddedBrowserPageDragSourceScript(options.tabId),
      true,
    ).catch(() => {})
    installLibraryFileDropScript().catch(() => {})
  })
  contents.on(
    'did-frame-finish-load',
    (_event, isMainFrame, frameProcessId, frameRoutingId) => {
      if (!isCurrentView()) return
      const frame = [contents.mainFrame, ...contents.mainFrame.framesInSubtree]
        .find((candidate) => (
          candidate.processId === frameProcessId
          && candidate.routingId === frameRoutingId
        ))
      if (frame && !isMainFrame) options.bindCurrentProbeFrame?.(options.tabId, view, frame)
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
    embeddedBrowserProbeScripts.delete(contents)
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
  bindEmbeddedBrowserPopups(contents, isCurrentView, options.getPopupParent ?? (() => null), options.onPopupCreated)

  return view
}

type ProbeDocuments = { current: BoundPageProbeDocument; next: BoundPageProbeDocument }
const probeUpdates = new WeakMap<WebContents, Promise<boolean>>()

function queueProbeUpdate(contents: WebContents, update: () => Promise<boolean>) {
  const result = (probeUpdates.get(contents) || Promise.resolve(false)).then(update, update)
  probeUpdates.set(contents, result)
  return result
}

async function applyToProbeFrames(contents: WebContents, script: string) {
  const mainFrame = contents.mainFrame
  if (!mainFrame) {
    await contents.executeJavaScript(script, true)
    return
  }
  const frames = [mainFrame, ...mainFrame.framesInSubtree.filter(frame => frame !== mainFrame)]
  await Promise.allSettled(frames.map(frame => frame.executeJavaScript(script, true)))
}

async function removeNewDocumentProbe(contents: WebContents) {
  const existing = embeddedBrowserProbeScripts.get(contents)
  if (!existing) return
  if (contents.debugger.isAttached()) {
    await contents.debugger.sendCommand('Page.removeScriptToEvaluateOnNewDocument', { identifier: existing.id })
  }
  embeddedBrowserProbeScripts.delete(contents)
}

export function suspendEmbeddedBrowserResourceProbe(view: WebContentsView, preserveSearch = false) {
  const contents = view.webContents
  return queueProbeUpdate(contents, async () => {
    if (contents.isDestroyed()) return false
    // Remove document-start first so frames created during the pause cannot inherit capture.
    try {
      await removeNewDocumentProbe(contents)
    } finally {
      if (!contents.isDestroyed()) {
        await applyToProbeFrames(contents, 'globalThis.__OMNIFLOW_EMBEDDED_BROWSER_RESOURCE_PROBE__?.configureCapture?.(false, ' + preserveSearch + ')')
      }
    }
    return true
  })
}

export function installEmbeddedBrowserResourceProbe(
  tabId: string,
  view: WebContentsView,
  documents: ProbeDocuments | null | (() => ProbeDocuments | null),
) {
  const contents = view.webContents
  if (!documents || !contents || contents.isDestroyed()) return Promise.resolve(false)
  const getDocuments = typeof documents === 'function' ? documents : () => documents
  return queueProbeUpdate(contents, () => installProbeDocuments(tabId, contents, getDocuments))
}

async function installProbeDocuments(tabId: string, contents: WebContents, getDocuments: () => ProbeDocuments | null) {
  if (contents.isDestroyed()) return false
  const documents = getDocuments()
  if (!documents) return false
  try {
    if (!contents.debugger.isAttached()) contents.debugger.attach('1.3')
    const registered = embeddedBrowserProbeScripts.get(contents)
    if (!registered || registered.script !== documents.next.script) {
      await removeNewDocumentProbe(contents)
      await contents.debugger.sendCommand('Page.enable')
      const result = await contents.debugger.sendCommand('Page.addScriptToEvaluateOnNewDocument', {
        source: documents.next.script,
      }) as { identifier?: string }
      if (result.identifier) {
        embeddedBrowserProbeScripts.set(contents, { id: result.identifier, script: documents.next.script })
      }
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
    // A navigation can commit while CDP registers the next-document hook.
    const current = getDocuments()?.current
    if (!current) return false
    await applyToProbeFrames(contents, current.script)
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

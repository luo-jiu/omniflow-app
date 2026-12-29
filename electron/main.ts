import { registerPluginCommandIpc, disposePluginCommandService } from './service/extensions/plugin-command-ipc'
import { registerPluginWorkspaceIpc, disposePluginWorkspaceService } from './service/extensions/plugin-workspace-ipc'
import { configureAgentPluginService, disposeAgentPluginService } from './service/agent/agent-plugin-service'
import { PluginManager } from './service/extensions/plugin-manager'
import { registerPluginManagementIpc } from './service/extensions/plugin-management-ipc'
import { pluginScheme } from './service/extensions/isolated-view'
import { registerFirstPartyViewer } from './service/extensions/first-party-viewer'
import { app, BrowserWindow, ipcMain, Menu, protocol, screen } from 'electron'
import { redactNavigationWarning } from './runtimeLogger'
import { fileURLToPath, pathToFileURL } from 'node:url'
import path from 'node:path'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import registerIpcHandlers from './ipc'
import { registerDroppedUploadFilesIpc, registerLocalFilePreviewIpc, registerWorkspaceDownloadIpc } from './ipc/file'
import { LOCAL_FILE_PREVIEW_PROTOCOL } from '../src/shared/local-file-preview'
import { handleLocalFilePreview } from './service/local-file-preview'
import { registerSubtitleToolIpc } from './ipc/subtitleTool'
import { registerVideoTrackIpc } from './ipc/videoTracks'
import { COMPATIBLE_AUDIO_PREFIX, handleCompatibleAudio } from './service/video-compatible-audio'
import { LibraryDownloadQueue } from '../src/shared/library-download-concurrency'
import { createEmbeddedBrowserMainController } from './service/embeddedBrowserMainController'
import { isDevToolsToggleShortcut } from './service/embeddedBrowserInputShortcuts'
import { bindAccountPreferences, createDesktopAccountPreferences } from './service/accountPreferences'
import { createCollectorBroker } from './service/chrome-collector/broker'
import { createWorkspaceWindowServices } from './service/workspaceWindowServices'
import { DEFAULT_LOCALE, getTranslator, type AppLocale } from '../src/shared/i18n'
import { registerWindowControlIpcHandlers } from './service/windowControlIpc'
import { registerDirectoryMenuIpcHandlers } from './service/directoryMenuIpc'
import { registerPdfFileActions } from './service/pdfFileActions'
import { handleViewerZoomShortcut } from './service/viewerZoomShortcut'
import { installWorkspaceDraftClose } from './service/workspaceDraftClose'
import { installWorkspaceTabWindows } from './service/workspaceTabWindows'
import { isWorkspaceChildId } from '../src/shared/workspace-tab-window'
import { installMainWindowNavigationGuard } from './service/mainWindowNavigation'
import {
  getMainWindowBackgroundColor,
  refreshMainWindowBackground,
  syncMainWindowBackground,
} from './service/mainWindowBackground'
import { registerAppUpdateIpcHandlers } from './service/appUpdateIpc'
import { createAppGracefulShutdown } from './service/appGracefulShutdown'
import { agentMediaArtifactStore } from './service/agent/agent-media-artifact-store'
import { agentOrchestrator } from './service/agent/agent-orchestrator'
import { agentWorkspaceRendering } from './service/agent/computer/agent-workspace-rendering'
import { configureAgentComputerAppearance, configureAgentComputerAssociatedMenu } from './service/agent/computer/agent-computer-service-runtime'
import { createAgentComputerAssociatedMenu } from './service/agent/computer/agent-computer-overlay'
import { disposeAgentAttachmentDrafts } from './service/agent/agent-attachment-runtime'
import {
  disposeAgentPersistenceRuntime,
  getAgentPersistenceRuntime,
} from './service/agent/agent-persistence-runtime'
import {
  disposeAgentShellServiceRuntime,
  initializeAgentShellServiceRuntime,
} from './service/agent/shell/agent-shell-service-runtime'
import { clearFileTransferRuntime, initializeFileTransferRuntime } from './service/fileTransferRuntime'
import { createAppUpdateService } from './service/appUpdateService'
import { defaultProcessingTaskRegistry } from './service/embedded-browser/processing/task-registry'
import { IMAGE_PREVIEW_PROTOCOL, registerImagePreviewProtocol } from './ipc/imagePreview'
import { installSystemApplicationIcon } from './platform/applicationIcon'
import { workspaceShell } from '../src/shells/registry'
import {
  applyMainWindowPlatformBehavior,
  getMainWindowPlatformOptions,
} from './platform'

const __dirname = path.dirname(fileURLToPath(import.meta.url))

process.prependListener('warning', redactNavigationWarning)

// Electron accepts a single privileged scheme registration before app.ready.
protocol.registerSchemesAsPrivileged([
  pluginScheme,
  {
    scheme: LOCAL_FILE_PREVIEW_PROTOCOL,
    privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true },
  },
  {
    scheme: IMAGE_PREVIEW_PROTOCOL,
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
    },
  },
])

export const VITE_DEV_SERVER_URL = process.env['VITE_DEV_SERVER_URL']
// Dev sessions launch Electron at the project root, while smoke tools may
// import the production bundle from their own Electron entry point.
process.env.APP_ROOT = process.env.OMNIFLOW_DEV_BUILD_PID && VITE_DEV_SERVER_URL
  ? app.getAppPath()
  : path.join(__dirname, '..')
export const MAIN_DIST = __dirname
export const RENDERER_DIST = path.join(process.env.APP_ROOT, 'dist')

process.env.VITE_PUBLIC = VITE_DEV_SERVER_URL
  ? path.join(process.env.APP_ROOT, 'public')
  : RENDERER_DIST

const APP_DISPLAY_NAME = 'OmniFlow'
const LEGACY_USER_DATA_DIRNAME = 'omniflow-app'
const DEFAULT_WINDOW_WIDTH = 1400
const DEFAULT_WINDOW_HEIGHT = 920
const MIN_WINDOW_WIDTH = 1120
const MIN_WINDOW_HEIGHT = 720
const WINDOW_STATE_FILENAME = 'window-state.json'
const WINDOW_STATE_SAVE_DEBOUNCE_MS = 200
const APP_UPDATE_BASE_URL = typeof __OMNIFLOW_UPDATE_BASE_URL__ === 'string'
  ? __OMNIFLOW_UPDATE_BASE_URL__
  : ''
const ENABLE_EMBEDDED_BROWSER_DEBUG =
  process.env.NODE_ENV === 'test' ||
  Boolean(VITE_DEV_SERVER_URL || process.env.ELECTRON_RENDERER_URL) ||
  process.env.OMNIFLOW_ENABLE_RUNTIME_LOGS === 'true'
const ENABLE_CHROMIUM_RUNTIME_LOGS = process.env.OMNIFLOW_ENABLE_CHROMIUM_LOGS === 'true'

function resolveUserDataDirname() {
  const suffix = String(process.env.OMNIFLOW_USER_DATA_SUFFIX || '').trim()
  if (!suffix) {
    return LEGACY_USER_DATA_DIRNAME
  }
  const normalizedSuffix = suffix.replace(/[^a-zA-Z0-9_-]/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '')
  return normalizedSuffix ? `${LEGACY_USER_DATA_DIRNAME}-${normalizedSuffix}` : LEGACY_USER_DATA_DIRNAME
}

if (!ENABLE_CHROMIUM_RUNTIME_LOGS) {
  app.commandLine.appendSwitch('disable-logging')
  app.commandLine.appendSwitch('log-level', '3')
}

app.setName(APP_DISPLAY_NAME)
try {
  const stableUserDataPath = path.join(app.getPath('appData'), resolveUserDataDirname())
  app.setPath('userData', stableUserDataPath)
} catch {
  // ignore
}

let mainWindow: BrowserWindow | null = null
let isQuitting = false
let windowStateSaveTimer: ReturnType<typeof setTimeout> | null = null
const appUpdateService = createAppUpdateService({
  getMainWindow: () => mainWindow,
  updateBaseUrl: APP_UPDATE_BASE_URL,
})

interface PersistedWindowState {
  x?: number
  y?: number
  width: number
  height: number
  maximized: boolean
}

function getWindowStateFilePath() {
  return path.join(app.getPath('userData'), WINDOW_STATE_FILENAME)
}

function isFiniteNumber(input: unknown): input is number {
  return typeof input === 'number' && Number.isFinite(input)
}

function isValidWindowSize(width: number, height: number) {
  return width >= MIN_WINDOW_WIDTH && height >= MIN_WINDOW_HEIGHT
}

function isWindowWithinAnyDisplay(bounds: { x: number; y: number; width: number; height: number }) {
  const displays = screen.getAllDisplays()
  return displays.some((display) => {
    const area = display.workArea
    return (
      bounds.x < area.x + area.width
      && bounds.x + bounds.width > area.x
      && bounds.y < area.y + area.height
      && bounds.y + bounds.height > area.y
    )
  })
}

function readPersistedWindowState(): PersistedWindowState | null {
  try {
    const filePath = getWindowStateFilePath()
    if (!existsSync(filePath)) {
      return null
    }

    const raw = readFileSync(filePath, 'utf-8')
    const parsed = JSON.parse(raw) as Partial<PersistedWindowState>
    if (!isFiniteNumber(parsed.width) || !isFiniteNumber(parsed.height)) {
      return null
    }
    if (!isValidWindowSize(parsed.width, parsed.height)) {
      return null
    }

    const maximized = Boolean(parsed.maximized)
    const nextState: PersistedWindowState = {
      width: parsed.width,
      height: parsed.height,
      maximized,
    }

    if (isFiniteNumber(parsed.x) && isFiniteNumber(parsed.y)) {
      nextState.x = parsed.x
      nextState.y = parsed.y
    }

    if (isFiniteNumber(nextState.x) && isFiniteNumber(nextState.y)) {
      const isVisible = isWindowWithinAnyDisplay({
        x: nextState.x,
        y: nextState.y,
        width: nextState.width,
        height: nextState.height,
      })
      if (!isVisible) {
        delete nextState.x
        delete nextState.y
      }
    }

    return nextState
  } catch {
    return null
  }
}

function saveWindowState(win: BrowserWindow) {
  if (win.isDestroyed()) {
    return
  }
  try {
    const normalBounds = win.isMaximized() ? win.getNormalBounds() : win.getBounds()
    const payload: PersistedWindowState = {
      x: normalBounds.x,
      y: normalBounds.y,
      width: Math.max(Math.round(normalBounds.width), MIN_WINDOW_WIDTH),
      height: Math.max(Math.round(normalBounds.height), MIN_WINDOW_HEIGHT),
      maximized: win.isMaximized(),
    }
    const filePath = getWindowStateFilePath()
    mkdirSync(path.dirname(filePath), { recursive: true })
    writeFileSync(filePath, JSON.stringify(payload), 'utf-8')
  } catch {
    // ignore persistence failures
  }
}

function scheduleSaveWindowState(win: BrowserWindow) {
  if (windowStateSaveTimer) {
    clearTimeout(windowStateSaveTimer)
  }
  windowStateSaveTimer = setTimeout(() => {
    windowStateSaveTimer = null
    saveWindowState(win)
  }, WINDOW_STATE_SAVE_DEBOUNCE_MS)
}

const libraryDownloadQueue = new LibraryDownloadQueue()
const workspaces = new Map<BrowserWindow, {
  tabs: ReturnType<typeof installWorkspaceTabWindows>
  localFileWindows: Set<string>
  services: ReturnType<typeof createWorkspaceWindowServices>
  retired: boolean
  drafts: ReturnType<typeof installWorkspaceDraftClose>
}>()
const accountPreferences = createDesktopAccountPreferences(__OMNIFLOW_API_BASE_URL__)
let refreshApplicationMenu: (() => void) | undefined
const chromeCollector = createCollectorBroker(__OMNIFLOW_API_BASE_URL__, primaryWorkspace,
  () => refreshApplicationMenu?.())
// Detached file windows share a renderer with their owner. Never redirect
// a command from a browser, overlay or video window to another workspace.
function localFileTarget(focused: BrowserWindow | null) {
  if (!focused || focused.isDestroyed()) return
  for (const [owner, state] of workspaces) {
    if (owner.isDestroyed()) continue
    for (const id of state.localFileWindows) {
      if (id === 'main' ? owner === focused && !state.retired : state.tabs.getWindow(id) === focused) {
        return { owner, id }
      }
    }
  }
}

function primaryWorkspace() {
  return [...workspaces.entries()].find(([window, state]) => !state.retired && !window.isDestroyed())?.[0] ?? null
}

function resolveOwner(sender?: Electron.WebContents) {
  if (!sender) return mainWindow
  const owner = BrowserWindow.fromWebContents(sender)
  return owner && workspaces.has(owner) && owner.webContents === sender ? owner : null
}

function browserWorkspaceLocale(sender: Electron.WebContents) {
  const owner = resolveOwner(sender)
  return owner ? workspaces.get(owner)?.services.language.getLocale() : DEFAULT_LOCALE
}

const embeddedBrowserMainController = createEmbeddedBrowserMainController({
  getLocale: browserWorkspaceLocale,
  getPasswordRevealReason: sender => getTranslator(browserWorkspaceLocale(sender))('browser-settings.passwords.verifyReason'),
  credentialPreloadPath: path.join(MAIN_DIST, 'browser-credential-preload.cjs'),
  debugEnabled: ENABLE_EMBEDDED_BROWSER_DEBUG,
  getMainWindow: () => mainWindow,
  resolveOwner,
  getLayoutWindow: (owner, id, libraryId) => workspaces.get(owner)?.tabs.getLayoutWindow(id, libraryId) ?? null,
})

function createWindow(libraryId?: number) {
  const { toolbarInset } = workspaceShell()
  const persistedWindowState = readPersistedWindowState()
  const initialWidth = persistedWindowState?.width ?? DEFAULT_WINDOW_WIDTH
  const initialHeight = persistedWindowState?.height ?? DEFAULT_WINDOW_HEIGHT

  const win = new BrowserWindow({
    title: APP_DISPLAY_NAME,
    width: initialWidth,
    height: initialHeight,
    minWidth: MIN_WINDOW_WIDTH,
    minHeight: MIN_WINDOW_HEIGHT,
    ...getMainWindowPlatformOptions(process.platform, toolbarInset),
    backgroundColor: getMainWindowBackgroundColor(),
    ...(isFiniteNumber(persistedWindowState?.x) && isFiniteNumber(persistedWindowState?.y)
      ? { x: persistedWindowState.x, y: persistedWindowState.y }
      : {}),
    webPreferences: {
      preload: path.join(MAIN_DIST, 'preload.cjs'),
      devTools: true,
      navigateOnDragDrop: false,
    },
    autoHideMenuBar: true,
  })
  mainWindow ??= win
  applyMainWindowPlatformBehavior(win, process.platform, toolbarInset)
  syncMainWindowBackground(win)
  const documentUrl = VITE_DEV_SERVER_URL || pathToFileURL(path.join(RENDERER_DIST, 'index.html')).href
  let uploading = false
  const retireWhenIdle = () => {
    if (!isQuitting && workspaces.get(win)?.retired && !uploading && !win.isDestroyed() && !workspaceTabWindows.hasChildren()) win.close()
  }
  const workspaceTabWindows = installWorkspaceTabWindows(win, documentUrl, retireWhenIdle,
    () => workspaces.get(win)?.services.language.getLocale() ?? DEFAULT_LOCALE)
  win.webContents.ipc.on('workspace:upload-active', (event, active: unknown) => {
    if (event.senderFrame !== win.webContents.mainFrame || typeof active !== 'boolean') return
    uploading = active
    retireWhenIdle()
  })
  win.webContents.on('render-process-gone', () => { uploading = false; retireWhenIdle() })
  const services = createWorkspaceWindowServices(win, {
    preloadPath: path.join(MAIN_DIST, 'preload.cjs'), rendererDist: RENDERER_DIST, devServerUrl: VITE_DEV_SERVER_URL,
  }, workspaceTabWindows.getLayoutWindow, () => refreshApplicationMenu?.())
  registerDroppedUploadFilesIpc(win.webContents, services.language.trusted)
  chromeCollector.bind(win, services.language.trusted)
  registerLocalFilePreviewIpc(win, services.language.trusted, workspaceTabWindows.getWindow)
  registerVideoTrackIpc(win, services.language.trusted)
  registerSubtitleToolIpc(win, services.language.trusted)
  registerWorkspaceDownloadIpc(win.webContents, services.language.trusted, libraryDownloadQueue)
  bindAccountPreferences(win, services.language.trusted, accountPreferences, embeddedBrowserMainController.history)
  const drafts = installWorkspaceDraftClose(win)
  const localFileWindows = new Set<string>()
  workspaces.set(win, { tabs: workspaceTabWindows, services, drafts, retired: false, localFileWindows })
  win.webContents.ipc.on('file:local-windows', (event, ids: unknown) => {
    if (!services.language.trusted(event) || !Array.isArray(ids)) return
    localFileWindows.clear()
    for (const id of ids) if (id === 'main' || isWorkspaceChildId(id)) localFileWindows.add(id)
    refreshApplicationMenu?.()
  })
  win.webContents.on('did-start-navigation', details => {
    if (!details.isMainFrame || details.isSameDocument) return
    localFileWindows.clear()
    refreshApplicationMenu?.()
  })
  const overlayWindowController = services.overlay
  win.webContents.ipc.handle('workspace:new-window', (event, id: unknown) => {
    if (event.senderFrame !== win.webContents.mainFrame || event.senderFrame?.detached) return false
    if (id !== undefined && (typeof id !== 'number' || !Number.isSafeInteger(id) || id <= 0)) return false
    createWindow(id as number | undefined)
    return true
  })
  const addressPopup = embeddedBrowserMainController.installAddressPopup(win, documentUrl)
  const disposeNavigationGuard = installMainWindowNavigationGuard(win.webContents, documentUrl,
    request => addressPopup(request) ?? workspaceTabWindows.handlePopup(request))
  win.once('closed', disposeNavigationGuard)

  if (persistedWindowState?.maximized) {
    win.maximize()
  }

  win.on('move', () => {
    scheduleSaveWindowState(win)
    overlayWindowController.syncBoundsFromMain()
  })
  win.on('resize', () => {
    scheduleSaveWindowState(win)
    overlayWindowController.syncBoundsFromMain()
  })
  win.on('maximize', () => {
    scheduleSaveWindowState(win)
    overlayWindowController.syncBoundsFromMain()
  })
  win.on('unmaximize', () => {
    scheduleSaveWindowState(win)
    overlayWindowController.syncBoundsFromMain()
  })
  win.on('enter-full-screen', () => {
    refreshMainWindowBackground(win)
    win.webContents.send('window-full-screen-changed', true)
    overlayWindowController.syncBoundsFromMain()
    // macOS fullscreen transition is animated; resync after it settles
    setTimeout(() => overlayWindowController.syncBoundsFromMain(), 300)
  })
  win.on('leave-full-screen', () => {
    refreshMainWindowBackground(win)
    win.webContents.send('window-full-screen-changed', false)
    overlayWindowController.syncBoundsFromMain()
    setTimeout(() => overlayWindowController.syncBoundsFromMain(), 300)
  })
  // HTML fullscreen (used by the video viewer) has a separate lifecycle from
  // BrowserWindow fullscreen and can temporarily replace the transparent backing.
  const restoreHtmlFullscreenBackground = () => refreshMainWindowBackground(win)
  win.webContents.on('enter-html-full-screen', restoreHtmlFullscreenBackground)
  win.webContents.on('leave-html-full-screen', () => {
    restoreHtmlFullscreenBackground()
    setTimeout(restoreHtmlFullscreenBackground, 300)
  })
  win.on('minimize', () => {
    const overlay = overlayWindowController.getWindow()
    if (overlay && !overlay.isDestroyed() && overlay.isVisible()) {
      overlay.hide()
    }
  })
  win.on('restore', () => {
    overlayWindowController.syncBoundsFromMain()
    overlayWindowController.restoreActive()
  })
  win.on('hide', () => {
    const overlay = overlayWindowController.getWindow()
    if (overlay && !overlay.isDestroyed() && overlay.isVisible()) {
      overlay.hide()
    }
  })
  win.on('show', () => {
    overlayWindowController.syncBoundsFromMain()
    overlayWindowController.restoreActive()
  })
  win.on('focus', () => {
    overlayWindowController.restoreActive()
  })

  let preparingClose = false
  let draftsSettled = false
  win.on('close', (event) => {
    if (!isQuitting && !draftsSettled && drafts.hasEditors()) {
      event.preventDefault()
      if (!preparingClose) {
        preparingClose = true
        void drafts.flush().then(saved => {
          preparingClose = false
          if (saved && !win.isDestroyed()) { draftsSettled = true; win.close() }
        })
      }
      return
    }
    draftsSettled = false
    saveWindowState(win)
    if (!isQuitting && (workspaceTabWindows.hasChildren() || uploading)) {
      event.preventDefault()
      const workspace = workspaces.get(win)
      if (workspace) workspace.retired = true
      chromeCollector.retire(win)
      if (mainWindow === win) mainWindow = primaryWorkspace()
      win.hide()
      win.webContents.send('workspace:close-primary-tabs')
      return
    }
  })

  win.on('closed', () => {
    workspaces.delete(win)
    if (mainWindow === win) mainWindow = primaryWorkspace()
    services.dispose()
  })

  win.webContents.on('before-input-event', (event, input) => {
    if (embeddedBrowserMainController.handleActiveViewInputShortcut(input, win)) {
      event.preventDefault()
      return
    }

    if (handleViewerZoomShortcut(input, win, win)) {
      event.preventDefault()
      return
    }

    if (!isDevToolsToggleShortcut(input)) {
      return
    }

    event.preventDefault()
    win.webContents.toggleDevTools()
  })
  win.on('app-command', (event, command) => {
    if (command === 'browser-backward' || command === 'browser-forward') {
      event.preventDefault()
    }
  })
  win.on('swipe', (event, direction) => {
    if (direction === 'left' || direction === 'right') {
      event.preventDefault()
    }
  })

  if (VITE_DEV_SERVER_URL) {
    void win.loadURL(documentUrl + (libraryId ? '#/libraries/' + libraryId : ''))
  } else {
    void win.loadFile(path.join(RENDERER_DIST, 'index.html'), libraryId ? { hash: '/libraries/' + libraryId } : undefined)
  }

  return win
}

let mainIpc: ReturnType<typeof registerIpcHandlers> | undefined
const appGracefulShutdown = createAppGracefulShutdown({
  canQuit: async () => {
    const results = await Promise.allSettled([...workspaces.values()].map(({ drafts }) => drafts.flush()))
    return results.every(result => result.status === 'fulfilled' && result.value)
  },
  cleanup: async () => {
    isQuitting = true
    chromeCollector.dispose()
    for (const { tabs } of workspaces.values()) tabs.destroyChildren()
    const revokingLibraryUnlocks = Promise.allSettled([mainIpc?.stopCliBroker(), mainIpc?.revokeLibraryUnlocks()])
    agentWorkspaceRendering.shutdown()
    appUpdateService.dispose()
    await embeddedBrowserMainController.dispose()
    await defaultProcessingTaskRegistry.dispose()
    if (mainWindow && !mainWindow.isDestroyed()) {
      saveWindowState(mainWindow)
    }
    for (const { services } of workspaces.values()) services.dispose()
    let agentSettled = await agentOrchestrator.shutdown()
    disposePluginWorkspaceService()
    disposePluginCommandService()
    disposeAgentPluginService()
    await clearFileTransferRuntime()
    await revokingLibraryUnlocks
    await disposeAgentShellServiceRuntime()
    if (!agentSettled) {
      agentSettled = await agentOrchestrator.shutdown(1_000)
    }
    if (agentSettled) {
      await disposeAgentAttachmentDrafts()
      await disposeAgentPersistenceRuntime()
    } else {
      console.error('[agent] active work did not settle; persistence will remain open until process exit')
    }
  },
  onError: (error) => {
    console.error('[app] graceful shutdown failed', error)
  },
  quit: () => app.quit(),
})

app.on('before-quit', appGracefulShutdown.handleBeforeQuit)

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit()
  }
})

function workspaceWindows() {
  return [...workspaces].flatMap(([owner, { retired, tabs }]) =>
    [...(retired ? [] : [owner]), ...tabs.children()].filter(win => !win.isDestroyed()))
}

app.on('activate', () => {
  const candidates = workspaceWindows()
  // Let AppKit restore the previously frontmost document, including a detached tab.
  if (candidates.some(win => win.isVisible() && !win.isMinimized() && win.getOpacity() > 0)) return
  const minimized = candidates.find(win => win.isMinimized())
  if (minimized) {
    minimized.restore()
    minimized.focus()
  } else {
    createWindow()
  }
})

app.whenReady().then(async () => {
  installSystemApplicationIcon(process.env.APP_ROOT)
  void chromeCollector.start().catch(() => console.warn('[chrome-collector] Local bridge unavailable'))

  embeddedBrowserMainController.configureSession()
  registerImagePreviewProtocol()
  protocol.handle(LOCAL_FILE_PREVIEW_PROTOCOL, request => request.url.startsWith(COMPATIBLE_AUDIO_PREFIX)
    ? handleCompatibleAudio(request) : handleLocalFilePreview(request))
  embeddedBrowserMainController.initializeBridges()
  await initializeFileTransferRuntime().catch((error) => {
    console.error('[file-transfer] download URL broker failed to start', error)
  })
  await getAgentPersistenceRuntime().catch((error) => {
    console.error('[agent] persistence runtime failed to start', error)
  })
  await initializeAgentShellServiceRuntime().then((enabled) => {
    if (!enabled) {
      console.warn('[agent-shell] no execution-ready provider; shell.run remains unavailable')
    }
  }).catch((error) => {
    console.error('[agent-shell] production runtime failed to start', error)
  })
  await agentMediaArtifactStore.sweepExpired().catch((error) => {
    console.error('[agent] media artifact sweep failed to start', error)
  })
  mainIpc = registerIpcHandlers({
    getMainWindow: resolveOwner, getWindows: () => [...workspaces.keys()],
    appDocumentUrl: VITE_DEV_SERVER_URL || pathToFileURL(path.join(RENDERER_DIST, 'index.html')).href,
    getLocale: owner => workspaces.get(owner)?.services.language.getLocale() ?? DEFAULT_LOCALE,
    onLibraryRelock: ids => {
      for (const id of ids) void embeddedBrowserMainController.closeLibrary(id)
      for (const { tabs } of workspaces.values()) tabs.relockLibraries(ids)
    },
  })
  registerDirectoryMenuIpcHandlers({
    getMainWindow: resolveOwner,
    getWorkspaceWindow: (id, owner) => workspaces.get(owner)?.tabs.getWindow(id) ?? null,
    getLocale: owner => workspaces.get(owner)?.services.language.getLocale() ?? DEFAULT_LOCALE,
  })
  registerPdfFileActions({
    getMainWindow: resolveOwner,
    appDocumentUrl: VITE_DEV_SERVER_URL || pathToFileURL(path.join(RENDERER_DIST, 'index.html')).href,
  })
  if (process.platform === 'darwin') {
    const manager = new PluginManager(path.join(app.getPath('userData'), 'plugins-v1'), path.join(process.env.APP_ROOT, 'dist-plugins/csv'), process.env.OMNIFLOW_DISABLE_THIRD_PARTY === '1' || app.commandLine.hasSwitch('disable-third-party-plugins'))
    await manager.initialize()
    registerPluginManagementIpc(manager, resolveOwner, () => [...workspaces.keys()])
    registerFirstPartyViewer(resolveOwner, {
      manager, libraryUnlockProof: mainIpc.libraryUnlockProof,
      getLayoutWindow: (owner, id, libraryId) => workspaces.get(owner)?.tabs.getLayoutWindow(id, libraryId) ?? null,
    })
    configureAgentPluginService({ manager, getMainWindow: resolveOwner })
    registerPluginCommandIpc(manager, resolveOwner, path.join(app.getPath('userData'), 'plugin-command-history-v1.json'))
    registerPluginWorkspaceIpc(manager, resolveOwner)
  }
  registerWindowControlIpcHandlers({
    getMainWindow: resolveOwner,
  })
  embeddedBrowserMainController.registerIpcHandlers()
  const primaryServices = () => mainWindow ? workspaces.get(mainWindow)?.services : undefined
  configureAgentComputerAppearance(() => primaryServices()?.theme.getAccentColor())
  const associatedMenu = (contentsId: number | undefined) => {
    const entry = [...workspaces].find(([win]) => !win.isDestroyed() && win.webContents.id === contentsId)
    if (!entry) return undefined
    const [win, { services }] = entry
    return createAgentComputerAssociatedMenu({
      getMainWindow: () => win, controller: services.overlay, access: services.access,
    })
  }
  configureAgentComputerAssociatedMenu({
    current: (window, identity) => associatedMenu(identity.ownerWebContentsId)?.current(window, identity),
    prepareCompletion: (window, identity) => associatedMenu(identity.ownerWebContentsId)?.prepareCompletion(window, identity),
  })
  registerAppUpdateIpcHandlers(ipcMain, appUpdateService)

  const toggleActiveDevToolsFromMenu = () => {
    if (embeddedBrowserMainController.toggleActiveViewDevTools()) {
      return
    }
    const focused = BrowserWindow.getFocusedWindow()
    const target = focused && workspaceWindows().includes(focused) ? focused : mainWindow
    if (target && !target.isDestroyed()) target.webContents.toggleDevTools()
  }
  let menuLocale: AppLocale | undefined
  refreshApplicationMenu = () => {
    const focused = BrowserWindow.getFocusedWindow()
    const local = localFileTarget(focused)
    const focusedOwner = local?.owner ?? (focused && (workspaces.has(focused) ? focused : focused.getParentWindow()))
    const owner = focusedOwner && workspaces.has(focusedOwner) ? focusedOwner : primaryWorkspace()
    const locale = (owner && workspaces.get(owner)?.services.language.getLocale()) || DEFAULT_LOCALE
    if (locale === menuLocale) {
      const open = Menu.getApplicationMenu()?.getMenuItemById('open-local-files')
      if (open) open.enabled = !!local
      const disconnect = Menu.getApplicationMenu()?.getMenuItemById('disconnect-chrome')
      if (disconnect) disconnect.visible = chromeCollector.connected()
      return
    }
    menuLocale = locale
    const t = getTranslator(locale)
    const template: Electron.MenuItemConstructorOptions[] = [
      ...(process.platform === 'darwin'
        ? [{
            label: app.name,
            submenu: [
              { role: 'about' as const },
              { type: 'separator' as const },
              { role: 'services' as const },
              { type: 'separator' as const },
              { role: 'hide' as const },
              { role: 'hideOthers' as const },
              { role: 'unhide' as const },
              { type: 'separator' as const },
              { role: 'quit' as const },
            ],
          }]
        : []),
      {
        label: t('desktop.menu.file'),
        submenu: [{
          id: 'open-local-files',
          label: t('desktop.menu.openLocal'),
          accelerator: 'CommandOrControl+O',
          enabled: !!local,
          click: () => {
            const target = localFileTarget(BrowserWindow.getFocusedWindow())
            if (target) target.owner.webContents.send('file:request-open-local', target.id)
          },
        }, {
          id: 'disconnect-chrome',
          label: t('desktop.collector.disconnect'),
          visible: chromeCollector.connected(),
          click: chromeCollector.disconnect,
        }],
      },
      {
        label: t('desktop.menu.edit'),
        submenu: [
          { role: 'undo' },
          { role: 'redo' },
          { type: 'separator' },
          { role: 'cut' },
          { role: 'copy' },
          { role: 'paste' },
          { role: 'selectAll' },
        ],
      },
      {
        label: t('desktop.menu.view'),
        submenu: [
          {
            accelerator: process.platform === 'darwin' ? 'Command+Alt+I' : 'CommandOrControl+Shift+I',
            click: toggleActiveDevToolsFromMenu,
            label: t('desktop.menu.devTools'),
          },
          ...(process.platform === 'darwin'
            ? []
            : [{
                accelerator: 'F12',
                click: toggleActiveDevToolsFromMenu,
                label: t('desktop.menu.devToolsF12'),
              }]),
        ],
      },
      {
        label: t('desktop.menu.window'),
        submenu: [
          { label: t('desktop.menu.newWorkspace'), accelerator: 'CommandOrControl+N', click: () => { createWindow() } },
          { role: 'minimize' },
          { role: 'close' },
          ...(process.platform === 'darwin'
            ? [
                { type: 'separator' as const },
                { role: 'front' as const },
              ]
            : []),
        ],
      },
    ]
    Menu.setApplicationMenu(Menu.buildFromTemplate(template))
  }
  app.on('browser-window-focus', refreshApplicationMenu)
  refreshApplicationMenu()

  createWindow()
  appUpdateService.initialize()
})

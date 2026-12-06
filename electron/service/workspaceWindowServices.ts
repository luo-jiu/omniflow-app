import type { BrowserWindow, IpcMain, IpcMainInvokeEvent } from 'electron'
import { createOverlayWindowController } from './overlayWindowController'
import { registerOverlayWindowIpcHandlers } from './overlayWindowIpc'
import { createSystemVideoWindowController } from './systemVideoWindowController'
import { registerSystemVideoWindowIpcHandlers } from './systemVideoWindowIpc'
import { registerAppearanceIpc } from './appearanceIpc'
import type { BrowserWorkspaceHost } from '../../src/shared/browser-workspace-host'
import { isWorkspaceChildId } from '../../src/shared/workspace-tab-window'
import { workspaceLibraryId } from './workspaceLibraryRoute'
import { bindWorkspaceLanguage } from './workspaceLanguage'

export interface WindowIpcBindings {
  handle(...args: Parameters<IpcMain['handle']>): void
  on(...args: Parameters<IpcMain['on']>): void
}

// Bind once to each trusted document before it loads. Electron drops these
// listeners with that WebContents; separate workspaces may use the same channels.
function windowBindings() {
  const bindings: Array<(ipc: IpcMain) => void> = []
  const register: WindowIpcBindings = {
    handle: (...args) => { bindings.push(ipc => ipc.handle(...args)) },
    on: (...args) => { bindings.push(ipc => ipc.on(...args)) },
  }
  return { register, bind: (win: BrowserWindow) => bindings.forEach(bind => bind(win.webContents.ipc)) }
}

export function createWorkspaceWindowServices(win: BrowserWindow, paths: { preloadPath: string; rendererDist: string; devServerUrl?: string }, getChild: (id: string, library: number) => BrowserWindow | null, onLanguageChange?: () => void) {
  const getMainWindow = () => win.isDestroyed() ? null : win
  const common = { ...paths, devServerUrl: paths.devServerUrl, getMainWindow }
  const overlays = windowBindings()
  const videos = windowBindings()
  const appearance = windowBindings()
  const language = bindWorkspaceLanguage(win, paths, () => {
    video.refreshLanguage()
    onLanguageChange?.()
  })
  const bindOverlayView = (host: BrowserWindow) => {
    appearance.bind(host)
    language.bindHost(host, 'overlay.html')
  }
  const overlay = createOverlayWindowController({ ...common, onCreate(host) { overlays.bind(host); bindOverlayView(host) } })
  const video = createSystemVideoWindowController({ ...common, getLocale: language.getLocale,
    onCreate(host) { videos.bind(host); language.bindHost(host, 'system-video.html') } })
  const access = registerOverlayWindowIpcHandlers(overlay, overlays.register, getMainWindow)
  function createChildOverlay(child: BrowserWindow) {
    const bindings = windowBindings()
    const popup = createOverlayWindowController({ ...common, getMainWindow: () => child.isDestroyed() ? null : child,
      onCreate(host) { bindings.bind(host); bindOverlayView(host) } })
    const handlers = registerOverlayWindowIpcHandlers(popup, bindings.register, getMainWindow)
    child.on('move', popup.syncBoundsFromMain)
    child.on('resize', popup.syncBoundsFromMain)
    child.on('show', popup.restoreActive)
    child.on('restore', popup.restoreActive)
    child.on('focus', popup.restoreActive)
    child.on('hide', () => popup.getWindow()?.hide())
    child.on('minimize', () => popup.getWindow()?.hide())
    child.once('closed', () => {
      childOverlays.delete(child)
      popup.destroy()
    })
    return { handlers, popup }
  }
  const childOverlays = new Map<BrowserWindow, ReturnType<typeof createChildOverlay>>()
  function overlayFor(event: IpcMainInvokeEvent, host: BrowserWorkspaceHost | undefined, create = false) {
    if (!host || !isWorkspaceChildId(host.windowId) || !Number.isSafeInteger(host.libraryId)
      || win.isDestroyed() || event.sender !== win.webContents || !event.senderFrame || event.senderFrame.detached
      || event.senderFrame !== win.webContents.mainFrame || workspaceLibraryId(event.senderFrame.url) !== host.libraryId) return
    const child = getChild(host.windowId, host.libraryId)
    if (!child || child.isDestroyed()) return
    if (create && !childOverlays.has(child)) childOverlays.set(child, createChildOverlay(child))
    return childOverlays.get(child)?.handlers
  }
  function bindChildOverlay(channel: string, type: 'browser-bookmark-saved' | 'browser-downloads' | 'browser-site-info' | 'browser-library-picker') {
    win.webContents.ipc.handle(channel + ':open', (event, host, requestId, props) => {
      if (type === 'browser-library-picker' && props?.libraryId !== host?.libraryId) return { type: 'cancel' }
      const session = overlayFor(event, host, true)
      if (!session) return { type: 'cancel' }
      return session.open(event, { requestId, props, type })
    })
    win.webContents.ipc.handle(channel + ':update', (event, host, requestId, props) =>
      overlayFor(event, host)?.update(event, { requestId, props }) ?? false)
    win.webContents.ipc.handle(channel + ':cancel', (event, host, requestId) =>
      overlayFor(event, host)?.cancel(event, { requestId }) ?? false)
  }
  bindChildOverlay('workspace-bookmark-saved', 'browser-bookmark-saved')
  bindChildOverlay('workspace-downloads', 'browser-downloads')
  bindChildOverlay('workspace-site-info', 'browser-site-info')
  bindChildOverlay('workspace-library-picker', 'browser-library-picker')
  win.webContents.ipc.handle('workspace-library-picker:reply', (event, host, response) =>
    overlayFor(event, host)?.replyPicker(event, response) ?? false)
  const theme = registerAppearanceIpc({ getMainWindow, getOverlayWindow: overlay.getWindow,
    extraOverlays: () => [...childOverlays.values()].flatMap(({ popup }) => popup.getWindow() ?? []) }, appearance.register)
  registerSystemVideoWindowIpcHandlers(video, videos.register)
  overlays.bind(win)
  videos.bind(win)
  appearance.bind(win)
  return { overlay, access, theme, language, dispose() { overlay.destroy(); video.destroy() } }
}

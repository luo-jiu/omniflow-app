import { registerWorkspaceFileTransfer, registerFileTransferChild, raiseFileTransferLayer, forgetFileTransferLayer } from './workspaceFileTransfer'
import { randomUUID } from 'node:crypto'
import { installBrowserAddressEditMenu } from './browserAddressEditMenu'
import type { AppLocale } from '../../src/shared/i18n'
import {
  ipcMain, screen, type BrowserWindow, type HandlerDetails, type IpcMainEvent, type Point, type WindowOpenHandlerResponse,
} from 'electron'
import {
  isWorkspaceChildId, WORKSPACE_WINDOW_STACK, WORKSPACE_WINDOW_CLOSED, WORKSPACE_WINDOW_CONTROL, WORKSPACE_WINDOW_PREPARE, type WorkspaceWindowOpening,
} from '../../src/shared/workspace-tab-window'
import { workspaceLibraryId } from './workspaceLibraryRoute'
import { handleViewerZoomShortcut } from './viewerZoomShortcut'
import { createWorkspaceTabMotion, workspaceDisplayPoint } from './workspaceTabMotion'
import { applyMainWindowPlatformBehavior, getMainWindowPlatformOptions } from '../platform'

function libraryScope(rawUrl: string, appDocument: string): string | null {
  try {
    const url = new URL(rawUrl)
    const libraryId = workspaceLibraryId(rawUrl)
    url.hash = ''
    return url.href === appDocument && libraryId !== null ? String(libraryId) : null
  } catch { return null }
}

function openingBounds(owner: BrowserWindow, opening?: WorkspaceWindowOpening) {
  const pointer = workspaceDisplayPoint(opening?.pointer)
  const { workArea } = pointer ? screen.getDisplayNearestPoint(pointer) : screen.getDisplayMatching(owner.getBounds())
  const size = opening?.contentSize
  const zoom = owner.webContents.getZoomFactor()
  const measured = size && Number.isFinite(size.width) && size.width > 0 && Number.isFinite(size.height) && size.height > 0
  const preferred = measured ? { width: size.width * zoom, height: size.height * zoom } : owner.getContentBounds()
  const minWidth = Math.min(workArea.width, 400)
  const minHeight = Math.min(workArea.height, 280)
  const width = Math.min(workArea.width, Math.max(minWidth, Math.round(preferred.width)))
  const height = Math.min(workArea.height, Math.max(minHeight, Math.round(preferred.height)))
  // Create the hidden carrier on its destination display before the first pointer-anchored move.
  return {
    x: workArea.x + Math.floor((workArea.width - width) / 2),
    y: workArea.y + Math.floor((workArea.height - height) / 2),
    width, height, minWidth, minHeight,
  }
}

export function installWorkspaceTabWindows(owner: BrowserWindow, appDocumentUrl: string, onEmpty?: () => void, getLocale?: () => AppLocale) {
  installBrowserAddressEditMenu(owner, getLocale)
  const contents = owner.webContents
  const ipc = contents.ipc ?? ipcMain
  const documentUrl = new URL(appDocumentUrl).href
  const windows = new Map<string, BrowserWindow>()
  const motion = new WeakMap<BrowserWindow, ReturnType<typeof createWorkspaceTabMotion>>()
  const invalidated = new WeakSet<BrowserWindow>()
  let scope: string | null = null
  let pending: { name: string; id: string; expires: number; bounds: ReturnType<typeof openingBounds> } | null = null

  let admitted: { name: string; id: string } | null = null

  function invalidate(child: BrowserWindow) {
    invalidated.add(child)
    if (!child.isDestroyed()) child.destroy()
  }
  // Native activation and moveTop are distinct. Raising a docking target must
  // not take keyboard focus away from the initial window's captured pointer.
  let frontToBack = ['main']
  let lastLayers = ''
  function publishLayers() {
    if (!scope || contents.isDestroyed()) return
    const layers = frontToBack.flatMap(id => {
      const win = id === 'main' ? owner : windows.get(id)
      if (!win || win.isDestroyed()) return []
      return [{ id, visible: win.isVisible() && !win.isMinimized() && win.getOpacity() > 0, fullscreen: win.isFullScreen() }]
    })
    const stamp = JSON.stringify(layers)
    if (stamp === lastLayers) return
    lastLayers = stamp
    contents.send(WORKSPACE_WINDOW_STACK, layers)
  }
  function raised(id: string) {
    const win = id === 'main' ? owner : windows.get(id)
    if (win) raiseFileTransferLayer(win)
    frontToBack = [id, ...frontToBack.filter(other => other !== id)]
    publishLayers()
  }
  function watchLayer(win: BrowserWindow, id: string) {
    const onFocus = () => raised(id)
    const visibilityEvents = ['show', 'hide', 'minimize', 'restore', 'enter-full-screen', 'leave-full-screen'] as const
    for (const event of visibilityEvents) win.on(event as 'show', publishLayers)
    win.on('focus', onFocus)
    return () => {
      for (const event of visibilityEvents) win.off(event as 'show', publishLayers)
      win.off('focus', onFocus)
    }
  }
  const unwatchMain = watchLayer(owner, 'main')
  raiseFileTransferLayer(owner)
  const disposePeer = registerWorkspaceFileTransfer(owner,
    () => Number(libraryScope(contents.isDestroyed() ? '' : contents.mainFrame.url, documentUrl)) || null,
    id => windows.get(id), raised)

  function destroyChildren() {
    scope = null
    lastLayers = ''
    pending = null
    admitted = null
    for (const child of windows.values()) invalidate(child)
  }
  function relockLibraries(ids: readonly number[]) {
    if (scope && ids.some(id => String(id) === scope)) destroyChildren()
  }
  function trusted(event: IpcMainEvent) {
    return !owner.isDestroyed() && event.sender === contents && !contents.isDestroyed() && event.senderFrame != null
      && event.senderFrame === contents.mainFrame && !event.senderFrame.detached && !event.senderFrame.isDestroyed()
  }
  function prepare(event: IpcMainEvent, id: unknown, opening?: WorkspaceWindowOpening) {
    const current = trusted(event) && libraryScope(contents.mainFrame.url, documentUrl)
    if (!current || (scope && current !== scope) || !isWorkspaceChildId(id) || windows.has(id)) {
      event.returnValue = null
      return
    }
    scope = current
    pending = { name: 'omniflow-workspace-' + randomUUID(), id, expires: Date.now() + 3000, bounds: openingBounds(owner, opening) }
    event.returnValue = pending.name
  }
  function handlePopup(request: HandlerDetails): WindowOpenHandlerResponse | null {
    if (!pending || pending.name !== request.frameName) return null
    const ticket = pending
    pending = null
    if (request.url !== 'about:blank' || request.features || request.postBody || ticket.expires < Date.now()
      || !scope || scope !== libraryScope(contents.mainFrame.url, documentUrl)) return { action: 'deny' }

    admitted = ticket
    // Chrome supplies the opener relationship and browsing instance for this blank document.
    return {
      action: 'allow',
      overrideBrowserWindowOptions: {
        ...getMainWindowPlatformOptions(),
        // AppKit otherwise clamps the title bar to one display's work area
        // while this window straddles a seam between stacked displays.
        ...(process.platform === 'darwin' ? { enableLargerThanScreen: true } : {}),
        ...(process.platform === 'linux' ? { titleBarStyle: 'hidden', titleBarOverlay: { height: 38 } } : {}),
        ...ticket.bounds, autoHideMenuBar: true, show: false, title: 'OmniFlow',
        webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, navigateOnDragDrop: false },
      },
    }
  }
  const opened = (child: BrowserWindow, details: { frameName: string }) => {
    if (!admitted || admitted.name !== details.frameName || !scope || child.isDestroyed()) return
    const { id } = admitted
    admitted = null
    windows.set(id, child)
    registerFileTransferChild(child, owner, id)
    motion.set(child, createWorkspaceTabMotion(child, screen))
    frontToBack.push(id)
    const unwatch = watchLayer(child, id)
    publishLayers()
    applyMainWindowPlatformBehavior(child)
    installBrowserAddressEditMenu(child, getLocale)
    const page = child.webContents
    page.setZoomFactor(contents.getZoomFactor())
    page.on('before-input-event', (event, input) => {
      if (!owner.isDestroyed() && handleViewerZoomShortcut(input, child, owner, id)) event.preventDefault()
    })
    page.setWindowOpenHandler(() => ({ action: 'deny' }))
    page.on('will-navigate', event => event.preventDefault())
    page.on('will-redirect', event => event.preventDefault())
    page.once('render-process-gone', () => invalidate(child))
    child.once('closed', () => {
      unwatch()
      forgetFileTransferLayer(child)
      windows.delete(id)
      frontToBack = frontToBack.filter(other => other !== id)
      publishLayers()
      if (!contents.isDestroyed()) contents.send(WORKSPACE_WINDOW_CLOSED, id, invalidated.has(child) ? 'invalidated' : 'closed')
      if (windows.size === 0) onEmpty?.()
    })
  }
  function control(event: IpcMainEvent, id: unknown, action: unknown, point: unknown) {
    if (!trusted(event) || !scope || scope !== libraryScope(contents.mainFrame.url, documentUrl)) return
    if (typeof id !== 'string') return
    const isMain = id === 'main'
    if (isMain && action !== 'focus' && action !== 'raise') return
    const target = isMain ? owner : isWorkspaceChildId(id) ? windows.get(id) : null
    if (!target || target.isDestroyed()) return
    const pos = point as Partial<Point> | null
    const location = typeof pos?.x === 'number' && typeof pos.y === 'number' ? { x: pos.x, y: pos.y } : undefined
    switch (action) {
      case 'move':
        if (location) motion.get(target)?.move(location.x, location.y)
        break
      case 'show':
      case 'show-passive':
        target.setIgnoreMouseEvents(action === 'show-passive')
        target.setOpacity(1)
        if (!target.isVisible()) target.showInactive()
        else target.moveTop()
        raised(id)
        break
      case 'park': motion.get(target)?.cancel(); target.setOpacity(0); publishLayers(); break
      case 'hide': motion.get(target)?.cancel(); target.hide(); break
      case 'raise': target.moveTop(); raised(id); break
      case 'drop':
      case 'focus':
        if (!isMain) {
          motion.get(target)?.finish(action === 'drop' ? location : undefined)
          target.setIgnoreMouseEvents(false)
          target.setOpacity(1)
        }
        if (!target.isVisible()) target.show()
        target.focus()
        raised(id)
        break
      case 'close': target.close(); break
    }
  }
  const navigation = (details: Electron.WebContentsDidStartNavigationEventParams) => {
    if (details.isMainFrame && (!details.isSameDocument || scope !== libraryScope(details.url, documentUrl))) destroyChildren()
  }
  const dispose = () => {
    unwatchMain()
    disposePeer()
    ipc.off(WORKSPACE_WINDOW_PREPARE, prepare)
    ipc.off(WORKSPACE_WINDOW_CONTROL, control)
    contents.off('did-create-window', opened)
    contents.off('did-start-navigation', navigation)
    contents.off('render-process-gone', destroyChildren)
    destroyChildren()
  }

  ipc.on(WORKSPACE_WINDOW_PREPARE, prepare)
  ipc.on(WORKSPACE_WINDOW_CONTROL, control)
  contents.on('did-create-window', opened)
  contents.on('did-start-navigation', navigation)
  contents.on('render-process-gone', destroyChildren)
  owner.once('closed', dispose)

  function getWindow(id: string) {
    const child = windows.get(id)
    return child && !child.isDestroyed() && child.isVisible() && !child.isMinimized() && child.getOpacity() === 1 ? child : null
  }
  function getLayoutWindow(id: string, libraryId: number) {
    const child = windows.get(id)
    return scope === String(libraryId) && child && !child.isDestroyed() ? child : null
  }
  return { handlePopup, getWindow, getLayoutWindow, relockLibraries, destroyChildren, children: () => windows.values(), hasChildren: () => windows.size > 0 }
}

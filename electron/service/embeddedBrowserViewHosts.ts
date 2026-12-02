import type { BrowserWindow, Rectangle, WebContentsView } from 'electron'

interface BrowserSurface {
  tabId: string | null
  view: WebContentsView | null
  bounds: Rectangle
}

// A detached Chrome tab keeps the same WebContentsView. Bounds and the visible
// native child instead belong to the window containing its DOM viewport.
export class EmbeddedBrowserViewHosts {
  private readonly surfaces = new WeakMap<BrowserWindow, BrowserSurface>()
  private readonly hosts = new Map<string, BrowserWindow>()

  constructor(private readonly onDeselect: (tabId: string) => void) {}

  private surface(window: BrowserWindow): BrowserSurface {
    let surface = this.surfaces.get(window)
    if (!surface) {
      surface = { tabId: null, view: null, bounds: { x: 0, y: 0, width: 0, height: 0 } }
      this.surfaces.set(window, surface)
      window.once('closed', () => this.deactivate(window))
    }
    return surface
  }

  host(tabId: string) {
    return this.hosts.get(tabId)
  }

  activeTab(window: BrowserWindow | null) {
    const surface = window && this.surfaces.get(window)
    return surface?.view?.webContents && !surface.view.webContents.isDestroyed() ? surface.tabId : null
  }

  show(window: BrowserWindow, tabId: string, view: WebContentsView | null) {
    const previousHost = this.host(tabId)
    if (previousHost && previousHost !== window) this.deactivate(previousHost)
    const surface = this.surface(window)
    if (surface.tabId !== tabId || surface.view !== view) this.deactivate(window)
    surface.tabId = tabId
    surface.view = view
    this.hosts.set(tabId, window)
    if (view) {
      view.setBounds(surface.bounds)
      if (!window.contentView.children.includes(view)) window.contentView.addChildView(view)
    }
  }

  deactivate(window: BrowserWindow) {
    const surface = this.surfaces.get(window)
    if (!surface?.tabId) return
    if (surface.view && !window.isDestroyed() && window.contentView.children.includes(surface.view)) {
      window.contentView.removeChildView(surface.view)
    }
    this.hosts.delete(surface.tabId)
    this.onDeselect(surface.tabId)
    surface.tabId = null
    surface.view = null
  }

  setBounds(window: BrowserWindow, bounds: Rectangle) {
    const surface = this.surface(window)
    surface.bounds = bounds
    if (surface.view?.webContents && !surface.view.webContents.isDestroyed()) surface.view.setBounds(bounds)
  }
}

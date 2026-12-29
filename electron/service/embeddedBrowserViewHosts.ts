import { View, type BrowserWindow, type Rectangle, type WebContentsView } from 'electron'

interface BrowserSurface {
  tabId: string | null
  view: WebContentsView | null
  revision: number
  bounds: Rectangle
  frame?: BrowserFrame
}

// A WebContentsView's own radius rounds all four corners. Keep the hit area
// exactly on the page and move the mask's top corners above the viewport.
class BrowserFrame {
  readonly viewport = new View()
  readonly mask = new View()
  private radius = 0

  constructor() {
    // Electron 43 needs a separate compositor layer to clip a native child.
    // A zero blur allocates that layer without applying a blur effect.
    this.mask.setBackgroundBlur(0)
    this.viewport.addChildView(this.mask)
  }

  layout(bounds: Rectangle, radius: number, squareRight: boolean) {
    this.viewport.setBounds(bounds)
    const { width, height } = bounds
    // When capture is open, move the right curve past the internal divider.
    this.mask.setBounds({
      x: 0, y: radius ? -radius : 0,
      width: width + (squareRight ? radius : 0), height: height + radius,
    })
    if (radius !== this.radius) {
      this.mask.setBorderRadius(radius)
      this.radius = radius
    }
  }

  pageBounds({ width, height }: Rectangle) {
    return { x: 0, y: this.radius, width, height }
  }
}

function attach(window: BrowserWindow, surface: BrowserSurface, view: WebContentsView) {
  const { frame, bounds } = surface
  const parent = frame?.mask ?? window.contentView
  view.setBounds(frame ? frame.pageBounds(bounds) : bounds)
  const attached = parent.children.includes(view)
  if (!attached) parent.addChildView(view)
  if (frame && !window.contentView.children.includes(frame.viewport)) window.contentView.addChildView(frame.viewport)
  return !attached
}

// A detached Chrome tab keeps the same WebContentsView. Bounds and the visible
// native child instead belong to the window containing its DOM viewport.
export class EmbeddedBrowserViewHosts {
  private readonly surfaces = new WeakMap<BrowserWindow, BrowserSurface>()
  private readonly hosts = new Map<string, BrowserWindow>()

  constructor(private readonly onDeselect: (tabId: string) => void,
    private readonly onSelect?: (tabId: string) => void) {}

  private surface(window: BrowserWindow): BrowserSurface {
    let surface = this.surfaces.get(window)
    if (!surface) {
      surface = { revision: 0, tabId: null, view: null, bounds: { x: 0, y: 0, width: 0, height: 0 } }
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

  revision(window: BrowserWindow) { return this.surfaces.get(window)?.revision }

  show(window: BrowserWindow, tabId: string, view: WebContentsView | null) {
    const previousHost = this.host(tabId)
    if (previousHost && previousHost !== window) this.deactivate(previousHost)
    const surface = this.surface(window)
    const changed = surface.tabId !== tabId || surface.view !== view
    if (changed) this.deactivate(window)
    surface.tabId = tabId
    surface.view = view
    this.hosts.set(tabId, window)
    if (view) {
      const mounted = attach(window, surface, view)
      if (changed || mounted) this.onSelect?.(tabId)
    }
  }

  deactivate(window: BrowserWindow) {
    const surface = this.surfaces.get(window)
    if (!surface?.tabId) return
    if (surface.view && !window.isDestroyed()) {
      const parent = surface.frame?.mask ?? window.contentView
      if (parent.children.includes(surface.view)) parent.removeChildView(surface.view)
      if (surface.frame) window.contentView.removeChildView(surface.frame.viewport)
    }
    surface.revision++
    this.hosts.delete(surface.tabId)
    this.onDeselect(surface.tabId)
    surface.tabId = null
    surface.view = null
  }

  setBounds(window: BrowserWindow, bounds: Rectangle, radius = 0, squareRight = false) {
    const surface = this.surface(window)
    surface.bounds = bounds
    const view = surface.view
    const live = view && !view.webContents.isDestroyed()
    if (radius > 0 && !surface.frame) {
      surface.frame = new BrowserFrame()
      surface.frame.layout(bounds, radius, squareRight)
      if (live) {
        window.contentView.removeChildView(view)
        attach(window, surface, view)
      }
      return
    }
    // Reuse the frame when switching appearance so the live page keeps focus.
    surface.frame?.layout(bounds, radius, squareRight)
    if (live) view.setBounds(surface.frame?.pageBounds(bounds) ?? bounds)
  }
}

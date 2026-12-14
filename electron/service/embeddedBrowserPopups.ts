import { screen, WebContentsView, type BrowserWindow, type WebContents } from 'electron'

type PopupObserver = (popup: BrowserWindow, source: WebContents) => void

export interface PageTabTarget {
  preload: string
  canOpen: () => boolean
  open: (view: WebContentsView, url: string, background: boolean) => boolean
}

function allowsPopupUrl(value: string) {
  if (value === '' || value === 'about:blank') return true
  const url = URL.parse(value)
  return url?.protocol === 'https:' || url?.protocol === 'http:'
}

function guardChildNavigation(contents: WebContents) {
  const guard = (event: Electron.Event & { url: string; isMainFrame: boolean }) => {
    if (event.isMainFrame && !allowsPopupUrl(event.url)) event.preventDefault()
  }
  contents.on('will-frame-navigate', guard)
  contents.on('will-redirect', guard)
}

function popupBounds(parent: BrowserWindow | null) {
  const bounds = parent?.getBounds()
  const display = bounds ? screen.getDisplayMatching(bounds) : screen.getDisplayNearestPoint(screen.getCursorScreenPoint())
  const area = display.workArea
  const width = Math.min(640, area.width)
  const height = Math.min(720, area.height)
  const anchor = bounds ?? area
  const x = Math.round(anchor.x + (anchor.width - width) / 2)
  const y = Math.round(anchor.y + (anchor.height - height) / 2)
  return {
    width,
    height,
    x: Math.min(Math.max(area.x, x), area.x + area.width - width),
    y: Math.min(Math.max(area.y, y), area.y + area.height - height),
  }
}

export function bindEmbeddedBrowserPopups(
  source: WebContents,
  isCurrent: () => boolean,
  getParent: () => BrowserWindow | null,
  onPopupCreated?: PopupObserver,
  tabs?: PageTabTarget,
  family = new Set<BrowserWindow>(),
) {
  const children = new Set<BrowserWindow>()
  const recentTabs: number[] = []
  const closeChildren = () => {
    for (const popup of children) {
      if (!popup.isDestroyed()) popup.destroy()
    }
  }
  source.on('did-navigate', closeChildren)
  source.on('render-process-gone', closeChildren)
  source.once('destroyed', closeChildren)
  source.setWindowOpenHandler(({ url, disposition }) => {
    if (!isCurrent() || !allowsPopupUrl(url)) return { action: 'deny' }
    const webPreferences = {
      session: source.session,
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      webSecurity: true,
      webviewTag: false,
      javascript: true,
      zoomFactor: 1,
      navigateOnDragDrop: false,
    }
    if (tabs && (disposition === 'foreground-tab' || disposition === 'background-tab' || disposition === 'default')) {
      // Limit scripted bursts without counting long-lived tabs against login windows.
      const now = performance.now()
      while (recentTabs.length && now - recentTabs[0] >= 1000) recentTabs.shift()
      if (!tabs.canOpen() || recentTabs.length >= 8) return { action: 'deny' }
      recentTabs.push(now)
      return {
        action: 'allow',
        outlivesOpener: true,
        overrideBrowserWindowOptions: { webPreferences: { ...webPreferences, preload: tabs.preload } },
        createWindow(options) {
          // Electron passes the pending Chromium guest here. Adopting it retains
          // its WindowProxy, opener policy, referrer and POST without a second GET.
          const view = new WebContentsView(options)
          const contents = view.webContents
          guardChildNavigation(contents)
          if (!isCurrent() || !tabs.canOpen() || !tabs.open(view, url || 'about:blank', disposition === 'background-tab')) {
            // Electron must receive its live guest before it can finish the handoff.
            setImmediate(() => {
              if (!contents.isDestroyed()) contents.close({ waitForBeforeUnload: false })
            })
          }
          return contents
        },
      }
    }
    if (family.size >= 8) return { action: 'deny' }
    const parent = getParent()
    return {
      action: 'allow',
      outlivesOpener: false,
      overrideBrowserWindowOptions: {
        ...popupBounds(parent),
        parent: parent ?? undefined,
        frame: true,
        show: false,
        title: 'about:blank',
        titleBarStyle: 'default',
        fullscreenable: false,
        autoHideMenuBar: true,
        webPreferences,
      },
    }
  })

  source.on('did-create-window', (popup, details) => {
    if (!isCurrent() || !allowsPopupUrl(details.url)) {
      popup.destroy()
      return
    }

    children.add(popup)
    family.add(popup)
    popup.once('closed', () => {
      children.delete(popup)
      family.delete(popup)
    })
    const contents = popup.webContents
    guardChildNavigation(contents)
    // Keep the security origin in the native frame even when a page sets its
    // document title or includes a title in window.open's feature string.
    popup.on('page-title-updated', event => event.preventDefault())
    contents.on('did-navigate', (_event, url) => {
      const origin = URL.parse(url)?.origin
      popup.setTitle(origin && origin !== 'null' ? origin : 'about:blank')
    })
    bindEmbeddedBrowserPopups(contents, () => isCurrent() && !popup.isDestroyed(), () => popup, onPopupCreated, undefined, family)
    onPopupCreated?.(popup, source)
    if (details.disposition === 'background-tab') popup.showInactive()
    else popup.show()
  })
}

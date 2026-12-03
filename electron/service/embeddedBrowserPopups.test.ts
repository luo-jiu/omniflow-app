import { EventEmitter } from 'node:events'
import { describe, expect, it, vi } from 'vitest'
import type { BrowserWindow, HandlerDetails, WebContents, WindowOpenHandlerResponse } from 'electron'

vi.mock('electron', () => ({
  screen: {
    getDisplayMatching: () => ({ workArea: { x: 0, y: 0, width: 1400, height: 820 } }),
    getDisplayNearestPoint: () => ({ workArea: { x: 0, y: 0, width: 1400, height: 820 } }),
    getCursorScreenPoint: () => ({ x: 100, y: 100 }),
  },
}))

import { bindEmbeddedBrowserPopups } from './embeddedBrowserPopups'

function page() {
  return Object.assign(new EventEmitter(), {
    session: {},
    setWindowOpenHandler: vi.fn<(handler: (details: HandlerDetails) => WindowOpenHandlerResponse) => void>(),
  })
}

function child() {
  const popup = Object.assign(new EventEmitter(), {
    webContents: page(),
    show: vi.fn(),
    setTitle: vi.fn(),
    getBounds: () => ({ x: 40, y: 100, width: 1000, height: 640 }),
    isDestroyed: () => popup.destroy.mock.calls.length > 0,
    destroy: vi.fn(() => {
      popup.webContents.emit('destroyed')
      popup.emit('closed')
    }),
  })
  return popup
}

function open(source: ReturnType<typeof page>, url: string, features = '') {
  const handler = source.setWindowOpenHandler.mock.lastCall![0]
  return handler({ url, features } as HandlerDetails)
}

function create(source: ReturnType<typeof page>, url: string) {
  const popup = child()
  source.emit('did-create-window', popup, { url })
  return popup
}

describe('embedded browser site popups', () => {
  it('leaves blank, linked, named and POST navigation to Chromium in the source session', () => {
    const source = page()
    const parent = child()
    bindEmbeddedBrowserPopups(source as unknown as WebContents, () => true, () => parent as unknown as BrowserWindow)
    for (const url of ['', 'about:blank', 'https://provider.example/login', 'http://localhost:8080/callback']) {
      const reply = open(source, url, 'frame=no,show=no,nodeIntegration=yes,webviewTag=yes')
      expect(reply).toMatchObject({
        action: 'allow',
        outlivesOpener: false,
        overrideBrowserWindowOptions: {
          parent,
          frame: true,
          x: 220,
          y: 60,
          webPreferences: { nodeIntegration: false, contextIsolation: true, webviewTag: false, sandbox: true, session: source.session },
        },
      })
    }
    for (const url of ['file:///tmp/page', 'omniflow://settings', 'data:text/html,test', 'javascript:void(0)', 'chrome://settings']) {
      expect(open(source, url)).toEqual({ action: 'deny' })
    }
  })

  it('keeps the native title on the committed origin and guards redirects and later script navigation', () => {
    const source = page()
    const observed = vi.fn()
    bindEmbeddedBrowserPopups(source as unknown as WebContents, () => true, () => null, observed)
    const popup = create(source, 'about:blank')
    expect(observed).toHaveBeenCalledWith(popup, source)
    expect(popup.show).toHaveBeenCalledTimes(1)
    popup.webContents.emit('did-navigate', {}, 'https://id.example:8080/token?code=private')
    expect(popup.setTitle).toHaveBeenCalledWith('https://id.example:8080')
    const block = vi.fn()
    popup.emit('page-title-updated', { preventDefault: block }, 'Fake origin')
    popup.webContents.emit('will-frame-navigate', { preventDefault: block, url: 'file:///tmp/page', isMainFrame: true })
    popup.webContents.emit('will-redirect', { preventDefault: block, url: 'omniflow://settings', isMainFrame: true })
    popup.webContents.emit('will-redirect', { preventDefault: block, url: 'https://website.example/callback', isMainFrame: true })
    expect(block).toHaveBeenCalledTimes(3)
  })

  it('closes only descendants of a replaced opener document, including nested login windows', () => {
    const source = page()
    const other = page()
    const observed = vi.fn()
    for (const tab of [source, other]) bindEmbeddedBrowserPopups(tab as unknown as WebContents, () => true, () => null, observed)
    const popup = create(source, 'https://site.example/')
    const login = create(popup.webContents, 'about:blank')
    const independent = create(other, 'https://other.example/')
    expect(observed).toHaveBeenLastCalledWith(independent, other)
    expect(observed).toHaveBeenCalledWith(login, popup.webContents)

    source.emit('did-navigate-in-page', {}, 'https://site.example/#dialog', true)
    expect(popup.destroy).not.toHaveBeenCalled()
    source.emit('did-navigate', {}, 'https://site.example/')
    expect(popup.destroy).toHaveBeenCalledTimes(1)
    expect(login.destroy).toHaveBeenCalledTimes(1)
    expect(independent.destroy).not.toHaveBeenCalled()
    source.emit('destroyed')
    expect(popup.destroy).toHaveBeenCalledTimes(1)
    other.emit('render-process-gone')
    expect(independent.destroy).toHaveBeenCalledTimes(1)
  })

  it('denies stale owners and releases a closed window from the per-tab popup limit', () => {
    const source = page()
    let current = true
    bindEmbeddedBrowserPopups(source as unknown as WebContents, () => current, () => null)
    const children = Array.from({ length: 8 }, () => create(source, 'about:blank'))
    expect(open(source, 'https://site.example/')).toEqual({ action: 'deny' })
    children[0].destroy()
    expect(open(source, 'https://site.example/').action).toBe('allow')
    current = false
    expect(open(source, 'about:blank')).toEqual({ action: 'deny' })
    const late = create(source, 'about:blank')
    expect(late.destroy).toHaveBeenCalledTimes(1)
    expect(late.show).not.toHaveBeenCalled()
  })
})

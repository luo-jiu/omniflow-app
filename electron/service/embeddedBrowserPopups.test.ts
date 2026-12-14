import { EventEmitter } from 'node:events'
import { describe, expect, it, vi } from 'vitest'
import type { BrowserWindow, HandlerDetails, WebContents, WindowOpenHandlerResponse } from 'electron'

vi.mock('electron', () => ({
  WebContentsView: class {
    readonly webContents: WebContents
    constructor(options: Electron.WebContentsViewConstructorOptions) {
      this.webContents = options.webContents!
    }
  },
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
    isDestroyed: () => false,
    close: vi.fn(),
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

function tabFixture() {
  const source = page()
  const tabs = { preload: '/app/browser-credential-preload.cjs', canOpen: vi.fn(() => true), open: vi.fn(() => true) }
  bindEmbeddedBrowserPopups(source as unknown as WebContents, () => true, () => null, undefined, tabs)
  const handler = source.setWindowOpenHandler.mock.lastCall![0]
  const request = (overrides: Partial<HandlerDetails> = {}) => handler({
    url: 'https://search.example/results?q=test', disposition: 'foreground-tab', features: '', frameName: '',
    ...overrides,
  } as HandlerDetails)
  return { source, tabs, request }
}

describe('embedded browser page tabs', () => {
  it.each(['foreground-tab', 'background-tab', 'default'] as const)('adopts the Chromium guest exactly once for %s', disposition => {
    const { source, tabs, request } = tabFixture()
    const guest = page()
    const response = request({ disposition })
    expect(response).toMatchObject({
      action: 'allow', outlivesOpener: true,
      overrideBrowserWindowOptions: { webPreferences: {
        preload: tabs.preload, sandbox: true, contextIsolation: true, nodeIntegration: false, webSecurity: true,
      } },
    })
    expect(response.overrideBrowserWindowOptions?.webPreferences?.session).toBe(source.session)
    const options = { ...response.overrideBrowserWindowOptions, webContents: guest }
    expect(response.createWindow!(options)).toBe(guest)
    expect(tabs.open).toHaveBeenCalledOnce()
    expect(tabs.open).toHaveBeenCalledWith(expect.objectContaining({ webContents: guest }),
      'https://search.example/results?q=test', disposition === 'background-tab')
    const preventDefault = vi.fn()
    guest.emit('will-redirect', { url: 'file:///tmp/private', isMainFrame: true, preventDefault })
    guest.emit('will-frame-navigate', { url: 'https://search.example/next', isMainFrame: true, preventDefault })
    expect(preventDefault).toHaveBeenCalledOnce()
    source.emit('did-navigate')
    source.emit('destroyed')
    expect(guest.close).not.toHaveBeenCalled()
  })

  it('keeps explicit popups separate from blank pages and named form submissions', () => {
    const { request } = tabFixture()
    expect(request({ disposition: 'new-window', features: 'popup,width=640' }).createWindow).toBeUndefined()
    expect(request({ url: 'about:blank' }).createWindow).toBeTypeOf('function')
    expect(request({ frameName: 'search', postBody: { contentType: 'application/x-www-form-urlencoded', data: [] } }).createWindow).toBeTypeOf('function')
    expect(request({ url: 'file:///tmp/private' })).toEqual({ action: 'deny' })
  })

  it('limits a burst without consuming the native login popup quota or blocking later tabs', () => {
    const { request } = tabFixture()
    const clock = vi.spyOn(performance, 'now').mockReturnValue(100)
    try {
      for (let index = 0; index < 8; index++) expect(request().action).toBe('allow')
      expect(request().action).toBe('deny')
      expect(request({ disposition: 'new-window' }).action).toBe('allow')
      clock.mockReturnValue(1100)
      expect(request().action).toBe('allow')
    } finally {
      clock.mockRestore()
    }
  })

  it('rejects an inactive source and disposes a guest that lost its host during creation', async () => {
    const { request, tabs } = tabFixture()
    const response = request()
    tabs.canOpen.mockReturnValue(false)
    expect(request()).toEqual({ action: 'deny' })
    const guest = page()
    const options = { ...response.overrideBrowserWindowOptions, webContents: guest }
    expect(response.createWindow!(options)).toBe(guest)
    expect(tabs.open).not.toHaveBeenCalled()
    expect(guest.close).not.toHaveBeenCalled()
    await new Promise(resolve => setImmediate(resolve))
    expect(guest.close).toHaveBeenCalledOnce()
  })
})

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

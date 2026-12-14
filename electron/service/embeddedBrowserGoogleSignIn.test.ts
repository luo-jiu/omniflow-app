import { EventEmitter } from 'node:events'
import { runInNewContext } from 'node:vm'
import type { BrowserWindow, WebContents } from 'electron'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { bindGoogleSignInRefusal } from './embeddedBrowserGoogleSignIn'

const { showMessageBox } = vi.hoisted(() => ({ showMessageBox: vi.fn() }))
vi.mock('electron', () => ({ dialog: { showMessageBox } }))

const site = 'https://website.example'
const rejection = 'https://accounts.google.com/v3/signin/rejected?state=one-use'
const insecure = 'This browser or app may not be secure.'
const settled = () => new Promise<void>(resolve => setImmediate(resolve))

function fixture(popup?: string, en = false, openerSite?: string) {
  let address = 'about:blank'
  let body = ''
  const contents = Object.assign(new EventEmitter(), {
    getURL: () => address,
    isDestroyed: () => false,
    executeJavaScriptInIsolatedWorld: vi.fn((_world, [{ code }]) =>
      runInNewContext(code, {
        location: new URL(address), document: { body: { innerText: body } }, setTimeout: (callback: () => void) => callback(),
      })),
  })
  const parent = { isDestroyed: () => false } as BrowserWindow
  const openInChrome = vi.fn().mockResolvedValue('opened')
  const getParent = vi.fn<() => BrowserWindow | null>(() => parent)
  const initiatingSite = bindGoogleSignInRefusal(contents as unknown as WebContents, {
    siteUrl: popup, openerSite, getLocale: () => en ? 'en-US' : 'zh-CN', getParent, openInChrome,
  })
  function visit(url: string, text = '') {
    contents.emit('did-start-navigation', { isMainFrame: true, isSameDocument: false, url })
    address = url
    body = text
    contents.emit('did-navigate', {}, url)
    contents.emit('dom-ready')
  }
  return { contents, visit, openInChrome, parent, getParent, initiatingSite }
}

describe('Chrome confirmation for rejected Google sign-in', () => {
  beforeEach(() => { showMessageBox.mockReset().mockResolvedValue({ response: 1 }) })

  it.each(['此浏览器或应用可能不安全。', 'Error 403: disallowed_useragent', insecure])('requires confirmation for an explicit refusal: %s', async refusal => {
    const page = fixture(site + '/login?private=1')
    page.visit(rejection, refusal)
    page.contents.emit('dom-ready')
    await settled()
    expect(showMessageBox).toHaveBeenCalledTimes(1)
    expect(showMessageBox).toHaveBeenCalledWith(page.parent, expect.objectContaining({
      message: '在 Chrome 中打开？', buttons: ['确定', '取消'], cancelId: 1, defaultId: 1,
    }))
    expect(page.openInChrome).not.toHaveBeenCalled()
  })

  it('returns to the site that opened the popup, never to an intermediate login or callback URL', async () => {
    showMessageBox.mockResolvedValue({ response: 0 })
    const page = fixture(site + '/login?return_to=secret#x', true)
    page.visit('https://broker.example/proceed')
    page.visit(rejection, insecure)
    await settled()
    expect(showMessageBox.mock.calls[0][1]).toMatchObject({ message: 'Open in Chrome?' })
    expect(page.openInChrome.mock.calls).toEqual([[site + '/']])
  })

  it('remembers the initiating site for same-tab redirects', async () => {
    showMessageBox.mockResolvedValue({ response: 0 })
    const page = fixture()
    page.visit(site + '/sign-in?sid=private')
    page.visit('https://accounts.google.com/AccountChooser')
    page.visit(rejection, insecure)
    await settled()
    expect(page.openInChrome.mock.calls).toEqual([[site + '/']])
  })

  it('uses the opening site for an initially blank login tab only until it visits its own site', async () => {
    showMessageBox.mockResolvedValue({ response: 0 })
    const page = fixture(undefined, false, site + '/login?token=private')
    page.visit('about:blank')
    page.visit(rejection, insecure)
    await settled()
    page.visit('https://next.example/home')
    page.visit(rejection, insecure)
    await settled()
    expect(page.openInChrome.mock.calls).toEqual([[site + '/'], ['https://next.example/']])
  })

  it('keeps the relying site across a hosted identity broker and its subsequent popup', async () => {
    const page = fixture()
    page.visit(site + '/sign-in')
    page.visit('https://tenant.example/u/login?state=private')
    page.visit('https://tenant.example/choose')
    expect(page.initiatingSite()).toBe(site)
    const nested = fixture(page.initiatingSite())
    showMessageBox.mockResolvedValue({ response: 0 })
    nested.visit(rejection, insecure)
    await settled()
    expect(nested.openInChrome.mock.calls).toEqual([[site + '/']])
    page.visit('https://forum.example/home')
    expect(page.initiatingSite()).toBe('https://forum.example')
  })

  it('uses the new site when it is an ordinary webpage opening its own login window', () => {
    const page = fixture('https://news.example')
    page.visit('https://forum.example/discussions')
    expect(page.initiatingSite()).toBe('https://forum.example')
  })

  it('waits for a background tab to become active', async () => {
    const page = fixture(site)
    page.getParent.mockReturnValue(null)
    page.visit(rejection, insecure)
    await settled()
    expect(showMessageBox).not.toHaveBeenCalled()
    page.getParent.mockReturnValue(page.parent)
    page.contents.emit('focus')
    await settled()
    expect(showMessageBox).toHaveBeenCalledTimes(1)
  })

  it.each([
    ['https://accounts.google.com.example/v3/signin/rejected', insecure],
    ['https://accounts.google.com:9443/v3/signin/rejected', insecure],
    ['https://accounts.google.com/AccountChooser', insecure],
    [rejection, 'The administrator has blocked this application.'],
    ['https://accounts.google.com/signin/oauth/error?error=disallowed_useragent', 'Access denied'],
  ])('ignores untrusted pages, normal Google flows and other errors', async (url, body) => {
    const page = fixture(site)
    page.visit(url, body)
    await settled()
    expect(showMessageBox).not.toHaveBeenCalled()
    expect(page.openInChrome).not.toHaveBeenCalled()
  })

  it('discards a confirmation if the rejected page has since navigated away or closed', async () => {
    for (const end of ['navigate', 'close', 'crash']) {
      let respond!: (result: { response: number }) => void
      showMessageBox.mockImplementationOnce(() => new Promise(resolve => { respond = resolve }))
      const page = fixture(site)
      page.visit(rejection, insecure)
      await settled()
      const { signal } = showMessageBox.mock.calls.at(-1)![1]
      if (end === 'navigate') page.visit(site)
      else page.contents.emit(end === 'close' ? 'destroyed' : 'render-process-gone')
      expect(signal.aborted).toBe(true)
      respond({ response: 0 })
      await settled()
      expect(page.openInChrome).not.toHaveBeenCalled()
    }
  })

  it('reports an unavailable Chrome after confirmation', async () => {
    showMessageBox.mockResolvedValueOnce({ response: 0 })
    const page = fixture(site)
    page.openInChrome.mockResolvedValue('chrome-unavailable')
    page.visit(rejection, insecure)
    await settled()
    expect(showMessageBox).toHaveBeenCalledTimes(2)
    expect(showMessageBox.mock.calls[1][1].message).toBe('未找到 Google Chrome。')
    expect(page.openInChrome).toHaveBeenCalledTimes(1)
  })
})

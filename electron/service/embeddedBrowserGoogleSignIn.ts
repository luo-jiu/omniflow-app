import { dialog, type BrowserWindow, type WebContents } from 'electron'
import type { ChromeOpenResult } from '../platform/openInChrome'
import { getTranslator, type AppLocale } from '../../src/shared/i18n'

const googleAccounts = 'https://accounts.google.com'
const refusalWorld = 1006

function webUrl(value: string) {
  const url = URL.parse(value)
  if (!url || url.username || url.password) return null
  return url.protocol === 'https:' || url.protocol === 'http:' ? url : null
}

function googleErrorPage(url: URL | null) {
  if (url?.origin !== googleAccounts) return false
  const path = url.pathname.toLowerCase().replace(/\/$/, '')
  return /\/(?:rejected|deniedsigninrejected|error|autherror|unsupportedbrowser)(?:\/v\d+)?$/.test(path)
    || path === '/o/oauth2/auth' || path === '/o/oauth2/v2/auth'
}

// Recognize a hosted sign-in step by the committed navigation. Never use a
// redirect_uri, return URL or client-supplied website as a Chrome destination.
function isIdentityBrokerStep(url: URL) {
  return (url.searchParams.has('client_id') && url.searchParams.has('response_type'))
    || (url.pathname.startsWith('/u/login') && url.searchParams.has('state'))
}

// Runs in the isolated world of a Google error/authorization document. Only a boolean leaves the page.
const readRefusal = String.raw`(async () => {
  if (location.origin !== 'https://accounts.google.com') return false
  const indication = /\bdisallowed_useragent\b|this browser or app may not be secure|(?:浏览器或应用(?:程序)?|瀏覽器或應用程式)可能不安全/i
  for (const delay of [0, 150, 400, 1000, 2000]) {
    if (delay) await new Promise(resolve => setTimeout(resolve, delay))
    if (indication.test(document.body?.innerText.slice(0, 12000) || '')) return true
  }
  return false
})()`

type GoogleSignInOptions = {
  getParent: () => BrowserWindow | null
  getLocale: () => AppLocale | undefined
  openInChrome: (url: string) => Promise<ChromeOpenResult>
  siteUrl?: string
  openerSite?: string
}

export function bindGoogleSignInRefusal(contents: WebContents, options: GoogleSignInOptions) {
  // A popup freezes the initiating tab's site. Same-tab redirects use the last committed website.
  const popupSite = options.siteUrl === undefined ? null : webUrl(options.siteUrl)?.origin ?? googleAccounts
  // A new tab can start at about:blank or go straight to the identity provider.
  // Use the opener only until this tab commits its own ordinary website.
  let site = popupSite ?? webUrl(options.openerSite ?? '')?.origin ?? webUrl(contents.getURL())?.origin
  let broker: string | undefined
  let attempt: AbortController | null = null
  let checkedPath: string | undefined

  function invalidate() {
    attempt?.abort()
    attempt = null
    checkedPath = undefined
  }

  async function inspect() {
    const current = webUrl(contents.getURL())
    if (!current || !googleErrorPage(current) || current.pathname === checkedPath || !options.getParent()) return
    invalidate()
    checkedPath = current.pathname
    attempt = new AbortController()
    const { signal } = attempt
    const target = site ?? googleAccounts
    const stillHere = () => {
      if (signal.aborted || contents.isDestroyed()) return false
      const url = webUrl(contents.getURL())
      return url?.origin === googleAccounts && url.pathname === current.pathname
    }

    try {
      const refused = await contents.executeJavaScriptInIsolatedWorld(refusalWorld, [{ code: readRefusal }])
      if (refused !== true || !stillHere()) return
      const parent = options.getParent()
      if (!parent || parent.isDestroyed()) {
        checkedPath = undefined
        return
      }
      const t = getTranslator(options.getLocale())
      const confirmation = await dialog.showMessageBox(parent, {
        type: 'question',
        message: t('browser.signIn.chromeQuestion'),
        detail: t('browser.signIn.chromeDetail', { site: target }),
        buttons: [t('browser.signIn.confirm'), t('common.cancel')],
        defaultId: 1, cancelId: 1, noLink: true, signal,
      })
      if (confirmation.response !== 0 || !stillHere() || parent.isDestroyed() || parent !== options.getParent()) return
      const result = await options.openInChrome(new URL(target).href)
      if (result === 'opened' || !stillHere() || parent.isDestroyed()) return
      await dialog.showMessageBox(parent, {
        type: 'error', message: t(result === 'chrome-unavailable' ? 'browser.signIn.chromeMissing' : 'browser.signIn.chromeFailed'),
        buttons: [t('browser.signIn.confirm')], noLink: true, signal,
      })
    } catch {
      // The frame or its attached dialog may have been destroyed during navigation.
    }
  }

  function trackBroker(url: URL | null) {
    if (url && site && site !== url.origin && isIdentityBrokerStep(url)) broker = url.origin
  }

  function committed(_event: Electron.Event, href: string) {
    const url = webUrl(href)
    trackBroker(url)
    if (url?.origin === googleAccounts || (broker && broker === url?.origin)) return
    broker = undefined
    if (popupSite === null && href !== 'about:blank') site = url?.origin
  }

  contents.on('did-start-navigation', event => {
    if (event.isMainFrame && !event.isSameDocument) {
      invalidate()
      trackBroker(webUrl(event.url))
    }
  })
  contents.on('did-redirect-navigation', event => {
    if (event.isMainFrame) trackBroker(webUrl(event.url))
  })
  contents.on('did-navigate', committed)
  contents.on('dom-ready', () => { void inspect() })
  contents.on('focus', () => { void inspect() })
  contents.on('did-navigate-in-page', (event, href, isMainFrame) => {
    if (!isMainFrame) return
    committed(event, href)
    if (checkedPath && webUrl(href)?.pathname !== checkedPath) invalidate()
    void inspect()
  })
  contents.on('render-process-gone', invalidate)
  contents.once('destroyed', invalidate)
  return () => {
    const current = webUrl(contents.getURL())
    if (current && current.origin !== googleAccounts && current.origin !== broker) return current.origin
    return site ?? googleAccounts
  }
}

// Sandboxed preload for third-party pages. All IPC stays in the isolated world.
import { contextBridge, ipcRenderer } from 'electron'
import { observeBrowserMedia } from './browser-media-player'
import { observeSiteTrackActions } from './browser-media-track-actions'
import type { BrowserMediaCommand } from '../src/shared/browser-media'
import { observePageResourcePlayers } from './service/embedded-browser/capture/adapters/page-resource-players'
import { observeServiceWorkerResources } from './browser-service-worker-timing'

// Independent of resource capture. Only the isolated document can publish to
// its owning WebContents; the site itself keeps its original system controls.
if (process.isMainFrame && /^https?:$/.test(location.protocol)) {
  try { contextBridge.executeInMainWorld({ func: observeSiteTrackActions }) } catch { /* Optional site queue controls. */ }
  let documentId = ''
  let player: ReturnType<typeof observeBrowserMedia> | undefined
  const start = () => {
    player?.stop()
    // Ordinary HTTP media pages also have getRandomValues, unlike randomUUID.
    documentId = Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, '0')).join('')
    ipcRenderer.send('browser-media:ready', documentId)
    player = observeBrowserMedia(document, state => ipcRenderer.send('browser-media:update', documentId, state))
  }
  window.addEventListener('DOMContentLoaded', event => { if (event.isTrusted) start() }, { once: true })
  window.addEventListener('pagehide', event => {
    if (!event.isTrusted) return
    player?.stop()
    player = undefined
    ipcRenderer.send('browser-media:update', documentId, null)
  })
  window.addEventListener('pageshow', event => { if (event.isTrusted && event.persisted) start() })
  ipcRenderer.on('browser-media:command', (_event, owner: string, playerId: string, cmd: BrowserMediaCommand) => {
    if (documentId === owner) player?.command(playerId, cmd)
  })
  ipcRenderer.on('browser-media:favicon', (_event, owner: string, url?: string) => {
    if (documentId === owner) player?.setFavicon(url)
  })
}

// Electron presents an ordinary target=_blank click and an unnamed window.open
// identically to the main process. Keep the native default link action (with its
// referrer policy and any site cancellation) in the tab that owns the browser UI.
if (process.isMainFrame && /^https?:$/.test(location.protocol)) {
  window.addEventListener('click', event => {
    if (!event.isTrusted || event.defaultPrevented || event.button !== 0
      || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return
    const anchor = event.composedPath().find(node => node instanceof HTMLAnchorElement)
    if (!anchor || anchor.getAttribute('role') === 'button' || anchor.hasAttribute('download') || !/^https?:$/.test(anchor.protocol)
      || anchor.rel.toLowerCase().split(/\s+/).includes('opener')) return
    const target = anchor.getAttribute('target')
    const effectiveTarget = target ?? document.querySelector('base[target]')?.getAttribute('target')
    if (effectiveTarget?.toLowerCase() !== '_blank') return

    anchor.target = '_self'
    setTimeout(() => {
      if (anchor.target !== '_self') return
      if (target === null) anchor.removeAttribute('target')
      else anchor.target = target
    }, 0)
  })
}

function installCredentialFormHandlers() {
  const documentId = crypto.randomUUID()
  let requested = false
  let previousCapture: { field: HTMLInputElement; value: string; username: string; at: number } | null = null

  function usernameField(password: HTMLInputElement) {
    const container = password.form ?? password.parentElement?.parentElement
    const candidates = Array.from(container?.querySelectorAll<HTMLInputElement>(
      'input[autocomplete~="username"],input[type=email],input[type=text],input[type=tel],input:not([type])',
    ) ?? []).filter(input => input.type !== 'hidden' && !input.disabled && input.getClientRects().length)
    return candidates.find(input => input.autocomplete.includes('username'))
      ?? candidates.find(input => input.type === 'email' || /user|email|login|account|phone/i.test(input.name + ' ' + input.id))
      ?? candidates[0]
  }

  function loginField() {
    const fields = Array.from(document.querySelectorAll<HTMLInputElement>('input[type=password]'))
      .filter(field => !field.disabled && !field.readOnly && field.getClientRects().length)
    return fields.find(field => field.autocomplete.includes('current-password'))
      ?? (fields.length === 1 && !fields[0].autocomplete.includes('new-password') ? fields[0] : undefined)
  }

  function setField(field: HTMLInputElement, value: string) {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field, value)
    field.dispatchEvent(new Event('input', { bubbles: true }))
    field.dispatchEvent(new Event('change', { bubbles: true }))
  }

  async function fill(id?: string, requestId?: string) {
    const field = loginField()
    if (!field || (!id && field.value)) return false
    const user = usernameField(field)
    const initialUser = user?.value
    const initialPassword = field.value
    const entry = await ipcRenderer.invoke('browser-credentials:resolve', documentId, id)
    if (!entry || !field.isConnected || field !== loginField() || field.value !== initialPassword
      || (user && (!user.isConnected || user.value !== initialUser || (!id && user.value && user.value !== entry.username)))) return false
    if (user) setField(user, entry.username)
    if (!field.isConnected || field !== loginField()) return false
    setField(field, entry.password)
    ipcRenderer.send('browser-credentials:filled', documentId, entry.id, requestId)
    return true
  }

  ipcRenderer.on('browser-credentials:select', (_event, expectedDocument, id, requestId) => {
    if (documentId !== expectedDocument) return
    void fill(id, requestId).catch(() => false).then(ok => {
      if (!ok) ipcRenderer.send('browser-credentials:unfilled', documentId, requestId)
    })
  })

  function discover() {
    if (requested || !loginField()) return
    requested = true
    void fill().catch(() => {})
  }

  function capture(form: HTMLFormElement) {
    const fields = Array.from(form.querySelectorAll<HTMLInputElement>('input[type=password]'))
      .filter(field => !field.disabled && field.value)
    const field = fields.find(input => input.autocomplete.includes('new-password'))
      ?? fields.find(input => input.autocomplete.includes('current-password')) ?? (fields.length === 1 ? fields[0] : undefined)
    if (!field) return
    const username = usernameField(field)?.value.trim()
    if (!username) return
    if (previousCapture?.field === field && previousCapture.username === username
      && previousCapture.value === field.value && Date.now() - previousCapture.at < 1000) return
    previousCapture = { field, username, value: field.value, at: Date.now() }
    setTimeout(() => { if (previousCapture && Date.now() - previousCapture.at >= 1000) previousCapture = null }, 1000)
    ipcRenderer.send('browser-credentials:capture', username, field.value)
  }

  document.addEventListener('submit', event => {
    if (event.isTrusted && event.target instanceof HTMLFormElement) capture(event.target)
  }, true)
  document.addEventListener('click', event => {
    if (!event.isTrusted || !(event.target instanceof Element)) return
    const button = event.target.closest<HTMLButtonElement | HTMLInputElement>('button,input[type=submit]')
    if (button?.type !== 'submit' || !button.form) return
    if (!button.formNoValidate && !button.form.noValidate) {
      const controls = Array.from(button.form.elements) as Array<Partial<Pick<HTMLInputElement, 'willValidate' | 'validity'>>>
      if (controls.some(control => control.willValidate && control.validity?.valid === false)) return
    }
    // Some login forms handle the click and prevent the native submit event.
    capture(button.form)
  }, true)
  window.addEventListener('DOMContentLoaded', () => {
    discover()
    if (requested) return
    const observer = new MutationObserver(records => {
      if (records.some(record => record.type === 'attributes' || Array.from(record.addedNodes).some(node =>
        node instanceof Element && (node.matches('input[type=password]') || node.querySelector('input[type=password]'))))) discover()
      if (requested) observer.disconnect()
    })
    document.addEventListener('focusin', event => {
      if (!requested && event.target instanceof HTMLInputElement) discover()
    })
    observer.observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['type'] })
    window.addEventListener('pagehide', () => observer.disconnect(), { once: true })
  }, { once: true })
}

if (process.isMainFrame && window.isSecureContext && /^https?:$/.test(location.protocol)) installCredentialFormHandlers()

// Resource Timing belongs to this isolated document. Worker-internal requests
// never appear here, even when several open tabs share the same worker.
function installServiceWorkerTiming() {
  let restoredAt = 0
  let stop: (() => void) | undefined
  ipcRenderer.on('browser-capture:timing-mode', (_event, token: string, since: number | null) => {
    stop?.()
    stop = undefined
    if (!token || since === null) return
    stop = observeServiceWorkerResources(document, Math.max(since, restoredAt), rows => {
      ipcRenderer.send('browser-capture:timing-rows', token, rows)
    })
  })
  window.addEventListener('DOMContentLoaded', event => {
    if (event.isTrusted) ipcRenderer.send('browser-capture:timing-ready')
  })
  window.addEventListener('pagehide', event => { if (event.isTrusted) stop?.() })
  window.addEventListener('pageshow', event => {
    if (!event.isTrusted || !event.persisted) return
    restoredAt = Date.now()
    ipcRenderer.send('browser-capture:timing-ready')
  })
}

if (process.isMainFrame && window.isSecureContext && /^https?:$/.test(location.protocol)) installServiceWorkerTiming()

if (process.isMainFrame && /^https?:$/.test(location.protocol)) {
  let stop: (() => void) | undefined
  ipcRenderer.on('browser-capture:players-mode', (_event, token: string) => {
    stop?.()
    stop = token ? observePageResourcePlayers(document, report => ipcRenderer.send('browser-capture:players-update', token, report)) : undefined
  })
  window.addEventListener('DOMContentLoaded', event => { if (event.isTrusted) ipcRenderer.send('browser-capture:players-ready') })
  window.addEventListener('pagehide', event => { if (event.isTrusted) stop?.() })
  window.addEventListener('pageshow', event => { if (event.isTrusted && event.persisted) ipcRenderer.send('browser-capture:players-ready') })
}

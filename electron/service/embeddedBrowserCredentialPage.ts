import { randomUUID } from 'node:crypto'
import type { IpcMainEvent, IpcMainInvokeEvent, WebContents, WebFrameMain } from 'electron'
import {
  cacheEmbeddedBrowserCredential, credentialOrigin, decryptEmbeddedBrowserPasswordForAutoFill,
  forgetEmbeddedBrowserCredentials, getEmbeddedBrowserPasswordsForOrigin,
} from './embeddedBrowserPasswordService'
import type { EmbeddedBrowserCapturedCredentialEvent } from './embeddedBrowserPasswordTypes'

type Filled = { tabId: string; documentId: string; domain: string; filledUsername: string; alternatives: { id: string; username: string }[] }
type SwitchResult = { username: string } | null
type SelectAccount = (id: string, documentId: string) => Promise<SwitchResult>
const selectors = new WeakMap<WebContents, SelectAccount>()

export function switchEmbeddedBrowserAccount(contents: WebContents, id: string, documentId: string) {
  return selectors.get(contents)?.(id, documentId) ?? Promise.resolve(null)
}

export function bindEmbeddedBrowserCredentialPage(
  contents: WebContents, tabId: string, current: () => boolean,
  onCaptured: (event: EmbeddedBrowserCapturedCredentialEvent) => void,
  onFilled: (event: Filled) => void,
) {
  if (selectors.has(contents)) return
  let document: { id: string; frame: WebFrameMain; origin: string } | undefined
  let pending: { id: string; entryId: string; finish: (result: SwitchResult) => void } | undefined
  function reset() {
    document = undefined
    pending?.finish(null)
  }
  function originFor(frame: WebFrameMain | null) {
    if (!current() || !frame || frame.detached || frame !== contents.mainFrame) return null
    const origin = credentialOrigin(frame.url)
    return origin && origin === frame.origin && origin === credentialOrigin(contents.getURL()) ? origin : null
  }
  contents.ipc.handle('browser-credentials:resolve', (event: IpcMainInvokeEvent, documentId: string, id?: string) => {
    const frame = event.senderFrame
    const origin = originFor(frame)
    if (!origin || !frame || typeof documentId !== 'string' || documentId.length !== 36) return null
    if (id !== undefined && (document?.id !== documentId || pending?.entryId !== id)) return null
    document = { id: documentId, frame, origin }
    const entries = getEmbeddedBrowserPasswordsForOrigin(origin)
    const entry = id === undefined ? entries[0] : entries.find(item => item.id === id)
    if (!entry) return null
    const password = decryptEmbeddedBrowserPasswordForAutoFill(entry.id)
    return password ? { id: entry.id, username: entry.username, password } : null
  })
  contents.ipc.on('browser-credentials:filled', (event: IpcMainEvent, documentId, entryId, requestId) => {
    const origin = originFor(event.senderFrame)
    if (!origin || !document || document.id !== documentId || origin !== document.origin || document.frame !== event.senderFrame) return
    let entries: ReturnType<typeof getEmbeddedBrowserPasswordsForOrigin>
    try { entries = getEmbeddedBrowserPasswordsForOrigin(origin) }
    catch { pending?.finish(null); return }
    const entry = entries.find(item => item.id === entryId)
    if (!entry) return
    if (requestId) {
      if (pending && pending.id === requestId && pending.entryId === entryId) pending.finish({ username: entry.username })
    } else if (entries.length > 1) {
      onFilled({ tabId, documentId, domain: entry.domain, filledUsername: entry.username, alternatives: entries.map(({ id, username }) => ({ id, username })) })
    }
  })
  contents.ipc.on('browser-credentials:unfilled', (event: IpcMainEvent, documentId, requestId) => {
    if (document && document.id === documentId && originFor(event.senderFrame) === document.origin && pending?.id === requestId) pending?.finish(null)
  })
  contents.ipc.on('browser-credentials:capture', (event: IpcMainEvent, user, password) => {
    const origin = originFor(event.senderFrame)
    if (!origin || typeof user !== 'string' || !user.trim() || user.length > 1024
      || typeof password !== 'string' || !password || password.length > 16384) return
    const username = user.trim()
    const domain = new URL(origin).hostname
    let offer: ReturnType<typeof cacheEmbeddedBrowserCredential>
    try { offer = cacheEmbeddedBrowserCredential({ tabId, pageUrl: origin, domain, username, password }) }
    catch { return }
    if (offer) onCaptured({ ...offer, tabId, domain, username, pageUrl: origin })
  })
  selectors.set(contents, async (entryId, documentId) => {
    if (!document || document.id !== documentId || originFor(document.frame) !== document.origin || pending) return null
    const target = document
    const requestId = randomUUID()
    return new Promise<SwitchResult>(resolve => {
      const finish = (result: SwitchResult) => {
        clearTimeout(timer)
        pending = undefined
        resolve(result)
      }
      const timer = setTimeout(() => finish(null), 3000)
      pending = { id: requestId, entryId, finish }
      try { target.frame.send('browser-credentials:select', target.id, entryId, requestId) }
      catch { finish(null) }
    })
  })
  contents.on('did-navigate', reset)
  contents.on('render-process-gone', () => { reset(); forgetEmbeddedBrowserCredentials(tabId) })
  contents.once('destroyed', () => {
    reset()
    selectors.delete(contents)
    forgetEmbeddedBrowserCredentials(tabId)
  })
}

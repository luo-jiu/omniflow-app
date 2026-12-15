import { randomUUID } from 'node:crypto'
import type { WebContents } from 'electron'
import { resolveSiteHost } from '../../src/shared/tab-memory-saver'
import { privateMemoryBytes } from '../system-memory'

export interface PagePosition { x: number; y: number }
export interface PageResumeState {
  entries: { title: string; url: string }[]
  index: number
  zoom: number
  position: PagePosition
}

// Bind each isolated preload reply to a single request and the guest's current top frame.
function requestPageValue<T>(
  contents: WebContents, signal: AbortSignal, operation: 'check' | 'measure',
  parse: (value: unknown) => T | null,
): Promise<T | null> {
  if (signal.aborted || contents.isDestroyed()) return Promise.resolve(null)
  const token = randomUUID()
  const frame = contents.mainFrame
  if (frame.detached) return Promise.resolve(null)
  const ipc = contents.ipc
  const reply = operation === 'check' ? 'browser-memory:checked' : 'browser-memory:measured'
  return new Promise(resolve => {
    const cancel = () => finish(null)
    const timer = setTimeout(cancel, operation === 'check' ? 1500 : 1000)
    function finish(value: T | null) {
      clearTimeout(timer)
      signal.removeEventListener('abort', cancel)
      ipc.removeListener(reply, receive)
      resolve(value)
    }
    function receive(event: Electron.IpcMainEvent, nonce: unknown, value: unknown) {
      if (nonce !== token || event.sender !== contents || event.senderFrame !== frame) return
      if (contents.isDestroyed() || frame.detached || frame !== contents.mainFrame) return cancel()
      finish(parse(value))
    }
    signal.addEventListener('abort', cancel, { once: true })
    ipc.on(reply, receive)
    try { frame.send('browser-memory:' + operation, token) } catch { cancel() }
  })
}

export function inspectIdlePage(contents: WebContents, signal: AbortSignal): Promise<PagePosition | null> {
  return requestPageValue(contents, signal, 'check', value => {
    const position = value as PagePosition | null
    if (!position || !Number.isFinite(position.x) || !Number.isFinite(position.y)) return null
    return { x: position.x, y: position.y }
  })
}

export function measurePagePrivateBytes(contents: WebContents, signal: AbortSignal) {
  return requestPageValue(contents, signal, 'measure', privateMemoryBytes)
}

export function pageResumeState(contents: WebContents, position: PagePosition): PageResumeState | null {
  const history = contents.navigationHistory
  const index = history.getActiveIndex()
  if (index < 0 || history.length() > 64) return null
  // pageState can include form data. Keep only bounded, in-memory GET addresses and titles.
  const entries = history.getAllEntries().map(({ url, title }) => ({ url, title: title.slice(0, 512) }))
  if (entries[index]?.url !== contents.getURL() || entries.some(entry =>
    !/^https?:\/\//i.test(entry.url) || !resolveSiteHost(entry.url))) return null
  return { entries, index, zoom: contents.getZoomFactor(), position }
}

export function restoreIdlePage(contents: WebContents, state: PageResumeState) {
  const { entries, index, zoom, position } = state
  const url = entries[index].url
  let settled = false
  function finish() {
    settled = true
    contents.removeListener('did-finish-load', loaded)
    contents.removeListener('did-fail-load', failed)
    contents.removeListener('destroyed', finish)
  }
  function failed(_event: Electron.Event, _code: number, _description: string, _url: string, main: boolean) {
    if (main) finish()
  }
  function loaded() {
    finish()
    if (contents.isDestroyed() || contents.getURL() !== url) return
    try {
      contents.setZoomFactor(zoom)
      const frame = contents.mainFrame
      if ((position.x || position.y) && !frame.detached) frame.send('browser-memory:restore', position.x, position.y)
    } catch { /* The guest may already be navigating away. */ }
  }
  contents.once('did-finish-load', loaded)
  contents.on('did-fail-load', failed)
  contents.once('destroyed', finish)
  // Restore on a fresh guest, before any loadURL. Don't repeat a failed network request.
  const fallback = () => {
    if (settled || contents.isDestroyed() || contents.isLoading() || contents.getURL()) return
    void contents.loadURL(url).catch(finish)
  }
  try {
    void contents.navigationHistory.restore({ entries, index }).catch(fallback)
  } catch { fallback() }
}

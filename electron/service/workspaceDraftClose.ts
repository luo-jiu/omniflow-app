import { randomUUID } from 'node:crypto'
import type { BrowserWindow } from 'electron'

/** A close may arrive between typing a character and the editor's debounced IndexedDB write. */
export function installWorkspaceDraftClose(win: BrowserWindow) {
  const contents = win.webContents
  let hasEditors = false
  let hasLocalEdits = false
  let pending: { id: string; promise: Promise<boolean>; settle: (saved: boolean) => void } | undefined
  contents.ipc.on('workspace:editors-active', (event, active, localEdits) => {
    if (event.senderFrame !== contents.mainFrame || typeof active !== 'boolean') return
    hasEditors = active
    hasLocalEdits = active && localEdits === true
  })
  contents.ipc.on('workspace:drafts-settled', (event, ticket, saved) => {
    if (event.senderFrame === contents.mainFrame && pending?.id === ticket) pending?.settle(saved === true)
  })
  const reset = () => { hasEditors = false; pending?.settle(false) }
  contents.on('render-process-gone', reset)
  contents.on('did-start-navigation', details => { if (details.isMainFrame && !details.isSameDocument) reset() })
  contents.once('destroyed', reset)
  function flush() {
    if (!hasEditors || contents.isDestroyed()) return Promise.resolve(true)
    if (pending) return pending.promise
    const id = randomUUID()
    let resolve!: (saved: boolean) => void
    const promise = new Promise<boolean>(done => { resolve = done })
    // A local editor needs time for the user's save/discard decision.
    const timeout = setTimeout(() => pending?.settle(false), hasLocalEdits ? 300_000 : 5000)
    pending = { id, promise, settle(saved) { clearTimeout(timeout); pending = undefined; resolve(saved) } }
    try { contents.send('workspace:flush-drafts', id) } catch { pending?.settle(false) }
    return promise
  }
  return { hasEditors: () => hasEditors, flush }
}

import type { WebContents } from 'electron'
import { workspaceLibraryId } from './workspaceLibraryRoute'

interface BrowserTabOrigin {
  readonly sender: WebContents
  readonly libraryId: number
}

// The workspace document can host several libraries in succession. The tab's
// origin never follows the address bar of that workspace.
export class EmbeddedBrowserTabOwners {
  private readonly owners = new Map<string, BrowserTabOrigin>()
  private readonly starts = new Map<string, Set<string>>()
  private readonly routes = new WeakMap<WebContents, number | null>()

  constructor(private readonly closeTab: (tabId: string) => Promise<void>,
    private readonly parkTab: (tabId: string) => void) {}

  origin(tabId?: string) {
    return tabId ? this.owners.get(tabId) : undefined
  }

  get(tabId?: string) {
    const origin = this.origin(tabId)
    if (origin && !origin.sender.isDestroyed() && this.routes.get(origin.sender) === origin.libraryId
      && workspaceLibraryId(origin.sender.getURL()) === origin.libraryId) return origin.sender
  }

  private observe(sender: WebContents) {
    this.routes.set(sender, workspaceLibraryId(sender.getURL()))
    const release = () => {
      this.routes.set(sender, null)
      void this.closeAll(sender)
    }
    sender.on('render-process-gone', release)
    sender.once('destroyed', release)
    const parkPreviousLibrary = (next: number | null) => {
      const previous = this.routes.get(sender)
      if (previous === next || previous === null) return
      this.routes.set(sender, null)
      for (const [id, origin] of this.owners) {
        if (origin.sender === sender && origin.libraryId === previous) this.parkTab(id)
      }
    }
    sender.on('did-start-navigation', details => {
      if (!details.isMainFrame) return
      if (!details.isSameDocument) { release(); return }
      parkPreviousLibrary(workspaceLibraryId(details.url))
    })
    const commit = (_event: Electron.Event, url: string, isMainFrame: boolean) => {
      if (!isMainFrame) return
      const next = workspaceLibraryId(url)
      parkPreviousLibrary(next)
      this.routes.set(sender, next)
    }
    sender.on('did-navigate-in-page', commit)
    sender.on('did-navigate', (_event, url) => this.routes.set(sender, workspaceLibraryId(url)))
  }

  claim(sender: WebContents, tabId: string) {
    if (typeof tabId !== 'string' || !tabId || tabId !== tabId.trim() || tabId.length > 256 || sender.isDestroyed()) return false
    if (!this.routes.has(sender)) this.observe(sender)
    const libraryId = this.routes.get(sender)
    if (!libraryId || workspaceLibraryId(sender.getURL()) !== libraryId) return false
    const existing = this.origin(tabId)
    if (existing) return existing.sender === sender && existing.libraryId === libraryId
    this.owners.set(tabId, { sender, libraryId })
    return true
  }

  reserveTaskStart(sender: WebContents, tabId: string, requestId: string) {
    if (this.get(tabId) !== sender || typeof requestId !== 'string' || !requestId || requestId.length > 256) {
      throw new Error('Invalid browser task')
    }
    const pending = this.starts.get(tabId) ?? new Set<string>()
    pending.add(requestId)
    this.starts.set(tabId, pending)
  }

  takeTaskStart(sender: WebContents, tabId: string, requestId: unknown) {
    if (this.origin(tabId)?.sender !== sender || typeof requestId !== 'string') return false
    const pending = this.starts.get(tabId)
    const reserved = pending?.delete(requestId) ?? false
    if (!pending?.size) this.starts.delete(tabId)
    return reserved
  }

  hasPendingTaskStart(tabId: string) {
    return this.starts.has(tabId)
  }

  forget(tabId: string) {
    this.starts.delete(tabId)
    this.owners.delete(tabId)
  }

  async closeAll(sender?: WebContents, libraryId?: number) {
    const closing = [...this.owners].filter(([, origin]) => (!sender || origin.sender === sender)
      && (libraryId === undefined || libraryId === origin.libraryId))
    await Promise.all(closing.map(([id]) => this.closeTab(id)))
    return closing.length
  }
}

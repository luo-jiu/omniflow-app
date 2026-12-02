import type { WebContents } from 'electron'
import { onWorkspaceDocumentRelease } from './workspaceLibraryRoute'

// Browser navigation, capture and download callbacks outlive the IPC that opened
// a page. Address them to its originating workspace even when its view is hidden.
export class EmbeddedBrowserTabOwners {
  private readonly owners = new Map<string, WebContents>()
  private readonly observed = new WeakSet<WebContents>()

  constructor(private readonly closeTab: (tabId: string) => Promise<void>) {}

  get(tabId?: string) {
    return tabId ? this.owners.get(tabId) : undefined
  }

  claim(sender: WebContents, tabId: string) {
    if (typeof tabId !== 'string' || !tabId || tabId !== tabId.trim() || tabId.length > 256) return false
    const existing = this.get(tabId)
    if (existing) return existing === sender
    if (!this.observed.has(sender)) {
      this.observed.add(sender)
      onWorkspaceDocumentRelease(sender, () => { void this.closeAll(sender) })
    }
    this.owners.set(tabId, sender)
    return true
  }

  forget(tabId: string) {
    this.owners.delete(tabId)
  }

  async closeAll(sender?: WebContents) {
    const closing = [...this.owners].filter(([, owner]) => !sender || owner === sender)
    await Promise.allSettled(closing.map(([id]) => this.closeTab(id)))
  }
}

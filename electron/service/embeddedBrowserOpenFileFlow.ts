import type { WebContentsView } from 'electron'
import {
  cleanupEmbeddedBrowserOpenFile,
  cleanupEmbeddedBrowserOpenFileSync,
  injectEmbeddedBrowserOpenFile,
} from './embeddedBrowserOpenFile'

function release(stagedPath: string) {
  void cleanupEmbeddedBrowserOpenFile(stagedPath).catch(() => undefined)
}

function matchesEmbeddedBrowserOpenFileTargetPage(currentUrl: string, targetUrl: string) {
  try {
    const current = new URL(currentUrl)
    const target = new URL(targetUrl)
    if (current.origin !== target.origin) {
      return false
    }
    const normalizedCurrentPath = current.pathname.replace(/\/+$/, '') || '/'
    const normalizedTargetPath = target.pathname.replace(/\/+$/, '') || '/'
    if (normalizedTargetPath === '/') {
      return true
    }
    return (
      normalizedCurrentPath === normalizedTargetPath
      || normalizedCurrentPath.startsWith(`${normalizedTargetPath}/`)
    )
  } catch {
    return false
  }
}

// Each controller owns its mapped files. Dragged files have a separate lifetime and quota.
export class EmbeddedBrowserOpenFileFlow {
  private versions: Map<string, number> | undefined = new Map()
  private readonly pending = new Map<string, { pageUrl: string; stagedPath: string }>()
  private readonly attached = new Map<string, string>()

  constructor(private readonly lastCommittedUrl: (tabId: string) => string | undefined) {}

  hasTab(tabId: string) {
    return this.attached.has(tabId) || this.pending.has(tabId)
  }

  pendingPageUrl(tabId: string) {
    return this.pending.get(tabId)?.pageUrl
  }

  version(tabId: string) {
    return this.versions?.get(tabId)
  }

  // Invalidate staging and download handoffs before release, even when a tab ID is reused.
  resetTab(tabId: string) {
    if (!this.versions) return
    const version = (this.version(tabId) ?? 0) + 1
    this.versions.set(tabId, version)
    const pending = this.pending.get(tabId)
    if (pending?.stagedPath) release(pending.stagedPath)
    this.pending.delete(tabId)
    const attached = this.attached.get(tabId)
    if (attached) release(attached)
    this.attached.delete(tabId)
    return version
  }

  bind(tabId: string, version: number | undefined, pageUrl: string, stagedPath: string) {
    if (version === undefined || this.version(tabId) !== version) {
      release(stagedPath)
      return false
    }
    this.pending.set(tabId, { pageUrl, stagedPath })
    return true
  }

  async tryDispatch(tabId: string, view: WebContentsView) {
    const pending = this.pending.get(tabId)
    if (!pending || view.webContents.isDestroyed()) return false
    const currentUrl = view.webContents.getURL() || this.lastCommittedUrl(tabId) || ''
    if (!currentUrl || !matchesEmbeddedBrowserOpenFileTargetPage(currentUrl, pending.pageUrl)) return false

    try {
      const injected = await injectEmbeddedBrowserOpenFile(view, pending.stagedPath)
      // A reset, shutdown or another dispatch may have consumed this exact request.
      if (!injected || this.pending.get(tabId) !== pending) return false
      const previous = this.attached.get(tabId)
      if (previous && previous !== pending.stagedPath) release(previous)
      this.attached.set(tabId, pending.stagedPath)
      this.pending.delete(tabId)
      return true
    } catch {
      return false
    }
  }

  // At shutdown take a single snapshot, pending paths first, and try every distinct path.
  disposeSync() {
    if (!this.versions) return
    // Retire the version table permanently so late copies and download handoffs stay stale.
    this.versions = undefined
    const paths = new Set<string>()
    for (const file of this.pending.values()) paths.add(file.stagedPath)
    for (const path of this.attached.values()) paths.add(path)
    for (const path of paths) {
      try {
        cleanupEmbeddedBrowserOpenFileSync(path)
      } catch {
        // A later stale-file sweep retries failed shutdown cleanup.
      }
    }
    this.pending.clear()
    this.attached.clear()
  }
}

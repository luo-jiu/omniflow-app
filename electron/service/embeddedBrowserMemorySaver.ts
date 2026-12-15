import type { WebContents } from 'electron'
import {
  idleDelayMs, isKeptActiveHost, MEMORY_CHECK_INTERVAL_MS, parseBrowserMemorySaverSettings,
  resolveSiteHost, type BrowserMemorySaverSettings,
} from '../../src/shared/tab-memory-saver'
import { isSystemMemoryLow } from '../system-memory'
import type { BrowserRequestActivity } from './embedded-browser/capture/adapters/electron-network'
import { inspectIdlePage, measurePagePrivateBytes, pageResumeState, type PageResumeState } from './embeddedBrowserPageResume'

interface Policy extends BrowserMemorySaverSettings {
  selected: ReadonlySet<string>
}

type ResumeTarget = PageResumeState | { navigateTo: string }

interface LivePage {
  id: string
  owner: WebContents
  contents: WebContents
  contentsId: number
  backgroundSince: number | null
  checkedAt: number
  writes: Set<number>
  replayable: boolean
  documentAddress?: string
  protected: boolean
  probe?: AbortController
  measurement?: { controller: AbortController; result: Promise<number | null> }
  closing?: ResumeTarget
}

interface MemorySaverHost {
  isAttached: (id: string) => boolean
  ownsPage: (id: string, contents: WebContents, owner: WebContents) => boolean
  canRelease: (id: string) => boolean
  released: (id: string, contents: WebContents) => void
  markDiscarded: (id: string) => void
  wake: (id: string) => void
}

function documentAddress(url: string) {
  return url.length <= 2048 && /^https?:\/\//i.test(url) ? url.split('#', 1)[0] : undefined
}

// Native views are owned by the main process. A discard ends only the page's lifetime,
// never its tab, origin, download owner, or place in the workspace.
export class EmbeddedBrowserMemorySaver {
  private readonly policies = new WeakMap<WebContents, Policy>()
  private readonly pages = new Map<string, LivePage>()
  private readonly byContents = new Map<number, LivePage>()
  private readonly pendingResume = new Map<string, { owner: WebContents; state: ResumeTarget }>()
  private timer?: ReturnType<typeof setTimeout>

  constructor(private readonly host: MemorySaverHost) {}

  configure(owner: WebContents, raw: unknown, visible: unknown) {
    const settings = parseBrowserMemorySaverSettings(raw)
    const previous = this.policies.get(owner)
    if (settings && Array.isArray(visible) && visible.length <= 1024
      && visible.every(id => typeof id === 'string' && id.length > 0 && id.length <= 256)) {
      const selected = new Set<string>(visible)
      if (previous?.mode === settings.mode && previous.selected.size === selected.size
        && [...selected].every(id => previous.selected.has(id))
        && previous.keepActiveSites.length === settings.keepActiveSites.length
        && previous.keepActiveSites.every((site, i) => settings.keepActiveSites[i] === site)) return
      this.policies.set(owner, { ...settings, selected })
      // The renderer only caches navigation metadata across library switches.
      // Republish the live native state when this workspace attaches again.
      if (!previous) {
        for (const [id, pending] of this.pendingResume) {
          if (pending.owner === owner && !this.pages.has(id)) this.host.markDiscarded(id)
        }
      }
    } else this.policies.delete(owner)
    for (const page of this.pages.values()) {
      if (page.owner !== owner) continue
      page.probe?.abort()
      if (!settings) page.measurement?.controller.abort()
      this.updateVisibility(page)
    }
    this.schedule()
  }

  track(id: string, owner: WebContents, contents: WebContents) {
    this.removeLive(id)
    const contentsId = contents.id
    const page: LivePage = {
      id, owner, contents, contentsId, backgroundSince: null, checkedAt: -Infinity,
      replayable: false, protected: false, writes: new Set(),
    }
    this.pages.set(id, page)
    this.byContents.set(contentsId, page)
    this.updateVisibility(page)
    contents.on('did-start-navigation', event => {
      if (!event.isMainFrame) return
      page.probe?.abort()
      page.measurement?.controller.abort()
      if (!event.isSameDocument) {
        page.replayable = false
        page.documentAddress = undefined
        if (page.backgroundSince !== null) page.backgroundSince = performance.now()
      }
    })
    contents.on('did-navigate', (_event, url) => {
      page.measurement?.controller.abort()
      page.documentAddress = documentAddress(url)
    })
    contents.on('did-navigate-in-page', (_event, url, mainFrame) => {
      if (!mainFrame) return
      page.probe?.abort()
      page.measurement?.controller.abort()
      // pushState/replaceState can invent a path that was never loaded. In
      // particular, restoring it as a GET could perform an unintended action.
      // Protect the history even after Back returns to the original address.
      if (!page.documentAddress || documentAddress(url) !== page.documentAddress) this.protect(contentsId)
    })
    contents.on('render-process-gone', () => page.measurement?.controller.abort())
    contents.on('will-prevent-unload', () => {
      if (this.pages.get(id) !== page || !page.closing) return
      // Respect beforeunload. Calling event.preventDefault() would force a close.
      const target = page.closing
      page.closing = undefined
      page.protected = true
      if ('navigateTo' in target && !owner.isDestroyed()) this.prepareResume(id, owner, target)
      this.schedule()
    })
    contents.once('destroyed', () => {
      if (this.pages.get(id) !== page) return
      this.removeLive(id)
      if (page.closing && !owner.isDestroyed()) {
        this.prepareResume(id, owner, page.closing)
        this.host.released(id, contents)
        this.host.markDiscarded(id)
      }
      this.schedule()
    })
    this.schedule()
  }

  // A hover can observe any loaded guest, including a background tab with
  // memory saving disabled. It must never activate a guest or reset its idle clock.
  async getPagePrivateBytes(owner: WebContents, id: string): Promise<number | null> {
    const page = this.pages.get(id)
    if (!page || page.owner !== owner || page.closing || page.contents.isDestroyed()) return null
    const { contents } = page
    try {
      const frame = contents.mainFrame
      const current = () => this.pages.get(id) === page && !page.closing && !owner.isDestroyed()
        && !contents.isDestroyed() && !contents.isCrashed() && !frame.detached && contents.mainFrame === frame
        && !contents.isLoadingMainFrame() && /^https?:\/\//i.test(contents.getURL())
        && this.host.ownsPage(id, contents, owner)
      if (!current()) return null
      if (page.measurement && !page.measurement.controller.signal.aborted) return page.measurement.result
      const controller = new AbortController()
      const result = measurePagePrivateBytes(contents, controller.signal)
        .then(bytes => !controller.signal.aborted && current() ? bytes : null)
        .catch(() => null)
        .finally(() => {
          if (page.measurement?.controller === controller) page.measurement = undefined
        })
      page.measurement = { controller, result }
      return result
    } catch { return null }
  }

  requestActivity(contentsId: number, request: number, activity: BrowserRequestActivity) {
    const page = this.byContents.get(contentsId)
    if (!page) return
    switch (activity) {
      case 'document-read': page.replayable = true; break
      case 'document-write': this.protect(contentsId); break
      case 'write':
        page.probe?.abort()
        if (page.writes.size >= 1024) this.protect(contentsId)
        else page.writes.add(request)
        break
      case 'done': page.writes.delete(request); break
    }
  }

  protect(contentsId: number) {
    const page = this.byContents.get(contentsId)
    if (!page || page.protected) return
    page.protected = true
    page.probe?.abort()
    this.schedule()
  }

  visibilityChanged(id: string) {
    const page = this.pages.get(id)
    if (page) this.updateVisibility(page)
    this.schedule()
  }

  private updateVisibility(page: LivePage) {
    if (this.host.isAttached(page.id) || this.policies.get(page.owner)?.selected.has(page.id)) {
      page.probe?.abort()
      page.backgroundSince = null
      page.checkedAt = -Infinity
    } else page.backgroundSince ??= performance.now()
  }

  private schedule() {
    let needed = false
    for (const page of this.pages.values()) {
      const policy = this.policies.get(page.owner)
      if (policy && policy.mode !== 'off' && page.backgroundSince !== null && !page.protected && !page.closing) {
        needed = true
        break
      }
    }
    if (!needed && this.timer) {
      clearTimeout(this.timer)
      this.timer = undefined
    }
    if (needed && !this.timer) {
      this.timer = setTimeout(this.reviewIdlePages, MEMORY_CHECK_INTERVAL_MS)
      this.timer.unref?.()
    }
  }

  private readonly reviewIdlePages = () => {
    this.timer = undefined
    const low = isSystemMemoryLow()
    const now = performance.now()
    // Rotate through quiet pages so a slow renderer cannot block the rest or cause a burst.
    const due = Array.from(this.pages.values()).filter(page => {
      const policy = this.policies.get(page.owner)
      return policy && policy.mode !== 'off' && page.backgroundSince !== null && !page.protected
        && !page.probe && !page.closing && page.replayable && !page.writes.size
        && now - page.backgroundSince >= idleDelayMs('browser', policy.mode, low)
    }).sort((a, b) => a.checkedAt - b.checkedAt || a.backgroundSince! - b.backgroundSince!)
    for (const page of due.slice(0, 8)) {
      page.checkedAt = now
      void this.tryRelease(page)
    }
    this.schedule()
  }

  private eligible(page: LivePage, policy: Policy) {
    const { id, owner, contents } = page
    if (this.pages.get(id) !== page || this.policies.get(owner) !== policy || policy.mode === 'off'
      || page.backgroundSince === null || this.host.isAttached(id) || policy.selected.has(id)
      || page.protected || !page.replayable || page.writes.size || page.closing
      || owner.isDestroyed() || contents.isDestroyed() || contents.isLoading() || contents.isWaitingForResponse()
      || contents.isCurrentlyAudible() || contents.isBeingCaptured() || contents.isDevToolsOpened()
      || contents.debugger.isAttached() || contents.opener
      || contents.mainFrame.detached || contents.mainFrame.frames.length) return false
    // A login or editor in another tab can still be talking to its opener.
    // Links opened with noopener have no such relationship.
    for (const other of this.pages.values()) {
      if (other !== page && other.contents.opener?.top === contents.mainFrame) return false
    }
    const url = contents.getURL()
    if (!page.documentAddress || documentAddress(url) !== page.documentAddress) return false
    const host = resolveSiteHost(url)
    return host && !isKeptActiveHost(host, policy.keepActiveSites)
      && this.host.ownsPage(id, contents, owner) && this.host.canRelease(id)
  }

  private async tryRelease(page: LivePage) {
    const policy = this.policies.get(page.owner)
    if (!policy) return
    const probe = new AbortController()
    try {
      if (!this.eligible(page, policy)) return
      page.probe = probe
      const position = await inspectIdlePage(page.contents, probe.signal)
      if (!position || probe.signal.aborted || !this.eligible(page, policy)) return
      const state = pageResumeState(page.contents, position)
      if (!state) return
      page.closing = state
      page.measurement?.controller.abort()
      page.contents.close({ waitForBeforeUnload: true })
    } catch {
      // Detached frames and disappearing contents are normal races. Never force termination.
      page.closing = undefined
    } finally {
      page.probe = undefined
    }
  }

  // close() may still be waiting for beforeunload when the tab is selected again.
  // Keep only the last explicit destination. Never dispatch it to a dying guest.
  deferNavigation(id: string, contents: WebContents, url: string) {
    const page = this.pages.get(id)
    if (!page?.closing || page.contents !== contents) return false
    page.closing = { navigateTo: url }
    return true
  }

  private prepareResume(id: string, owner: WebContents, state: ResumeTarget) {
    this.pendingResume.set(id, { owner, state })
    if (!this.host.isAttached(id)) return
    // Let all guest teardown listeners run. A later selection can consume the
    // target itself, including after the tab moves to a different window.
    queueMicrotask(() => {
      if (!owner.isDestroyed() && this.resumeState(id, owner) === state && this.host.isAttached(id)) this.host.wake(id)
    })
  }

  resumeState(id: string, owner: WebContents) {
    const saved = this.pendingResume.get(id)
    return saved?.owner === owner ? saved.state : undefined
  }

  clearResumeState(id: string) { this.pendingResume.delete(id) }

  private removeLive(id: string) {
    const page = this.pages.get(id)
    if (!page) return
    page.probe?.abort()
    page.measurement?.controller.abort()
    this.byContents.delete(page.contentsId)
    this.pages.delete(id)
  }

  forget(id: string) {
    this.removeLive(id)
    this.clearResumeState(id)
    this.schedule()
  }

  dispose() {
    if (this.timer) clearTimeout(this.timer)
    this.timer = undefined
    for (const page of this.pages.values()) {
      page.probe?.abort()
      page.measurement?.controller.abort()
    }
    this.pages.clear()
    this.byContents.clear()
    this.pendingResume.clear()
  }
}

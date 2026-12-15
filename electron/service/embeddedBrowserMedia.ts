import type { WebContents, WebFrameMain } from 'electron'
import { browserMediaArtworkUrl } from '../../src/shared/browser-media'
import type { BrowserMediaCommand, BrowserMediaPlayback, BrowserMediaTab, BrowserMediaTarget } from '../../src/shared/browser-media'

interface BrowserTabMedia {
  owner: WebContents
  libraryId: number
  contents: WebContents
  documentId?: string
  frame?: WebFrameMain
  playback?: BrowserMediaPlayback
  account?: string
  ownsView: () => boolean
}

function isToken(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= 128
}

function finiteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

function readPlayback(value: unknown): BrowserMediaPlayback | undefined {
  if (!value || typeof value !== 'object') return undefined
  const raw = value as Partial<BrowserMediaPlayback>
  if (!isToken(raw.playerId) || (raw.kind !== 'audio' && raw.kind !== 'video') || typeof raw.isPlaying !== 'boolean') return undefined
  const title = typeof raw.title === 'string' ? raw.title.slice(0, 512) : ''
  const seekable = finiteNumber(raw.seekStart) && raw.seekStart >= 0 && finiteNumber(raw.seekEnd) && raw.seekEnd > raw.seekStart
  return {
    playerId: raw.playerId, kind: raw.kind, title,
    artist: typeof raw.artist === 'string' ? raw.artist.slice(0, 512) : undefined,
    album: typeof raw.album === 'string' ? raw.album.slice(0, 512) : undefined,
    artwork: browserMediaArtworkUrl(raw.artwork),
    isPlaying: raw.isPlaying,
    currentTime: finiteNumber(raw.currentTime) && raw.currentTime >= 0 ? raw.currentTime : 0,
    duration: finiteNumber(raw.duration) && raw.duration > 0 ? raw.duration : undefined,
    seekStart: seekable ? raw.seekStart : undefined,
    seekEnd: seekable ? raw.seekEnd : undefined,
    playbackRate: finiteNumber(raw.playbackRate) && raw.playbackRate > 0 ? raw.playbackRate : 1,
    hasPreviousTrack: raw.hasPreviousTrack === true,
    hasNextTrack: raw.hasNextTrack === true,
  }
}

export class EmbeddedBrowserMedia {
  private readonly tabs = new Map<string, BrowserTabMedia>()

  constructor(
    private readonly accountScope: (owner: WebContents) => string | undefined,
    private readonly favicon: (tabId: string) => string | undefined = () => undefined,
  ) {}

  updateFavicon(tabId: string) {
    const tab = this.tabs.get(tabId)
    if (!tab || !this.live(tab) || !tab.frame || !tab.documentId) return
    const icon = browserMediaArtworkUrl(this.favicon(tabId))
    if (icon) tab.frame.send('browser-media:favicon', tab.documentId, icon)
  }

  private authorized(tab: BrowserTabMedia) {
    if (!tab.ownsView() || tab.contents.isDestroyed() || tab.owner.isDestroyed()) return false
    const account = this.accountScope(tab.owner)
    if (!account) return false
    // Authentication can finish after the browser view is constructed. The
    // first authenticated session owns this view for the rest of its lifetime.
    tab.account ??= account
    return tab.account === account
  }

  private live(tab: BrowserTabMedia) {
    return this.authorized(tab) && tab.frame && !tab.frame.detached && tab.contents.mainFrame === tab.frame
  }

  hasPlayer(tabId: string) {
    return !!this.tabs.get(tabId)?.playback
  }

  list(owner: WebContents): BrowserMediaTab[] {
    const result: BrowserMediaTab[] = []
    for (const [tabId, tab] of this.tabs) {
      if (tab.owner !== owner || !tab.playback || !tab.documentId || !this.live(tab)) continue
      result.push({ ...tab.playback, tabId, libraryId: tab.libraryId, documentId: tab.documentId })
    }
    return result
  }

  private publish(owner: WebContents) {
    if (!owner.isDestroyed() && !owner.mainFrame.detached) {
      owner.mainFrame.send('browser-media:changed', this.list(owner))
    }
  }

  release(tabId: string) {
    const tab = this.tabs.get(tabId)
    if (!tab) return
    this.tabs.delete(tabId)
    if (tab.playback) this.publish(tab.owner)
  }

  bind(tabId: string, libraryId: number, owner: WebContents, contents: WebContents, ownsView: () => boolean) {
    this.release(tabId)
    const tab: BrowserTabMedia = { libraryId, owner, contents, ownsView, account: this.accountScope(owner) }
    this.tabs.set(tabId, tab)
    const isCurrent = () => this.tabs.get(tabId) === tab
    const reset = () => {
      const wasPlaying = !!tab.playback
      tab.playback = undefined
      tab.documentId = undefined
      tab.frame = undefined
      if (wasPlaying && isCurrent()) this.publish(owner)
    }
    contents.on('did-navigate', reset)
    contents.on('render-process-gone', reset)
    contents.once('destroyed', () => { if (isCurrent()) this.release(tabId) })
    contents.ipc.on('browser-media:ready', (event, documentId: unknown) => {
      const frame = event.senderFrame
      if (!isCurrent() || !ownsView() || !isToken(documentId) || !frame || frame.detached || frame !== contents.mainFrame) return
      if (tab.frame === frame && tab.documentId === documentId) return
      reset()
      tab.frame = frame
      tab.documentId = documentId
      this.updateFavicon(tabId)
    })
    contents.ipc.on('browser-media:update', (event, documentId: unknown, value: unknown) => {
      if (!isCurrent() || !this.live(tab) || tab.frame !== event.senderFrame || documentId !== tab.documentId) return
      const playback = readPlayback(value)
      if (!playback && value !== null) return
      if (!playback && !tab.playback) return
      tab.playback = playback
      this.publish(owner)
    })
  }

  command(owner: WebContents, target: BrowserMediaTarget, command: BrowserMediaCommand) {
    const tab = target && this.tabs.get(target.tabId)
    const playback = tab?.playback
    if (!tab || !playback || tab.owner !== owner || target.libraryId !== tab.libraryId || tab.documentId !== target.documentId
      || playback.playerId !== target.playerId || !this.live(tab) || !tab.frame || !command) return false
    let action: BrowserMediaCommand
    switch (command.type) {
      case 'play': case 'pause': case 'dismiss': action = { type: command.type }; break
      case 'next': case 'previous':
        if (command.type === 'next' ? !playback.hasNextTrack : !playback.hasPreviousTrack) return false
        action = { type: command.type }; break
      case 'seek':
        if (!finiteNumber(command.time) || playback.seekStart === undefined || playback.seekEnd === undefined) return false
        action = { type: 'seek', time: Math.max(playback.seekStart, Math.min(command.time, playback.seekEnd)) }; break
      default: return false
    }
    tab.frame.send('browser-media:command', tab.documentId, playback.playerId, action)
    return true
  }
}

import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { BrowserMediaPlayback } from '../src/shared/browser-media'
import { observeBrowserMedia } from './browser-media-player'
import { observeSiteTrackActions } from './browser-media-track-actions'
import { EMPTY_SYSTEM_ARTWORK } from '../src/shared/system-media-artwork'

class Page extends EventTarget {
  readonly defaultView = { navigator: { mediaSession: { metadata: null as MediaMetadata | null, setActionHandler: vi.fn() } } }
  readonly location = { hostname: 'example.test' }
  readonly baseURI = 'https://example.test/main'
  readonly title = 'Page title'
  readonly players: ReturnType<typeof media>[] = []
  readonly frames: { contentDocument: Page | null; ownerDocument: Page; isConnected: boolean }[] = []
  querySelector() { return null }
  querySelectorAll(selector: string) { return selector === 'iframe' ? this.frames : this.players }
  // HTML media events originate in the browser. Node's manually dispatched
  // events are untrusted, so supply their native event fields at this boundary.
  readonly nativeListeners = new Map<string, EventListener>()
  override addEventListener(type: string, listener: EventListener, options?: boolean | AddEventListenerOptions) {
    super.addEventListener(type, listener, options)
    this.nativeListeners.set(type, listener)
  }
  emit(type: string, target: object) {
    this.nativeListeners.get(type)?.({ isTrusted: true, type, target, composedPath: () => [target] } as unknown as Event)
  }
}

function media(doc: Page, muted = false) {
  const element = {
    ownerDocument: doc, tagName: 'VIDEO', title: '', poster: '/cover.png', isConnected: true, muted, volume: 1,
    getBoundingClientRect() { return { width: 640, height: 360 } },
    paused: false, ended: false, duration: 90, currentTime: 12, playbackRate: 1.5,
    seekable: { length: 1, start: () => 2, end: () => 80 },
    pause() { this.paused = true }, play() { this.paused = false; return Promise.resolve() },
  }
  return element
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.stubGlobal('MutationObserver', class { observe() {} disconnect() {} })
  vi.stubGlobal('MediaMetadata', class { constructor(args: MediaMetadataInit) { Object.assign(this, args) } })
})
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers() })

it('clears inherited macOS artwork without publishing a blank cover to the hub or replacing later website art', () => {
  vi.stubGlobal('process', { ...process, platform: 'darwin' })
  const page = new Page(), video = media(page)
  video.poster = ''
  page.players.push(video)
  const session = page.defaultView.navigator.mediaSession
  const publish = vi.fn<(state: BrowserMediaPlayback | null) => void>()
  const observer = observeBrowserMedia(page as unknown as Document, publish)
  vi.advanceTimersByTime(70)
  expect(session.metadata?.artwork).toEqual([{ src: EMPTY_SYSTEM_ARTWORK }])
  expect(publish.mock.lastCall![0]?.artwork).toBeUndefined()
  const website = new MediaMetadata({ title: 'Episode' })
  session.metadata = website
  page.emit('seeked', video)
  vi.advanceTimersByTime(70)
  expect(website.artwork).toEqual([{ src: EMPTY_SYSTEM_ARTWORK }])
  website.artwork = [{ src: 'https://example.test/site.png' }]
  page.emit('seeked', video)
  vi.advanceTimersByTime(70)
  expect(publish.mock.lastCall![0]?.artwork).toBe('https://example.test/site.png')
  observer.stop()
  expect(website.artwork).toEqual([{ src: 'https://example.test/site.png' }])
})

it('ignores a muted preview, preserves site metadata, and addresses only the active player', () => {
  const page = new Page(), child = new Page()
  page.frames.push({ contentDocument: null, ownerDocument: page, isConnected: true }, { contentDocument: child, ownerDocument: page, isConnected: true })
  const video = media(child), preview = media(page, true)
  page.players.push(preview); child.players.push(video)
  const website = new MediaMetadata({ title: 'First film', artwork: [{ src: 'https://example.test/film.jpg' }] })
  page.defaultView.navigator.mediaSession.metadata = website
  const updates: Array<BrowserMediaPlayback | null> = []
  const observer = observeBrowserMedia(page as unknown as Document, state => updates.push(state))
  vi.advanceTimersByTime(70)
  const first = updates.at(-1)!
  expect(first).toMatchObject({ title: 'First film', artwork: 'https://example.test/film.jpg', isPlaying: true, seekStart: 2, seekEnd: 80 })
  expect(page.defaultView.navigator.mediaSession.metadata).toBe(website)
  observer.command(first.playerId, { type: 'pause' })
  observer.command(first.playerId, { type: 'seek', time: 95 })
  expect(video.currentTime).toBe(80)
  expect(video.paused).toBe(true)
  expect(preview.paused).toBe(false)
  preview.muted = false
  page.emit('play', preview)
  vi.advanceTimersByTime(70)
  expect(updates.at(-1)?.playerId).not.toBe(first.playerId)
  observer.command(first.playerId, { type: 'play' })
  expect(video.paused).toBe(true)
  observer.stop()
  expect(page.defaultView.navigator.mediaSession.metadata).toBe(website)
})

it('publishes a poster fallback, adopts later site metadata, and forgets the dismissed source', () => {
  const page = new Page(), video = media(page)
  page.players.push(video)
  const publish = vi.fn<(state: BrowserMediaPlayback | null) => void>()
  const observer = observeBrowserMedia(page as unknown as Document, publish)
  vi.advanceTimersByTime(70)
  const data = publish.mock.lastCall![0]!
  expect(data.artwork).toBe('https://example.test/cover.png')
  expect(page.defaultView.navigator.mediaSession.metadata?.title).toBe('Page title')
  const website = new MediaMetadata({ title: 'Episode 2' })
  page.defaultView.navigator.mediaSession.metadata = website
  page.emit('seeked', video)
  vi.advanceTimersByTime(70)
  expect(publish.mock.lastCall![0]?.title).toBe('Episode 2')
  expect(website.artwork).toEqual([{ src: 'https://example.test/cover.png' }])
  observer.command(data.playerId, { type: 'dismiss' })
  vi.advanceTimersByTime(70)
  expect(publish.mock.lastCall).toEqual([null])
  expect(page.defaultView.navigator.mediaSession.metadata).toBe(website)
  expect(website.artwork).toEqual([])
  observer.stop()
})

it('keeps the main film selected over an autoplay tile until the user picks the tile', () => {
  const page = new Page(), film = media(page), tile = media(page)
  film.title = 'Feature'
  tile.title = 'Tile'
  tile.getBoundingClientRect = () => ({ width: 100, height: 60 })
  page.players.push(film, tile)
  const publish = vi.fn<(state: BrowserMediaPlayback | null) => void>()
  const observer = observeBrowserMedia(page as unknown as Document, publish)
  vi.advanceTimersByTime(70)
  expect(publish.mock.lastCall![0]?.title).toBe('Feature')
  page.emit('pointerdown', tile)
  vi.advanceTimersByTime(70)
  expect(publish.mock.lastCall![0]?.title).toBe('Tile')
  observer.stop()
})

it('forgets a user pick when a feed reuses the video element for a new muted clip', () => {
  const page = new Page(), video = media(page, true)
  page.players.push(video)
  const publish = vi.fn<(state: BrowserMediaPlayback | null) => void>()
  const observer = observeBrowserMedia(page as unknown as Document, publish)
  page.emit('pointerdown', video)
  vi.advanceTimersByTime(70)
  const previous = publish.mock.lastCall![0]!
  expect(previous.isPlaying).toBe(true)
  page.emit('emptied', video)
  page.emit('loadstart', video)
  page.emit('playing', video)
  vi.advanceTimersByTime(70)
  expect(publish.mock.lastCall).toEqual([null])
  observer.command(previous.playerId, { type: 'pause' })
  expect(video.paused).toBe(false)
  page.emit('pointerdown', video)
  vi.advanceTimersByTime(70)
  expect(publish.mock.lastCall![0]?.isPlaying).toBe(true)
  observer.stop()
})

it('throttles progress reports from several players in one document', () => {
  vi.stubGlobal('performance', { now: () => Date.now() })
  const page = new Page(), film = media(page), other = media(page)
  film.title = 'Feature'
  page.players.push(film, other)
  const publish = vi.fn<(state: BrowserMediaPlayback | null) => void>()
  const observer = observeBrowserMedia(page as unknown as Document, publish)
  page.emit('pointerdown', film)
  vi.advanceTimersByTime(70)
  expect(publish.mock.lastCall![0]?.title).toBe('Feature')
  publish.mockClear()
  for (let tick = 0; tick < 5; tick++) {
    film.currentTime += 0.25
    page.emit('timeupdate', film)
    page.emit('timeupdate', other)
    vi.advanceTimersByTime(250)
  }
  expect(publish).toHaveBeenCalledOnce()
  observer.stop()
})

it('drops the previous frame player before the deferred scan of a navigated iframe', () => {
  const page = new Page(), child = new Page()
  const video = media(child), frame = { contentDocument: child as Page | null, ownerDocument: page, isConnected: true }
  page.frames.push(frame)
  child.players.push(video)
  const publish = vi.fn<(state: BrowserMediaPlayback | null) => void>()
  const observer = observeBrowserMedia(page as unknown as Document, publish)
  vi.advanceTimersByTime(70)
  const previous = publish.mock.lastCall![0]!
  frame.contentDocument = null
  observer.command(previous.playerId, { type: 'pause' })
  expect(video.paused).toBe(false)
  observer.stop()
})

it('only offers a queue action while the site has registered its callback', () => {
  const page = new Page(), session = page.defaultView.navigator.mediaSession
  vi.stubGlobal('document', page)
  vi.stubGlobal('navigator', page.defaultView.navigator)
  observeSiteTrackActions()
  const next = vi.fn()
  session.setActionHandler('nexttrack', next)
  expect(page.dispatchEvent(new Event('omniflow-media-query-nexttrack', { cancelable: true }))).toBe(false)
  expect(page.dispatchEvent(new Event('omniflow-media-query-previoustrack', { cancelable: true }))).toBe(true)
  page.dispatchEvent(new Event('omniflow-media-invoke-nexttrack'))
  expect(next).toHaveBeenCalledWith({ action: 'nexttrack' })
  session.setActionHandler('nexttrack', null)
  expect(page.dispatchEvent(new Event('omniflow-media-query-nexttrack', { cancelable: true }))).toBe(true)
})

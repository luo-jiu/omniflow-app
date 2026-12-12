import { browserMediaArtworkUrl, type BrowserMediaCommand, type BrowserMediaPlayback } from '../src/shared/browser-media'
import { EMPTY_SYSTEM_ARTWORK } from '../src/shared/system-media-artwork'

type Candidate = { media: HTMLMediaElement; id: string; started: number; picked: number; smallVideo: boolean }

function hasTrackAction(doc: Document, action: 'previoustrack' | 'nexttrack') {
  return !doc.dispatchEvent(new Event('omniflow-media-query-' + action, { cancelable: true }))
}

function seekBounds(media: HTMLMediaElement) {
  const ranges = media.seekable
  if (!ranges.length) return
  // Prefer the range being played; live streams commonly expose a sliding window.
  let i = ranges.length - 1
  while (i > 0 && media.currentTime < ranges.start(i)) i--
  const start = ranges.start(i), end = ranges.end(i)
  if (Number.isFinite(start) && Number.isFinite(end) && end > start) return { seekStart: start, seekEnd: end }
}

function preferred(current: Candidate, other: Candidate) {
  if (current.media.paused !== other.media.paused) return !current.media.paused
  if (current.picked !== other.picked) return current.picked > other.picked
  if (current.smallVideo !== other.smallVideo) return !current.smallVideo
  return current.started > other.started
}

export function observeBrowserMedia(page: Document, publish: (state: BrowserMediaPlayback | null) => void) {
  const docs = new Map<Document, MutationObserver>()
  const frames = new Map<Document, HTMLIFrameElement>()
  const candidates = new Map<HTMLMediaElement, Candidate>()
  const picked = new WeakMap<HTMLMediaElement, number>()
  const dismissed = new WeakSet<HTMLMediaElement>()
  let sequence = 0
  let active: Candidate | undefined
  let pending: ReturnType<typeof setTimeout> | undefined
  let refreshPaused: ReturnType<typeof setTimeout> | undefined
  let scanPending: ReturnType<typeof setTimeout> | undefined
  let sent = ''
  let lastReport = -Infinity
  let tabFavicon: string | undefined
  let stopped = false
  let fallback: { session: MediaSession; metadata: MediaMetadata; signature: string } | undefined
  let supplemented: { metadata: MediaMetadata; title?: string; artwork?: string } | undefined

  function hasSupplementalArt(metadata: MediaMetadata) {
    return !!supplemented?.artwork && supplemented.metadata === metadata && metadata.artwork?.length === 1
      && metadata.artwork[0].src === supplemented.artwork
  }

  function clearSupplement() {
    if (!supplemented) return
    const { metadata, title } = supplemented
    if (title && metadata.title === title) metadata.title = ''
    if (hasSupplementalArt(metadata)) metadata.artwork = []
    supplemented = undefined
  }

  function clearFallback() {
    if (fallback && fallback.session.metadata === fallback.metadata) fallback.session.metadata = null
    fallback = undefined
  }

  function describe(candidate: Candidate): BrowserMediaPlayback {
    const { media, id } = candidate
    const doc = media.ownerDocument
    const session = doc.defaultView?.navigator.mediaSession
    const topMetadata = page.defaultView?.navigator.mediaSession?.metadata
    const metadata = [session?.metadata, topMetadata].find(item => item && item !== fallback?.metadata)
    if (supplemented && supplemented.metadata !== metadata) clearSupplement()
    const siteTitle = metadata?.title === supplemented?.title ? undefined : metadata?.title
    const title = (siteTitle || media.title || doc.title || page.title || page.location.hostname).trim().slice(0, 512)
    const ownArt = metadata && !hasSupplementalArt(metadata) ? metadata.artwork?.find(image => browserMediaArtworkUrl(image.src, doc.baseURI)) : undefined
    const icon = (doc.querySelector<HTMLLinkElement>('link[rel~="icon"][href]') || page.querySelector<HTMLLinkElement>('link[rel~="icon"][href]'))?.href
    const poster = media.tagName === 'VIDEO' ? (media as HTMLVideoElement).poster : undefined
    const artwork = browserMediaArtworkUrl(ownArt?.src, doc.baseURI) || browserMediaArtworkUrl(poster, doc.baseURI) || browserMediaArtworkUrl(icon, doc.baseURI) || tabFavicon
    const systemArtwork = artwork || (process.platform === 'darwin' ? EMPTY_SYSTEM_ARTWORK : undefined)
    // Keep the site's MediaMetadata object and its live updates. Supply only
    // missing fields; restore them on release if the site has not changed them.
    if (metadata) {
      if (!siteTitle && title && metadata.title !== title) {
        supplemented ??= { metadata }
        metadata.title = supplemented.title = title
      }
      if (!metadata.artwork?.length || hasSupplementalArt(metadata)) {
        if (supplemented?.artwork !== systemArtwork) {
          supplemented ??= { metadata }
          metadata.artwork = systemArtwork ? [{ src: systemArtwork }] : []
          supplemented.artwork = systemArtwork
        }
      }
    }
    if (session && (!session.metadata || session.metadata === fallback?.metadata)) {
      const signature = JSON.stringify([title, artwork, metadata?.artist, metadata?.album])
      if (!fallback || fallback.session !== session || fallback.signature !== signature) {
        clearFallback()
        try {
          session.metadata = new MediaMetadata({ title, artist: metadata?.artist, album: metadata?.album, artwork: systemArtwork ? [{ src: systemArtwork }] : [] })
          fallback = { session, metadata: session.metadata, signature }
        } catch { /* Some ordinary HTTP pages have no system Media Session. */ }
      }
    } else if (fallback) clearFallback()
    return {
      playerId: id, kind: media.tagName === 'AUDIO' ? 'audio' : 'video', title, artwork,
      artist: metadata?.artist?.slice(0, 512) || undefined, album: metadata?.album?.slice(0, 512) || undefined,
      isPlaying: !media.paused && !media.ended, currentTime: Number.isFinite(media.currentTime) ? media.currentTime : 0,
      duration: Number.isFinite(media.duration) && media.duration > 0 ? media.duration : undefined,
      ...seekBounds(media), playbackRate: media.playbackRate || 1,
      hasPreviousTrack: hasTrackAction(doc, 'previoustrack') || (doc !== page && hasTrackAction(page, 'previoustrack')),
      hasNextTrack: hasTrackAction(doc, 'nexttrack') || (doc !== page && hasTrackAction(page, 'nexttrack')),
    }
  }

  // A removed iframe can keep its old Document and connected media nodes
  // alive until the deferred scan. Check the live frame chain before use.
  function currentDocument(doc: Document) {
    while (doc !== page) {
      const frame = frames.get(doc)
      if (!frame?.isConnected || frame.contentDocument !== doc) return false
      doc = frame.ownerDocument
    }
    return true
  }

  function select() {
    let selected: Candidate | undefined
    for (const [media, candidate] of candidates) {
      if (!media.isConnected || media.ended || !currentDocument(media.ownerDocument)) { candidates.delete(media); continue }
      if (!selected || preferred(candidate, selected)) selected = candidate
    }
    return selected
  }

  function report() {
    pending = undefined
    if (stopped) return
    lastReport = performance.now()
    active = select()
    const state = active ? describe(active) : null
    if (!state) { clearFallback(); clearSupplement() }
    const encoded = JSON.stringify(state)
    if (sent !== encoded) { sent = encoded; publish(state) }
    // Media Session metadata has no change event. While paused, the media
    // element also stops sending timeupdate (e.g. editing the active queue).
    clearTimeout(refreshPaused)
    if (state && !state.isPlaying) refreshPaused = setTimeout(schedule, 1500)
  }
  function schedule() {
    if (!stopped && pending === undefined) pending = setTimeout(report, 60)
  }
  function candidateFor(media: HTMLMediaElement) {
    if (dismissed.has(media)) return
    const explicit = picked.get(media) ?? 0
    if (!candidates.has(media) && (media.muted || media.volume === 0) && !explicit) return
    const current = candidates.get(media)
    if (current) return current
    const bounds = media.tagName === 'VIDEO' ? media.getBoundingClientRect() : undefined
    const candidate = { media, id: String(++sequence), started: sequence, picked: explicit,
      smallVideo: !!bounds && (bounds.width < 128 || bounds.height < 72) }
    candidates.set(media, candidate)
    return candidate
  }
  function mediaChanged(event: Event) {
    const media = event.target as HTMLMediaElement | null
    if (!event.isTrusted || !media || (media.tagName !== 'AUDIO' && media.tagName !== 'VIDEO')) return
    if (event.type === 'loadstart' || event.type === 'emptied' || event.type === 'ended') {
      // Preserve a click that starts the first load, but never carry a
      // previous clip's click into a muted preview on the same element.
      if (event.type !== 'loadstart' || candidates.has(media)) picked.delete(media)
      candidates.delete(media)
      dismissed.delete(media)
    } else if (!media.paused && !media.ended) {
      if (event.type === 'play') dismissed.delete(media)
      const candidate = candidateFor(media)
      if (event.type === 'play' && candidate) candidate.started = ++sequence
    }
    if (event.type === 'timeupdate' && performance.now() - lastReport < 900) return
    if (candidates.has(media) || active?.media === media) schedule()
  }
  function pointer(event: Event) {
    if (!event.isTrusted) return
    let media = event.composedPath().find(node => ['AUDIO', 'VIDEO'].includes((node as Element)?.tagName)) as HTMLMediaElement | undefined
    if (!media && event instanceof MouseEvent) {
      // Custom player controls often sit above the video as a sibling.
      const doc = event.currentTarget as Document
      media = doc.elementsFromPoint(event.clientX, event.clientY).find(node => node.tagName === 'VIDEO') as HTMLMediaElement | undefined
    }
    if (!media) return
    picked.set(media, ++sequence)
    if (!media.paused && !media.ended) candidateFor(media)
    const candidate = candidates.get(media)
    if (candidate) { candidate.picked = sequence; schedule() }
  }

  const events = ['play', 'playing', 'pause', 'timeupdate', 'seeked', 'durationchange', 'ratechange', 'volumechange', 'ended', 'emptied', 'loadstart']
  function frameLoaded(event: Event) {
    if ((event.target as Element)?.tagName === 'IFRAME') scheduleScan()
  }
  function unwatch(doc: Document) {
    docs.get(doc)?.disconnect()
    docs.delete(doc)
    frames.delete(doc)
    for (const event of events) doc.removeEventListener(event, mediaChanged, true)
    doc.removeEventListener('pointerdown', pointer, true)
    doc.removeEventListener('load', frameLoaded, true)
    doc.removeEventListener('omniflow-media-actions-changed', schedule)
  }
  function watch(doc: Document) {
    for (const event of events) doc.addEventListener(event, mediaChanged, true)
    doc.addEventListener('pointerdown', pointer, true)
    doc.addEventListener('load', frameLoaded, true)
    doc.addEventListener('omniflow-media-actions-changed', schedule)
    const observer = new MutationObserver(() => {
      if (active && !active.media.isConnected) schedule()
      // New frames announce themselves with load. Inspect only known frames
      // for removals instead of querying every subtree a site inserts.
      for (const frame of frames.values()) if (!frame.isConnected) { scheduleScan(); break }
    })
    observer.observe(doc, { subtree: true, childList: true })
    docs.set(doc, observer)
    for (const media of doc.querySelectorAll<HTMLMediaElement>('video,audio')) {
      if (!media.paused && !media.ended) candidateFor(media)
    }
  }
  function scheduleScan() {
    if (scanPending === undefined && !stopped) scanPending = setTimeout(scan, 60)
  }
  function scan() {
    scanPending = undefined
    const seen = new Set<Document>()
    function visit(doc: Document) {
      if (seen.has(doc) || seen.size >= 64) return
      seen.add(doc)
      if (!docs.has(doc)) watch(doc)
      for (const frame of doc.querySelectorAll('iframe')) {
        const child = frame.contentDocument
        if (child && seen.size < 64) { frames.set(child, frame); visit(child) }
      }
    }
    visit(page)
    for (const doc of docs.keys()) if (!seen.has(doc)) unwatch(doc)
    schedule()
  }
  scan()

  return {
    setFavicon(url?: string) {
      const image = browserMediaArtworkUrl(url, page.baseURI)
      if (tabFavicon === image) return
      tabFavicon = image
      if (active) schedule()
    },
    command(id: string, cmd: BrowserMediaCommand) {
      const target = select()
      if (!target || target.id !== id || stopped) return
      const { media } = target
      switch (cmd.type) {
        case 'play': void media.play().catch(() => undefined); break
        case 'pause': media.pause(); break
        case 'dismiss': dismissed.add(media); candidates.delete(media); media.pause(); break
        case 'seek': {
          const bounds = seekBounds(media)
          if (bounds && Number.isFinite(cmd.time)) media.currentTime = Math.max(bounds.seekStart, Math.min(bounds.seekEnd, cmd.time))
          break
        }
        case 'previous':
        case 'next': {
          const action = cmd.type === 'previous' ? 'previoustrack' : 'nexttrack'
          const doc = hasTrackAction(media.ownerDocument, action) ? media.ownerDocument : page
          if (hasTrackAction(doc, action)) doc.dispatchEvent(new Event('omniflow-media-invoke-' + action))
          break
        }
      }
      schedule()
    },
    stop() {
      stopped = true
      clearTimeout(pending); clearTimeout(refreshPaused); clearTimeout(scanPending)
      for (const doc of docs.keys()) unwatch(doc)
      candidates.clear()
      clearFallback()
      clearSupplement()
    },
  }
}

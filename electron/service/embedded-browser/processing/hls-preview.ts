import { randomUUID } from 'node:crypto'
import { fetchHlsManifestWithForceCacheFallback } from '../cat-catch-port/hls/cache-fallback'
import { parseHlsManifest } from '../cat-catch-port/hls/parser'
import { readBoundedBody } from '../integrations/captured-resource-inspection'
import type { HlsPreviewRead, HlsPreviewReply } from '../contracts/hls-preview'

type Playlist = { children: Set<string>; playlists: Set<string>; variables?: Record<string, string> }
type Preview = {
  id: string
  url: string
  fetch: (url: string, init: RequestInit) => Promise<Response>
  isCurrent: () => boolean
  requests: Map<string, AbortController>
  manifests: Map<string, Playlist>
}

const isNetworkUrl = (url: string) => /^https?:\/\//i.test(url)
const maxSegmentBytes = 64 * 1024 * 1024
const maxPlaylistBytes = 4 * 1024 * 1024

/** Requests without an observed URL have no replay grant. Never attach session credentials on a new hop. */
export async function fetchUncapturedHlsPreviewUrl(url: string, init: RequestInit, fetch: Preview['fetch']) {
  const headers = new Headers()
  const range = new Headers(init.headers).get('range')
  if (range) headers.set('range', range)
  let target = new URL(url)
  for (let redirects = 0; redirects <= 3; redirects++) {
    if (!isNetworkUrl(target.href) || target.username || target.password) throw new Error('HLS_INVALID_SELECTION')
    const response = await fetch(target.href, { headers, signal: init.signal, cache: init.cache, credentials: 'omit', redirect: 'manual' })
    const location = response.headers.get('location')
    if (response.status < 300 || response.status >= 400 || !location) {
      if (!response.url) Object.defineProperty(response, 'url', { value: target.href })
      return response
    }
    await response.body?.cancel()
    target = new URL(location, target)
  }
  throw new Error('HLS_REDIRECT_LIMIT')
}

/** All derived URLs must be present in a playlist read by main for this exact session. */
export class HlsPreviewSessions {
  private readonly tabs = new Map<string, Preview>()

  hasTab(tabId: string) { return this.tabs.has(tabId) }

  open(tabId: string, url: string, fetch: Preview['fetch'], isCurrent: Preview['isCurrent']) {
    this.release(tabId)
    const session: Preview = { id: randomUUID(), url, fetch, isCurrent, requests: new Map(), manifests: new Map() }
    this.tabs.set(tabId, session)
    return { sessionId: session.id, url }
  }

  release(tabId: string, sessionId?: string, requestId?: string) {
    const session = this.tabs.get(tabId)
    if (!session || (sessionId !== undefined && session.id !== sessionId)) return
    if (requestId !== undefined) {
      session.requests.get(requestId)?.abort()
      return
    }
    this.tabs.delete(tabId)
    for (const request of session.requests.values()) request.abort()
  }

  async read(tabId: string, input: HlsPreviewRead): Promise<HlsPreviewReply> {
    const session = this.tabs.get(tabId)
    if (!session || session.id !== input.sessionId || !session.isCurrent()) throw new Error('HLS_CAPTURE_EXPIRED')
    const url = input.url
    const knownManifests = [...session.manifests.values()]
    const parent = knownManifests.find(item => item.playlists.has(url))
    const playlist = url === session.url || Boolean(parent)
    if (url !== session.url && (!isNetworkUrl(url) || (!playlist && !knownManifests.some(item => item.children.has(url))))) {
      throw new Error('HLS_INVALID_SELECTION')
    }
    if (!input.requestId || input.requestId.length > 96 || session.requests.has(input.requestId) || session.requests.size >= 12) {
      throw new Error('HLS_INVALID_REQUEST')
    }
    const start = input.rangeStart
    const end = input.rangeEnd
    const ranged = start !== undefined || end !== undefined
    if (ranged && (playlist || !Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start! < 0 || end! <= start! || end! - start! > maxSegmentBytes)) {
      throw new Error('HLS_INVALID_RANGE')
    }
    const abort = new AbortController()
    session.requests.set(input.requestId, abort)
    try {
      const response = playlist
        ? await fetchHlsManifestWithForceCacheFallback({ url, signal: abort.signal, fetch: (target, init) => session.fetch(target, init || {}) })
        : await session.fetch(url, { signal: abort.signal, headers: ranged ? { Range: 'bytes=' + start + '-' + (end! - 1) } : {} })
      const finalUrl = response.url || url
      if (!response.ok) {
        await response.body?.cancel()
        return { bytes: new Uint8Array(), status: response.status, url: finalUrl }
      }
      const { bytes, truncated } = await readBoundedBody(response, playlist ? maxPlaylistBytes : maxSegmentBytes)
      if (truncated) throw new Error('HLS_PREVIEW_TOO_LARGE')
      if (abort.signal.aborted || this.tabs.get(tabId) !== session || !session.isCurrent()) throw new Error('HLS_CAPTURE_EXPIRED')
      if (playlist) {
        const text = new TextDecoder().decode(bytes)
        if (!text.trimStart().startsWith('#EXTM3U')) throw new Error('HLS_INVALID_PLAYLIST')
        const parsed = parseHlsManifest({ baseUrl: finalUrl, text, parentVariableList: parent?.variables })
        session.manifests.set(url, {
          variables: parsed.variableList,
          playlists: new Set([...parsed.variants, ...parsed.renditions].map(item => item.url).filter((s): s is string => Boolean(s))),
          children: new Set([...parsed.segments, ...parsed.keys, ...parsed.maps].map(item => item.url).filter((s): s is string => Boolean(s))),
        })
      }
      if (ranged && response.status === 200 && bytes.length < end!) throw new Error('HLS_INVALID_RANGE')
      // A Buffer or subarray can expose unrelated bytes from its pooled backing store across IPC.
      const payload = ranged && response.status === 200 ? bytes.subarray(start, end) : bytes
      return { bytes: Uint8Array.from(payload), status: response.status, url: finalUrl }
    } finally {
      session.requests.delete(input.requestId)
    }
  }
}

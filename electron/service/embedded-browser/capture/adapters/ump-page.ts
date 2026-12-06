import { createUmpDecoder, type UmpDecoderHandlers, type UmpFormat, type UmpSegment } from '../../cat-catch-port/ump/decoder'

type UmpPageInput = {
  scope: typeof globalThis
  createDecoder: typeof createUmpDecoder
  emitCapture: (payload: Record<string, unknown>) => void
  emitControl: (payload: Record<string, unknown>) => void
  arrayBufferToBase64: (buffer: ArrayBuffer) => string
  observeResponses?: boolean
  maxPendingBytes?: number
  resolveFileName: () => string
}

export function isYouTubePlaybackHostname(hostname: string) {
  return /(?:^|\.)youtube(?:-nocookie)?\.com\.?$/i.test(hostname)
}

/** Keep out-of-order pieces as Blobs and relay each contiguous prefix to the existing host spool. */
export function installUmpPageCapture(input: UmpPageInput) {
  type Track = {
    key: string; id: string; group: string; itag: number; videoId: string; format?: UmpFormat
    pending: Map<number, Blob>; next: number; received: number; bytes: number; written: number
    pendingBytes: number; busy: boolean; revision: number; issue?: 'limit' | 'invalid'
  }
  const scope = input.scope
  const tracks = new Map<string, Track>()
  const groups = new Map<string, string>()
  const namespace = scope.crypto?.randomUUID?.() || Math.random().toString(36).slice(2)
  const readers = new Set<ReadableStreamDefaultReader<Uint8Array>>()
  const pendingLimit = input.maxPendingBytes ?? 256 * 1024 * 1024
  let sequence = 0
  let pendingBytes = 0
  let enabled = true
  let generation = 0
  let disposed = false
  const complete = (track: Track) => Boolean(track.format?.total && !track.issue && !track.pending.size
    && track.received === track.format.total && track.next === track.format.total + 1)
  const role = (track: Track) => track.format?.mime.toLowerCase().startsWith('audio/') ? 'audio' : 'video'
  const ext = (track: Track) => track.format?.mime.toLowerCase().includes('/webm') ? 'webm' : role(track) === 'audio' ? 'm4a' : 'mp4'
  const name = (track: Track) => `${input.resolveFileName()}-${track.itag}.${ext(track)}`
  const resourceKey = (track: Track) => 'mse-stream:' + track.id
  const publish = (track: Track) => {
    if (!track.format) return
    input.emitCapture({
      kind: 'media', resourceType: 'mse-stream', source: 'probe', mimeType: track.format.mime, ext: ext(track),
      contentLength: track.bytes, mseComplete: complete(track), mseGroupId: track.group, streamType: role(track),
      resourceKey: resourceKey(track), url: 'mse://capturing/' + track.id,
      ump: { itag: track.itag, received: track.received, total: track.format.total, issue: track.issue },
    })
  }
  const find = (key: string) => Array.from(tracks.values()).find(item => resourceKey(item) === key)
  const get = (info: UmpFormat | UmpSegment) => {
    let track = tracks.get(info.key)
    if (!track && tracks.size < 64) {
      const group = groups.get(info.videoId) || `ump-${namespace}-g${++sequence}`
      groups.set(info.videoId, group)
      track = { key: info.key, itag: info.itag, videoId: info.videoId, group, id: `ump-${namespace}-t${++sequence}`,
        pending: new Map(), next: 0, received: 0, bytes: 0, written: 0, pendingBytes: 0, busy: false, revision: 0 }
      tracks.set(info.key, track)
    }
    return track
  }
  const releasePending = (track: Track) => {
    pendingBytes -= track.pendingBytes
    track.pendingBytes = 0
    track.pending.clear()
  }
  const stopTrack = (track: Track, issue: 'limit' | 'invalid') => {
    track.issue = issue
    releasePending(track)
    track.bytes = track.written
    track.received = Math.max(0, track.next - 1)
    publish(track)
  }
  const drain = async (track: Track) => {
    if (!track.format || track.busy || track.issue) return
    track.busy = true
    try {
      for (let blob = track.pending.get(track.next); blob; blob = track.pending.get(track.next)) {
        // Keep the segment in pending until written, including during asynchronous reads.
        for (let offset = 0; offset < blob.size; offset += 512 * 1024) {
          const bytes = await blob.slice(offset, offset + 512 * 1024).arrayBuffer()
          if (tracks.get(track.key) !== track || track.issue) return
          input.emitControl({ event: 'mse-flush', resourceKey: resourceKey(track),
            spoolOffset: track.written, mseRevision: ++track.revision, fileName: name(track),
            mimeType: track.format.mime, streamType: role(track), base64: input.arrayBufferToBase64(bytes) })
          track.written += bytes.byteLength
        }
        track.pending.delete(track.next++)
        pendingBytes -= blob.size
        track.pendingBytes -= blob.size
      }
    } catch {
      stopTrack(track, 'invalid')
    } finally {
      track.busy = false
      if (tracks.get(track.key) === track) publish(track)
    }
  }
  const handlers: UmpDecoderHandlers = {
    format(info) {
      const track = get(info)
      if (!track) return
      if (track.issue) {
        if (!track.format) { track.format = info; publish(track) }
        return
      }
      if (track.format?.total && info.total && track.format.total !== info.total) {
        stopTrack(track, 'invalid')
        return
      }
      const total = info.total ?? track.format?.total
      if (track.format?.mime === info.mime && track.format.total === total) return
      track.format = { ...info, total }
      if (total && (track.next - 1 > total || [...track.pending.keys()].some(index => index > total))) {
        stopTrack(track, 'invalid')
        return
      }
      publish(track)
      void drain(track)
    },
    segment(segment) {
      const track = get(segment)
      if (!track || track.issue) return
      if (track.format?.total && segment.sequence > track.format.total) {
        stopTrack(track, 'invalid')
        return
      }
      if (segment.sequence < track.next || track.pending.has(segment.sequence)) return
      const size = segment.data.size
      if (track.pending.size >= 16384 || track.pendingBytes + size > pendingLimit / 2) {
        stopTrack(track, 'limit')
        return
      }
      if (pendingBytes + size > pendingLimit) {
        // Release the largest backlog, so one stalled stream cannot starve the other formats.
        const largest = [...tracks.values()].reduce((best, other) =>
          other.pendingBytes > best.pendingBytes ? other : best, track)
        stopTrack(largest, 'limit')
        if (track.issue || pendingBytes + size > pendingLimit) {
          if (!track.issue) stopTrack(track, 'limit')
          return
        }
      }
      track.pending.set(segment.sequence, segment.data)
      pendingBytes += size
      track.pendingBytes += size
      track.bytes += segment.data.size
      if (segment.sequence) track.received++
      publish(track)
      void drain(track)
    },
  }
  const isUmp = (mime: string | null) => mime?.split(';', 1)[0].trim().toLowerCase() === 'application/vnd.yt-ump'
  const nativeFetch = scope.fetch
  const captureStream = async (body: ReadableStream<Uint8Array>, version: number) => {
    const reader = body.getReader()
    readers.add(reader)
    const decoder = input.createDecoder(handlers)
    try {
      while (enabled && version === generation) {
        const chunk = await reader.read()
        if (chunk.done || version !== generation) break
        decoder.push(chunk.value)
      }
    } finally {
      decoder.end()
      readers.delete(reader)
      void reader.cancel().catch(() => undefined)
      reader.releaseLock()
    }
  }
  const wrappedFetch: typeof fetch = function (this: unknown, ...args: Parameters<typeof fetch>) {
    const promise = Reflect.apply(nativeFetch, this, args) as Promise<Response>
    if (enabled) {
      const version = generation
      void promise.then(response => {
        if (version !== generation || readers.size >= 4 || !response.ok || !response.body || !isUmp(response.headers.get('content-type'))) return
        return captureStream(response.clone().body!, version)
      }).catch(() => undefined)
    }
    return promise
  }
  const xhrPrototype = scope.XMLHttpRequest?.prototype
  const originalSend = xhrPrototype?.send
  const wrappedSend: XMLHttpRequest['send'] = function (this: XMLHttpRequest, ...args) {
    if (!enabled) return Reflect.apply(originalSend!, this, args)
    const version = generation
    const observe = () => {
      if (!enabled || version !== generation || this.status < 200 || this.status >= 300 || !isUmp(this.getResponseHeader('content-type'))) return
      const decode = (buffer: ArrayBuffer) => {
        if (version !== generation || !enabled) return
        const decoder = input.createDecoder(handlers)
        try { decoder.push(new Uint8Array(buffer)) } finally { decoder.end() }
      }
      if (this.responseType === 'arraybuffer' && this.response instanceof scope.ArrayBuffer) decode(this.response)
      else if (this.responseType === 'blob' && this.response instanceof Blob && readers.size < 4) {
        void captureStream(this.response.stream(), version).catch(() => undefined)
      }
    }
    this.addEventListener('loadend', observe, { once: true })
    try { return Reflect.apply(originalSend!, this, args) } catch (error) { this.removeEventListener('loadend', observe); throw error }
  }
  const updateHooks = (observe: boolean) => {
    if (input.observeResponses === false) return
    if (typeof nativeFetch === 'function') {
      if (observe && scope.fetch === nativeFetch) scope.fetch = wrappedFetch
      else if (!observe && scope.fetch === wrappedFetch) scope.fetch = nativeFetch
    }
    if (xhrPrototype && typeof originalSend === 'function') {
      if (observe && xhrPrototype.send === originalSend) xhrPrototype.send = wrappedSend
      else if (!observe && xhrPrototype.send === wrappedSend) xhrPrototype.send = originalSend
    }
  }
  updateHooks(true)
  const remove = (track: Track) => {
    releasePending(track)
    tracks.delete(track.key)
    if (![...tracks.values()].some(other => other.videoId === track.videoId)) groups.delete(track.videoId)
    if (track.format) input.emitControl({ event: 'mse-reset', removed: true, resourceKey: resourceKey(track) })
  }
  const setEnabled = (next: boolean) => {
    if (next === enabled || disposed) return
    enabled = next
    generation++
    updateHooks(next)
    if (!enabled) for (const reader of readers) void reader.cancel().catch(() => undefined)
  }
  return {
    clear(group?: string) {
      const selected = [...tracks.values()].filter(track => !group || group === track.group)
      selected.forEach(remove)
      return selected.length > 0
    },
    clearSaved(key: string, revision: number) {
      const track = find(key)
      if (track && track.revision === revision) remove(track)
    },
    publish: () => tracks.forEach(publish),
    read(key: string) {
      const track = find(key)
      if (!track || !complete(track) || !track.written) return null
      return { base64: '', fileName: name(track), mimeType: track.format!.mime, resourceKey: key,
        streamType: role(track), mseRevision: track.revision, spoolRevision: track.revision, spoolBytes: track.written }
    },
    summaries: () => [...tracks.values()].filter(track => track.format).map(track => ({
      streamId: track.id, mseGroupId: track.group, streamType: role(track), totalBytes: track.bytes, mseComplete: complete(track),
    })),
    setEnabled,
    dispose() {
      setEnabled(false)
      disposed = true
      tracks.clear()
      groups.clear()
      pendingBytes = 0
    },
  }
}

export function createUmpPageCaptureSource() {
  return `const createUmpDecoder = (${createUmpDecoder.toString()});\nconst installUmpPageCapture = (${installUmpPageCapture.toString()});`
}

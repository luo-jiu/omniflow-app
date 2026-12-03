import Hls, { LoadStats, type Loader, type LoaderCallbacks, type LoaderConfiguration, type LoaderContext } from 'hls.js'
import type { HlsPreviewBridge } from '../../../../../electron/service/embedded-browser/contracts/hls-preview'
import type { HlsMediaSelection } from '../../../../../electron/service/embedded-browser/processing/hls-media-selection'

function sessionLoader(api: HlsPreviewBridge, tabId: string, sessionId: string) {
  let sequence = 0
  return class PreviewLoader implements Loader<LoaderContext> {
    context: LoaderContext | null = null
    stats = new LoadStats()
    private cancel?: () => void

    load(context: LoaderContext, config: LoaderConfiguration, callbacks: LoaderCallbacks<LoaderContext>) {
      this.context = context
      const stats = this.stats
      const requestId = String(++sequence)
      stats.loading.start = performance.now()
      const stopRequest = () => { void api.closeHlsPreview(tabId, sessionId, requestId).catch(() => {}) }
      const timer = setTimeout(() => {
        this.cancel = undefined
        stopRequest()
        callbacks.onTimeout(stats, context, null)
      }, config.loadPolicy.maxLoadTimeMs)
      this.cancel = () => {
        clearTimeout(timer)
        this.cancel = undefined
        stats.aborted = true
        stopRequest()
        callbacks.onAbort?.(stats, context, null)
      }
      const range = context.rangeEnd ? { rangeStart: context.rangeStart || 0, rangeEnd: context.rangeEnd } : {}
      void api.readHlsPreview(tabId, { sessionId, requestId, url: context.url, ...range }).then(reply => {
        if (!this.cancel) return
        this.cancel = undefined
        clearTimeout(timer)
        if (reply.status < 200 || reply.status >= 300) {
          callbacks.onError({ code: reply.status, text: 'HTTP ' + reply.status }, context, null, stats)
          return
        }
        stats.loading.first = stats.loading.end = performance.now()
        stats.loaded = stats.total = reply.bytes.byteLength
        const bytes = new Uint8Array(reply.bytes)
        const data = context.responseType === 'arraybuffer' ? bytes.buffer : new TextDecoder().decode(bytes)
        callbacks.onProgress?.(stats, context, data, null)
        callbacks.onSuccess({ url: reply.url, data, code: reply.status }, stats, context, null)
      }, () => {
        if (!this.cancel) return
        this.cancel = undefined
        clearTimeout(timer)
        callbacks.onError({ code: 0, text: 'HLS_PREVIEW_UNAVAILABLE' }, context, null, stats)
      })
    }
    abort() { this.cancel?.() }
    destroy() { this.abort(); this.context = null }
  }
}

export type PreviewMetadata = { live?: boolean; duration?: number; resolution?: string; sampledBitrate?: number }

export function mountPreview(input: {
  api: HlsPreviewBridge; tabId: string; resourceId: string; video: HTMLVideoElement; selection: HlsMediaSelection
  onMetadata: (metadata: PreviewMetadata) => void; onError: () => void
}) {
  const { api, tabId, video, selection } = input
  let disposed = false
  let hls: Hls | undefined
  let sessionId: string | undefined
  function close() {
    disposed = true
    hls?.destroy()
    if (sessionId) void api.closeHlsPreview(tabId, sessionId).catch(() => {})
    sessionId = undefined
  }
  function fail() {
    if (disposed) return
    close()
    input.onError()
  }
  async function start() {
    if (!Hls.isSupported()) throw new Error('HLS_MSE_UNAVAILABLE')
    const handle = await api.openHlsPreview(tabId, input.resourceId)
    sessionId = handle.sessionId
    if (disposed) { close(); return }
    const player = hls = new Hls({
      loader: sessionLoader(api, tabId, sessionId), enableWorker: false, lowLatencyMode: false,
      autoStartLoad: false, backBufferLength: 20, maxBufferLength: 20, maxMaxBufferLength: 40,
    })
    player.on(Hls.Events.ERROR, (_, event) => { if (event.fatal) fail() })
    player.on(Hls.Events.MANIFEST_PARSED, (_, { levels }) => {
      if (selection.variantUrl) {
        const index = levels.findIndex(level => level.url.includes(selection.variantUrl!))
        if (index < 0) { fail(); return }
        player.loadLevel = index
        player.startLevel = index
      }
      player.startLoad(-1)
      void video.play().catch(() => {})
    })
    player.on(Hls.Events.AUDIO_TRACKS_UPDATED, (_, { audioTracks }) => {
      const index = audioTracks.findIndex(track => selection.audioRenditionUrl && track.url === selection.audioRenditionUrl)
      if (index >= 0 && player.audioTrack !== index) player.audioTrack = index
    })
    player.on(Hls.Events.LEVEL_LOADED, (_, { details }) => {
      input.onMetadata({ live: details.live, duration: details.live ? undefined : details.totalduration })
    })
    const samples = new Set<number>()
    let seconds = 0
    let bytes = 0
    player.on(Hls.Events.FRAG_LOADED, (_, { frag, payload }) => {
      if (frag.type !== 'main' || typeof frag.sn !== 'number' || frag.duration <= 0 || samples.has(frag.sn) || samples.size >= 5) return
      samples.add(frag.sn)
      seconds += frag.duration
      bytes += payload.byteLength
      input.onMetadata({ sampledBitrate: bytes * 8 / seconds })
    })
    player.on(Hls.Events.MEDIA_ATTACHED, () => player.loadSource(handle.url))
    player.attachMedia(video)
  }
  void start().catch(fail)
  return close
}

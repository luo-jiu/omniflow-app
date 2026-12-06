import type { DeepSearchPageDiscovery } from './page-discovery'
import type { DeepSearchRuntimeScope } from './runtime'

type MediaLink = { url: string; ext: string }
type WorkerMediaInput = {
  scope: DeepSearchRuntimeScope
  baseUrl: () => string
  getExtension: (url: string) => string | undefined
  extractScript: DeepSearchPageDiscovery['extractInlineScriptMediaCandidates']
  emit: (link: MediaLink, source: 'deep-worker-message' | 'deep-worker-script') => void
}

/** Only the owning document's public messages, resource timings and same-origin HTTP cache are used here. */
export function createWorkerMediaObserver(input: WorkerMediaInput) {
  const { scope } = input
  if (typeof scope.Worker !== 'function' || typeof scope.fetch !== 'function'
    || typeof AbortController !== 'function' || typeof AbortSignal === 'undefined'
    || typeof AbortSignal.any !== 'function' || typeof AbortSignal.timeout !== 'function') return
  const nativeFetch = scope.fetch.bind(scope)
  const decoder = new scope.TextDecoder()
  const decode = decoder.decode.bind(decoder)
  const lifetime = new AbortController()
  const scannedScripts = new Set<string>()
  const emittedUrls = new Set<string>()
  const waitingForLoad = new Map<string, number>()
  let timings: PerformanceObserver | undefined
  let expiry: ReturnType<typeof setTimeout> | undefined
  const scriptLimit = 512 * 1024
  let activeReads = 0

  const emitLink = (url: URL, source: 'deep-worker-message' | 'deep-worker-script') => {
    if ((url.protocol !== 'http:' && url.protocol !== 'https:') || url.username || url.password || url.href.length > 8192) return
    const ext = input.getExtension(url.href)
    if (!ext || ext === 'key' || emittedUrls.has(url.href)) return
    if (emittedUrls.size >= 1024) emittedUrls.clear()
    emittedUrls.add(url.href)
    input.emit({ ext, url: url.href }, source)
  }
  const inspectMessage = (value: unknown, depth = 0, budget = { left: 64 }) => {
    if (--budget.left < 0 || !value || depth > 4) return
    if (typeof value === 'string') {
      if (value.length <= 8192 && /^https?:\/\//i.test(value)) {
        try { emitLink(new URL(value), 'deep-worker-message') } catch { /* malformed media link */ }
      }
      return
    }
    if (Array.isArray(value)) {
      for (let index = 0; index < value.length && budget.left > 0; index++) {
        inspectMessage(value[index], depth + 1, budget)
      }
      return
    }
    if (typeof value !== 'object' || Object.getPrototypeOf(value) !== Object.prototype) return
    for (const name of ['url', 'src', 'videoUrl', 'audioUrl', 'manifestUrl', 'media', 'audio', 'video', 'playlist', 'manifest', 'sources', 'tracks', 'variants', 'data']) {
      if (Object.prototype.hasOwnProperty.call(value, name)) inspectMessage((value as Record<string, unknown>)[name], depth + 1, budget)
    }
  }
  const inspectCachedScript = async (scriptUrl: string) => {
    if (activeReads >= 4 || scannedScripts.size >= 128 || scannedScripts.has(scriptUrl)) return
    // A controlling service worker can turn a cache-only fetch into a network request.
    if (scope.navigator?.serviceWorker?.controller) return
    scannedScripts.add(scriptUrl)
    activeReads++
    try {
      const response = await nativeFetch(scriptUrl, {
        mode: 'same-origin', cache: 'only-if-cached', redirect: 'error',
        signal: AbortSignal.any([lifetime.signal, AbortSignal.timeout(5000)]),
      })
      if (!response.body) return
      const reader = response.body.getReader()
      let done = false
      try {
        const mime = response.headers.get('content-type')?.split(';', 1)[0].trim()
        if (response.status !== 200 || !mime || !/^(?:text|application)\/(?:x-)?(?:java|ecma)script$/i.test(mime)) return
        if (Number(response.headers.get('content-length')) > scriptLimit) return
        const chunks: Uint8Array[] = []
        let length = 0
        while (!lifetime.signal.aborted) {
          const part = await reader.read()
          if (part.done) {
            done = true
            break
          }
          length += part.value.byteLength
          if (length > scriptLimit) return
          chunks.push(part.value)
        }
        if (!done || lifetime.signal.aborted) return
        const bytes = new Uint8Array(length)
        let offset = 0
        for (const chunk of chunks) {
          bytes.set(chunk, offset)
          offset += chunk.length
        }
        for (const candidate of input.extractScript([decode(bytes)], scriptUrl, input.getExtension, 128)) {
          emitLink(new URL(candidate.url), 'deep-worker-script')
        }
      } finally {
        if (!done) void reader.cancel().catch(() => undefined)
        reader.releaseLock()
      }
    } finally {
      activeReads--
    }
  }
  const clearTimings = () => {
    waitingForLoad.clear()
    timings?.disconnect()
    timings = undefined
    if (expiry !== undefined) scope.clearTimeout(expiry)
    expiry = undefined
  }
  const inspectLoadedScript = (url: string) => {
    waitingForLoad.delete(url)
    if (!waitingForLoad.size) clearTimings()
    if (!lifetime.signal.aborted) void inspectCachedScript(url).catch(() => undefined)
  }
  const observeLoad = (url: string, startTime: number | undefined) => {
    if (startTime === undefined || !scope.PerformanceObserver || waitingForLoad.size >= 128 || scannedScripts.has(url)) return
    if (!timings) {
      timings = new scope.PerformanceObserver(list => {
        for (const item of list.getEntries()) {
          const resource = item as PerformanceResourceTiming
          const started = waitingForLoad.get(resource.name)
          if (started !== undefined && resource.startTime >= started && resource.startTime - started < 2000
            && (resource.initiatorType === 'other' || resource.initiatorType === 'worker') && resource.responseStatus === 200) {
            inspectLoadedScript(resource.name)
          }
        }
      })
      timings.observe({ type: 'resource' })
    }
    waitingForLoad.set(url, startTime)
    if (expiry !== undefined) scope.clearTimeout(expiry)
    expiry = scope.setTimeout(clearTimings, 15_000)
  }
  return {
    signal: lifetime.signal,
    onWorker(scriptUrl: string | URL, startTime?: number) {
      let url: string | undefined
      try {
        // Avoid coercing page-defined objects a second time after the native constructor.
        const raw = typeof scriptUrl === 'string' ? scriptUrl : URL.prototype.toString.call(scriptUrl)
        const script = new URL(raw, input.baseUrl())
        if (/^https?:$/.test(script.protocol) && script.origin === new URL(scope.location.href).origin && !script.username && !script.password) {
          url = script.href
          observeLoad(url, startTime)
        }
      } catch { /* Other accepted values (e.g. TrustedScriptURL) retain public message observation. */ }
      return (value: unknown) => {
        if (lifetime.signal.aborted) return
        if (url) {
          inspectLoadedScript(url)
          url = undefined
        }
        inspectMessage(value)
      }
    },
    dispose() {
      lifetime.abort()
      clearTimings()
      scannedScripts.clear()
      emittedUrls.clear()
    },
  }
}

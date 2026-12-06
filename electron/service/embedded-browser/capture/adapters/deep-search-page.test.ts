import { runInNewContext } from 'node:vm'

import { DOMParser as XmlDomParser } from '@xmldom/xmldom'
import { describe, expect, it, vi } from 'vitest'

import { readCapturedMpdManifest } from '../../../../../src/features/embedded-browser/resources/services/embedded-browser-resource-manifest-actions'
import { extractEmbeddedBrowserResourceFromPage } from '../../../embeddedBrowserResourceActionService'
import type { DeepSearchRuntimeScope } from '../../cat-catch-port/deep-search/runtime'
import {
  createDeepSearchPageAdapterBodySource,
  type DeepSearchPageAdapter,
} from './deep-search-page'
import { installPageGeneratedResourceStore, type InstallPageGeneratedResourceStoreInput, type PageGeneratedResourceStore } from './page-generated-resource'

type WorkerListener = (event: {
  data?: unknown
  stopImmediatePropagation: () => void
}) => void

class FakeWorker {
  static instances: FakeWorker[] = []

  private readonly listeners = new Map<string, WorkerListener[]>()
  readonly terminate = vi.fn()

  constructor(readonly scriptUrl: string) {
    FakeWorker.instances.push(this)
  }

  addEventListener(type: string, listener: WorkerListener) {
    const listeners = this.listeners.get(type) || []
    listeners.push(listener)
    this.listeners.set(type, listeners)
  }

  emit(type: string, data?: unknown) {
    const event = { data, stopImmediatePropagation: vi.fn() }
    for (const listener of this.listeners.get(type) || []) listener(event)
    return event
  }
}

class FakeXhr {
  static synchronousResponseText = ''

  private readonly listeners = new Map<string, Array<() => void>>()
  readyState = 4
  response: unknown = ''
  responseText = ''
  responseType = ''
  responseURL = ''
  status = 0

  addEventListener(type: string, listener: () => void) {
    const listeners = this.listeners.get(type) || []
    listeners.push(listener)
    this.listeners.set(type, listeners)
  }

  open(_method: string, url: string | URL) {
    this.responseURL = String(url)
  }

  send() {
    if (!FakeXhr.synchronousResponseText) return
    this.status = 200
    this.response = FakeXhr.synchronousResponseText
    this.responseText = FakeXhr.synchronousResponseText
  }

  emit(type: string) {
    for (const listener of this.listeners.get(type) || []) listener()
  }
}

function createScope() {
  FakeWorker.instances = []
  FakeXhr.synchronousResponseText = ''
  let blobIndex = 0
  let timerIndex = 0
  const scope = {
    Array,
    ArrayBuffer,
    Blob,
    DataView,
    Int8Array,
    JSON: { parse: JSON.parse },
    Request,
    String,
    TextDecoder,
    URL: {
      createObjectURL: vi.fn(() => `blob:deep-page-${++blobIndex}`),
      revokeObjectURL: vi.fn(),
    },
    Uint16Array,
    Uint32Array,
    Uint8Array,
    Worker: FakeWorker,
    XMLHttpRequest: FakeXhr,
    atob,
    btoa,
    clearTimeout: vi.fn(),
    escape,
    fetch: vi.fn(),
    location: {
      href: 'https://page.example/watch/index.html',
      protocol: 'https:',
    },
    setTimeout: vi.fn(() => ++timerIndex),
  }
  return scope as unknown as DeepSearchRuntimeScope
}

function executeTargetBody(input: {
  captures: Array<Record<string, unknown>>
  generated: Array<Record<string, unknown>>
  materialized: Array<Record<string, unknown>>
  generatedStore?: PageGeneratedResourceStore
  scope: DeepSearchRuntimeScope
}) {
  const document = {
    addEventListener: vi.fn(),
    querySelectorAll: vi.fn(() => [{
      textContent: 'const source = "//inline.example/live/master.m3u8?token=1"; const trailer = "./trailer.flv"; const label = "bare.m3u8";',
    }]),
    readyState: 'complete',
    removeEventListener: vi.fn(),
  }
  let materializedIndex = 0
  const factory = Function(
    'document', 'emit', 'globalScope', 'pageGeneratedResourceStore', 'workerRelayKey', 'DOMParser',
    `${createDeepSearchPageAdapterBodySource()}
return deepSearchPageAdapter;`,
  )
  return factory(
    document,
    (payload: Record<string, unknown>) => input.captures.push(payload),
    input.scope,
    input.generatedStore || {
      emitGeneratedResource: (payload: Record<string, unknown>) => input.generated.push(payload),
      materializeGeneratedResource: (payload: Record<string, unknown>) => {
        const resource = { ...payload, url: `blob:materialized-${++materializedIndex}` }
        input.materialized.push(resource)
        return resource
      },
      textToBase64: (text: string) => Buffer.from(text).toString('base64'),
    },
    '__OMNIFLOW_EMBEDDED_BROWSER_RESOURCE_RELAY__',
    XmlDomParser,
  ) as DeepSearchPageAdapter
}

function executeWorkerBootstrap(source: string) {
  const messages: unknown[] = []
  let blobIndex = 0
  class WorkerBlob {
    constructor(readonly parts: unknown[]) {}
  }
  class WorkerTextDecoder {
    decode(value?: ArrayBuffer) {
      return value ? Buffer.from(value).toString() : ''
    }
  }
  class WorkerUrl extends URL {
    static createObjectURL() {
      blobIndex += 1
      return `blob:worker-${blobIndex}`
    }

    static revokeObjectURL() {}
  }
  const context = {
    Blob: WorkerBlob,
    Request: class {
      method = 'GET'
      url = ''
    },
    TextDecoder: WorkerTextDecoder,
    URL: WorkerUrl,
    Worker: FakeWorker,
    XMLHttpRequest: FakeXhr,
    atob,
    btoa,
    clearTimeout: vi.fn(),
    escape,
    fetch: vi.fn(),
    location: {
      href: 'blob:deep-worker-document',
      protocol: 'blob:',
    },
    postMessage: (value: unknown) => messages.push(value),
    setTimeout: vi.fn(() => 1),
  }
  runInNewContext(source, context)
  return { context, messages }
}

describe('Deep search page adapter composition', () => {
  it('keeps available capture hooks working in a context without network or worker APIs', () => {
    const scope = createScope()
    const absent = ['fetch', 'XMLHttpRequest', 'Worker']
    for (const key of absent) Reflect.deleteProperty(scope, key)
    const originalParse = scope.JSON.parse
    const captures: Array<Record<string, unknown>> = []
    const adapter = executeTargetBody({ scope, captures, generated: [], materialized: [] })
    try {
      scope.JSON.parse('{"media":"https://cdn.example/video.mp4"}')
      expect(captures).toContainEqual(expect.objectContaining({
        url: 'https://cdn.example/video.mp4', resourceType: 'deep-json',
      }))
      expect(absent.filter(key => key in scope)).toEqual([])
    } finally {
      adapter.dispose()
    }
    expect(scope.JSON.parse).toBe(originalParse)
    expect(absent.filter(key => key in scope)).toEqual([])
  })

  it('captures media declared by an early native worker or posted to the page without reloading its script', async () => {
    const scope = createScope()
    const fetch = vi.mocked(scope.fetch).mockResolvedValue(new Response(
      'const fallback = "./tracks/movie.mpd"; const privateFile = "https://u:p@other.example/private.mp4"',
      { headers: { 'content-type': 'text/javascript; charset=utf-8' } },
    ))
    const captures: Array<Record<string, unknown>> = []
    const adapter = executeTargetBody({ scope, captures, generated: [], materialized: [] })
    const worker = new scope.Worker('/scripts/player.js') as unknown as FakeWorker
    try {
      expect(worker.scriptUrl).toBe('/scripts/player.js')
      expect(fetch).not.toHaveBeenCalled()
      const message = worker.emit('message', {
        sources: [{ url: 'https://cdn.example/track.mp4' }],
        private: 'https://cdn.example/unrelated.mp4',
      })
      worker.emit('message', 'ready')
      expect(message.stopImmediatePropagation).not.toHaveBeenCalled()
      await vi.waitFor(() => expect(captures.filter(item => String(item.resourceType).startsWith('deep-worker')))
        .toEqual([
          expect.objectContaining({ resourceType: 'deep-worker-message', ext: 'mp4', url: 'https://cdn.example/track.mp4' }),
          expect.objectContaining({ resourceType: 'deep-worker-script', ext: 'mpd', url: 'https://page.example/scripts/tracks/movie.mpd' }),
        ]))
      expect(fetch).toHaveBeenCalledTimes(1)
      expect(fetch).toHaveBeenCalledWith('https://page.example/scripts/player.js', expect.objectContaining({
        cache: 'only-if-cached', mode: 'same-origin', redirect: 'error',
      }))
      adapter.dispose()
      worker.emit('message', 'https://cdn.example/after-stop.mp4')
      expect(captures.some(item => item.url === 'https://cdn.example/after-stop.mp4')).toBe(false)
    } finally {
      adapter.dispose()
    }
  })

  it('skips cache reads for service-worker-controlled pages and misses while retaining public media messages', async () => {
    const scope = createScope()
    const fetch = vi.mocked(scope.fetch)
      .mockResolvedValueOnce(new Response('"https://cdn.example/from-html.mp4"', { headers: { 'content-type': 'text/html' } }))
      .mockResolvedValueOnce(new Response('', { status: 504 }))
    const captures: Array<Record<string, unknown>> = []
    const adapter = executeTargetBody({ scope, captures, generated: [], materialized: [] })
    try {
      const blocked = new scope.Worker('https://other.example/player.js') as unknown as FakeWorker
      blocked.emit('error')
      expect(fetch).not.toHaveBeenCalled()
      blocked.emit('message', 'ready')
      expect(fetch).not.toHaveBeenCalled()
      scope.navigator = { serviceWorker: { controller: {} } } as DeepSearchRuntimeScope['navigator']
      const controlled = new scope.Worker('/controlled.js') as unknown as FakeWorker
      controlled.emit('message', { audioUrl: 'https://cdn.example/public.m4a' })
      expect(fetch).not.toHaveBeenCalled()
      scope.navigator = undefined
      for (const file of ['/html.js', '/not-stored.js']) {
        const worker = new scope.Worker(file) as unknown as FakeWorker
        worker.emit('message', 'ready')
      }
      await Promise.resolve()
      expect(fetch).toHaveBeenCalledTimes(2)
      expect(captures).toEqual([expect.objectContaining({ url: 'https://cdn.example/public.m4a' })])
    } finally {
      adapter.dispose()
    }
  })

  it('uses successful resource timings for the current native worker even when it never posts a message', async () => {
    const scope = createScope()
    const url = 'https://page.example/silent.js'
    const disconnect = vi.fn()
    let callback!: (entries: { getEntries: () => unknown[] }) => void
    scope.PerformanceObserver = class {
      constructor(next: typeof callback) { callback = next }
      observe() {}
      disconnect = disconnect
    } as unknown as typeof PerformanceObserver
    scope.performance = { now: () => 100 }
    const fetch = vi.mocked(scope.fetch).mockResolvedValue(new Response('const film="./silent.mp4"', {
      headers: { 'content-type': 'application/javascript' },
    }))
    const captures: Array<Record<string, unknown>> = []
    const adapter = executeTargetBody({ scope, captures, generated: [], materialized: [] })
    try {
      new scope.Worker('/silent.js')
      const entry = { name: url, startTime: 102, initiatorType: 'other', responseStatus: 200 }
      callback({ getEntries: () => [
        { ...entry, name: 'https://page.example/other.js' },
        { ...entry, startTime: 95 }, { ...entry, initiatorType: 'fetch' }, { ...entry, responseStatus: 403 },
      ] })
      expect(fetch).not.toHaveBeenCalled()
      callback({ getEntries: () => [entry] })
      await vi.waitFor(() => expect(captures).toContainEqual(expect.objectContaining({
        url: 'https://page.example/silent.mp4', resourceType: 'deep-worker-script',
      })))
      expect(disconnect).toHaveBeenCalledOnce()
      expect(fetch).toHaveBeenCalledTimes(1)
      new scope.Worker('/late.js')
      adapter.dispose()
      callback({ getEntries: () => [{ ...entry, name: 'https://page.example/late.js' }] })
      expect(fetch).toHaveBeenCalledTimes(1)
    } finally {
      adapter.dispose()
    }
  })

  it('resolves relative DASH media against each final POST response URL without replaying the manifest', async () => {
    const scope = createScope()
    const xml = `<dash:MPD xmlns:dash="urn:mpeg:dash:schema:mpd:2011" mediaPresentationDuration="PT2S">
      <dash:BaseURL>tracks/</dash:BaseURL><dash:Period><dash:AdaptationSet contentType="video">
      <dash:Representation id="main"><dash:SegmentTemplate duration="2" initialization="init.mp4" media="s-$Number$.m4s"/>
      </dash:Representation></dash:AdaptationSet></dash:Period></dash:MPD>`
    const fetchUrl = 'https://cdn-one.example/a/master'
    const xhrUrl = 'https://cdn-two.example/b/master'
    const response = new Response(xml)
    Object.defineProperty(response, 'url', { value: fetchUrl })
    const nativeFetch = vi.mocked(scope.fetch).mockResolvedValue(response)
    const captures: Array<Record<string, unknown>> = []
    const hostProbe: InstallPageGeneratedResourceStoreInput['hostProbe'] = {}
    const generatedStore = installPageGeneratedResourceStore({
      emitCapture: payload => captures.push(payload),
      hostProbe,
      scope: { atob, btoa, Blob, TextEncoder, URL: scope.URL },
    })
    const adapter = executeTargetBody({ captures, generated: [], generatedStore, materialized: [], scope })
    // xmldom's XML elements expose childNodes. Chromium also exposes Element.children.
    class FixtureParser {
      parseFromString(text: string, type: string) {
        const doc = new XmlDomParser().parseFromString(text, type)
        for (const node of Array.from(doc.getElementsByTagName('*'))) {
          Object.defineProperty(node, 'children', { value: Array.from(node.childNodes).filter(child => child.nodeType === 1) })
        }
        return doc
      }
    }
    vi.stubGlobal('DOMParser', FixtureParser)
    vi.stubGlobal('window', {
      atob,
      electronEmbeddedBrowser: {
        readCapturedResource: async (_tabId: string, id: string) => ({
          ...await extractEmbeddedBrowserResourceFromPage(
            script => Function('window', `return (${script})`)({ __OMNIFLOW_EMBEDDED_BROWSER_RESOURCE_PROBE__: hostProbe }),
            id,
          ),
          pageUrl: scope.location.href,
        }),
      },
    })
    try {
      await scope.fetch('https://origin.example/endpoint', { method: 'POST' })
      await vi.waitFor(() => expect(captures.filter(item => item.ext === 'mpd')).toHaveLength(1))
      const xhr = new scope.XMLHttpRequest() as unknown as FakeXhr
      xhr.open('POST', 'https://origin.example/endpoint')
      xhr.responseURL = xhrUrl
      xhr.status = 200
      xhr.response = xml
      xhr.emit('readystatechange')
      xhr.emit('readystatechange')
      const first = captures.find(item => item.resourceType === 'deep-fetch')!
      const repeated = captures.filter(item => item.resourceType === 'deep-xhr')
      expect(repeated).toHaveLength(2)
      expect(repeated[0]!.resourceKey).toBe(repeated[1]!.resourceKey)
      expect(repeated[0]!.resourceKey).not.toBe(first.resourceKey)
      for (const [entry, expectedBase] of [[first, fetchUrl], [repeated[0]!, xhrUrl]] as const) {
        const manifest = await readCapturedMpdManifest({ id: String(entry.resourceKey), source: 'probe', tabId: 'fixture', url: String(entry.url) })
        expect(manifest.representations[0]?.initializationUrl).toBe(new URL('tracks/init.mp4', expectedBase).href)
        expect(manifest.representations[0]?.segments[0]?.url).toBe(new URL('tracks/s-1.m4s', expectedBase).href)
      }
      expect(nativeFetch).toHaveBeenCalledTimes(1)
      const watch = (body: string) => {
        xhr.open('GET', xhrUrl)
        xhr.response = body
        xhr.emit('readystatechange')
      }
      const before = captures.length
      watch('<MPD xmlns="urn:other:docs"/>')
      watch('<doc:MPD xmlns:doc="urn:other:docs" xmlns="urn:mpeg:dash:schema:mpd:2011"/>')
      expect(captures).toHaveLength(before)
      watch(xml)
      watch('<MPD/>')
      watch(`<dash:MPD data-test="${'x'.repeat(4200)}" xmlns:dash="urn:mpeg:dash:schema:mpd:2011"/>`)
      expect(captures.slice(before)).toEqual(Array(3).fill(expect.objectContaining({ ext: 'mpd', url: xhrUrl })))
    } finally {
      vi.unstubAllGlobals()
      adapter.dispose()
      generatedStore.dispose()
    }
  })

  it('deep.page-adapter-composition', () => {
    const captures: Array<Record<string, unknown>> = []
    const generated: Array<Record<string, unknown>> = []
    const materialized: Array<Record<string, unknown>> = []
    const scope = createScope()
    const adapter = executeTargetBody({ captures, generated, materialized, scope })
    expect(scope.setTimeout).toHaveBeenCalledWith(expect.any(Function), 0)

    scope.JSON.parse(JSON.stringify({
      inline: '#EXTM3U\n#EXTINF:4,\nsegment.ts\n#EXT-X-ENDLIST',
      media: 'https://cdn.example/video/main.mp4',
      audio: 'https://cdn.example/audio/file.m4a',
      webm: 'https://cdn.example/video/file.webm',
      flac: 'https://cdn.example/audio/file.flac',
    }))
    adapter.scanInlineScripts()
    scope.btoa(String.fromCharCode(...Array.from({ length: 16 }, (_, index) => index + 1)))

    expect(captures).toEqual(expect.arrayContaining([
      expect.objectContaining({
        resourceType: 'deep-json',
        url: 'https://cdn.example/video/main.mp4',
      }),
      expect.objectContaining({
        ext: 'm3u8',
        resourceType: 'deep-inline-script',
        url: 'https://inline.example/live/master.m3u8?token=1',
      }),
      expect.objectContaining({ kind: 'media', ext: 'flv', url: 'https://page.example/watch/trailer.flv' }),
      ...['m4a', 'webm', 'flac'].map(ext => expect.objectContaining({ kind: 'media', ext })),
    ]))
    expect(captures.some(row => String(row.url).includes('bare.m3u8'))).toBe(false)
    expect(generated).toEqual(expect.arrayContaining([
      expect.objectContaining({
        kind: 'manifest',
        resourceType: 'deep-json',
      }),
      expect.objectContaining({
        kind: 'key',
        resourceType: 'deep-key-hook',
      }),
    ]))

    const vimeoUrl = 'https://vod.vimeocdn.com/exp=1/path/playlist.json?token=1'
    const xhr = new scope.XMLHttpRequest() as unknown as FakeXhr
    xhr.open('GET', vimeoUrl)
    xhr.status = 200
    xhr.responseURL = vimeoUrl
    xhr.response = {
      base_url: 'base/',
      source_url: 'https://cdn.example/vimeo/source.mp4',
      video: [{
        base_url: 'video/',
        bitrate: 900,
        codecs: 'avc1',
        duration: 4,
        height: 720,
        segments: [{ end: 4, start: 0, url: 'segment.m4s' }],
        width: 1280,
      }],
    }
    xhr.emit('readystatechange')
    const dash = new scope.XMLHttpRequest() as unknown as FakeXhr
    dash.open('GET', 'https://api.example/manifest')
    dash.status = 200
    dash.response = '<?xml version="1.0"?><!-- fixture --><MPD xmlns="urn:mpeg:dash:schema:mpd:2011"/>'
    dash.emit('readystatechange')
    expect(captures).toContainEqual(expect.objectContaining({
      kind: 'manifest', ext: 'mpd', url: 'https://api.example/manifest',
    }))
    expect(materialized).toHaveLength(1)
    expect(captures).toEqual(expect.arrayContaining([
      expect.objectContaining({
        resourceType: 'deep-xhr',
        url: 'https://cdn.example/vimeo/source.mp4',
      }),
    ]))
    expect(generated).toEqual(expect.arrayContaining([
      expect.objectContaining({
        resourceType: 'deep-vimeo-master',
        signature: expect.stringContaining('blob:materialized-1'),
      }),
    ]))

    const generatedCount = generated.length
    const jsonManifestUrl = 'https://api.example/manifest-payload'
    const jsonManifestXhr = new scope.XMLHttpRequest() as unknown as FakeXhr
    jsonManifestXhr.open('GET', jsonManifestUrl)
    jsonManifestXhr.status = 200
    jsonManifestXhr.responseURL = jsonManifestUrl
    jsonManifestXhr.response = JSON.stringify({
      manifest: '#EXTM3U\n#EXTINF:4,\nsegment.ts\n#EXT-X-ENDLIST',
    })
    jsonManifestXhr.emit('readystatechange')
    expect(generated).toHaveLength(generatedCount)
    expect(captures).toEqual(expect.arrayContaining([
      expect.objectContaining({
        ext: 'json',
        resourceType: 'deep-xhr',
        url: jsonManifestUrl,
      }),
    ]))

    adapter.dispose()
    expect(adapter.isDisposed()).toBe(true)
  })

  it('deep.page-worker-composition', () => {
    const captures: Array<Record<string, unknown>> = []
    const scope = createScope()
    const adapter = executeTargetBody({
      captures,
      generated: [],
      materialized: [],
      scope,
    })
    const probeWorker = FakeWorker.instances[0]!
    probeWorker.emit('message', '__OMNIFLOW_DEEP_SEARCH_WORKER_PROBE_V1__')
    FakeXhr.synchronousResponseText = 'self.originalWorkerLoaded = true;'
    new scope.Worker('https://worker.example/source.js')
    const pageWorker = FakeWorker.instances[1]!

    const { context, messages } = executeWorkerBootstrap(adapter.workerBootstrapSource)
    runInNewContext('JSON.parse(\'{"media":"https://worker.example/nested/video.mp4"}\')', context)
    expect(messages).toHaveLength(1)
    const relayEvent = pageWorker.emit('message', messages[0])

    expect(relayEvent.stopImmediatePropagation).toHaveBeenCalledOnce()
    expect(captures).toEqual([
      expect.objectContaining({
        resourceType: 'deep-json',
        url: 'https://worker.example/nested/video.mp4',
      }),
    ])
    adapter.dispose()
  })
})

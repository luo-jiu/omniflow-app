import { describe, expect, it } from 'vitest'

import type { ElectronNetworkWebRequestRegistrar } from '../capture/adapters/electron-network'
import { authorizeMseControlPayload, queueMseTrackFlush } from '../capture/adapters/mse-main-relay'
import { MseSpoolStore } from '../processing/mse-spool'
import { compileOmniFlowCaptureSettings } from '../capture/policy/omniflow-capture-policy'
import { CapturedResourceContract, type MseWriteFailure, type ResourceStateChange } from '../contracts/captured-resource'
import {
  EmbeddedBrowserCaptureRuntime,
  type EmbeddedBrowserCaptureWebContents,
} from './embedded-browser-capture-runtime'

type Listener<T> = ((details: T) => void) | null
type SendDetails = Parameters<
  NonNullable<Parameters<ElectronNetworkWebRequestRegistrar['onSendHeaders']>[0]>
>[0]
type ResponseDetails = Parameters<
  NonNullable<Parameters<ElectronNetworkWebRequestRegistrar['onResponseStarted']>[0]>
>[0]
type TerminalDetails = Parameters<
  NonNullable<Parameters<ElectronNetworkWebRequestRegistrar['onCompleted']>[0]>
>[0]
type DidNavigateListener = (event: unknown, url: string) => void
type RenderProcessGoneListener = (
  event: unknown,
  details: { reason?: string },
) => void
type DestroyedListener = () => void
type ConsoleMessageListener = (
  event: unknown,
  level: number,
  message: string,
  line: number,
  sourceId: string,
) => void

class FakeWebRequest implements ElectronNetworkWebRequestRegistrar {
  beforeRedirect: Listener<TerminalDetails> = null
  completed: Listener<TerminalDetails> = null
  errorOccurred: Listener<TerminalDetails> = null
  responseStarted: Listener<ResponseDetails> = null
  sendHeaders: Listener<SendDetails> = null

  onBeforeRedirect(listener: Listener<TerminalDetails>) {
    this.beforeRedirect = listener
  }

  onCompleted(listener: Listener<TerminalDetails>) {
    this.completed = listener
  }

  onErrorOccurred(listener: Listener<TerminalDetails>) {
    this.errorOccurred = listener
  }

  onResponseStarted(listener: Listener<ResponseDetails>) {
    this.responseStarted = listener
  }

  onSendHeaders(listener: Listener<SendDetails>) {
    this.sendHeaders = listener
  }
}

class FakeWebContents implements EmbeddedBrowserCaptureWebContents {
  private readonly consoleMessageListeners = new Set<ConsoleMessageListener>()
  private readonly destroyedListeners = new Set<DestroyedListener>()
  private readonly didNavigateListeners = new Set<DidNavigateListener>()
  private readonly renderProcessGoneListeners = new Set<RenderProcessGoneListener>()
  private url: string

  constructor(readonly id: number, url: string) {
    this.url = url
  }

  getURL() {
    return this.url
  }

  on(event: 'console-message', listener: ConsoleMessageListener): unknown
  on(event: 'did-navigate', listener: DidNavigateListener): unknown
  on(event: 'render-process-gone', listener: RenderProcessGoneListener): unknown
  on(
    event: 'console-message' | 'did-navigate' | 'render-process-gone',
    listener: ConsoleMessageListener | DidNavigateListener | RenderProcessGoneListener,
  ) {
    if (event === 'console-message') {
      this.consoleMessageListeners.add(listener as ConsoleMessageListener)
    } else if (event === 'did-navigate') {
      this.didNavigateListeners.add(listener as DidNavigateListener)
    } else {
      this.renderProcessGoneListeners.add(listener as RenderProcessGoneListener)
    }
    return this
  }

  once(event: 'destroyed', listener: DestroyedListener) {
    if (event === 'destroyed') this.destroyedListeners.add(listener)
    return this
  }

  removeListener(event: 'console-message', listener: ConsoleMessageListener): unknown
  removeListener(event: 'did-navigate', listener: DidNavigateListener): unknown
  removeListener(event: 'render-process-gone', listener: RenderProcessGoneListener): unknown
  removeListener(event: 'destroyed', listener: DestroyedListener): unknown
  removeListener(
    event: 'console-message' | 'did-navigate' | 'render-process-gone' | 'destroyed',
    listener: ConsoleMessageListener | DidNavigateListener | RenderProcessGoneListener | DestroyedListener,
  ) {
    if (event === 'console-message') {
      this.consoleMessageListeners.delete(listener as ConsoleMessageListener)
    } else if (event === 'did-navigate') {
      this.didNavigateListeners.delete(listener as DidNavigateListener)
    } else if (event === 'render-process-gone') {
      this.renderProcessGoneListeners.delete(listener as RenderProcessGoneListener)
    } else {
      this.destroyedListeners.delete(listener as DestroyedListener)
    }
    return this
  }

  emitConsole(message: string) {
    for (const listener of Array.from(this.consoleMessageListeners)) {
      listener({}, 1, message, 0, 'fixture')
    }
  }

  navigate(url: string) {
    this.url = url
    for (const listener of Array.from(this.didNavigateListeners)) listener({}, url)
  }

  destroy() {
    for (const listener of Array.from(this.destroyedListeners)) listener()
    this.destroyedListeners.clear()
  }

  get consoleListenerCount() {
    return this.consoleMessageListeners.size
  }
}

function sendDetails(id: number, webContentsId: number, url: string): SendDetails {
  return {
    id,
    method: 'GET',
    requestHeaders: {
      Authorization: 'Bearer runtime-secret',
      'X-Trace': 'public-trace',
    },
    resourceType: 'xhr',
    url,
    webContentsId,
  }
}

function responseDetails(id: number, webContentsId: number, url: string): ResponseDetails {
  return {
    id,
    method: 'GET',
    resourceType: 'xhr',
    responseHeaders: {
      'Content-Length': ['4096'],
      'Content-Type': ['video/mp4'],
    },
    statusCode: 200,
    url,
    webContentsId,
  }
}

describe('EmbeddedBrowserCaptureRuntime', () => {
  it('rejects a short MSE disk write at the desktop boundary even when the page reports completion', async () => {
    const failures: MseWriteFailure[] = []
    const spool = new MseSpoolStore({ maxEntryBytes: 3 })
    let release!: () => void
    let queue = new Promise<void>(resolve => { release = resolve })
    const runtime: EmbeddedBrowserCaptureRuntime = new EmbeddedBrowserCaptureRuntime({
      webRequest: new FakeWebRequest(),
      emitChange: () => {},
      fetch: () => { throw new Error('unexpected fetch') },
      onProbeControlPayload(tabId, payload) {
        const control = authorizeMseControlPayload({ tabId, payload, resolveResourceKey: (tab, key) => runtime.resolvePageResourceKey(tab, key) })
        if (control?.event === 'mse-flush') {
          void queueMseTrackFlush(runtime, spool, tabId, control, task => (queue = queue.then(task)), failure => failures.push(failure))
        }
      },
    })
    const tabId = 'quota', resourceKey = 'mse-stream:track'
    const view = new FakeWebContents(32, 'https://studio.test/watch')
    try {
      runtime.registerView({ tabId, webContents: view })
      runtime.setCaptureMode(tabId, 'buffered')
      const prefix = runtime.bindProbeDocument(tabId)!.consolePrefix
      const emit = (payload: object) => view.emitConsole(prefix + JSON.stringify({ ...payload, resourceKey }))
      const track = { url: 'mse://capturing/track', resourceType: 'mse-stream', mimeType: 'video/mp4', contentLength: 12 }
      // A page cannot issue a disk failure receipt or invalidate another track.
      emit({ ...track, mseWriteFailure: { code: 'MSE_SPOOL_DISK_FULL', writtenBytes: 0 } })
      expect(runtime.getMseTrack(tabId, resourceKey)?.mseWriteFailure).toBeUndefined()
      for (const spoolOffset of [0, 3, 6, 9]) emit({ event: 'mse-flush', spoolOffset, base64: 'AQID' })
      emit({ ...track, mseComplete: true })
      expect(runtime.getMseTrack(tabId, resourceKey)?.mseComplete).toBe(false)
      release()
      await queue
      emit({ ...track, mseComplete: true })
      const failure = { writtenBytes: 3, code: 'MSE_SPOOL_TRACK_LIMIT' }
      expect(failures).toEqual([failure])
      expect((await spool.get(tabId, resourceKey))?.bytesWritten).toBe(3)
      expect(CapturedResourceContract.parseSnapshot(runtime.getSnapshot(tabId))).toMatchObject({
        resources: [{ contentLength: 3, mseComplete: false, mseWriteFailure: failure }],
      })
    } finally {
      release()
      await queue
      runtime.dispose()
      await spool.dispose()
    }
  })

  it('network.production-equivalent-composition owns one event chain and invalidates stale documents', () => {
    const changes: ResourceStateChange[] = []
    const webRequest = new FakeWebRequest()
    let contextIndex = 0
    let documentIndex = 0
    let resourceIndex = 0
    const runtime = new EmbeddedBrowserCaptureRuntime({
      createDocumentToken: () => `document_token_${String(++documentIndex).padStart(16, '0')}`,
      emitChange: change => changes.push(change),
      fetch: async () => new Response('fixture'),
      networkContextOptions: {
        createContextRef: () => `context-${++contextIndex}`,
      },
      resourceStateOptions: {
        createResourceId: () => `resource-${++resourceIndex}`,
      },
      webRequest,
    })
    const firstView = new FakeWebContents(41, 'https://page.example/watch/one')

    expect(runtime.registerView({ tabId: 'tab-1', webContents: firstView })).toMatchObject({
      navigationGeneration: 0,
      tabId: 'tab-1',
      webContentsId: 41,
    })
    expect(firstView.consoleListenerCount).toBe(1)
    expect(runtime.bindProbeDocument('tab-1')).toBeNull()
    runtime.setCaptureMode('tab-1', 'network')
    expect(runtime.bindProbeDocument('tab-1')).toBeNull()
    expect(runtime.prepareNextProbeDocument('tab-1')).toBeNull()

    const resourceUrl = 'https://cdn.example/resource?id=1'
    webRequest.sendHeaders?.(sendDetails(1, 41, resourceUrl))
    webRequest.responseStarted?.(responseDetails(1, 41, resourceUrl))

    const networkSnapshot = runtime.getSnapshot('tab-1')
    expect(networkSnapshot).toMatchObject({ captureMode: 'network', status: 'active' })
    if (networkSnapshot?.status !== 'active') throw new Error('Expected active resource state')
    expect(networkSnapshot.resources).toHaveLength(1)
    const networkResource = networkSnapshot.resources[0]
    expect(runtime.resolveResourceIdByUrl('tab-1', resourceUrl)).toBe(networkResource.id)
    expect(runtime.resolveResourceIdByUrl('tab-1', 'https://cdn.example/missing')).toBeNull()
    expect(JSON.stringify(networkResource)).not.toContain('runtime-secret')
    expect(networkResource.context).toEqual({
      hasAuthorization: true,
      hasCookie: false,
      headerNames: ['authorization'],
    })
    expect(runtime.access.redeem({
      purpose: 'external-tool',
      resourceId: networkResource.id,
      tabId: 'tab-1',
    })?.headers).toContainEqual(['authorization', 'Bearer runtime-secret'])

    runtime.setCaptureMode('tab-1', 'deep')
    const firstDocument = runtime.bindProbeDocument('tab-1')
    const nextDocument = runtime.prepareNextProbeDocument('tab-1')
    expect(firstDocument?.script).toContain(firstDocument?.consolePrefix)
    expect(nextDocument?.consolePrefix).not.toBe(firstDocument?.consolePrefix)
    firstView.emitConsole(`${firstDocument?.consolePrefix}${JSON.stringify({
      kind: 'media',
      resourceKey: 'mse-video',
      resourceType: 'mse-stream',
      url: 'blob:https://page.example/video',
    })}`)
    expect(runtime.getSnapshot('tab-1')).toMatchObject({
      resources: expect.arrayContaining([
        expect.objectContaining({ source: 'probe', url: 'blob:https://page.example/video' }),
      ]),
    })

    firstView.navigate('https://page.example/watch/two')
    expect(runtime.getSnapshot('tab-1')).toMatchObject({ resources: [] })
    firstView.emitConsole(`${firstDocument?.consolePrefix}${JSON.stringify({
      resourceKey: 'stale-resource',
      url: 'https://cdn.example/stale.mp4',
    })}`)
    expect(runtime.getSnapshot('tab-1')).toMatchObject({ resources: [] })

    const secondDocument = runtime.bindProbeDocument('tab-1')
    expect(secondDocument).toEqual(nextDocument)
    firstView.emitConsole(`${secondDocument?.consolePrefix}${JSON.stringify({
      resourceKey: 'current-resource',
      url: 'https://cdn.example/current.mp4',
    })}`)
    expect(runtime.getSnapshot('tab-1')).toMatchObject({
      resources: [expect.objectContaining({ url: 'https://cdn.example/current.mp4' })],
    })

    const replacementView = new FakeWebContents(42, 'https://page.example/watch/three')
    runtime.registerView({ tabId: 'tab-1', webContents: replacementView })
    expect(firstView.consoleListenerCount).toBe(0)
    expect(replacementView.consoleListenerCount).toBe(1)
    expect(runtime.getSnapshot('tab-1')).toMatchObject({ captureMode: 'off', resources: [] })

    replacementView.destroy()
    expect(replacementView.consoleListenerCount).toBe(0)
    expect(runtime.getSnapshot('tab-1')).toMatchObject({ status: 'disposed' })
    expect(changes.some(change => change.type === 'upsert')).toBe(true)

    runtime.dispose()
    expect(webRequest.sendHeaders).toBeNull()
    expect(webRequest.responseStarted).toBeNull()
    expect(webRequest.beforeRedirect).toBeNull()
    expect(webRequest.completed).toBeNull()
    expect(webRequest.errorOccurred).toBeNull()
  })

  it('refreshes capture settings without replacing the owned webRequest listeners', () => {
    const webRequest = new FakeWebRequest()
    let resourceIndex = 0
    const runtime = new EmbeddedBrowserCaptureRuntime({
      captureSettings: compileOmniFlowCaptureSettings({
        extensions: [],
        mimeTypes: [],
        regexRules: [],
      }),
      emitChange: () => {},
      fetch: async () => new Response('fixture'),
      resourceStateOptions: {
        createResourceId: () => `resource-${++resourceIndex}`,
      },
      webRequest,
    })
    runtime.registerView({
      tabId: 'tab-settings',
      webContents: new FakeWebContents(51, 'https://page.example/watch'),
    })
    runtime.setCaptureMode('tab-settings', 'network')

    const firstSendListener = webRequest.sendHeaders
    const firstResponseListener = webRequest.responseStarted
    const blockedUrl = 'https://cdn.example/blocked.mp4'
    webRequest.sendHeaders?.(sendDetails(1, 51, blockedUrl))
    webRequest.responseStarted?.(responseDetails(1, 51, blockedUrl))
    expect(runtime.getSnapshot('tab-settings')).toMatchObject({ resources: [] })

    expect(runtime.updateCaptureSettings(compileOmniFlowCaptureSettings({
      extensions: ['mp4'],
      mimeTypes: [],
      regexRules: [],
    }))).toBe(true)
    expect(webRequest.sendHeaders).toBe(firstSendListener)
    expect(webRequest.responseStarted).toBe(firstResponseListener)

    const allowedUrl = 'https://cdn.example/allowed.mp4'
    webRequest.sendHeaders?.(sendDetails(2, 51, allowedUrl))
    webRequest.responseStarted?.(responseDetails(2, 51, allowedUrl))
    expect(runtime.getSnapshot('tab-settings')).toMatchObject({
      resources: [expect.objectContaining({ url: allowedUrl })],
    })
    runtime.dispose()
  })

  it('retains the original TS request for HLS segment replay when hidden from the list', async () => {
    const tabId = 'hls-fixture'
    const referer = 'https://player.test/watch'
    const segmentUrl = 'https://cdn.test/0001.ts'
    const webRequest = new FakeWebRequest()
    const runtime = new EmbeddedBrowserCaptureRuntime({
      captureSettings: compileOmniFlowCaptureSettings({ extensions: ['m3u8', 'ts'] }),
      emitChange: () => {},
      fetch: async (url, init) => {
        const headers = new Headers(init.headers)
        return url === segmentUrl && headers.get('authorization') === 'Bearer segment-only' && headers.get('referer') === 'https://player.test/'
          ? new Response('segment bytes')
          : new Response(null, { status: 403 })
      },
      webRequest,
    })
    try {
      runtime.registerView({ tabId, webContents: new FakeWebContents(53, referer) })
      runtime.setCaptureMode(tabId, 'network')
      webRequest.sendHeaders?.({
        ...sendDetails(1, 53, segmentUrl),
        requestHeaders: { Authorization: 'Bearer segment-only', Referer: referer },
      })
      webRequest.responseStarted?.({
        ...responseDetails(1, 53, segmentUrl),
        responseHeaders: { 'Content-Type': ['video/mp2t'] },
      })
      const id = runtime.resolveResourceIdByUrl(tabId, segmentUrl)
      if (!id) throw new Error('Expected a captured TS segment')
      const request = { purpose: 'resource-download' as const, resourceId: id, tabId }
      expect(runtime.access.redeem(request)?.headers).toContainEqual(['referer', referer])
      const response = await runtime.access.fetch(request)
      expect(response.response.ok).toBe(true)
      expect(await response.response.text()).toBe('segment bytes')
    } finally {
      runtime.dispose()
    }
  })

  it('applies saved filters to the network and the already-bound deep document, including page-generated media', () => {
    const webRequest = new FakeWebRequest()
    const runtime = new EmbeddedBrowserCaptureRuntime({
      captureSettings: compileOmniFlowCaptureSettings({
        domainWhitelist: ['studio.test'],
        domainBlacklist: ['blocked.studio.test'],
        extensions: ['mp4', 'm3u8'],
        mimeTypes: ['video/mp4'],
        regexRules: [
          { pattern: '/(preview|trailer)/' },
          { blacklist: true, pattern: '/private/' },
        ],
      }),
      emitChange: () => {},
      fetch: async () => new Response('fixture'),
      webRequest,
    })
    const tabId = 'filter-test'
    const view = new FakeWebContents(51, 'https://studio.test/watch')
    runtime.registerView({ tabId, webContents: view })
    runtime.setCaptureMode(tabId, 'deep')
    const document = runtime.bindProbeDocument(tabId)
    if (!document) throw new Error('Expected a bound deep document')
    const probe = (url: string, metadata: Record<string, string> = {}) =>
      view.emitConsole(document.consolePrefix + JSON.stringify({ url, ...metadata }))
    let nextId = 0
    const network = (url: string) => {
      const id = ++nextId
      webRequest.sendHeaders?.(sendDetails(id, 51, url))
      webRequest.responseStarted?.(responseDetails(id, 51, url))
    }
    const urls = () => {
      const snapshot = runtime.getSnapshot(tabId)
      if (snapshot?.status !== 'active') throw new Error('Expected active capture')
      return snapshot.resources.map(resource => resource.url).sort()
    }

    for (const url of [
      'https://external.test/asset.mp4',
      'https://blocked.studio.test/asset.mp4',
      'https://cdn.studio.test/preview/private/100',
    ]) {
      network(url)
      probe(url)
    }
    expect(urls()).toEqual([])
    const expected = [
      'https://cdn.studio.test/network.mp4',
      'https://cdn.studio.test/preview/100',
      'blob:https://studio.test/manifest',
      'blob:https://studio.test/mse',
    ]
    network(expected[0])
    probe(expected[1])
    probe(expected[2], { ext: 'm3u8' })
    probe(expected[3], { resourceType: 'mse-stream', mimeType: 'video/mp4; codecs=avc1' })
    expect(urls()).toEqual([...expected].sort())

    runtime.updateCaptureSettings(compileOmniFlowCaptureSettings({ domainWhitelist: ['other.test'], extensions: ['m3u8'] }))
    probe('data:application/vnd.apple.mpegurl,fixture', { ext: 'm3u8' })
    probe('blob:https://studio.test/next-manifest', { ext: 'm3u8' })
    probe('https://studio.test/next.m3u8')
    runtime.updateCaptureSettings(compileOmniFlowCaptureSettings({}))
    network('https://cdn.studio.test/ineligible.mp4')
    probe('https://cdn.studio.test/ineligible.mp4')
    probe('blob:https://studio.test/ineligible', { ext: 'mp4' })
    expect(urls()).toEqual([...expected].sort())
    runtime.dispose()
  })

  it('protects the guest after capture stops until its network records and buffered tracks are cleared', () => {
    const webRequest = new FakeWebRequest()
    const runtime = new EmbeddedBrowserCaptureRuntime({
      emitChange: () => {},
      fetch: async () => new Response('fixture'),
      webRequest,
    })
    const tabId = 'tab-memory'
    const view = new FakeWebContents(51, 'https://studio.test/watch')
    runtime.registerView({ tabId, webContents: view })
    expect(runtime.hasCapture(tabId)).toBe(false)

    runtime.setCaptureMode(tabId, 'network')
    expect(runtime.hasCapture(tabId)).toBe(true)
    const url = 'https://studio.test/video.mp4'
    webRequest.sendHeaders?.(sendDetails(1, 51, url))
    webRequest.responseStarted?.(responseDetails(1, 51, url))
    runtime.setCaptureMode(tabId, 'off')
    expect(runtime.getSnapshot(tabId)).toMatchObject({ captureMode: 'off', resources: [{ url }] })
    expect(runtime.hasCapture(tabId)).toBe(true)
    runtime.clearResources(tabId)
    expect(runtime.hasCapture(tabId)).toBe(false)

    runtime.setCaptureMode(tabId, 'buffered')
    const { consolePrefix } = runtime.bindProbeDocument(tabId)!
    const resourceKey = 'mse-stream:one'
    view.emitConsole(consolePrefix + JSON.stringify({
      resourceKey, resourceType: 'mse-stream', url: 'blob:https://studio.test/track', mimeType: 'video/mp4',
    }))
    runtime.setCaptureMode(tabId, 'off')
    runtime.clearResources(tabId)
    expect(runtime.getMseTrack(tabId, resourceKey)).not.toBeNull()
    expect(runtime.hasCapture(tabId)).toBe(true)
    runtime.removeMseTrack(tabId, resourceKey)
    expect(runtime.hasCapture(tabId)).toBe(false)
    runtime.dispose()
  })

  it('records buffered tracks without network or search, preserves them across ordinary clears, and removes stopped tracks on request', () => {
    const webRequest = new FakeWebRequest()
    const runtime = new EmbeddedBrowserCaptureRuntime({
      emitChange: () => {},
      fetch: async () => new Response('fixture'),
      webRequest,
    })
    const tabId = 'tab-buffer'
    const view = new FakeWebContents(51, 'https://studio.test/watch')
    runtime.registerView({ tabId, webContents: view })
    runtime.setCaptureMode(tabId, 'buffered')
    const document = runtime.bindProbeDocument(tabId)!
    const emit = (payload: object) => view.emitConsole(document.consolePrefix + JSON.stringify(payload))
    const track = { url: 'blob:https://studio.test/track', resourceType: 'mse-stream', resourceKey: 'mse-stream:one', mimeType: 'video/mp4', contentLength: 64 }
    const snapshot = () => {
      const result = runtime.getSnapshot(tabId)
      if (result?.status !== 'active') throw new Error('Missing capture state')
      return result.resources
    }
    const network = (id: number) => {
      const url = 'https://studio.test/video.mp4'
      webRequest.sendHeaders?.(sendDetails(id, 51, url))
      webRequest.responseStarted?.(responseDetails(id, 51, url))
    }

    emit(track)
    emit({ url: 'https://studio.test/search.m3u8', ext: 'm3u8' })
    network(1)
    expect(snapshot().map(row => row.url)).toEqual([track.url])
    runtime.setCaptureMode(tabId, 'network+buffered')
    expect(runtime.bindProbeDocument(tabId)?.consolePrefix).toBe(document.consolePrefix)
    network(2)
    expect(snapshot()).toHaveLength(2)
    runtime.clearResources(tabId)
    expect(snapshot().map(row => row.url)).toEqual([track.url])
    runtime.setCaptureMode(tabId, 'search')
    emit({ ...track, contentLength: 100 })
    expect(snapshot()[0]?.contentLength).toBe(64)
    emit({ url: 'https://studio.test/search.m3u8', ext: 'm3u8' })
    expect(snapshot()).toHaveLength(2)
    runtime.setCaptureMode(tabId, 'off')
    expect(runtime.bindProbeDocument(tabId)).toBeNull()
    runtime.removeMseTrack(tabId, track.resourceKey)
    expect(snapshot().map(row => row.url)).toEqual(['https://studio.test/search.m3u8'])
    runtime.dispose()
  })

  it('network.opaque-probe-resource-resolution resolves a current probe resource id to its main-only page key', () => {
    const webRequest = new FakeWebRequest()
    let resourceIndex = 0
    const runtime = new EmbeddedBrowserCaptureRuntime({
      createDocumentToken: () => 'document_token_for_probe_resolution',
      emitChange: () => {},
      fetch: async () => new Response('fixture'),
      resourceStateOptions: {
        createResourceId: () => `resource-${++resourceIndex}`,
      },
      webRequest,
    })
    const view = new FakeWebContents(61, 'https://page.example/watch/one')
    runtime.registerView({
      clearResourcesOnNavigation: false,
      tabId: 'tab-probe',
      webContents: view,
    })
    runtime.setCaptureMode('tab-probe', 'deep')
    const document = runtime.bindProbeDocument('tab-probe')
    view.emitConsole(`${document?.consolePrefix}${JSON.stringify({
      kind: 'media',
      resourceKey: 'mse-video-main-only',
      resourceType: 'mse-stream',
      url: 'blob:https://page.example/video',
    })}`)

    const snapshot = runtime.getSnapshot('tab-probe')
    if (snapshot?.status !== 'active') throw new Error('Expected active resource state')
    const resourceId = snapshot.resources[0]?.id || ''
    expect(runtime.resolvePageResourceKey('tab-probe', resourceId)).toBe('mse-video-main-only')
    expect(runtime.resolvePageResourceKey('another-tab', resourceId)).toBeNull()

    view.navigate('https://page.example/watch/two')
    expect(runtime.getSnapshot('tab-probe')).toMatchObject({
      resources: [expect.objectContaining({ id: resourceId })],
    })
    expect(runtime.resolvePageResourceKey('tab-probe', resourceId)).toBeNull()
    runtime.dispose()
    expect(runtime.resolvePageResourceKey('tab-probe', resourceId)).toBeNull()
  })
})

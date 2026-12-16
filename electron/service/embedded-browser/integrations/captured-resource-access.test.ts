import http from 'node:http'

import { afterEach, describe, expect, it } from 'vitest'

import {
  NETWORK_CONTEXT_PURPOSES,
  NetworkContextVault,
  type NetworkContextPurpose,
} from '../capture/state/network-context-vault'
import { ResourceStateStore } from '../capture/state/resource-state-store'
import { FileTransferDownloadUrlBroker } from '../../fileTransferDownloadUrlBroker'
import { CapturedMediaPreviewSessions } from '../processing/captured-media-preview'
import { CapturedResourceAccessService } from './captured-resource-access'

const servers: http.Server[] = []

async function listen(
  handler: http.RequestListener,
) {
  const server = http.createServer(handler)
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', resolve)
  })
  servers.push(server)
  const address = server.address()
  if (!address || typeof address === 'string') throw new Error('Missing test server port')
  return `http://127.0.0.1:${address.port}`
}

afterEach(async () => {
  await Promise.all(servers.splice(0).map(server => (
    new Promise<void>(resolve => server.close(() => resolve()))
  )))
})

function createHarness(resourceUrl: string, referer?: string, post?: { bodyless: boolean }) {
  const vault = new NetworkContextVault({
    createContextRef: () => 'context-main-only',
  })
  const store = new ResourceStateStore({
    createResourceId: () => 'resource-opaque',
    releaseContext: contextRef => vault.release(contextRef),
  })
  const registration = store.registerTab({
    pageUrl: 'https://page.example/watch',
    tabId: 'tab-1',
    webContentsId: 41,
  })!
  store.setCaptureMode('tab-1', 'network')
  expect(vault.recordRequest({
    navigationGeneration: registration.binding.navigationGeneration,
    observedRequestUrl: resourceUrl,
    pageOrigin: registration.binding.pageOrigin!,
    requestHeaders: {
      ...(referer && { Referer: referer }),
      Authorization: 'Bearer source-secret',
      Cookie: 'session=source-secret',
      'X-Media-Token': 'media-secret',
      'X-Trace': 'not-retained',
      Range: 'bytes=0-7',
    },
    requestId: 1,
    sourceResourceType: 'xhr',
    tabId: 'tab-1',
    webContentsId: 41,
  })).toBe(true)
  const context = vault.promoteRequest({
    navigationGeneration: registration.binding.navigationGeneration,
    observedRequestUrl: resourceUrl,
    purposes: NETWORK_CONTEXT_PURPOSES,
    requestId: 1,
    resourceUrl,
    sourceResourceType: 'xhr',
    tabId: 'tab-1',
    webContentsId: 41,
  })!
  const write = store.recordNetworkResource({
    binding: registration.binding,
    bodylessPost: post?.bodyless,
    context,
    metadata: {
      kind: 'media',
      method: post ? 'POST' : 'GET',
      mimeType: 'video/mp4',
      resourceType: 'media',
      url: resourceUrl,
    },
  })
  expect(write.decision).toBe('accepted')
  const access = new CapturedResourceAccessService({
    fetch: (input, init) => fetch(input, init),
    store,
    vault,
  })
  return {
    access,
    binding: registration.binding,
    store,
    vault,
  }
}

function headerRecord(headers: Array<[string, string]>) {
  return Object.fromEntries(headers)
}

describe('network.owned-resource-consumer', () => {
  it('sends a confirmed empty POST once per manual file save and follows a 303 with GET', async () => {
    const requests: string[] = []
    const base = await listen((req, res) => {
      requests.push(req.method + ' ' + req.url)
      res.writeHead(req.url === '/start' ? 303 : 200, req.url === '/start' ? { Location: '/file' } : {})
      res.end('fixture')
    })
    const input = { purpose: 'resource-download' as const, resourceId: 'resource-opaque', tabId: 'tab-1' }
    const { access } = createHarness(base + '/start', undefined, { bodyless: true })
    for (const options of [{}, { manualFileSave: true, mediaPreview: true }, { manualFileSave: true, range: 'bytes=0-1' }]) {
      await expect(access.fetch({ ...input, ...options })).rejects.toThrow('CAPTURE_METHOD_UNSUPPORTED')
    }
    const unknown = createHarness(base + '/start', undefined, { bodyless: false })
    await expect(unknown.access.fetch({ ...input, manualFileSave: true })).rejects.toThrow('CAPTURE_METHOD_UNSUPPORTED')
    expect(requests).toEqual([])
    const { response } = await access.fetch({ ...input, manualFileSave: true })
    expect(await response.text()).toBe('fixture')
    expect(requests).toEqual(['POST /start', 'GET /file'])
  })

  it('stops a POST redirect that would require submitting twice', async () => {
    const requests: string[] = []
    const base = await listen((req, res) => {
      requests.push(req.method + ' ' + req.url)
      res.writeHead(307, { Location: '/next' })
      res.end()
    })
    const { access } = createHarness(base + '/start', undefined, { bodyless: true })
    await expect(access.fetch({ purpose: 'resource-download', resourceId: 'resource-opaque', tabId: 'tab-1', manualFileSave: true }))
      .rejects.toThrow('CAPTURE_POST_REDIRECT')
    expect(requests).toEqual(['POST /start'])
  })
  it.each([
    ['https://media.example/video', 'https://page.example/watch?episode=1', 'https://page.example/'],
    ['https://page.example/video', 'https://page.example/watch?episode=1', 'https://page.example/watch?episode=1'],
    ['http://media.example/video', 'https://page.example/watch', null],
  ] as const)('applies the browser referrer policy when fetching %s from %s', async (url, referer, expected) => {
    const { store, vault } = createHarness(url, referer)
    const access = new CapturedResourceAccessService({
      store, vault,
      fetch: async (_url, init) => {
        const headers = new Headers(init.headers)
        expect(headers.get('referer')).toBe(expected)
        expect(headers.get('authorization')).toBe('Bearer source-secret')
        return new Response('track')
      },
    })
    await access.fetch({ purpose: 'resource-download', resourceId: 'resource-opaque', tabId: 'tab-1' })
  })

  it('derives all four purpose grants from main-owned resource and context facts', async () => {
    const resourceUrl = 'https://media.example:443/video.mp4'
    const harness = createHarness(resourceUrl)
    const purposes: NetworkContextPurpose[] = [
      'resource-download',
      'resource-inspection',
      'page-drag-stage',
      'external-tool',
    ]

    for (const purpose of purposes) {
      const grant = harness.access.redeem({
        purpose,
        resourceId: 'resource-opaque',
        tabId: 'tab-1',
      })!
      expect(grant).toMatchObject({
        purpose,
        redirectMode: 'manual',
        replayResourceType: 'media',
        resource: {
          id: 'resource-opaque',
          tabId: 'tab-1',
          url: resourceUrl,
        },
      })
      expect(Object.keys(grant.resource)).not.toContain('contextRef')
      const headers = headerRecord(grant.headers)
      expect(headers.authorization).toBe('Bearer source-secret')
      expect(headers['x-media-token']).toBe('media-secret')
      expect(headers['x-trace']).toBeUndefined()
      if (purpose === 'page-drag-stage') {
        expect(headers.cookie).toBeUndefined()
      } else {
        expect(headers.cookie).toBe('session=source-secret')
      }
    }

    expect(harness.access.redeem({
      purpose: 'resource-download',
      resourceId: 'missing-resource',
      tabId: 'tab-1',
    })).toBeNull()
    expect(harness.access.redeem({
      purpose: 'resource-download',
      resourceId: 'resource-opaque',
      tabId: 'other-tab',
    })).toBeNull()

    const fetchCalls: Array<{ init: RequestInit; url: string }> = []
    const pageDragAccess = new CapturedResourceAccessService({
      fetch: async (url, init) => {
        fetchCalls.push({ init, url })
        return new Response('page-drag-body', { status: 200 })
      },
      store: harness.store,
      vault: harness.vault,
    })
    await pageDragAccess.fetch({
      purpose: 'page-drag-stage',
      resourceId: 'resource-opaque',
      tabId: 'tab-1',
    })
    expect(fetchCalls).toHaveLength(1)
    expect(fetchCalls[0]).toMatchObject({
      init: {
        credentials: 'include',
        redirect: 'manual',
      },
      url: resourceUrl,
    })
    const pageDragHeaders = new Headers(fetchCalls[0].init.headers)
    expect(pageDragHeaders.get('authorization')).toBe('Bearer source-secret')
    expect(pageDragHeaders.has('cookie')).toBe(false)

    const rangeCalls: Array<{ init: RequestInit; url: string }> = []
    const rangedAccess = new CapturedResourceAccessService({
      fetch: async (url, init) => {
        rangeCalls.push({ init, url })
        return new Response('range-body', { status: 200 })
      },
      store: harness.store,
      vault: harness.vault,
    })
    await rangedAccess.fetch({
      purpose: 'resource-download',
      range: 'bytes=4-8',
      resourceId: 'resource-opaque',
      tabId: 'tab-1',
    })
    expect(new Headers(rangeCalls[0]?.init.headers).get('range')).toBe('bytes=4-8')

    const retained = harness.store.commitNavigation({
      binding: harness.binding,
      clearResources: false,
      pageUrl: 'https://page.example/next',
    })!
    expect(retained.change).toBeNull()
    expect(harness.store.getOwnedResource('tab-1', 'resource-opaque')).not.toBeNull()
    expect(harness.access.redeem({
      purpose: 'resource-download',
      resourceId: 'resource-opaque',
      tabId: 'tab-1',
    })).toBeNull()
  })

  it('rejects a retained context-free resource after its document owner changes', () => {
    const vault = new NetworkContextVault()
    const store = new ResourceStateStore({
      createResourceId: () => 'probe-resource-opaque',
    })
    const registration = store.registerTab({
      pageUrl: 'https://page.example/watch',
      tabId: 'tab-probe',
      webContentsId: 51,
    })!
    store.setCaptureMode('tab-probe', 'deep')
    expect(store.upsertProbeResource({
      binding: registration.binding,
      metadata: {
        kind: 'manifest',
        resourceKey: 'probe-manifest',
        url: 'https://media.example/playlist.m3u8',
      },
    }).decision).toBe('accepted')

    const access = new CapturedResourceAccessService({
      fetch: (input, init) => fetch(input, init),
      store,
      vault,
    })
    expect(access.redeem({
      purpose: 'external-tool',
      resourceId: 'probe-resource-opaque',
      tabId: 'tab-probe',
    })).not.toBeNull()

    const navigation = store.commitNavigation({
      binding: registration.binding,
      clearResources: false,
      pageUrl: 'https://page.example/next',
    })!
    expect(navigation.change).toBeNull()
    expect(store.getOwnedResource('tab-probe', 'probe-resource-opaque')).not.toBeNull()
    expect(access.redeem({
      purpose: 'external-tool',
      resourceId: 'probe-resource-opaque',
      tabId: 'tab-probe',
    })).toBeNull()
  })
})

describe('network.redirect-hop-isolation', () => {
  it('continues a captured GET across a CDN redirect with just the generated range', async () => {
    const seen: http.IncomingHttpHeaders[] = []
    const cdn = await listen((request, response) => {
      seen.push(request.headers)
      response.writeHead(206, { 'Content-Range': 'bytes 4-7/8', 'Content-Length': '4' }).end('tail')
    })
    const origin = await listen((_request, response) => {
      response.writeHead(302, { Location: cdn + '/file' }).end()
    })
    const { access } = createHarness(origin + '/file')
    const request = { purpose: 'resource-download' as const, resourceId: 'resource-opaque', tabId: 'tab-1', resumeOffset: 4 }
    for (const resumeOffset of [-1, 0, 1.2, Infinity]) {
      await expect(access.fetch({ ...request, resumeOffset })).rejects.toThrow('INVALID_CAPTURE_OFFSET')
    }
    await expect(access.fetch({ ...request, range: 'bytes=0-1' })).rejects.toThrow('INVALID_CAPTURE_OFFSET')
    const result = await access.fetch(request)
    expect(await result.response.text()).toBe('tail')
    expect(seen).toHaveLength(1)
    expect(seen[0].range).toBe('bytes=4-')
    for (const name of ['authorization', 'cookie', 'x-media-token']) expect(seen[0][name]).toBeUndefined()
  })

  it('manually follows redirects without forwarding protected headers to the next hop', async () => {
    const received: Array<{
      authorization?: string
      cookie?: string
      mediaToken?: string
      range?: string
      server: 'source' | 'target'
    }> = []
    const targetOrigin = await listen((request, response) => {
      received.push({
        authorization: request.headers.authorization,
        cookie: request.headers.cookie,
        mediaToken: request.headers['x-media-token'] as string | undefined,
        range: request.headers.range,
        server: 'target',
      })
      response.writeHead(200, { 'Content-Type': 'video/mp4' })
      response.end('redirected-body')
    })
    const sourceOrigin = await listen((request, response) => {
      received.push({
        authorization: request.headers.authorization,
        cookie: request.headers.cookie,
        mediaToken: request.headers['x-media-token'] as string | undefined,
        range: request.headers.range,
        server: 'source',
      })
      response.writeHead(302, { Location: `${targetOrigin}/final.mp4` })
      response.end()
    })
    const resourceUrl = `${sourceOrigin}/source.mp4`
    const harness = createHarness(resourceUrl)

    const result = await harness.access.fetch({
      purpose: 'resource-download',
      range: 'bytes=0-15',
      resourceId: 'resource-opaque',
      tabId: 'tab-1',
    })

    expect(result.finalUrl).toBe(`${targetOrigin}/final.mp4`)
    expect(result.redirectCount).toBe(1)
    await expect(result.response.text()).resolves.toBe('redirected-body')
    expect(received).toEqual([
      {
        authorization: 'Bearer source-secret',
        cookie: 'session=source-secret',
        mediaToken: 'media-secret',
        range: 'bytes=0-15',
        server: 'source',
      },
      {
        authorization: undefined,
        cookie: undefined,
        mediaToken: undefined,
        range: undefined,
        server: 'target',
      },
    ])
  })
})

describe('in-list capture playback', () => {
  it('serves a seek after a redirect, with capture credentials on the observed URL only', async () => {
    const size = 8 * 1024 * 1024
    const start = size - 8
    const asked = 'bytes=' + start + '-' + (size - 1)
    const received: http.IncomingHttpHeaders[] = []
    const cdn = await listen((request, response) => {
      received.push(request.headers)
      response.writeHead(206, {
        'Content-Type': 'video/mp4', 'Content-Range': 'bytes ' + start + '-' + (size - 1) + '/' + size,
        'Content-Length': '8', 'Set-Cookie': 'cdn-secret=1',
      }).end('lastpart')
    })
    const origin = await listen((request, response) => {
      received.push(request.headers)
      response.writeHead(302, { Location: cdn + '/track' }).end()
    })
    const { access, store } = createHarness(origin + '/download?signature=hidden')
    const broker = new FileTransferDownloadUrlBroker()
    await broker.start()
    const previews = new CapturedMediaPreviewSessions(() => broker)
    try {
      expect(() => previews.open('other-tab', 'resource-opaque', access)).toThrow()
      const opened = previews.open('tab-1', 'resource-opaque', access)
      expect(opened.url).not.toContain('signature')
      const response = await fetch(opened.url, { headers: { Range: asked, 'X-Ignore-Me': 'not forwarded' } })
      expect(response.status).toBe(206)
      expect(response.headers.get('content-range')).toBe('bytes ' + start + '-' + (size - 1) + '/' + size)
      expect(response.headers.get('set-cookie')).toBeNull()
      expect(await response.text()).toBe('lastpart')
      expect(received.map(request => request.range)).toEqual([asked, asked])
      expect(received[0].authorization).toBe('Bearer source-secret')
      expect(received[0].cookie).toBe('session=source-secret')
      expect(received[0]['x-ignore-me']).toBeUndefined()
      expect(received[1].authorization).toBeUndefined()
      expect(received[1].cookie).toBeUndefined()
      const next = previews.open('tab-1', 'resource-opaque', access)
      previews.close('tab-1', opened.sessionId)
      expect((await fetch(opened.url)).status).toBe(404)
      for (const change of store.invalidateContext('context-main-only')) previews.resourceChanged(change)
      expect((await fetch(next.url)).status).toBe(404)
      expect(() => previews.open('tab-1', 'resource-opaque', access)).toThrow('CAPTURE_PREVIEW_UNAVAILABLE')
      expect(received).toHaveLength(2)
    } finally {
      previews.dispose()
      await broker.close()
    }
  })

  it('supports ranges on a known-length 200 origin and suppresses server error bodies', async () => {
    const { store, vault } = createHarness('https://media.example/video')
    let forbidden = false
    let wrongRange = false
    const access = new CapturedResourceAccessService({ store, vault, fetch: async () => forbidden
      ? new Response('private origin message', { status: 403 })
      : wrongRange ? new Response('abcd', { status: 206, headers: { 'Content-Range': 'bytes 0-3/12' } })
        : new Response('abcdefghijkl', { headers: { 'Content-Length': '12' } }) })
    const broker = new FileTransferDownloadUrlBroker()
    await broker.start()
    const previews = new CapturedMediaPreviewSessions(() => broker)
    try {
      const { url } = previews.open('tab-1', 'resource-opaque', access)
      for (const [range, text] of [['bytes=4-7', 'efgh'], ['bytes=9-', 'jkl'], ['bytes=-2', 'kl']]) {
        const response = await fetch(url, { headers: { range } })
        expect(response.status).toBe(206)
        expect(await response.text()).toBe(text)
      }
      const unsatisfied = await fetch(url, { headers: { range: 'bytes=14-' } })
      expect(unsatisfied.status).toBe(416)
      expect(unsatisfied.headers.get('content-range')).toBe('bytes */12')
      wrongRange = true
      expect((await fetch(url, { headers: { range: 'bytes=8-11' } })).status).toBe(502)
      forbidden = true
      const denied = await fetch(url)
      expect(denied.status).toBe(403)
      expect(await denied.text()).toBe('')
    } finally {
      previews.dispose()
      await broker.close()
    }
  })

  it('aborts active transfers when the preview closes or the document is discarded', async () => {
    const { store, vault } = createHarness('https://media.example/video')
    let abort!: () => void
    const interrupted = new Promise<void>(resolve => { abort = resolve })
    const access = new CapturedResourceAccessService({ store, vault, fetch: async (_url, init) => new Response(
      new ReadableStream<Uint8Array>({ start(controller) {
        controller.enqueue(new Uint8Array([1]))
        init.signal?.addEventListener('abort', () => { abort(); controller.error(new Error('closed')) })
      } }),
    ) })
    const broker = new FileTransferDownloadUrlBroker()
    await broker.start()
    const previews = new CapturedMediaPreviewSessions(() => broker)
    try {
      const {url} = previews.open('tab-1', 'resource-opaque', access)
      const started = await fetch(url)
      const body = started.body!.getReader()
      expect((await body.read()).value).toEqual(new Uint8Array([1]))
      previews.close('tab-1')
      await interrupted
      await expect(body.read()).rejects.toThrow()
      expect((await fetch(url)).status).toBe(404)
    } finally {
      previews.dispose()
      await broker.close()
    }
  })
})

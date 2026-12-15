import { describe, expect, it, vi } from 'vitest'

import { withFaviconPageRequest } from '../../favicon-page-requests'
import { NetworkContextVault } from '../state/network-context-vault'
import { ResourceStateStore, type ResourceStateChange } from '../state/resource-state-store'
import { compileOmniFlowCaptureSettings } from '../policy/omniflow-capture-policy'
import {
  ElectronNetworkCaptureAdapter,
  type ElectronNetworkWebRequestRegistrar,
} from './electron-network'

type Listener<T> = ((details: T) => void) | null
type SendDetails = Parameters<NonNullable<Parameters<ElectronNetworkWebRequestRegistrar['onSendHeaders']>[0]>>[0]
type ResponseDetails = Parameters<NonNullable<Parameters<ElectronNetworkWebRequestRegistrar['onResponseStarted']>[0]>>[0]
type TerminalDetails = Parameters<NonNullable<Parameters<ElectronNetworkWebRequestRegistrar['onCompleted']>[0]>>[0]

class FakeWebRequest implements ElectronNetworkWebRequestRegistrar {
  beforeSend: Parameters<NonNullable<ElectronNetworkWebRequestRegistrar['onBeforeSendHeaders']>>[0] = null
  beforeRedirect: Listener<TerminalDetails> = null
  completed: Listener<TerminalDetails> = null
  errorOccurred: Listener<TerminalDetails> = null
  responseStarted: Listener<ResponseDetails> = null
  sendHeaders: Listener<SendDetails> = null

  onBeforeSendHeaders(listener: typeof this.beforeSend) {
    this.beforeSend = listener
  }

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

function sendDetails(id: number, url: string, authorization = 'Bearer test-secret'): SendDetails {
  return {
    id,
    method: 'GET',
    requestHeaders: {
      Authorization: authorization,
      'X-Trace': 'not-protected',
    },
    resourceType: 'xhr',
    url,
    webContentsId: 41,
  }
}

function responseDetails(id: number, url: string): ResponseDetails {
  return {
    id,
    method: 'GET',
    resourceType: 'xhr',
    responseHeaders: {
      'Content-Length': ['4096'],
      'Content-Type': ['video/mp4; charset=binary'],
    },
    statusCode: 200,
    url,
    webContentsId: 41,
  }
}

function createHarness() {
  const changes: ResourceStateChange[] = []
  const onRequestActivity = vi.fn()
  const pageUrls = new Map([[41, 'https://page.example/watch/one']])
  let contextIndex = 0
  let resourceIndex = 0
  const vault = new NetworkContextVault({
    createContextRef: () => `context-${++contextIndex}`,
  })
  const store = new ResourceStateStore({
    createResourceId: () => `resource-${++resourceIndex}`,
    releaseContext: contextRef => vault.release(contextRef),
  })
  const registration = store.registerTab({
    pageUrl: pageUrls.get(41),
    tabId: 'tab-1',
    webContentsId: 41,
  })!
  store.setCaptureMode('tab-1', 'network')
  const webRequest = new FakeWebRequest()
  const adapter = new ElectronNetworkCaptureAdapter({
    onRequestActivity,
    emitChange: change => changes.push(change),
    resolveBindingByWebContentsId: webContentsId => (
      webContentsId === 41 ? store.getCaptureBinding('tab-1') : null
    ),
    resolvePageUrlByWebContentsId: webContentsId => pageUrls.get(webContentsId) || null,
    store,
    vault,
    webRequest,
  })
  return {
    adapter,
    onRequestActivity,
    changes,
    initialBinding: registration.binding,
    pageUrls,
    store,
    vault,
    webRequest,
  }
}

it('classifies navigation and writes for idle protection even with capture off, without forwarding payloads', () => {
  const { store, webRequest, onRequestActivity, adapter } = createHarness()
  store.setCaptureMode('tab-1', 'off')
  const destination = 'https://example.test/path?token=sensitive'
  const resume = vi.fn()
  webRequest.beforeSend!({ ...sendDetails(1, destination), resourceType: 'mainFrame' }, resume)
  expect(onRequestActivity).not.toHaveBeenCalled()
  webRequest.responseStarted!({ ...responseDetails(1, destination), resourceType: 'mainFrame' })
  webRequest.completed!({ id: 1, webContentsId: 41 })
  webRequest.beforeSend!({ ...sendDetails(2, destination), method: 'PUT', uploadData: ['body'] }, resume)
  webRequest.errorOccurred!({ id: 2, webContentsId: 41 })
  webRequest.beforeSend!({ ...sendDetails(3, destination), resourceType: 'mainFrame', method: 'POST' }, resume)
  webRequest.beforeRedirect!({ id: 3, webContentsId: 41 })
  expect(resume).toHaveBeenCalledTimes(3)
  expect(onRequestActivity.mock.calls).toEqual([
    [41, 1, 'document-read'], [41, 1, 'done'],
    [41, 2, 'write'], [41, 2, 'done'],
    [41, 3, 'document-write'], [41, 3, 'done'],
  ])
  adapter.dispose()
})

describe('network.first-byte-long-response', () => {
  it('uses whole-file sizes for extension and MIME conditions and keeps unknown sizes', () => {
    const { adapter, webRequest, store } = createHarness()
    adapter.updateCaptureSettings(compileOmniFlowCaptureSettings({
      extensions: ['mp4 >= 1 KB', 'png > 0 B'],
      mimeTypes: ['video/* ~ 1-2 KB', 'image/png'],
    }))
    const request = (id: number, suffix: string, mime: string, headers: Record<string, string[]>, statusCode = 200) => {
      const url = 'https://media.example/' + id + suffix
      webRequest.sendHeaders!(sendDetails(id, url))
      webRequest.responseStarted!({ ...responseDetails(id, url), statusCode, responseHeaders: { 'Content-Type': [mime], ...headers } })
    }
    request(1, '.mp4', 'video/mp4', { 'Content-Length': ['1023'] })
    request(2, '.mp4', 'video/mp4', { 'Content-Length': ['1024'] })
    request(3, '', 'video/webm', { 'Content-Length': ['2049'] })
    request(4, '', 'video/webm', { 'Content-Length': ['4'], 'Content-Range': ['bytes 0-3/2048'] })
    request(5, '.mp4', 'video/mp4', { 'Content-Length': ['4'], 'Content-Range': ['bytes 0-3/*'] })
    request(6, '.png', 'image/png', { 'Content-Length': ['0'] })
    request(7, '.png', 'image/png', {})
    request(8, '.mp4', 'video/mp4', { 'Content-Length': ['4'] }, 206)
    const snapshot = store.getSnapshot('tab-1')
    expect(snapshot?.status === 'active' && snapshot.resources.map(row => new URL(row.url).pathname))
      .toEqual(['/2.mp4', '/4', '/5.mp4', '/7.png', '/8.mp4'])
  })

  it('keeps empty POST evidence private and binds it to one observed successful response', () => {
    const { webRequest, store } = createHarness()
    function request(id: number, uploadData?: readonly unknown[], before = true, successful = true) {
      const url = 'https://media.example/' + id + '.mp4'
      const request = { ...sendDetails(id, url), method: 'POST' }
      if (before) webRequest.beforeSend!({ ...request, uploadData }, changes => expect(changes).toEqual({}))
      webRequest.sendHeaders!(request)
      webRequest.responseStarted!({ ...responseDetails(id, url), method: 'POST', statusCode: successful ? 200 : 403 })
      return store.getOwnedResource('tab-1', 'resource-' + id)
    }
    expect(request(1)?.bodylessPost).toBe(true)
    expect(request(2, [])?.bodylessPost).toBe(true)
    expect(request(3, [{ file: '/example' }])?.bodylessPost).toBeUndefined()
    expect(request(4, undefined, false)?.bodylessPost).toBeUndefined()
    expect(request(5, undefined, true, false)?.bodylessPost).toBeUndefined()
    webRequest.beforeSend!({ ...sendDetails(6, 'https://media.example/other.mp4'), method: 'POST' }, () => {})
    expect(request(6, undefined, false)?.bodylessPost).toBeUndefined()
    webRequest.beforeSend!({ ...sendDetails(7, 'https://media.example/7.mp4'), method: 'POST' }, () => {})
    webRequest.errorOccurred!({ id: 7 })
    expect(request(7, undefined, false)?.bodylessPost).toBeUndefined()
    const snapshot = store.getSnapshot('tab-1')
    expect(snapshot?.status === 'active' && snapshot.resources.every(item => !('bodylessPost' in item))).toBe(true)
  })

  it('accepts extensionless browser media with generic MIME according to the enabled media families', () => {
    const { adapter, webRequest, store } = createHarness()
    const endpoint = (id: number, type: string, destination?: string) => {
      const url = 'https://media.example/' + id
      webRequest.sendHeaders!({ ...sendDetails(id, url), resourceType: type,
        requestHeaders: destination ? { 'Sec-Fetch-Dest': destination } : {} })
      webRequest.responseStarted!({ ...responseDetails(id, url), resourceType: type,
        responseHeaders: { 'Content-Type': ['application/octet-stream'] } })
    }
    adapter.updateCaptureSettings(compileOmniFlowCaptureSettings({ mimeTypes: ['video/*', 'audio/*'] }))
    endpoint(1, 'media', 'video')
    endpoint(2, 'media', 'audio')
    endpoint(3, 'media')
    endpoint(4, 'xhr', 'video')
    adapter.updateCaptureSettings(compileOmniFlowCaptureSettings({ mimeTypes: ['audio/*'] }))
    endpoint(5, 'media', 'audio')
    endpoint(6, 'media', 'video')
    endpoint(7, 'media')
    const snapshot = store.getSnapshot('tab-1')
    expect(snapshot?.status === 'active' && snapshot.resources.map(item => [item.url.split('/').pop(), item.kind, item.ext]))
      .toEqual(['1', '2', '3', '5'].map(id => [id, 'media', undefined]))
  })

  it.each([
    ['audio/mp4', 'audio'],
    ['video/mp4', 'video'],
    ['application/octet-stream', undefined],
    ['application/m4s', undefined],
  ] as const)('preserves ranged M4S metadata without inferring a track from the request destination (%s)', (mimeType, role) => {
    const { store, webRequest } = createHarness()
    const url = 'https://video.example/asset/123-1-30232.m4s?redirect=/audio/'
    webRequest.sendHeaders!({
      ...sendDetails(1, url),
      resourceType: 'media',
      requestHeaders: { Referer: 'https://page.example/', Range: 'bytes=0-1023' },
    })
    webRequest.responseStarted!({
      ...responseDetails(1, url),
      resourceType: 'media',
      statusCode: 206,
      responseHeaders: {
        'Content-Type': [mimeType],
        'Content-Length': ['1024'],
        'Content-Range': ['bytes 0-1023/3200000'],
      },
    })
    expect(store.getOwnedResource('tab-1', 'resource-1')).toMatchObject({
      contentLength: 3200000, ext: 'm4s', kind: 'media', mimeType, statusCode: 206, streamType: role,
      context: { headerNames: ['referer'] },
    })
  })

  it('excludes only the active tab-icon retry, while capturing a page request for the same asset', async () => {
    const { webRequest, changes } = createHarness()
    const url = new URL('https://page.example/cover.png')
    const request = (id: number, href: string) => {
      webRequest.sendHeaders!(sendDetails(id, href))
      webRequest.responseStarted!({ ...responseDetails(id, href), responseHeaders: { 'Content-Type': ['image/png'] } })
    }
    await withFaviconPageRequest(41, url, async marked => {
      request(1, marked)
      expect(changes).toHaveLength(0)
      request(2, url.href)
      expect(changes).toHaveLength(1)
    })
  })

  it('publishes a classified resource at response start without waiting for completion', () => {
    const harness = createHarness()
    const url = 'https://media.example/long-response.mp4'

    harness.webRequest.sendHeaders!(sendDetails(1, url))
    expect(harness.changes).toEqual([])

    harness.webRequest.responseStarted!(responseDetails(1, url))
    expect(harness.changes).toHaveLength(1)
    expect(harness.changes[0]).toMatchObject({
      resources: [{
        contentLength: 4096,
        context: {
          hasAuthorization: true,
          hasCookie: false,
          headerNames: ['authorization'],
        },
        ext: 'mp4',
        kind: 'media',
        mimeType: 'video/mp4',
        source: 'network',
        statusCode: 200,
        url,
      }],
      type: 'upsert',
    })
    expect(JSON.stringify(harness.changes)).not.toContain('Bearer test-secret')

    const resource = harness.store.getOwnedResource('tab-1', 'resource-1')!
    expect(harness.vault.redeem({
      contextRef: resource.contextRef!,
      navigationGeneration: resource.capturedNavigationGeneration,
      pageOrigin: resource.capturedPageOrigin!,
      purpose: 'resource-download',
      replayResourceType: 'media',
      resourceUrl: resource.url,
      tabId: resource.tabId,
      webContentsId: resource.capturedWebContentsId,
    })).toEqual({
      headers: [['authorization', 'Bearer test-secret']],
      redirectMode: 'manual',
    })

    harness.webRequest.completed!({ id: 1, webContentsId: 41 })
    expect(harness.store.getOwnedResource('tab-1', 'resource-1')).not.toBeNull()
  })
})

describe('network.context-terminal-cleanup', () => {
  it('cleans every terminal path, binds redirect hops, rejects stale owners, and disposes listeners', () => {
    const harness = createHarness()

    const failedUrl = 'https://media.example/failed.mp4'
    harness.webRequest.sendHeaders!(sendDetails(2, failedUrl))
    harness.webRequest.errorOccurred!({ id: 2, webContentsId: 41 })
    expect(harness.vault.promoteRequest({
      navigationGeneration: harness.initialBinding.navigationGeneration,
      observedRequestUrl: failedUrl,
      purposes: ['resource-download'],
      requestId: 2,
      resourceUrl: failedUrl,
      sourceResourceType: 'xhr',
      tabId: harness.initialBinding.tabId,
      webContentsId: 41,
    })).toBeNull()
    harness.webRequest.responseStarted!(responseDetails(2, failedUrl))

    const completedUrl = 'https://media.example/completed-before-response.mp4'
    harness.webRequest.sendHeaders!(sendDetails(3, completedUrl))
    harness.webRequest.completed!({ id: 3, webContentsId: 41 })
    harness.webRequest.responseStarted!(responseDetails(3, completedUrl))
    expect(harness.changes).toEqual([])

    const firstHop = 'https://media.example/redirect-source.mp4'
    const secondHop = 'https://cdn.example/redirect-target.mp4'
    harness.webRequest.sendHeaders!(sendDetails(4, firstHop, 'Bearer first-hop'))
    harness.webRequest.beforeRedirect!({ id: 4, webContentsId: 41 })
    harness.webRequest.sendHeaders!(sendDetails(4, secondHop, 'Bearer second-hop'))
    harness.webRequest.responseStarted!(responseDetails(4, secondHop))
    expect(harness.changes).toHaveLength(1)
    expect(harness.store.getOwnedResource('tab-1', 'resource-1')?.url).toBe(secondHop)

    const staleUrl = 'https://media.example/stale-navigation.mp4'
    harness.webRequest.sendHeaders!(sendDetails(5, staleUrl))
    harness.store.commitNavigation({
      binding: harness.store.getCaptureBinding('tab-1')!,
      clearResources: false,
      pageUrl: 'https://page.example/watch/two',
    })
    harness.pageUrls.set(41, 'https://page.example/watch/two')
    harness.webRequest.responseStarted!(responseDetails(5, staleUrl))
    expect(harness.changes).toHaveLength(1)

    const retained = harness.store.getOwnedResource('tab-1', 'resource-1')!
    expect(harness.vault.release(retained.contextRef!)).toBe(true)
    expect(harness.changes).toHaveLength(2)
    expect(harness.changes[1]).toMatchObject({
      resources: [{ id: 'resource-1', url: secondHop }],
      type: 'upsert',
    })
    expect(harness.changes[1] && 'resources' in harness.changes[1]
      ? harness.changes[1].resources[0]?.context
      : 'unexpected').toBeUndefined()

    const disposedUrl = 'https://media.example/disposed.mp4'
    const disposedBinding = harness.store.getCaptureBinding('tab-1')!
    harness.webRequest.sendHeaders!(sendDetails(6, disposedUrl))
    harness.adapter.dispose()
    expect(harness.webRequest).toMatchObject({
      beforeRedirect: null,
      completed: null,
      errorOccurred: null,
      responseStarted: null,
      sendHeaders: null,
    })
    expect(harness.vault.promoteRequest({
      navigationGeneration: disposedBinding.navigationGeneration,
      observedRequestUrl: disposedUrl,
      purposes: ['resource-download'],
      requestId: 6,
      resourceUrl: disposedUrl,
      sourceResourceType: 'xhr',
      tabId: disposedBinding.tabId,
      webContentsId: 41,
    })).toBeNull()
    expect(() => harness.adapter.dispose()).not.toThrow()
  })
})

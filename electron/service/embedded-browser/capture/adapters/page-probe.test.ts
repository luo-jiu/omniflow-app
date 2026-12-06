import { describe, expect, it } from 'vitest'

import { ResourceStateStore, type ResourceStateChange } from '../state/resource-state-store'
import { NetworkContextVault } from '../state/network-context-vault'
import { CapturedResourceAccessService } from '../../integrations/captured-resource-access'
import { PageProbeCaptureAdapter } from './page-probe'

describe('network.probe-store-handoff', () => {
  it('retains worker links for their observed document without granting replay', () => {
    const store = new ResourceStateStore()
    const binding = store.registerTab({ tabId: 'sw-tab', webContentsId: 23, pageUrl: 'https://site.test' })!.binding
    const observed = { url: 'https://site.test/offline.mp4' }
    const adapter = new PageProbeCaptureAdapter({ binding, store, emitChange: () => {} })
    expect(adapter.captureDocumentTiming(observed).decision).toBe('capture-disabled')
    store.setCaptureMode(binding.tabId, 'network')
    const result = adapter.captureDocumentTiming(observed)
    expect(result.resource).toMatchObject({ ...observed, source: 'probe', resourceType: 'service-worker' })
    expect(adapter.captureDocumentTiming(observed).resource?.id).toBe(result.resource?.id)
    expect(result.resource?.context).toBeUndefined()
    const access = new CapturedResourceAccessService({ store, vault: new NetworkContextVault(), fetch })
    expect(access.redeem({ tabId: binding.tabId, resourceId: result.resource!.id, purpose: 'resource-download' })).toBeNull()
    const passthrough = 'https://site.test/online.mp4'
    store.recordNetworkResource({ binding, metadata: { url: passthrough, kind: 'media' } })
    expect(adapter.captureDocumentTiming({ url: passthrough }).decision).toBe('duplicate')
    store.setCaptureMode(binding.tabId, 'deep')
    expect(adapter.capture({ ...observed, resourceKey: 'document-timing:fake' }).decision).toBe('invalid')
    expect(adapter.capture({ ...observed, resourceType: 'service-worker' }).decision).toBe('invalid')
    store.commitNavigation({ binding, pageUrl: 'https://site.test/another-page' })
    expect(adapter.captureDocumentTiming(observed).decision).toBe('stale-binding')
  })

  it('projects UMP progress only for the owning buffered track and waits for its disk writes', () => {
    const store = new ResourceStateStore()
    const binding = store.registerTab({ tabId: 'ump', webContentsId: 31, pageUrl: 'https://page.test' })!.binding
    store.setCaptureMode('ump', 'buffered')
    const adapter = new PageProbeCaptureAdapter({ binding, store, emitChange: () => {} })
    const payload = { url: 'mse://capturing/ump-track', resourceKey: 'mse-stream:ump-track', resourceType: 'mse-stream',
      mimeType: 'video/mp4', contentLength: 300, mseComplete: false, ump: { itag: 137, received: 1, total: 2 } }
    const first = adapter.capture(payload).resource!
    expect(first.ump).toMatchObject({ received: 1, total: 2 })
    store.updateMseWrite('ump', first.id, 'pending')
    const complete = { ...payload, mseComplete: true, ump: { ...payload.ump, received: 2 } }
    expect(adapter.capture(complete).resource).toMatchObject({ mseComplete: false, ump: { received: 2 } })
    store.updateMseWrite('ump', first.id, 'committed')
    expect(store.getOwnedResource('ump', first.id)?.mseComplete).toBe(true)
    store.commitNavigation({ binding, pageUrl: 'https://page.test/next' })
    expect(adapter.capture(complete).decision).toBe('stale-binding')
  })

  it('upserts stable probe resources only for the bound deep-capture document', () => {
    const changes: ResourceStateChange[] = []
    let resourceIndex = 0
    let now = 100
    const store = new ResourceStateStore({
      createResourceId: () => `resource-${++resourceIndex}`,
      now: () => now,
    })
    const registration = store.registerTab({
      pageUrl: 'https://page.example/watch',
      tabId: 'tab-1',
      webContentsId: 41,
    })!
    store.setCaptureMode('tab-1', 'deep')
    const adapter = new PageProbeCaptureAdapter({
      binding: registration.binding,
      emitChange: change => changes.push(change),
      now: () => now,
      store,
    })

    expect(adapter.capture({
      capturedAt: 9_999_999,
      contentLength: 512,
      ext: 'AVIF',
      kind: 'other',
      resourceKey: 'page-resource-1',
      resourceType: 'fetch',
      tabId: 'forged-tab',
      url: 'https://cdn.example/cover.avif',
    })).toMatchObject({
      decision: 'accepted',
      resource: {
        capturedAt: 100,
        ext: 'avif',
        id: 'resource-1',
        kind: 'image',
        source: 'probe',
        tabId: 'tab-1',
      },
    })
    expect(changes).toHaveLength(1)
    expect(JSON.stringify(changes[0])).not.toContain('page-resource-1')

    now = 200
    expect(adapter.capture({
      contentLength: 1_024,
      ext: 'avif',
      resourceKey: 'page-resource-1',
      url: 'https://cdn.example/cover-updated.avif',
    })).toMatchObject({
      decision: 'accepted',
      resource: {
        capturedAt: 200,
        contentLength: 1_024,
        id: 'resource-1',
        url: 'https://cdn.example/cover-updated.avif',
      },
    })
    expect(changes).toHaveLength(2)

    const nextNavigation = store.commitNavigation({
      binding: registration.binding,
      clearResources: false,
      pageUrl: 'https://page.example/next',
    })!
    expect(adapter.capture({
      resourceKey: 'stale-resource',
      url: 'https://cdn.example/stale.mp4',
    })).toMatchObject({ decision: 'stale-binding' })
    expect(changes).toHaveLength(2)

    const nextAdapter = new PageProbeCaptureAdapter({
      binding: nextNavigation.binding,
      emitChange: change => changes.push(change),
      now: () => now,
      store,
    })
    expect(nextAdapter.capture({
      kind: 'subtitle',
      resourceKey: 'page-resource-1',
      url: 'blob:https://page.example/new-subtitle',
    })).toMatchObject({
      decision: 'accepted',
      resource: {
        id: 'resource-2',
        kind: 'subtitle',
      },
    })

    expect(nextAdapter.capture({
      ext: 'vtt',
      resourceType: 'fetch',
      source: 'fetch',
      url: 'https://cdn.example/captions.vtt',
    })).toMatchObject({
      decision: 'accepted',
      resource: {
        id: 'resource-3',
        kind: 'subtitle',
      },
    })
    expect(nextAdapter.capture({
      ext: 'vtt',
      resourceType: 'fetch',
      source: 'fetch',
      url: 'https://cdn.example/captions.vtt',
    })).toMatchObject({
      decision: 'accepted',
      resource: { id: 'resource-3' },
    })

    store.setCaptureMode('tab-1', 'network')
    expect(nextAdapter.capture({
      resourceKey: 'network-mode-resource',
      url: 'https://cdn.example/ignored.mp4',
    })).toMatchObject({ decision: 'capture-disabled' })
    expect(nextAdapter.capture({
      resourceKey: '   ',
      url: 'https://cdn.example/invalid-explicit-key.mp4',
    })).toMatchObject({ decision: 'invalid' })
    expect(nextAdapter.capture({
      url: 'javascript:alert(1)',
    })).toMatchObject({ decision: 'invalid' })
    expect(changes).toHaveLength(5)
  })
})

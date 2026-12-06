import { describe, expect, it, vi } from 'vitest'

import { observeServiceWorkerResources } from './browser-service-worker-timing'

class Frame {
  isConnected = true
  constructor(public contentDocument: Document | null) {}
}

function timing(name: string, startTime: number) {
  return { name: `https://media.example/${name}`, startTime, workerStart: 1, responseStatus: 200, encodedBodySize: 10, contentType: 'video/mp4' }
}

function documentRealm(timeOrigin: number, frames: Frame[] = []) {
  const observers: Array<{ deliver: (rows: ReturnType<typeof timing>[]) => void; disconnect: ReturnType<typeof vi.fn> }> = []
  let load: ((event: unknown) => void) | undefined
  let hide: ((event: unknown) => void) | undefined
  const doc = {
    querySelectorAll: () => frames,
    addEventListener: (_event: 'load', listener: typeof load) => { load = listener },
    removeEventListener: (_event: 'load', listener: typeof load) => { if (load === listener) load = undefined },
    defaultView: {
      HTMLIFrameElement: Frame,
      performance: { timeOrigin },
      addEventListener: (_event: 'pagehide', listener: typeof hide) => { hide = listener },
      removeEventListener: (_event: 'pagehide', listener: typeof hide) => { if (hide === listener) hide = undefined },
      PerformanceObserver: class {
        readonly disconnect = vi.fn()
        constructor(callback: (list: { getEntries: () => unknown[] }) => void) {
          observers.push({ deliver: rows => callback({ getEntries: () => rows }), disconnect: this.disconnect })
        }
        observe(options: PerformanceObserverInit) { expect(options).toEqual({ type: 'resource', buffered: true }) }
      },
    },
  }
  return {
    document: doc as unknown as Document,
    observers,
    load: (target: Frame) => load?.({ target, isTrusted: true }),
    hide: () => hide?.({ isTrusted: true }),
    hasListeners: () => Boolean(load || hide),
  }
}

describe('document-owned Service Worker resource timings', () => {
  it('uses each frame clock and reports only successful worker responses delivered to that document', () => {
    const child = documentRealm(1040)
    const parent = documentRealm(1000, [new Frame(child.document), new Frame(null)])
    const report = vi.fn()
    const stop = observeServiceWorkerResources(parent.document, 1050, report)
    parent.observers[0].deliver([timing('old-top', 40), timing('top', 55)])
    child.observers[0].deliver([
      timing('old-child', 8), timing('child-at-threshold', 10),
      { ...timing('partial', 15), responseStatus: 206, encodedBodySize: 512 },
      { ...timing('network', 50), workerStart: 0 },
      { ...timing('failed', 50), responseStatus: 404 },
    ])
    expect(report.mock.calls.map(([rows]) => rows)).toEqual([
      [{ url: 'https://media.example/top', contentLength: 10, mimeType: 'video/mp4' }],
      [
        { url: 'https://media.example/child-at-threshold', contentLength: 10, mimeType: 'video/mp4' },
        { url: 'https://media.example/partial', contentLength: undefined, mimeType: 'video/mp4' },
      ],
    ])
    stop()
  })

  it('detaches old documents on frame navigation and filters the stopped interval on re-enable', () => {
    const old = documentRealm(2050)
    const fresh = documentRealm(2130)
    const frame = new Frame(old.document)
    const top = documentRealm(2000, [frame])
    const report = vi.fn()
    const stop = observeServiceWorkerResources(top.document, 2000, report)
    frame.isConnected = false
    old.observers[0].deliver([timing('disconnected', 99)])
    frame.isConnected = true
    frame.contentDocument = fresh.document
    top.load(frame)
    old.observers[0].deliver([timing('superseded', 100)])
    old.hide()
    expect(old.observers[0].disconnect).toHaveBeenCalledOnce()
    expect(old.hasListeners()).toBe(false)
    fresh.observers[0].deliver([timing('visible', 20)])
    stop()
    for (const realm of [top, fresh]) {
      expect(realm.observers[0].disconnect).toHaveBeenCalledOnce()
      expect(realm.hasListeners()).toBe(false)
    }
    fresh.observers[0].deliver([timing('queued-after-stop', 75)])
    const stopAgain = observeServiceWorkerResources(top.document, 2200, report)
    fresh.observers[1].deliver([timing('during-stop', 55), timing('resumed', 70)])
    expect(report.mock.calls.flatMap(([rows]) => rows.map((row: { url: string }) => row.url))).toEqual([
      'https://media.example/visible', 'https://media.example/resumed',
    ])
    stopAgain()
  })
})

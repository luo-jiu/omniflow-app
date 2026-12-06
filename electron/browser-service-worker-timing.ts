import type { DocumentTimingResource } from './service/embedded-browser/capture/adapters/service-worker-timing'

// The document is the attribution boundary. Same-origin embedded players have
// their own resource timeline. A worker shared by two tabs has no such boundary.
export function observeServiceWorkerResources(
  topDocument: Document, since: number, report: (rows: DocumentTimingResource[]) => void,
) {
  const observers = new Map<Document, () => void>()
  function observe(doc: Document, frame?: HTMLIFrameElement) {
    const view = doc.defaultView as (Window & typeof globalThis) | null
    if (!view || observers.has(doc)) return
    function observeFrame(element: HTMLIFrameElement) {
      const child = element.contentDocument
      if (child) observe(child, element)
    }
    const load = (event: Event) => {
      const target = event.target
      if (event.isTrusted && target instanceof view.HTMLIFrameElement) observeFrame(target)
    }
    const observer = new view.PerformanceObserver(list => {
      if (!observers.has(doc) || (frame && (!frame.isConnected || frame.contentDocument !== doc))) return
      const rows = (list.getEntries() as PerformanceResourceTiming[])
        .filter(entry => entry.workerStart > 0 && view.performance.timeOrigin + entry.startTime >= since
          && /^https?:\/\//i.test(entry.name) && (!entry.responseStatus || entry.responseStatus < 400))
        .map(entry => ({
          url: entry.name,
          mimeType: (entry as PerformanceResourceTiming & { contentType?: string }).contentType,
          // Resource Timing has no Content-Range. A partial response cannot establish the file size.
          contentLength: entry.responseStatus === 206 ? undefined : entry.encodedBodySize || undefined,
        }))
      for (let i = 0; i < rows.length; i += 64) report(rows.slice(i, i + 64))
    })
    const stop = () => {
      observer.disconnect()
      doc.removeEventListener('load', load, true)
      view.removeEventListener('pagehide', hide)
      observers.delete(doc)
    }
    const hide = (event: PageTransitionEvent) => { if (event.isTrusted) stop() }
    observers.set(doc, stop)
    observer.observe({ type: 'resource', buffered: true })
    view.addEventListener('pagehide', hide)
    doc.addEventListener('load', load, true)
    doc.querySelectorAll('iframe').forEach(observeFrame)
  }
  observe(topDocument)
  return () => { for (const stop of observers.values()) stop() }
}

import { randomUUID } from 'node:crypto'
import type { WebContents } from 'electron'

export interface DocumentTimingResource {
  url: string
  mimeType?: string
  contentLength?: number
}

// A service worker's private fetches have no Electron frame. Observe only the
// logical responses Chromium attributes to this particular client document.
export function bindServiceWorkerTiming(
  contents: WebContents,
  bindDocument: () => ((resource: DocumentTimingResource) => void) | null,
) {
  let enabledSince: number | null = null
  let token = ''
  let capture: ReturnType<typeof bindDocument> = null

  function notify() {
    capture = enabledSince === null ? null : bindDocument()
    token = capture ? randomUUID() : ''
    if (!contents.isDestroyed() && !contents.mainFrame.detached) {
      contents.mainFrame.send('browser-capture:timing-mode', token, enabledSince)
    }
  }
  contents.ipc.on('browser-capture:timing-ready', event => {
    if (event.senderFrame === contents.mainFrame && enabledSince !== null) notify()
  })
  contents.ipc.on('browser-capture:timing-rows', (event, reportedToken, rows) => {
    if (!token || token !== reportedToken || !capture || !Array.isArray(rows) || rows.length > 64
      || event.senderFrame !== contents.mainFrame || contents.mainFrame.detached) return
    for (const row of rows) {
      if (!row || typeof row.url !== 'string' || row.url.length > 65_536 || !/^https?:\/\//i.test(row.url)) continue
      capture({
        url: row.url,
        mimeType: typeof row.mimeType === 'string' ? row.mimeType.slice(0, 256) : undefined,
        contentLength: Number.isSafeInteger(row.contentLength) && row.contentLength > 0 ? row.contentLength : undefined,
      })
    }
  })
  return (enabled: boolean) => {
    if (enabled === (enabledSince !== null)) return
    enabledSince = enabled ? Date.now() : null
    notify()
  }
}

import type { WebContents } from 'electron'
import { withFaviconPageRequest } from './embedded-browser/favicon-page-requests'
import { fetchEmbeddedBrowserFaviconDataUrl, MAX_FAVICON_BYTES, readFaviconBlob } from './embeddedBrowserMainSupport'

const FAVICON_WORLD = 1005
const PAGE_ICON_LINKS = `Array.from(document.querySelectorAll('link[href]'))
  .filter(link => link.relList.contains('icon') || link.relList.contains('apple-touch-icon'))
  .filter(link => !link.media || matchMedia(link.media).matches)
  .map(link => link.href).slice(0, 16)`

// Chromium does the actual decoding, including ICO and SVG. Only decoded pixels
// travel back to the tab strip and its persistent cache.
async function readIconPixels(contents: WebContents, src: string) {
  if (contents.isDestroyed()) return ''
  const code = `(async () => {
    const image = new Image()
    image.src = ${JSON.stringify(src)}
    let timer
    try {
      await Promise.race([image.decode(), new Promise((_, reject) => {
        timer = setTimeout(reject, 3500)
      })])
      if (!image.naturalWidth || !image.naturalHeight) return ''
      const scale = Math.min(1, 64 / Math.max(image.naturalWidth, image.naturalHeight))
      const canvas = document.createElement('canvas')
      canvas.width = Math.max(1, Math.round(image.naturalWidth * scale))
      canvas.height = Math.max(1, Math.round(image.naturalHeight * scale))
      canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height)
      return canvas.toDataURL('image/png')
    } catch {
      return ''
    } finally {
      clearTimeout(timer)
    }
  })()`
  return await contents.executeJavaScriptInIsolatedWorld(FAVICON_WORLD, [{ code }]).catch(() => '') as string
}

// A site may serve its icon through a service worker or require the document's
// referrer. Let Chromium apply the real page policy for this same-origin retry.
async function fetchPageIcon(contents: WebContents, url: URL) {
  return withFaviconPageRequest(contents.id, url, async requestUrl => {
    const code = `(async () => {
      try {
        const response = await fetch(${JSON.stringify(requestUrl)}, {
          mode: 'same-origin', redirect: 'error', signal: AbortSignal.timeout(3500),
        })
        const blob = await (${readFaviconBlob.toString()})(response, ${MAX_FAVICON_BYTES})
        if (!blob) return ''
        return await new Promise(resolve => {
          const encoder = new FileReader()
          encoder.onload = () => resolve(encoder.result)
          encoder.onerror = () => resolve('')
          encoder.readAsDataURL(blob)
        })
      } catch {
        return ''
      }
    })()`
    return await contents.executeJavaScriptInIsolatedWorld(FAVICON_WORLD, [{ code }]).catch(() => '') as string
  })
}

async function resolveTabIcon(contents: WebContents, getOwner: () => WebContents | null, url: URL, page: URL) {
  if (url.protocol === 'blob:') return url.origin === page.origin ? readIconPixels(contents, url.href) : ''
  const network = url.protocol === 'http:' || url.protocol === 'https:'
  if (!network && !/^data:image\//i.test(url.href)) return ''
  let data = await fetchEmbeddedBrowserFaviconDataUrl(contents.session, url.href)
  if (!data && network && url.origin === page.origin && !contents.isDestroyed() && contents.getURL() === page.href) {
    data = await fetchPageIcon(contents, url)
  }
  const owner = getOwner()
  return data && owner && !owner.isDestroyed() ? readIconPixels(owner, data) : ''
}

export function bindEmbeddedBrowserTabFavicon(
  contents: WebContents,
  isCurrentView: () => boolean,
  getOwner: () => WebContents | null,
  publish: (source: string, pixels: string) => void,
  captureHistoryVisit?: () => ((pixels: string) => void) | undefined,
) {
  let revision = 0
  let nativeUrls: string[] = []
  let pageLinks: string[] = []
  let resolved = ''
  let pending = new Map<string, Promise<string>>()

  function reset() {
    revision++
    nativeUrls = []
    pageLinks = []
    resolved = ''
    pending = new Map()
  }

  async function resolveCandidates(updateHistory = captureHistoryVisit?.()) {
    if (!isCurrentView()) return
    const page = URL.parse(contents.getURL())
    if (!page || !['https:', 'http:'].includes(page.protocol)) return
    const current = ++revision
    const candidates = new Set([...nativeUrls, ...pageLinks, new URL('/favicon.ico', page).href])
    const requests = pending
    for (const candidate of candidates) {
      const url = URL.parse(candidate, page)
      if (!url) continue
      if (resolved === url.href) return
      let request = requests.get(url.href)
      if (!request) {
        request = resolveTabIcon(contents, getOwner, url, page).catch(() => '')
        requests.set(url.href, request)
        void request.finally(() => requests.delete(url.href))
      }
      const pixels = await request
      if (current !== revision || !isCurrentView()) return
      if (pixels) {
        resolved = url.href
        updateHistory?.(pixels)
        publish(url.href, pixels)
        return
      }
    }
  }

  contents.on('page-favicon-updated', (_event, urls) => {
    if (!isCurrentView()) return
    nativeUrls = urls.slice(0, 16)
    void resolveCandidates()
  })
  contents.on('did-finish-load', async () => {
    if (!isCurrentView() || resolved || !/^https?:\/\//i.test(contents.getURL())) return
    const document = pending
    const updateHistory = captureHistoryVisit?.()
    const links = await contents.executeJavaScriptInIsolatedWorld(FAVICON_WORLD, [{ code: PAGE_ICON_LINKS }]).catch(() => [])
    if (document !== pending || !isCurrentView() || resolved) return
    pageLinks = Array.isArray(links) ? links.filter(link => typeof link === 'string') : []
    void resolveCandidates(updateHistory)
  })
  return reset
}

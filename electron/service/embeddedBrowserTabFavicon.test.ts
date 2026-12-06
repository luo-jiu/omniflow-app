import { EventEmitter } from 'node:events'
import { session, type Session, type WebContents } from 'electron'
import { describe, expect, it, vi } from 'vitest'
import { isFaviconPageRequest } from './embedded-browser/favicon-page-requests'
import { bindEmbeddedBrowserTabFavicon } from './embeddedBrowserTabFavicon'
import { resolveEmbeddedBrowserBookmarkFavicon } from './embeddedBrowserMainSupport'

vi.mock('electron', () => ({ app: { getPath: () => '/tmp' }, session: { fromPartition: vi.fn() } }))

const pageUrl = 'https://example.com/library/index.html'
const validIcon = 'https://example.com/artwork.png'
const pixels = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGOoDn0GAAMFAbfIV9e+AAAAAElFTkSuQmCC'
const pngResponse = () => new Response(Buffer.from(pixels.split(',')[1], 'base64'), { headers: { 'Content-Type': 'image/png' } })

function createContents(id: number) {
  return Object.assign(new EventEmitter(), {
    id,
    getURL: vi.fn(() => pageUrl),
    isDestroyed: vi.fn(() => false),
    executeJavaScriptInIsolatedWorld: vi.fn<(_world: number, scripts: { code: string }[]) => Promise<unknown>>()
      .mockResolvedValue(''),
    session: { fetch: vi.fn<typeof fetch>().mockImplementation(async () => new Response(null, { status: 404 })) },
  })
}

function createFixture() {
  const page = createContents(11)
  const owner = createContents(12)
  const publish = vi.fn()
  const reset = bindEmbeddedBrowserTabFavicon(
    page as unknown as WebContents,
    () => !page.isDestroyed(),
    () => owner as unknown as WebContents,
    publish,
  )
  return { page, owner, publish, reset }
}

const settle = () => new Promise<void>(resolve => setImmediate(resolve))

describe('bookmark favicon requests', () => {
  it('honors the image type and size checks for saved inline icons', async () => {
    for (const iconUrl of ['data:text/plain,invalid', 'data:image/png,' + 'a'.repeat(1500000)]) {
      expect(await resolveEmbeddedBrowserBookmarkFavicon({ iconUrl })).toEqual({ dataUrl: '', iconUrl: '' })
    }
    expect(await resolveEmbeddedBrowserBookmarkFavicon({ iconUrl: pixels })).toEqual({ dataUrl: pixels, iconUrl: '' })
  })

  it('uses the saved icon directly without downloading the bookmarked page', async () => {
    const fetchIcon = vi.fn<typeof fetch>().mockResolvedValue(pngResponse())
    vi.mocked(session.fromPartition).mockReturnValue({ fetch: fetchIcon } as unknown as Session)
    expect(await resolveEmbeddedBrowserBookmarkFavicon({ iconUrl: validIcon, pageUrl })).toEqual({ dataUrl: pixels, iconUrl: validIcon })
    expect(fetchIcon.mock.calls.map(([url]) => url)).toEqual([validIcon])
  })

  it('continues to the origin icon when the page body times out during discovery', async () => {
    const deadline = new AbortController()
    const timeout = vi.spyOn(AbortSignal, 'timeout').mockReturnValue(deadline.signal)
    const fetchIcon = vi.fn<typeof fetch>().mockImplementation(async (url, options) => {
      if (url !== pageUrl) return pngResponse()
      return new Response(new ReadableStream({ start(controller) {
        options?.signal?.addEventListener('abort', () => controller.error(new Error('page timed out')))
      } }), { headers: { 'Content-Type': 'text/html' } })
    })
    vi.mocked(session.fromPartition).mockReturnValue({ fetch: fetchIcon } as unknown as Session)
    try {
      const pending = resolveEmbeddedBrowserBookmarkFavicon({ pageUrl })
      await settle()
      deadline.abort()
      expect(await pending).toEqual({ dataUrl: pixels, iconUrl: 'https://example.com/favicon.ico' })
      expect(timeout).toHaveBeenCalledWith(5000)
    } finally {
      timeout.mockRestore()
    }
  })
})

describe('embedded browser tab favicons', () => {
  it('skips an HTML response and an undecodable image before publishing a valid candidate', async () => {
    const { page, owner, publish } = createFixture()
    const broken = 'https://cdn.example.net/error.ico'
    const corrupt = 'https://cdn.example.net/corrupt.png'
    page.session.fetch
      .mockResolvedValueOnce(new Response('<html></html>', { headers: { 'Content-Type': 'text/html' } }))
      .mockResolvedValueOnce(new Response('broken image', { headers: { 'Content-Type': 'image/png' } }))
      .mockResolvedValueOnce(pngResponse())
    owner.executeJavaScriptInIsolatedWorld.mockResolvedValueOnce('').mockResolvedValueOnce(pixels)

    page.emit('page-favicon-updated', {}, [broken, corrupt, validIcon])
    await settle()

    expect(page.session.fetch.mock.calls.map(([url]) => url)).toEqual([broken, corrupt, validIcon])
    expect(page.executeJavaScriptInIsolatedWorld).not.toHaveBeenCalled()
    expect(owner.executeJavaScriptInIsolatedWorld).toHaveBeenCalledTimes(2)
    expect(publish.mock.calls).toEqual([[validIcon, pixels]])
  })

  it.each([
    { name: 'live document declaration', links: ['../artwork.png'], expected: validIcon },
    { name: 'default site icon', links: [], expected: 'https://example.com/favicon.ico' },
  ])('recovers from a missing native event using the $name', async ({ links, expected }) => {
    const { page, owner, publish } = createFixture()
    page.executeJavaScriptInIsolatedWorld.mockResolvedValueOnce(links)
    page.session.fetch.mockResolvedValueOnce(pngResponse())
    owner.executeJavaScriptInIsolatedWorld.mockResolvedValueOnce(pixels)
    page.emit('did-finish-load')
    await settle()
    expect(page.executeJavaScriptInIsolatedWorld).toHaveBeenCalledTimes(1)
    expect(page.session.fetch.mock.calls.map(([url]) => url)).toEqual([expected])
    expect(publish.mock.calls).toEqual([[expected, pixels]])
  })

  it.each([
    'https://example.com/image.svg',
    'https://cdn.example.net/image.svg',
    'http://cdn.example.net/image.svg',
  ])('uses the native session for %s so favicon work creates no page image request', async source => {
    const { page, owner, publish } = createFixture()
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16"/>'
    const encoded = 'data:image/svg+xml;base64,' + Buffer.from(svg).toString('base64')
    page.session.fetch.mockResolvedValueOnce(new Response(svg, { headers: { 'Content-Type': 'image/svg+xml' } }))
    owner.executeJavaScriptInIsolatedWorld.mockResolvedValueOnce(pixels)
    page.emit('page-favicon-updated', {}, [source])
    await settle()
    expect(page.session.fetch.mock.calls.map(([url]) => url)).toEqual([source])
    expect(page.executeJavaScriptInIsolatedWorld).not.toHaveBeenCalled()
    expect(owner.executeJavaScriptInIsolatedWorld.mock.calls[0][1][0].code).toContain(encoded)
    expect(publish.mock.calls).toEqual([[source, pixels]])
  })

  it('reads only page-owned blobs in the page and skips unrelated blob origins', async () => {
    const { page, owner, publish } = createFixture()
    const blob = 'blob:https://example.com/93fea7df-c259-4bbe-905c-8bfb9c525275'
    const unrelated = blob.replace('example.com', 'another.example')
    page.executeJavaScriptInIsolatedWorld.mockResolvedValueOnce(pixels)
    page.emit('page-favicon-updated', {}, [unrelated, blob])
    await settle()
    expect(page.executeJavaScriptInIsolatedWorld).toHaveBeenCalledTimes(1)
    expect(page.executeJavaScriptInIsolatedWorld.mock.calls[0][1][0].code).toContain(blob)
    expect(page.session.fetch).not.toHaveBeenCalled()
    expect(owner.executeJavaScriptInIsolatedWorld).not.toHaveBeenCalled()
    expect(publish.mock.calls).toEqual([[blob, pixels]])
  })

  it('excludes only the scoped same-origin retry while a protected icon is fetched', async () => {
    const { page, owner, publish } = createFixture()
    page.session.fetch.mockResolvedValueOnce(new Response(null, { status: 403 }))
    let finish!: (data: string) => void
    page.executeJavaScriptInIsolatedWorld.mockReturnValueOnce(new Promise(resolve => { finish = resolve }))
    owner.executeJavaScriptInIsolatedWorld.mockResolvedValueOnce(pixels)
    page.emit('page-favicon-updated', {}, [validIcon])
    await settle()
    const script = page.executeJavaScriptInIsolatedWorld.mock.calls[0][1][0].code
    const retryUrl = new URL(script.match(/fetch\("(https:[^"]+)"/)?.[1] ?? '')
    expect(retryUrl.origin + retryUrl.pathname).toBe(validIcon)
    expect(isFaviconPageRequest(page.id, retryUrl.href)).toBe(true)
    expect(isFaviconPageRequest(page.id, validIcon)).toBe(false)
    expect(isFaviconPageRequest(owner.id, retryUrl.href)).toBe(false)
    finish(pixels)
    await settle()
    expect(isFaviconPageRequest(page.id, retryUrl.href)).toBe(false)
    expect(publish.mock.calls).toEqual([[validIcon, pixels]])
  })

  it.each(['navigation', 'close'])('ignores a late decode after %s', async change => {
    const { page, owner, publish, reset } = createFixture()
    let finish!: (value: string) => void
    page.session.fetch.mockResolvedValueOnce(pngResponse())
    owner.executeJavaScriptInIsolatedWorld.mockReturnValueOnce(new Promise(resolve => { finish = resolve }))
    page.emit('page-favicon-updated', {}, [validIcon])
    await settle()
    expect(owner.executeJavaScriptInIsolatedWorld).toHaveBeenCalledTimes(1)
    if (change === 'navigation') reset()
    else page.isDestroyed.mockReturnValue(true)
    finish(pixels)
    await settle()
    expect(publish).not.toHaveBeenCalled()
  })

  it('discards the previous document’s links when navigation wins the DOM lookup race', async () => {
    const { page, publish, reset } = createFixture()
    let finish!: (links: string[]) => void
    page.executeJavaScriptInIsolatedWorld.mockReturnValueOnce(new Promise(resolve => { finish = resolve }))
    page.emit('did-finish-load')
    reset()
    finish([validIcon])
    await settle()
    expect(page.executeJavaScriptInIsolatedWorld).toHaveBeenCalledTimes(1)
    expect(publish).not.toHaveBeenCalled()
  })
})

import { describe, expect, it, vi } from 'vitest'
import { fetchUncapturedHlsPreviewUrl, HlsPreviewSessions } from './hls-preview'

const root = 'https://video.test/playlist'
const base = 'https://cdn.test/media/'
const master = '#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=400000,RESOLUTION=640x360\nlow.m3u8'
const media = '#EXTM3U\n#EXT-X-TARGETDURATION:5\n#EXT-X-KEY:METHOD=AES-128,URI="key"\n#EXTINF:5,\n#EXT-X-BYTERANGE:3@1\nfile\n#EXT-X-ENDLIST'

describe('on-demand HLS preview sessions', () => {
  it('admits only server-declared descendants of this capture and resolves relative URIs after a redirect', async () => {
    const host = new HlsPreviewSessions()
    let isCurrent = true
    const fetch = vi.fn(async (url: string, init: RequestInit) => {
      expect(init.signal?.aborted).toBe(false)
      const response = new Response(url === root ? master : url.endsWith('m3u8') ? media : '012345')
      if (url === root) Object.defineProperty(response, 'url', { value: base + 'master' })
      return response
    })
    const { sessionId } = host.open('A', root, fetch, () => isCurrent)
    const read = (url: string, extra: Record<string, number> = {}) =>
      host.read('A', { sessionId, requestId: 'probe', url, ...extra })
    await expect(read(base + 'low.m3u8')).rejects.toThrow('INVALID_SELECTION')
    await read(root)
    await expect(read(base + 'low.m3u8?private=true')).rejects.toThrow('INVALID_SELECTION')
    await read(base + 'low.m3u8')
    await expect(read('file:///etc/hosts')).rejects.toThrow('INVALID_SELECTION')
    await expect(read(base + 'file', { rangeStart: -1, rangeEnd: 3 })).rejects.toThrow('INVALID_RANGE')
    expect(new TextDecoder().decode((await read(base + 'file', { rangeStart: 1, rangeEnd: 4 })).bytes)).toBe('123')
    expect(new Headers(fetch.mock.calls.at(-1)?.[1].headers).get('range')).toBe('bytes=1-3')
    expect((await read(base + 'key')).status).toBe(200)
    await expect(host.read('B', { url: root, sessionId, requestId: 'x' })).rejects.toThrow('EXPIRED')
    isCurrent = false
    await expect(read(base + 'key')).rejects.toThrow('EXPIRED')
    expect(fetch).toHaveBeenCalledTimes(4)
  })

  it('cancels in-flight work and rejects expired sessions without closing a newer resource', async () => {
    const host = new HlsPreviewSessions()
    const read = vi.fn((_url: string, init: RequestInit) => new Promise<Response>((_, reject) => {
      init.signal!.addEventListener('abort', () => reject(Error('aborted')), { once: true })
    }))
    const first = host.open('A', root, read, () => true)
    const task = host.read('A', { ...first, requestId: 'active' })
    const next = host.open('A', root, async () => new Response(master), () => true)
    host.release('A', first.sessionId)
    await expect(task).rejects.toThrow('aborted')
    await expect(host.read('A', { ...first, requestId: 'late' })).rejects.toThrow('EXPIRED')
    expect((await host.read('A', { ...next, requestId: 'ok' })).status).toBe(200)
  })

  it('sends only the byte range to an uncaptured child and validates every redirect before following it', async () => {
    const fetch = vi.fn(async (url: string, init: RequestInit) => {
      expect(init.credentials).toBe('omit')
      expect(init.redirect).toBe('manual')
      expect([...new Headers(init.headers)]).toEqual([['range', 'bytes=1-8']])
      return new Response(null, { status: 302, headers: { Location: url === root ? base + 'child' : 'file:///tmp/test' } })
    })
    await expect(fetchUncapturedHlsPreviewUrl(root, {
      headers: { Cookie: 'private', Authorization: 'private', Range: 'bytes=1-8' },
    }, fetch)).rejects.toThrow('INVALID_SELECTION')
    expect(fetch.mock.calls.map(([url]) => url)).toEqual([root, base + 'child'])
  })
})

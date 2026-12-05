import { execFileSync } from 'node:child_process'
import { createCipheriv } from 'node:crypto'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { resolveDesktopFfmpegPath, resolveDesktopFfprobePath } from '../../../platform/mediaExecutable'
import { probeCapturedVideoSize } from './captured-video-size'

const url = 'https://example.test/playlist'
const signal = new AbortController().signal
const playlist = true
const [ffmpeg, ffprobe] = await Promise.all([resolveDesktopFfmpegPath(), resolveDesktopFfprobePath()])

describe('bounded capture list resolution', () => {
  it('selects the highest declared resolution without reading any media', async () => {
    const fetch = vi.fn(async () => new Response('#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=1,RESOLUTION=640x360\na\n#EXT-X-STREAM-INF:BANDWIDTH=2,RESOLUTION=1280x720\nb'))
    expect(await probeCapturedVideoSize({ fetch, signal, url, playlist })).toEqual({ width: 1280, height: 720 })
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it('follows the top bandwidth when dimensions are absent, resolving the media byte range from the redirected manifest', async () => {
    const fetch = vi.fn(async (target: string, init: RequestInit) => {
      if (target === url) {
        const response = new Response('#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=1\na\n#EXT-X-STREAM-INF:BANDWIDTH=2\nb')
        Object.defineProperty(response, 'url', { value: 'https://cdn.test/master' })
        return response
      }
      if (target === 'https://cdn.test/b') return new Response('#EXTM3U\n#EXT-X-TARGETDURATION:8\n#EXTINF:8,\n#EXT-X-BYTERANGE:2@7\nsegments')
      expect(target).toBe('https://cdn.test/segments')
      expect(new Headers(init.headers).get('Range')).toBe('bytes=7-8')
      return new Response(new Uint8Array([1, 2]), { status: 206, headers: { 'Content-Range': 'bytes 7-8/15' } })
    })
    const probe = vi.fn(async (bytes: Buffer) => {
      expect([...bytes]).toEqual([1, 2])
      return { width: 854, height: 480 }
    })
    expect(await probeCapturedVideoSize({ fetch, signal, url, playlist, probe })).toEqual({ width: 854, height: 480 })
    expect(fetch).toHaveBeenCalledTimes(3)
    expect(probe).toHaveBeenCalledOnce()
  })

  it('stops an ignored range at the sample limit and never uses wrong-offset bytes', async () => {
    const cancel = vi.fn()
    const probe = vi.fn(async () => null)
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) { controller.enqueue(new Uint8Array(64 * 1024)) }, cancel,
    })
    await probeCapturedVideoSize({ url, signal, playlist: false, probe, fetch: async () => new Response(stream) })
    expect(cancel).toHaveBeenCalledOnce()
    expect(probe).toHaveBeenCalledWith(expect.objectContaining({ length: 256 * 1024 }), expect.anything())
    probe.mockClear()
    const fetch = vi.fn(async (target: string) => target === url
      ? new Response('#EXTM3U\n#EXT-X-TARGETDURATION:8\n#EXTINF:8,\n#EXT-X-BYTERANGE:2@7\nsegments') : new Response('some bytes'))
    expect(await probeCapturedVideoSize({ url, signal, playlist, probe, fetch })).toBeNull()
    expect(probe).not.toHaveBeenCalled()
  })

  it('reads track dimensions from the received prefix of a much larger movie index', async () => {
    const box = (type: string, data: Buffer, size = data.length + 8) => {
      const header = Buffer.alloc(8)
      header.writeUInt32BE(size)
      header.write(type, 4)
      return Buffer.concat([header, data])
    }
    const header = Buffer.alloc(84)
    header.writeUInt32BE(1920 * 65536, 76)
    header.writeUInt32BE(1080 * 65536, 80)
    const handler = Buffer.alloc(24)
    handler.write('vide', 8)
    // Only the first bytes of a long moov/trak/mdia are available; stbl extends beyond the probe.
    const media = box('mdia', Buffer.concat([box('hdlr', handler), box('minf', Buffer.alloc(0), 800000)]), 800040)
    const track = box('trak', Buffer.concat([box('tkhd', header), media]), 800140)
    const movie = box('moov', track, 800148)
    const fetch = vi.fn(async () => new Response(Uint8Array.from(movie)))
    expect(await probeCapturedVideoSize({ url, signal, fetch, playlist: false })).toEqual({ width: 1920, height: 1080 })
    expect(fetch).toHaveBeenCalledOnce()
  })

  it('stops when cancelled and skips unsupported encryption or local playlist descendants', async () => {
    const abort = new AbortController()
    const pending = probeCapturedVideoSize({ url, signal: abort.signal, playlist, fetch: async (_target, init) =>
      new Promise<Response>((_ok, reject) => init.signal!.addEventListener('abort', () => reject(init.signal!.reason), { once: true })) })
    abort.abort()
    expect(await pending).toBeNull()
    for (const text of [
      '#EXTM3U\n#EXT-X-TARGETDURATION:8\n#EXT-X-KEY:METHOD=SAMPLE-AES,URI="key"\n#EXTINF:8,\nvideo.ts',
      '#EXTM3U\n#EXT-X-TARGETDURATION:8\n#EXTINF:8,\nfile:///private/file.ts',
    ]) {
      const fetch = vi.fn(async () => new Response(text))
      expect(await probeCapturedVideoSize({ url, signal, playlist, fetch })).toBeNull()
      expect(fetch).toHaveBeenCalledOnce()
    }
  })

  it.skipIf(!ffmpeg || !ffprobe)('reads real TS, AES-128 TS, fMP4 initialization and tail-moov MP4 without starting a player', async () => {
    const base = ['-v', 'error', '-f', 'lavfi', '-i', 'color=size=854x480:rate=1', '-frames:v', '1']
    const ts = execFileSync(ffmpeg!, [...base, '-c:v', 'mpeg2video', '-f', 'mpegts', 'pipe:1'])
    const fmp4 = execFileSync(ffmpeg!, [...base, '-c:v', 'mpeg4', '-movflags', 'frag_keyframe+empty_moov', '-f', 'mp4', 'pipe:1'])
    const initialization = fmp4.subarray(0, fmp4.indexOf('moof') - 4)
    const key = Buffer.from('1234567890123456')
    const cipher = createCipheriv('aes-128-cbc', key, Buffer.alloc(16))
    const encrypted = Buffer.concat([cipher.update(ts), cipher.final()])
    const size = { width: 854, height: 480 }
    for (const [header, media] of [
      ['', ts], ['#EXT-X-KEY:METHOD=AES-128,URI="key"\n', encrypted], ['#EXT-X-MAP:URI="media"\n', initialization],
    ] as const) {
      const fetch = async (target: string) => target === url
        ? new Response('#EXTM3U\n#EXT-X-TARGETDURATION:8\n' + header + '#EXTINF:1,\nmedia\n#EXT-X-ENDLIST')
        : new Response(Uint8Array.from(target.endsWith('/key') ? key : media))
      expect(await probeCapturedVideoSize({ url, signal, playlist, fetch }), header || 'plaintext TS').toEqual(size)
    }

    const temp = await mkdtemp(join(tmpdir(), 'omniflow-size-'))
    try {
      const file = join(temp, 'movie.mp4')
      execFileSync(ffmpeg!, ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=854x480:rate=15',
        '-t', '2', '-c:v', 'mpeg4', '-q:v', '2', file])
      const mp4 = await readFile(file)
      expect(mp4.indexOf('moov')).toBeGreaterThan(256 * 1024)
      const fetch = vi.fn(async (_url: string, init: RequestInit) => {
        const [, start, end] = /^bytes=(\d+)-(\d+)$/.exec(new Headers(init.headers).get('Range')!)!
        const last = Math.min(Number(end), mp4.length - 1)
        return new Response(Uint8Array.from(mp4.subarray(Number(start), last + 1)), {
          status: 206, headers: { 'Content-Range': `bytes ${start}-${last}/${mp4.length}` },
        })
      })
      expect(await probeCapturedVideoSize({ url, signal, playlist: false, fetch })).toEqual(size)
      expect(fetch).toHaveBeenCalledTimes(2)
    } finally {
      await rm(temp, { recursive: true, force: true })
    }
  })
})

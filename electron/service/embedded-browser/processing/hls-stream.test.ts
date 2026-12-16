import { spawnSync } from 'node:child_process'
import { createCipheriv } from 'node:crypto'

import { describe, expect, it, vi } from 'vitest'

import { resolveDesktopFfmpegPath, resolveDesktopFfprobePath } from '../../../platform/mediaExecutable'
import { createHlsDefaultIv } from '../cat-catch-port/hls/decrypt'
import { parseHlsManifest } from '../cat-catch-port/hls/parser'
import { createHlsDownloadPlan } from '../cat-catch-port/hls/plan'
import { createHlsStream } from './hls-stream'
import { HlsStagingRequired } from './hls-stream-fallback'
import type { HlsStreamOptions } from './hls-stream-input'
import { defaultProcessingTaskRegistry } from './task-registry'

const ffmpegPath = await resolveDesktopFfmpegPath()
const ffprobePath = await resolveDesktopFfprobePath()
const manifestUrl = 'https://cdn.example/video/playlist.m3u8'
function playlist(lines: string) {
  const text = '#EXTM3U\n#EXT-X-TARGETDURATION:2\n' + lines + '\n#EXT-X-ENDLIST'
  return createHlsDownloadPlan({
    manifest: parseHlsManifest({ text, baseUrl: manifestUrl }),
    headers: { Accept: 'video/*' }, manifestUrl,
  })
}
function options(overrides: Partial<HlsStreamOptions> = {}): HlsStreamOptions {
  return {
    plan: playlist('#EXTINF:1,\nmedia.ts'),
    fetch: async () => { throw new Error('unexpected request') },
    signal: new AbortController().signal,
    ffmpegPath: ffmpegPath || 'unused-ffmpeg',
    memoryBudgetBytes: 16 * 1024 * 1024,
    maxRetries: 0,
    ...overrides,
  }
}

describe('streaming HLS policy', () => {
  it('hands off live, unsupported, non-web, discontinuous, changing MAP and oversized plans without doing work', () => {
    const fetch = vi.fn()
    const source = options({ fetch })
    for (const plan of [
      { ...source.plan, isLive: true },
      { ...source.plan, partCount: 1 },
      playlist('#EXTINF:1,\nfile:///bad.ts'),
      playlist('#EXTINF:1,\na.ts\n#EXT-X-DISCONTINUITY\n#EXTINF:1,\nb.ts'),
      playlist('#EXT-X-KEY:METHOD=SAMPLE-AES,URI="key"\n#EXTINF:1,\nmedia.ts'),
      playlist('#EXT-X-MAP:URI="i.mp4"\n#EXTINF:1,\na.m4s\n#EXT-X-MAP:URI="j.mp4"\n#EXTINF:1,\nb.m4s'),
      playlist('#EXT-X-BYTERANGE:25000000@0\n#EXTINF:1,\nmedia.ts'),
    ]) expect(createHlsStream({ ...source, plan })).toBeUndefined()
    expect(createHlsStream({ ...source, memoryBudgetBytes: 1 })).toBeUndefined()
    expect(fetch).not.toHaveBeenCalled()
  })

  it('does nothing until pulled and cancels a stalled response body without launching FFmpeg', async () => {
    const cancel = vi.fn()
    const fetch = vi.fn(async () => new Response(new ReadableStream({ cancel })))
    const initial = defaultProcessingTaskRegistry.size
    const reader = createHlsStream(options({ fetch }))!.getReader()
    await new Promise(resolve => setImmediate(resolve))
    expect(fetch).not.toHaveBeenCalled()
    expect(defaultProcessingTaskRegistry.size).toBe(initial)
    const pending = reader.read()
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(1))
    await reader.cancel()
    expect(await pending).toMatchObject({ done: true })
    expect(cancel).toHaveBeenCalledOnce()
    expect(defaultProcessingTaskRegistry.size).toBe(initial)
  })

  it.each([
    ['ignored range', () => new Response('invalid')],
    ['invalid range', () => new Response('bad', { status: 206, headers: { 'Content-Range': 'bytes 1-3/55' } })],
    ['access denied', () => new Response(null, { status: 403 })],
    ['nested playlist', () => new Response('#EXTM3U\nfile:///unexpected\n')],
  ] as const)('propagates %s without publishing bytes', async (_name, response) => {
    const source = options({ fetch: async () => response() })
    if (_name.includes('range')) source.plan = playlist('#EXT-X-BYTERANGE:3@10\n#EXTINF:1,\nmedia.ts')
    await expect(createHlsStream(source)!.getReader().read()).rejects.toThrow('HLS_INCOMPLETE')
  })

  it('cancels oversized responses before buffering', async () => {
    const cancel = vi.fn()
    const fetch = async () => new Response(new ReadableStream({ cancel }), { headers: { 'Content-Length': '25000000' } })
    await expect(createHlsStream(options({ fetch }))!.getReader().read()).rejects.toThrow('HLS_STREAM_FRAGMENT_TOO_LARGE')
    expect(cancel).toHaveBeenCalledOnce()
  })

  it('times out and cancels a late response even if the request adapter ignores abort', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    try {
      let resolve!: (response: Response) => void
      const fetch = vi.fn(async () => new Promise<Response>(done => { resolve = done }))
      const reader = createHlsStream(options({ fetch }))!.getReader()
      const result = expect(reader.read()).rejects.toThrow('HLS_STREAM_TIMEOUT')
      await vi.advanceTimersByTimeAsync(60_001)
      await result
      const cancel = vi.fn()
      resolve(new Response(new ReadableStream({ cancel })))
      await new Promise(done => setImmediate(done))
      expect(cancel).toHaveBeenCalledOnce()
    } finally {
      vi.useRealTimers()
    }
  })

  it('times out only after the bytes stop arriving, even if downloading a single segment takes longer', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    try {
      let body!: ReadableStreamDefaultController<Uint8Array>
      const cancel = vi.fn()
      const fetch = async () => new Response(new ReadableStream<Uint8Array>({
        start(controller) { body = controller },
        cancel,
      }))
      const reader = createHlsStream(options({ fetch }))!.getReader()
      const result = expect(reader.read()).rejects.toThrow('HLS_STREAM_TIMEOUT')
      for (let chunk = 0; chunk < 3; chunk++) {
        await vi.advanceTimersByTimeAsync(55_000)
        expect(cancel).not.toHaveBeenCalled()
        body.enqueue(Uint8Array.of(0x47))
      }
      await vi.advanceTimersByTimeAsync(60_001)
      await result
      expect(cancel).toHaveBeenCalledOnce()
    } finally {
      vi.useRealTimers()
    }
  })

  it('aborts a sibling track that is still waiting for its response', async () => {
    const audioPlan = playlist('#EXTINF:1,\naudio.aac')
    const cancel = vi.fn()
    const fetch = async (url: string) => url.endsWith('.aac')
      ? new Response(new ReadableStream({ cancel }))
      : new Response(null, { status: 403 })
    const stream = createHlsStream(options({ fetch, audioPlan }))!
    await expect(stream.getReader().read()).rejects.toThrow('HLS_INCOMPLETE')
    expect(cancel).toHaveBeenCalledOnce()
  })
})

function generate(format: 'adts' | 'mp4' | 'mpegts', duration = 2, emptyAudio = false) {
  const video = ['-f', 'lavfi', '-i', `testsrc2=size=320x180:rate=25:duration=${duration}`]
  const audio = ['-f', 'lavfi', '-i', `sine=frequency=440:sample_rate=44100:duration=${duration}`]
  const result = spawnSync(ffmpegPath!, [
    '-v', 'error', ...format === 'adts' ? [] : video, ...format === 'mp4' && !emptyAudio ? [] : audio,
    ...emptyAudio ? ['-af', 'atrim=end=0'] : [],
    '-c:v', 'libx264', '-preset', 'ultrafast', '-g', '25', '-c:a', 'aac',
    ...format === 'mp4' ? ['-movflags', '+empty_moov+default_base_moof+frag_keyframe'] : [],
    '-f', format, 'pipe:1',
  ], { timeout: 10_000, maxBuffer: 16 * 1024 * 1024 })
  expect(result.status, result.stderr.toString()).toBe(0)
  return result.stdout
}

async function expectMuxed(stream: ReadableStream<Uint8Array>, expectedCodecs = ['h264', 'aac']) {
  const input = Buffer.from(await new Response(stream).arrayBuffer())
  expect(input.includes('moof')).toBe(true)
  const probe = spawnSync(ffprobePath!, [
    '-v', 'error', '-count_packets', '-show_entries', 'stream=codec_name,nb_read_packets', '-of', 'json', '-i', 'pipe:0',
  ], { input, timeout: 10_000 })
  expect(probe.status, probe.stderr.toString()).toBe(0)
  const streams: { codec_name: string; nb_read_packets?: string }[] = JSON.parse(probe.stdout.toString()).streams
  expect(streams.map(item => item.codec_name)).toEqual(expectedCodecs)
  for (const item of streams) expect(Number(item.nb_read_packets)).toBeGreaterThan(0)
  const decode = spawnSync(ffmpegPath!, [
    '-v', 'error', '-xerror', '-i', 'pipe:0', '-f', 'null', '-',
  ], { input, timeout: 10_000 })
  expect(decode.status, decode.stderr.toString()).toBe(0)
}

describe.skipIf(!ffmpegPath || !ffprobePath)('streaming HLS real FFmpeg', () => {
  function videoStream(emptyAudio: boolean) {
    const source = generate('mp4', 2, emptyAudio)
    const offset = source.indexOf('moof') - 4
    expect(offset).toBeGreaterThan(0)
    return createHlsStream(options({
      plan: playlist('#EXT-X-MAP:URI="init.mp4"\n#EXTINF:2,\npart.m4s'),
      fetch: async url => new Response(url.endsWith('init.mp4') ? source.subarray(0, offset) : source.subarray(offset)),
    }))!
  }

  it('keeps legitimate video-only and audio-only sources', async () => {
    await expectMuxed(videoStream(false), ['h264'])
    const audio = generate('adts')
    await expectMuxed(createHlsStream(options({
      plan: playlist('#EXTINF:2,\na.aac'), fetch: async () => new Response(audio),
    }))!, ['aac'])
  })

  it('rejects declared AAC with no packets even if FFmpeg wrote video bytes', async () => {
    const output = new Response(videoStream(true)).arrayBuffer()
    await expect(output).rejects.toThrow('HLS_INCOMPLETE')
    await expect(output).rejects.not.toBeInstanceOf(HlsStagingRequired)
  })

  it('retries encrypted TS before sending it, caches a single key, preserves segment order and remuxes AAC', async () => {
    const media = generate('mpegts')
    const mid = Math.floor(media.length / 376) * 188
    const key = Buffer.alloc(16, 0xbb)
    const fragments = [media.subarray(0, mid), media.subarray(mid)].map((bytes, index) => {
      const cipher = createCipheriv('aes-128-cbc', key, createHlsDefaultIv(index + 33))
      return Buffer.concat([cipher.update(bytes), cipher.final()])
    })
    const plan = playlist('#EXT-X-MEDIA-SEQUENCE:33\n#EXT-X-KEY:METHOD=AES-128,URI="key"\n#EXTINF:1,\n0.ts\n#EXTINF:1,\n1.ts')
    const events = vi.fn()
    const calls: string[] = []
    await expectMuxed(createHlsStream(options({
      plan, onEvent: events, maxRetries: 1,
      fetch: async (url, init) => {
        const name = url.split('/').at(-1)!
        calls.push(name)
        expect(init?.cache).toBe('no-store')
        expect(new Headers(init?.headers).get('accept')).toBe('video/*')
        if (name === 'key') return new Response(key)
        if (calls.length === 2) return new Response(null, { status: 503 })
        return new Response(fragments[parseInt(name)])
      },
    }))!)
    expect(calls).toEqual(['key', '0.ts', '0.ts', '1.ts'])
    expect(events).toHaveBeenCalledWith(expect.objectContaining({ fragmentState: 'retrying' }))
    expect(events).toHaveBeenLastCalledWith(expect.objectContaining({ completedFragments: 2 }))
  })

  it('feeds fMP4 MAP and media ranges to one pipe and separate AAC to the other', async () => {
    const video = generate('mp4')
    const audio = generate('adts')
    const start = video.indexOf('moof') - 4
    expect(start).toBeGreaterThan(0)
    const plan = playlist(`#EXT-X-MAP:URI="a.mp4",BYTERANGE="${start}@0"\n#EXT-X-BYTERANGE:${video.length - start}@${start}\n#EXTINF:2,\na.mp4`)
    const audioPlan = playlist('#EXTINF:2,\na.aac')
    const events = vi.fn()
    await expectMuxed(createHlsStream(options({
      plan, audioPlan, onEvent: events,
      fetch: async (url, init) => {
        expect(init?.cache).toBe('no-store')
        if (url.endsWith('.aac')) return new Response(audio)
        const range = new Headers(init?.headers).get('range')!.slice('bytes='.length)
        const [from, to] = range.split('-').map(Number)
        return new Response(video.subarray(from, to + 1), {
          status: 206, headers: { 'Content-Range': `bytes ${range}/${video.length}` },
        })
      },
    }))!)
    expect(events).toHaveBeenCalledWith(expect.objectContaining({ fragmentNumber: 2, fragmentState: 'completed', track: 'audio' }))
  })

  it('waits for process shutdown when the uploader cancels with a pending pipe write', async () => {
    const bytes = generate('mpegts', 8)
    const before = defaultProcessingTaskRegistry.size
    const fetch = vi.fn(async () => new Response(bytes))
    const plan = playlist('#EXTINF:8,\nfirst.ts\n#EXTINF:8,\nsecond.ts')
    const reader = createHlsStream(options({ fetch, plan }))!.getReader()
    expect((await reader.read()).done).toBe(false)
    await new Promise(done => setImmediate(done))
    expect(fetch).toHaveBeenCalledOnce()
    await reader.cancel()
    expect(defaultProcessingTaskRegistry.size).toBe(before)
  })

  it('propagates a later fragment failure instead of accepting the prefix as a complete file', async () => {
    const bytes = generate('mpegts')
    const before = defaultProcessingTaskRegistry.size
    const plan = playlist('#EXTINF:2,\nfirst.ts\n#EXTINF:2,\nsecond.ts')
    const stream = createHlsStream(options({
      plan,
      fetch: async url => url.endsWith('first.ts') ? new Response(bytes) : new Response(null, { status: 403 }),
    }))!
    await expect(new Response(stream).arrayBuffer()).rejects.toThrow('HLS_INCOMPLETE')
    expect(defaultProcessingTaskRegistry.size).toBe(before)
  })

  it('fails the stream on a missing executable and releases its task', async () => {
    const initial = defaultProcessingTaskRegistry.size
    const stream = createHlsStream(options({
      fetch: async () => new Response(generate('mpegts')), ffmpegPath: '/missing/ffmpeg',
    }))!
    const pending = stream.getReader().read()
    await expect(pending).rejects.toThrow('HLS_STREAM_FFMPEG_FAILED')
    await expect(pending).rejects.not.toBeInstanceOf(HlsStagingRequired)
    expect(defaultProcessingTaskRegistry.size).toBe(initial)
  })
})

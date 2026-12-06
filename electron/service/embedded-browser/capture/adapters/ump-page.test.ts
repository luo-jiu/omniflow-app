import { describe, expect, it, vi } from 'vitest'
import { createUmpDecoder } from '../../cat-catch-port/ump/decoder'
import { installUmpPageCapture, isYouTubePlaybackHostname } from './ump-page'

function protoInt(value: number) {
  const bytes: number[] = []
  while (value >= 128) {
    bytes.push((value % 128) + 128)
    value = Math.floor(value / 128)
  }
  return Buffer.from([...bytes, value])
}
function message(values: Record<number, number | string | Buffer>) {
  return Buffer.concat(Object.entries(values).map(([k, value]) => {
    if (typeof value === 'number') return Buffer.concat([protoInt(Number(k) * 8), protoInt(value)])
    const bytes = typeof value === 'string' ? Buffer.from(value) : value
    return Buffer.concat([protoInt(Number(k) * 8 + 2), protoInt(bytes.length), bytes])
  }))
}
function part(type: number, bytes: Buffer) {
  const n = bytes.length
  const size = n < 128 ? [n] : [128 + n % 64, Math.floor(n / 64)]
  return Buffer.concat([Buffer.from([type, ...size]), bytes])
}
const video = 'test-film'
function format(itag: number, total: number, mime = 'video/mp4') {
  return part(42, message({ 1: video, 2: message({ 1: itag }), 4: total, 5: mime }))
}
function segment(itag: number, seq: number, data: string, headerId = 5, end = true, size?: number) {
  const bytes = Buffer.from(data)
  return Buffer.concat([
    part(20, message({ 1: headerId, 2: video, 3: itag, 8: seq === 0 ? 1 : 0, 9: seq, 14: size ?? bytes.length })),
    part(21, Buffer.concat([Buffer.from([headerId]), bytes])),
    ...(end ? [part(22, Buffer.from([headerId]))] : []),
  ])
}
describe('YouTube UMP capture', () => {
  it('recognizes YouTube watch and embed documents', () => {
    for (const host of ['youtube.com', 'www.youtube.com', 'music.youtube.com', 'www.youtube-nocookie.com']) {
      expect(isYouTubePlaybackHostname(host)).toBe(true)
    }
    for (const host of ['', 'example.test', 'notyoutube.com', 'www.youtube.com.example.test']) {
      expect(isYouTubePlaybackHostname(host)).toBe(false)
    }
  })
  it('reconstructs separate formats across responses, reports gaps, saves only complete tracks and clears by revision', async () => {
    const media = [
      Buffer.concat([format(137, 2), format(140, 1, 'audio/mp4'), segment(137, 2, 'second'), segment(140, 1, 'sound')]),
      Buffer.concat([segment(137, 0, 'init'), segment(137, 1, 'first'), segment(137, 2, 'DUPLICATE'), segment(140, 0, 'head')]),
    ]
    const responses = media.map(bytes => new Response(new ReadableStream({
      start(controller) {
        // Split both framing and protobuf fields at arbitrary byte boundaries.
        for (let i = 0; i < bytes.length; i += 3) controller.enqueue(bytes.subarray(i, i + 3))
        controller.close()
      },
    }), { headers: { 'content-type': 'application/vnd.yt-ump; charset=binary' } }))
    const fetch = vi.fn(async () => responses.shift()!)
    const scope = { fetch, crypto, ArrayBuffer } as unknown as typeof globalThis
    const captures: Record<string, unknown>[] = []
    const controls: Record<string, unknown>[] = []
    const page = installUmpPageCapture({
      createDecoder: createUmpDecoder, scope, resolveFileName: () => 'film',
      arrayBufferToBase64: bytes => Buffer.from(bytes).toString('base64'),
      emitCapture: data => captures.push(data), emitControl: data => controls.push(data),
    })
    try {
      const response = await scope.fetch('https://example.test/stream')
      expect(Buffer.from(await response.arrayBuffer())).toEqual(media[0])
      await vi.waitFor(() => expect(page.summaries().map(t => t.totalBytes)).toEqual([6, 5]))
      const key = (role: string) => captures.find(item => item.streamType === role)!.resourceKey as string
      expect(page.read(key('video'))).toBeNull()
      expect(controls).toHaveLength(0)
      const wrapper = scope.fetch
      page.setEnabled(false)
      expect(scope.fetch).toBe(fetch)
      page.setEnabled(true)
      page.setEnabled(true)
      expect(scope.fetch).toBe(wrapper)
      await scope.fetch('https://example.test/stream')
      await vi.waitFor(() => expect(page.summaries().every(track => track.mseComplete)).toBe(true))
      const saved = (role: string) => Buffer.concat(controls.filter(c => c.resourceKey === key(role) && c.event === 'mse-flush')
        .map(c => Buffer.from(c.base64 as string, 'base64'))).toString()
      expect(saved('video')).toBe('initfirstsecond')
      expect(saved('audio')).toBe('headsound')
      const track = page.read(key('video'))!
      expect(track.spoolBytes).toBe(15)
      expect(captures.at(-1)?.mseComplete).toBe(true)
      expect(page.summaries()[0].mseGroupId).toBe(page.summaries()[1].mseGroupId)
      page.clearSaved(key('video'), track.mseRevision - 1)
      expect(page.summaries()).toHaveLength(2)
      page.clearSaved(key('video'), track.mseRevision)
      expect(page.summaries()).toHaveLength(1)
      expect(page.clear()).toBe(true)
      expect(page.summaries()).toHaveLength(0)
      expect(fetch).toHaveBeenCalledTimes(2)
    } finally { page.dispose() }
    expect(scope.fetch).toBe(fetch)
  })

  it('releases stalled buffers on overflow and rejects contradictory totals without blocking healthy formats', async () => {
    const payload = Buffer.concat([
      format(137, 4), segment(137, 3, '123456'), segment(137, 4, '123456'),
      segment(134, 5, 'outside'), format(134, 2),
      format(135, 1), segment(135, 0, 'i'), segment(135, 1, 'v'), format(135, 2),
      format(140, 1, 'audio/mp4'), segment(140, 0, 'header'), segment(140, 1, 'data'),
    ])
    const scope = { fetch: async () => new Response(payload, { headers: { 'content-type': 'application/vnd.yt-ump' } }),
      crypto, ArrayBuffer } as unknown as typeof globalThis
    const captures = new Map<number, { id: string; issue?: string; bytes: number; complete: boolean }>()
    const page = installUmpPageCapture({
      scope, maxPendingBytes: 20, createDecoder: createUmpDecoder, resolveFileName: () => 'test',
      arrayBufferToBase64: bytes => Buffer.from(bytes).toString('base64'), emitControl: vi.fn(),
      emitCapture(data) {
        const ump = data.ump as { itag: number; issue?: string }
        captures.set(ump.itag, { id: data.resourceKey as string, bytes: data.contentLength as number,
          complete: Boolean(data.mseComplete), issue: ump.issue })
      },
    })
    try {
      await scope.fetch('https://example.test/media')
      await vi.waitFor(() => expect(captures.get(140)?.complete).toBe(true))
      expect(captures.get(137)).toMatchObject({ issue: 'limit', bytes: 0, complete: false })
      for (const itag of [134, 135]) {
        const track = captures.get(itag)!
        expect(track).toMatchObject({ issue: 'invalid', complete: false })
        expect(page.read(track.id)).toBeNull()
      }
      expect(page.read(captures.get(140)!.id)?.spoolBytes).toBe(10)
    } finally { page.dispose() }
  })

  it('discards incomplete or truncated parts and separates simultaneously open response headers', async () => {
    const output: string[] = []
    const promises: Promise<void>[] = []
    const handlers = { format: vi.fn(), segment: (s: { data: Blob }) => {
      promises.push(s.data.text().then(text => { output.push(text) }))
    } }
    const first = createUmpDecoder(handlers)
    const second = createUmpDecoder(handlers)
    first.push(segment(137, 1, 'first', 2, false))
    second.push(segment(137, 2, 'other', 2))
    second.end()
    first.push(part(22, Buffer.from([2])))
    first.push(segment(137, 3, 'bad', 7, true, 4))
    first.push(segment(137, 4, 'unfinished', 2, false))
    first.push(part(67, Buffer.from('control')))
    first.end()
    await Promise.all(promises)
    expect(output.sort()).toEqual(['first', 'other'])
  })
})

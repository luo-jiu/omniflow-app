import { execFile } from 'node:child_process'
import { createDecipheriv } from 'node:crypto'
import { pickDefaultHlsVariant } from './hls-media-selection'
import { resolveDesktopFfprobePath } from '../../../platform/mediaExecutable'
import { fetchHlsManifestWithForceCacheFallback } from '../cat-catch-port/hls/cache-fallback'
import { createHlsDefaultIv } from '../cat-catch-port/hls/decrypt'
import { parseHlsManifest } from '../cat-catch-port/hls/parser'
import type { EmbeddedBrowserHlsByteRange, EmbeddedBrowserHlsKey } from '../contracts/hls'
import { readBoundedBody } from '../integrations/captured-resource-inspection'

type Size = { width: number; height: number }
type Fetch = (url: string, init: RequestInit) => Promise<Response>
type Probe = (bytes: Buffer, signal: AbortSignal) => Promise<Size | null>

const sampleBytes = 256 * 1024
const manifestBytes = 1024 * 1024
const networkUrl = (url: string) => /^https?:\/\//i.test(url)
const validSize = (width: number, height: number) =>
  Number.isSafeInteger(width) && width > 0 && width <= 65535 &&
  Number.isSafeInteger(height) && height > 0 && height <= 65535 ? { width, height } : null

async function probeBytes(bytes: Buffer, signal: AbortSignal): Promise<Size | null> {
  const declared = mp4VideoSize(bytes)
  if (declared) return declared
  const executable = await resolveDesktopFfprobePath()
  if (!executable || !bytes.length || signal.aborted) return null
  return new Promise(resolve => {
    const child = execFile(executable, [
      '-v', 'error', '-protocol_whitelist', 'pipe', '-format_whitelist', 'mov,mpegts,matroska,webm,avi,flv,mpeg',
      '-max_alloc', '33554432', '-probesize', String(sampleBytes), '-analyzeduration', '1000000',
      '-select_streams', 'V:0', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', 'pipe:0',
    ], { signal, timeout: 2500, killSignal: 'SIGKILL', maxBuffer: 8192, windowsHide: true }, (error, stdout) => {
      const match = /^(\d+),(\d+)/m.exec(stdout)
      resolve(!error && match ? validSize(Number(match[1]), Number(match[2])) : null)
    })
    // A demuxer can reject the input before stdin has been completely written.
    child.stdin?.on('error', () => {})
    child.stdin?.end(bytes)
  })
}

async function readSample(fetch: Fetch, url: string, signal: AbortSignal, offset = 0, length = sampleBytes) {
  const count = Math.min(sampleBytes, length)
  if (!networkUrl(url) || !Number.isSafeInteger(offset) || offset < 0 ||
      !Number.isSafeInteger(count) || count <= 0 || !Number.isSafeInteger(offset + count)) return null
  const response = await fetch(url, { signal, headers: { Range: `bytes=${offset}-${offset + count - 1}` } })
  const range = /^bytes (\d+)-(\d+)\/(\d+|\*)$/i.exec(response.headers.get('content-range') ?? '')
  if (!response.ok || (response.status === 206 ? Number(range?.[1]) !== offset : offset !== 0)) {
    await response.body?.cancel()
    return null
  }
  const { bytes } = await readBoundedBody(response, count)
  const total = Number(range?.[3] ?? response.headers.get('content-length'))
  return { bytes, total }
}

/** A container can extend past the sample. Read only fields within the supplied prefix. */
function* mp4Boxes(bytes: Buffer, start = 0, limit = bytes.length) {
  let offset = start
  while (offset + 8 <= limit) {
    const size32 = bytes.readUInt32BE(offset)
    const header = size32 === 1 ? 16 : 8
    if (offset + header > limit || size32 === 0) return
    const size = size32 === 1 ? Number(bytes.readBigUInt64BE(offset + 8)) : size32
    const end = offset + size
    if (size < header || !Number.isSafeInteger(end)) return
    yield { type: bytes.toString('ascii', offset + 4, offset + 8), start: offset + header, end }
    offset = end
  }
}

function mp4VideoSize(bytes: Buffer): Size | null {
  for (const movie of mp4Boxes(bytes)) {
    if (movie.type !== 'moov') continue
    for (const track of mp4Boxes(bytes, movie.start, Math.min(movie.end, bytes.length))) {
      if (track.type !== 'trak' || track.end > movie.end) continue
      let video = false
      let size: Size | null = null
      for (const box of mp4Boxes(bytes, track.start, Math.min(track.end, bytes.length))) {
        if (box.end > track.end) break
        if (box.type === 'tkhd' && box.end <= bytes.length && box.end - box.start >= 84) {
          // Track display width and height are the final two 16.16 fields in either tkhd version.
          size = validSize(bytes.readUInt16BE(box.end - 8), bytes.readUInt16BE(box.end - 4))
        } else if (box.type === 'mdia') {
          for (const child of mp4Boxes(bytes, box.start, Math.min(box.end, bytes.length))) {
            if (child.type === 'hdlr' && child.end <= box.end && child.end <= bytes.length && child.end - child.start >= 12) {
              video = bytes.toString('ascii', child.start + 8, child.start + 12) === 'vide'
            }
          }
        }
      }
      if (video && size) return size
    }
  }
  return null
}

async function probePlaylist(input: {
  fetch: Fetch; url: string; signal: AbortSignal; probe: Probe
}) {
  const { fetch, signal, probe } = input
  let url = input.url
  let variables: Record<string, string> | undefined
  for (let depth = 0; depth < 3; depth++) {
    if (!networkUrl(url)) return null
    const response = await fetchHlsManifestWithForceCacheFallback({ url, signal, fetch: (target, init) => fetch(target, init || {}) })
    if (!response.ok) {
      await response.body?.cancel()
      return null
    }
    const { bytes, truncated } = await readBoundedBody(response, manifestBytes)
    const text = bytes.toString('utf8').trimStart()
    if (truncated || !text.startsWith('#EXTM3U')) return null
    const playlist = parseHlsManifest({ baseUrl: response.url || url, text, parentVariableList: variables })
    if (playlist.variants.length) {
      const preferred = pickDefaultHlsVariant(playlist.variants)!
      const match = /^(\d+)x(\d+)$/i.exec(preferred.resolution ?? '')
      const size = match && validSize(Number(match[1]), Number(match[2]))
      if (size) return size
      url = preferred.url
      variables = playlist.variableList
      continue
    }
    const segment = playlist.segments[0]
    if (!segment || (segment.encrypted && !segment.map && !segment.key)) return null
    const source = segment.map || segment
    const sample = await samplePlaylistSource(fetch, signal, source, segment.sequence)
    return sample ? probe(sample, signal) : null
  }
  return null
}

async function samplePlaylistSource(fetch: Fetch, signal: AbortSignal, source: {
  url: string; byteRange?: EmbeddedBrowserHlsByteRange; key?: EmbeddedBrowserHlsKey
}, sequence: number) {
  const key = source.key
  if (key && (key.method !== 'AES-128' || (key.keyFormat && key.keyFormat !== 'identity') || !key.url || !networkUrl(key.url))) return null
  const sample = await readSample(fetch, source.url, signal, source.byteRange?.offset, source.byteRange?.length)
  if (!key || !sample) return sample?.bytes
  const keyResponse = await fetch(key.url!, { signal })
  if (!keyResponse.ok) {
    await keyResponse.body?.cancel()
    return null
  }
  const { bytes, truncated } = await readBoundedBody(keyResponse, 16)
  if (truncated || bytes.length !== 16) return null
  if (key.iv && !/^0x[\da-f]{1,32}$/i.test(key.iv)) return null
  const iv = key.iv ? Buffer.from(key.iv.slice(2).padStart(32, '0'), 'hex') : createHlsDefaultIv(sequence)
  // Probe only complete CBC blocks from the start; a prefix need not contain the final PKCS padding.
  const decipher = createDecipheriv('aes-128-cbc', bytes, iv).setAutoPadding(false)
  return decipher.update(sample.bytes.subarray(0, sample.bytes.length - sample.bytes.length % 16))
}

/** Callers supply only an owned capture URL and the tab's scoped request replay. */
export async function probeCapturedVideoSize(input: {
  url: string; playlist: boolean; fetch: Fetch; signal: AbortSignal; probe?: Probe
}): Promise<Size | null> {
  const signal = AbortSignal.any([input.signal, AbortSignal.timeout(8000)])
  const probe = input.probe || probeBytes
  try {
    signal.throwIfAborted()
    if (input.playlist) return await probePlaylist({ ...input, signal, probe })
    const head = await readSample(input.fetch, input.url, signal)
    if (!head) return null
    // Non-faststart MP4 stores moov after mdat. Skip the payload with a second bounded range.
    const dimensions = mp4VideoSize(head.bytes)
    if (dimensions) return dimensions
    for (const box of mp4Boxes(head.bytes)) {
      if (box.type !== 'mdat' || box.end < head.bytes.length || box.end >= head.total) continue
      const tail = await readSample(input.fetch, input.url, signal, box.end)
      if (tail?.bytes.toString('ascii', 4, 8) === 'moov') {
        const size = await probe(tail.bytes, signal)
        if (size) return size
      }
    }
    return await probe(head.bytes, signal)
  } catch {
    return null
  }
}

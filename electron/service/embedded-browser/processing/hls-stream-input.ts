import { createDecipheriv } from 'node:crypto'
import { setTimeout as wait } from 'node:timers/promises'

import { createHlsDefaultIv } from '../cat-catch-port/hls/decrypt'
import { FragmentHttpError, FragmentHttpRetryScope } from '../cat-catch-port/processing/fragment-http-retry'
import type { EmbeddedBrowserFragmentFetch } from '../cat-catch-port/processing/transfer-engine'
import type {
  EmbeddedBrowserHlsByteRange as Range,
  EmbeddedBrowserHlsDownloadKeyRef as Key,
  EmbeddedBrowserHlsDownloadMapRef as Resource,
  EmbeddedBrowserHlsDownloadPlan as Plan,
} from '../contracts/hls'
import type { HlsTaskExecutionEvent } from './hls-task'
import { HlsStagingRequired } from './hls-stream-fallback'
import { byteRange, hasIdentityEncoding } from './http-byte-range'

const MiB = 1024 * 1024
const MAX_TRACK_MEMORY = 64 * MiB
const REQUEST_IDLE_TIMEOUT = 60_000

type ReadHooks = { retry?: () => void; activity?: () => void }

export type HlsStreamOptions = {
  plan: Plan
  audioPlan?: Plan
  fetch: EmbeddedBrowserFragmentFetch
  ffmpegPath: string
  signal: AbortSignal
  manualKeyBase64?: string
  memoryBudgetBytes?: number
  maxRetries?: number
  onEvent?: (event: HlsTaskExecutionEvent) => void
}

function webUrl(url?: string) {
  return !!url && /^https?:\/\//i.test(url) && URL.canParse(url)
}

function validRange(range: Range | undefined, capacity: number) {
  if (!range) return true
  const { offset, length } = range
  return offset !== undefined && Number.isSafeInteger(offset) && offset >= 0
    && Number.isSafeInteger(length) && length > 0 && length <= capacity
    && Number.isSafeInteger(offset + length)
}

function supportedKey(key?: Key) {
  if (!key || key.method === 'NONE') return true
  return key.method === 'AES-128' && (!key.keyFormat || key.keyFormat === 'identity')
    && webUrl(key.url) && (!key.iv || /^0x[0-9a-f]{32}$/i.test(key.iv))
}

function sameMap(a?: Resource, b?: Resource) {
  return a?.url === b?.url && a?.byteRange?.offset === b?.byteRange?.offset
    && a?.byteRange?.length === b?.byteRange?.length && a?.key?.url === b?.key?.url
    && a?.key?.method === b?.key?.method && a?.key?.iv === b?.key?.iv && a?.key?.keyFormat === b?.key?.keyFormat
}

function supportedTrack(plan: Plan, capacity: number) {
  if (plan.isMaster || plan.isLive || plan.partCount || !plan.fragments.length
    || plan.fragments.length !== plan.fragmentCount) return false
  const first = plan.fragments[0]
  const map = first.initSegment
  // Encrypted MAP ranges need special CBC alignment, handled by the local playlist path.
  if (map && (!webUrl(map.url) || !validRange(map.byteRange, capacity) || !supportedKey(map.key)
    || (map.key?.method === 'AES-128' && (map.byteRange || !map.key.iv)))) return false
  return plan.fragments.every(fragment => !fragment.part && webUrl(fragment.url)
    && fragment.discontinuitySequence === first.discontinuitySequence && sameMap(fragment.initSegment, map)
    && validRange(fragment.byteRange, capacity) && supportedKey(fragment.key)
    && (!fragment.encrypted || fragment.key?.method === 'AES-128')
    && (fragment.key?.method !== 'AES-128' || fragment.key.iv || (Number.isSafeInteger(fragment.sequence)
      && fragment.sequence >= 0 && fragment.sequence <= 0xffffffff)))
}

export function planHlsStream(options: HlsStreamOptions) {
  if (!options.ffmpegPath || options.manualKeyBase64) return
  const plans = options.audioPlan ? [options.plan, options.audioPlan] : [options.plan]
  const budget = options.memoryBudgetBytes ?? 32 * MiB
  if (!Number.isSafeInteger(budget) || budget < plans.length * 8 * MiB) return
  // Each track owns a single reusable fragment slot plus headroom for pipes, crypto and network chunks.
  const capacity = Math.min(Math.floor(budget / plans.length), MAX_TRACK_MEMORY) - MiB
  if (!plans.every(plan => supportedTrack(plan, capacity))) return
  return { plans, capacity }
}

function invalid() { return new Error('HLS_FRAGMENT_INVALID_BODY') }

// A captured request may still be redeeming its permission when the tab is closed.
// Do not wait for that operation to settle, and retire any late response.
async function fetchResource(fetch: EmbeddedBrowserFragmentFetch, url: string, headers: Headers, signal: AbortSignal) {
  signal.throwIfAborted()
  let abort!: () => void
  const aborted = new Promise<never>((_, reject) => {
    abort = () => reject(signal.reason)
    signal.addEventListener('abort', abort, { once: true })
  })
  try {
    const pending = fetch(url, { cache: 'no-store', headers, signal }).then(response => {
      if (signal.aborted) void response.body?.cancel().catch(() => undefined)
      return response
    })
    return await Promise.race([pending, aborted])
  } finally {
    signal.removeEventListener('abort', abort)
  }
}

function checkSize(response: Response, range?: Range) {
  if (!response.ok) throw new FragmentHttpError(response)
  if (!hasIdentityEncoding(response) || !response.body) throw invalid()
  if (response.status === 206) {
    const received = byteRange(response, true)
    if (!received || (range
      ? received.start !== range.offset || received.end - received.start + 1 !== range.length
      : received.start !== 0 || received.end + 1 !== received.total)) throw invalid()
    return received.end - received.start + 1
  }
  if (response.status !== 200 || response.headers.has('content-range') || range?.offset) throw invalid()
  const header = response.headers.get('content-length')
  if (header === null) return range?.length
  const length = Number(header)
  if (!/^\d+$/.test(header) || !Number.isSafeInteger(length) || (range && length !== range.length)) throw invalid()
  return length
}

async function readResponse(
  response: Response, range: Range | undefined, target: Buffer, signal: AbortSignal, heartbeat: () => void,
) {
  let expected: number | undefined
  try {
    expected = checkSize(response, range)
    if (expected && expected > target.length) {
      throw new HlsStagingRequired('HLS_STREAM_FRAGMENT_TOO_LARGE')
    }
    signal.throwIfAborted()
  } catch (error) {
    void response.body?.cancel().catch(() => undefined)
    throw error
  }
  const reader = response.body!.getReader()
  const cancel = () => { void reader.cancel().catch(() => undefined) }
  signal.addEventListener('abort', cancel, { once: true })
  let size = 0
  try {
    for (;;) {
      const chunk = await reader.read()
      signal.throwIfAborted()
      if (chunk.done) break
      if (!chunk.value.byteLength) continue
      heartbeat()
      const end = size + chunk.value.byteLength
      if (expected !== undefined && end > expected) throw invalid()
      if (end > target.length) throw new HlsStagingRequired('HLS_STREAM_FRAGMENT_TOO_LARGE')
      target.set(chunk.value, size)
      size = end
    }
    if (!size || (expected !== undefined && size !== expected)) throw invalid()
    return target.subarray(0, size)
  } catch (error) {
    cancel()
    throw error
  } finally {
    signal.removeEventListener('abort', cancel)
    reader.releaseLock()
  }
}

// Complete the entire segment and verify CBC padding before sending any bytes to FFmpeg.
// Small decrypt updates avoid a second full ciphertext/plaintext allocation.
function decrypt(bytes: Buffer, key: Buffer, iv: Uint8Array) {
  if (bytes.length % 16) throw invalid()
  const decipher = createDecipheriv('aes-128-cbc', key, iv)
  let written = 0
  const chunkSize = 64 * 1024
  for (let i = 0; i < bytes.length; i += chunkSize) {
    written += decipher.update(bytes.subarray(i, i + chunkSize)).copy(bytes, written)
  }
  written += decipher.final().copy(bytes, written)
  return bytes.subarray(0, written)
}

export type HlsInputFormat = 'mov' | 'mpegts' | 'aac'

// Force only these binary demuxers. Never let an HTTP error page or nested playlist select one.
function detectFormat(bytes: Buffer, map: boolean, init: boolean): HlsInputFormat {
  if (map) {
    let found = false
    let mediaData = false
    for (let i = 0; i < bytes.length;) {
      if (bytes.length - i < 8) throw invalid()
      const size = bytes.readUInt32BE(i)
      if (size < 8 || size > bytes.length - i) throw invalid()
      const type = bytes.toString('latin1', i + 4, i + 8)
      if (type === (init ? 'moov' : 'moof')) found = true
      if (type === 'mdat' && size > 8) mediaData = true
      i += size
    }
    if (!found || (!init && !mediaData)) throw invalid()
    return 'mov'
  }
  if (bytes.length && bytes.length % 188 === 0 && bytes[0] === 0x47) {
    for (let i = 188; i < bytes.length; i += 188) if (bytes[i] !== 0x47) throw invalid()
    return 'mpegts'
  }
  if (!bytes.length) throw invalid()
  for (let i = 0; i < bytes.length;) {
    if (i + 7 > bytes.length || bytes[i] !== 0xff || (bytes[i + 1] & 0xf6) !== 0xf0) throw invalid()
    const size = ((bytes[i + 3] & 3) << 11) | (bytes[i + 4] << 3) | (bytes[i + 5] >> 5)
    const headerSize = bytes[i + 1] & 1 ? 7 : 9
    if (size <= headerSize || i + size > bytes.length) throw invalid()
    i += size
  }
  return 'aac'
}

export function createHlsTrackReader(
  plan: Plan, capacity: number, options: HlsStreamOptions, scope: FragmentHttpRetryScope, signal: AbortSignal,
) {
  const slot = Buffer.allocUnsafe(capacity)
  const map = plan.fragments[0].initSegment
  const key = Buffer.alloc(16)
  let keyUrl: string | undefined
  let format: HlsInputFormat | undefined
  const retries = options.maxRetries ?? 2
  const maxRetries = Number.isSafeInteger(retries) ? Math.min(5, Math.max(0, retries)) : 2

  async function read<T>(resource: Resource, target: Buffer, accept: (bytes: Buffer) => T, hooks: ReadHooks) {
    const { url, byteRange: range } = resource
    const headers = new Headers(plan.headers)
    headers.delete('Range')
    if (range) headers.set('Range', `bytes=${range.offset}-${range.offset! + range.length - 1}`)
    const origin = scope.forUrl(url)
    for (let attempt = 1; ; attempt++) {
      signal.throwIfAborted()
      while (!origin.blockedBy && (Date.now() < origin.resumeAt || origin.active >= origin.concurrency)) {
        await wait(Math.max(50, origin.resumeAt - Date.now()), undefined, { signal })
      }
      if (origin.blockedBy) throw origin.blockedBy
      const timeout = new AbortController()
      const timer = setTimeout(() => timeout.abort(), REQUEST_IDLE_TIMEOUT)
      const heartbeat = () => {
        timer.refresh()
        hooks.activity?.()
      }
      const requestSignal = AbortSignal.any([signal, timeout.signal])
      const startedAt = Date.now()
      origin.active++
      let delay: number
      try {
        const response = await fetchResource(options.fetch, url, headers, requestSignal)
        heartbeat()
        const result = accept(await readResponse(response, range, target, requestSignal, heartbeat))
        origin.onSuccess(startedAt)
        return result
      } catch (error) {
        signal.throwIfAborted()
        if (error instanceof HlsStagingRequired) {
          // A response larger than an AES key is invalid under either strategy.
          if (target === key) throw new Error('HLS_INCOMPLETE')
          throw error
        }
        delay = origin.retryDelay(error instanceof Error ? error : invalid(), attempt, maxRetries)
        if (delay < 0) throw new Error(timeout.signal.aborted ? 'HLS_STREAM_TIMEOUT' : 'HLS_INCOMPLETE')
      } finally {
        clearTimeout(timer)
        origin.active--
      }
      hooks.retry?.()
      await wait(delay, undefined, { signal })
    }
  }

  async function load(resource: Resource, sequence: number, init: boolean, hooks: ReadHooks = {}) {
    const encryption = resource.key?.method === 'AES-128' ? resource.key : undefined
    if (encryption && keyUrl !== encryption.url) {
      await read({ url: encryption.url! }, key, bytes => {
        if (bytes.length !== key.length) throw invalid()
      }, hooks)
      keyUrl = encryption.url
    }
    return read(resource, slot, bytes => {
      const media = encryption ? decrypt(bytes, key,
        encryption.iv ? Buffer.from(encryption.iv.slice(2), 'hex') : createHlsDefaultIv(sequence)) : bytes
      // A complete binary segment can need FFmpeg's local playlist demuxer
      // (e.g. packed audio with an ID3 timestamp). Do not restart HTTP errors,
      // truncated responses, corrupt keys or a text response posing as media.
      let detected: HlsInputFormat
      try {
        detected = detectFormat(media, !!map, init)
        if (format && format !== detected) throw invalid()
      } catch {
        const prefix = media.toString('utf8', 0, 64).trimStart()
        if (!media.length || prefix.startsWith('#EXTM3U') || '<{['.includes(prefix[0])) throw invalid()
        throw new HlsStagingRequired('HLS_INCOMPLETE')
      }
      format = detected
      return { bytes: media, format: detected }
    }, hooks)
  }
  return {
    async initialization() { return map ? load(map, 0, true) : undefined },
    fragment(index: number, hooks: ReadHooks) {
      const fragment = plan.fragments[index]
      return load(fragment, fragment.sequence, false, hooks)
    },
    dispose() { key.fill(0) },
  }
}

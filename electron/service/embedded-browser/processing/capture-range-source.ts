import type { CapturedResourceFetchResult } from '../integrations/captured-resource-access'
import { byteRange, hasIdentityEncoding } from './http-byte-range'

type FetchTail = (offset: number, signal: AbortSignal) => Promise<CapturedResourceFetchResult>

export function captureContentLength(response: Response) {
  if (!response.body || !hasIdentityEncoding(response)) return 0
  if (response.status === 206) {
    const range = byteRange(response)
    return range && range.start === 0 && range.end + 1 === range.total ? range.total : 0
  }
  if (response.status !== 200 || response.headers.has('content-range')) return 0
  const header = response.headers.get('content-length') ?? ''
  const length = Number(header)
  return /^\d+$/.test(header) && Number.isSafeInteger(length) && length > 0 ? length : 0
}

function incomplete() { return new Error('NETWORK_TRACK_INCOMPLETE') }

// Byte offsets are meaningful only within the exact same representation. Require
// a strong validator on every response, even when the URL has not changed.
function strongTag(response: Response) {
  const tag = response.headers.get('etag')
  return tag && /^"[^"\s]*"$/.test(tag) ? tag : undefined
}

/** Follow a contiguous prefix or resume a broken GET without replaying bytes already consumed. */
export async function captureRangeSource(
  initial: CapturedResourceFetchResult, fetchTail: FetchTail, signal: AbortSignal,
) {
  const { response, resource, finalUrl } = initial
  const first = byteRange(response)
  const total = first?.total ?? captureContentLength(response)
  const etag = strongTag(response)
  const resumable = etag && (resource.method ?? 'GET').toUpperCase() === 'GET'
  if (response.status === 206 || response.headers.has('content-range')) {
    if (!first || first.start !== 0 || (!resumable && first.end + 1 !== total)) {
      await response.body?.cancel().catch(() => undefined)
      throw incomplete()
    }
  }
  if (!total || !response.body) return
  if (!resumable) return { size: total, body: response.body }

  const controller = new AbortController()
  const active = AbortSignal.any([signal, controller.signal])
  let reader = response.body.getReader()
  let offset = 0
  let end = first ? first.end + 1 : total
  let interruptions = 0
  let requests = 1

  async function nextRange() {
    // Bound pathological servers returning a succession of tiny successful ranges.
    if (++requests > 10_000) throw incomplete()
    reader.releaseLock()
    const next = await fetchTail(offset, active)
    const range = byteRange(next.response)
    if (active.aborted || next.finalUrl !== finalUrl || strongTag(next.response) !== etag
      || !range || range.start !== offset || range.total !== total) {
      await next.response.body?.cancel().catch(() => undefined)
      active.throwIfAborted()
      throw incomplete()
    }
    end = range.end + 1
    reader = next.response.body!.getReader()
  }

  const body = new ReadableStream<Uint8Array>({
    async pull(output) {
      try {
        for (;;) {
          active.throwIfAborted()
          let chunk: ReadableStreamReadResult<Uint8Array>
          try {
            chunk = await reader.read()
          } catch (error) {
            active.throwIfAborted()
            if (!offset || offset >= end || ++interruptions > 2) throw error
            await nextRange()
            continue
          }
          active.throwIfAborted()
          if (!chunk.done) {
            if (!chunk.value.length) continue
            offset += chunk.value.length
            if (offset > end) throw incomplete()
            output.enqueue(chunk.value)
            return
          }
          if (offset < end && (!offset || ++interruptions > 2)) throw incomplete()
          if (offset === total) {
            reader.releaseLock()
            output.close()
            return
          }
          await nextRange()
        }
      } catch (error) {
        await reader.cancel().catch(() => undefined)
        output.error(error)
      }
    },
    async cancel() {
      controller.abort()
      await reader.cancel().catch(() => undefined)
    },
  }, { highWaterMark: 0 })
  return { size: total, body }
}

import type { CapturedResourceFetchResult } from '../integrations/captured-resource-access'
import { captureRangeSource } from './capture-range-source'
import { hasIdentityEncoding } from './http-byte-range'
import { transferBufferPool, type TransferBufferPool } from './transfer-buffer-pool'

type Destination<T> = {
  stream?: (body: ReadableStream<Uint8Array> | Buffer, size: number) => Promise<T>
  stage: (response: Response, expectedBytes?: number) => Promise<T>
}

// Reuse the original response on overflow. The prefix stays leased until the
// staging pipeline has finished writing, including any outstanding disk writes.
function replayPrefix(prefix: Buffer, first: Uint8Array, reader: ReadableStreamDefaultReader<Uint8Array>) {
  const pending = [prefix, first]
  return new ReadableStream<Uint8Array>({
    async pull(output) {
      const bytes = pending.shift()
      if (bytes) return output.enqueue(bytes)
      const next = await reader.read()
      if (next.done) output.close()
      else output.enqueue(next.value)
    },
    cancel: reason => reader.cancel(reason),
  }, { highWaterMark: 0 })
}

async function measureSmallFile<T>(
  response: Response, signal: AbortSignal, destination: Required<Destination<T>>, pool: TransferBufferPool,
) {
  const lease = response.body && pool.tryReservePrefix()
  if (!lease || !response.body) return destination.stage(response)
  const reader = response.body.getReader()
  const stop = () => { void reader.cancel().catch(() => undefined) }
  signal.addEventListener('abort', stop, { once: true })
  let size = 0
  try {
    for (;;) {
      signal.throwIfAborted()
      let expired = false
      const timer = setTimeout(() => { expired = true; stop() }, 90_000)
      const next = await reader.read().finally(() => clearTimeout(timer))
      signal.throwIfAborted()
      if (expired) throw new Error('CAPTURE_SOURCE_TIMEOUT')
      if (next.done) {
        if (!size) throw new Error('CAPTURE_EMPTY_RESPONSE')
        return await destination.stream(lease.bytes.subarray(0, size), size)
      }
      if (size + next.value.length > lease.bytes.length) {
        const body = replayPrefix(lease.bytes.subarray(0, size), next.value, reader)
        return await destination.stage(new Response(body, { headers: response.headers }))
      }
      lease.bytes.set(next.value, size)
      size += next.value.length
    }
  } finally {
    signal.removeEventListener('abort', stop)
    await reader.cancel().catch(() => undefined)
    reader.releaseLock()
    lease.release()
  }
}

/** Choose exactly one delivery path before creating an upload session. */
export async function deliverCapturedFile<T>(
  initial: CapturedResourceFetchResult,
  signal: AbortSignal,
  fetchTail: (offset: number, signal: AbortSignal) => Promise<CapturedResourceFetchResult>,
  destination: Destination<T>,
  pool = transferBufferPool,
) {
  const { response } = initial
  if (!response.ok) return destination.stage(response)
  if (!response.body || (hasIdentityEncoding(response) && response.headers.get('content-length') === '0')) {
    await response.body?.cancel().catch(() => undefined)
    throw new Error('CAPTURE_EMPTY_RESPONSE')
  }
  const source = await captureRangeSource(initial, fetchTail, signal)
  if (source) {
    if (destination.stream) return destination.stream(source.body, source.size)
    const headers = new Headers(response.headers)
    headers.delete('content-range')
    headers.set('content-length', String(source.size))
    return destination.stage(new Response(source.body, { headers }), source.size)
  }
  if (destination.stream && response.status === 200 && hasIdentityEncoding(response) && !response.headers.has('content-length')) {
    return measureSmallFile(response, signal, { stage: destination.stage, stream: destination.stream }, pool)
  }
  return destination.stage(response)
}

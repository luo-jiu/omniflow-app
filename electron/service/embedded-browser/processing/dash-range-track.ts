import { randomUUID } from 'node:crypto'
import { open, rename, rm, truncate, type FileHandle } from 'node:fs/promises'

import type {
  EmbeddedBrowserDownloadFragment,
  EmbeddedBrowserFragmentBufferSink,
  EmbeddedBrowserFragmentFetch,
} from '../cat-catch-port/processing/transfer-engine'
import { byteRange, hasIdentityEncoding } from './http-byte-range'

type RangePlan = {
  slots: Array<{ position: number; length: number }>
  size: number
}

/** Source ranges can refer to different files. Only manifest order determines track positions. */
export function planDashRangeTrack(fragments: EmbeddedBrowserDownloadFragment[]): RangePlan | undefined {
  if (!fragments.length) return
  const slots: RangePlan['slots'] = []
  let size = 0
  for (const { byteRange: range, url } of fragments) {
    if (!/^https?:\/\//i.test(url) || range?.offset === undefined) return
    const { offset, length } = range
    if (!Number.isSafeInteger(offset) || offset < 0 || !Number.isSafeInteger(length) || length <= 0
      || !Number.isSafeInteger(offset + length) || !Number.isSafeInteger(size + length)) return
    slots.push({ position: size, length })
    size += length
  }
  return { size, slots }
}

/** Keep range and length failures inside TransferEngine's per-fragment retry boundary. */
export function dashRangeFetch(fetchImpl: EmbeddedBrowserFragmentFetch = fetch): EmbeddedBrowserFragmentFetch {
  return async (url, init) => {
    const requested = /^bytes=(\d+)-(\d+)$/.exec(new Headers(init?.headers).get('range') ?? '')
    if (!requested) throw new Error('DASH_RANGE_REQUIRED')
    const start = Number(requested[1])
    const end = Number(requested[2])
    const response = await fetchImpl(url, init)
    if (!response.ok) return response

    const received = byteRange(response, true)
    const length = response.headers.get('content-length')
    const whole = response.status === 200 && !response.headers.has('content-range') && start === 0
      && hasIdentityEncoding(response) && (length === null || (/^\d+$/.test(length) && Number(length) === end + 1))
    if (!response.body || (!whole && (received?.start !== start || received.end !== end))) {
      await response.body?.cancel().catch(() => undefined)
      throw new Error('DASH_RANGE_MISMATCH')
    }

    // A chunked or truncated response must never fill the next fragment's slot.
    let remaining = end - start + 1
    const body = response.body.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        remaining -= chunk.byteLength
        if (remaining < 0) throw new Error('DASH_RANGE_TOO_LONG')
        controller.enqueue(chunk)
      },
      flush() {
        if (remaining !== 0) throw new Error('DASH_RANGE_TOO_SHORT')
      },
    }), { signal: init?.signal ?? undefined })
    return new Response(body, { headers: response.headers, status: response.status })
  }
}

function positionedWriter(file: FileHandle, plan: RangePlan, base: number): EmbeddedBrowserFragmentBufferSink {
  const claimed = new Uint8Array(plan.slots.length)
  return async (buffer, fragment, signal) => {
    const index = Number(fragment.index)
    const slot = plan.slots[index]
    if (!slot || claimed[index] || slot.length !== buffer.byteLength) throw new Error('DASH_INVALID_TRACK_SLOT')
    claimed[index] = 1
    const bytes = new Uint8Array(buffer)
    let written = 0
    while (written < bytes.length) {
      signal.throwIfAborted()
      const offset = base + slot.position + written
      const { bytesWritten } = await file.write(bytes, written, bytes.length - written, offset)
      if (bytesWritten <= 0) throw new Error('DASH_TRACK_WRITE_STALLED')
      written += bytesWritten
    }
  }
}

/** Live deltas are serialized by the recorder. A failed delta rolls back only its own suffix. */
export async function writeDashRangeTrack(
  plan: RangePlan,
  outputPath: string,
  append: boolean,
  signal: AbortSignal,
  download: (sink: EmbeddedBrowserFragmentBufferSink) => Promise<number>,
) {
  signal.throwIfAborted()
  const writePath = append ? outputPath : `${outputPath}.${randomUUID()}.partial`
  let created = true
  const file = await open(writePath, 'wx').catch((error: NodeJS.ErrnoException) => {
    if (!append || error.code !== 'EEXIST') throw error
    created = false
    // O_APPEND would ignore explicit positions on Linux.
    return open(writePath, 'r+')
  })
  let originalSize: number | undefined
  try {
    try {
      const base = created ? 0 : (await file.stat()).size
      if (!Number.isSafeInteger(base + plan.size)) throw new Error('DASH_TRACK_SIZE_OVERFLOW')
      originalSize = base
      const bytesReceived = await download(positionedWriter(file, plan, base))
      if (bytesReceived !== plan.size || (await file.stat()).size !== base + plan.size) {
        throw new Error('DASH_TRACK_SIZE_MISMATCH')
      }
    } finally {
      await file.close()
    }
    signal.throwIfAborted()
    if (!append) await rename(writePath, outputPath)
    return plan.size
  } catch (error) {
    if (created) await rm(writePath, { force: true })
    else if (originalSize !== undefined) await truncate(writePath, originalSize)
    throw error
  }
}

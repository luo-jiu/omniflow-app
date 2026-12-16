import type { CapturePartReceipt, CaptureUploadBatch } from '../contracts/capture-upload'
import { captureTicketUrl, putCapturePart, type PutCapturePart } from './capture-part-put'
import { transferBufferPool, type TransferBufferPool } from './transfer-buffer-pool'

import { CaptureReader } from './capture-reader'

function checkedParts(batch: CaptureUploadBatch, start: number, next: number, total: number) {
  if (typeof batch.uploadId !== 'string' || !batch.uploadId || !Array.isArray(batch.parts)
    || !batch.parts.length || batch.parts.length > 4) throw new Error('INVALID_CAPTURE_BATCH')
  return batch.parts.map(part => {
    if (part.partNumber !== next++ || part.byteOffset !== start || !Number.isSafeInteger(part.byteLength)
      || part.byteLength <= 0 || part.byteLength > total - start || typeof part.presignedUrl !== 'string') {
      throw new Error('INVALID_CAPTURE_PART')
    }
    const url = captureTicketUrl(part.presignedUrl)
    start += part.byteLength
    return { url, length: part.byteLength, partNumber: part.partNumber }
  })
}

type RunInput = {
  id: string
  body: ReadableStream<Uint8Array> | Buffer
  size: number
  type?: string
  signal: AbortSignal
  ready: () => void
  progress: (received: number) => void
}

type ActiveTransfer = {
  send: (batch: CaptureUploadBatch) => Promise<CapturePartReceipt[]>
  renewQueueWait: () => boolean
}

/** Keep the registered capture task alive while the ordinary upload queue signs and commits parts. */
export class CaptureUploads {
  private readonly transfers = new Map<string, ActiveTransfer>()

  constructor(private readonly pool: TransferBufferPool = transferBufferPool, private readonly put: PutCapturePart = putCapturePart) {}

  async send(batch: CaptureUploadBatch) {
    const transfer = this.transfers.get(batch.downloadId)
    if (!transfer) throw new Error('CAPTURE_STREAM_UNAVAILABLE')
    return transfer.send(batch)
  }

  renewQueueWait(id: string) {
    return this.transfers.get(id)?.renewQueueWait() ?? false
  }

  async run(input: RunInput) {
    const { id, size, body } = input
    if (this.transfers.has(id)) throw new Error('DUPLICATE_CAPTURE_STREAM')
    const controller = new AbortController()
    const signal = AbortSignal.any([input.signal, controller.signal])
    const reader = Buffer.isBuffer(body) ? undefined : body.getReader()
    const source = reader && new CaptureReader(reader, controller, input.progress)
    const closeStream = this.pool.openStream()
    let offset = 0
    let next = 1
    let session: string | undefined
    let busy = false
    let timer: ReturnType<typeof setTimeout> | undefined
    const timeout = () => { timer = setTimeout(() => controller.abort(new Error('CAPTURE_STREAM_TIMEOUT')), 300_000) }
    let finish!: () => void
    const done = new Promise<void>(resolve => { finish = resolve })
    const stop = () => {
      void reader?.cancel().catch(() => undefined)
      finish()
    }
    signal.addEventListener('abort', stop, { once: true })
    const pending = new Set<Promise<void>>()
    const preparePart = async (length: number) => {
      if (!source) {
        // The length probe already owns a pool block. Never wait for a second lease.
        if (!Buffer.isBuffer(body) || body.length !== size) throw new Error('CAPTURE_LENGTH_MISMATCH')
        input.progress(offset + length)
        return { bytes: body.subarray(offset, offset + length) }
      }
      const lease = await this.pool.acquire(length, signal)
      try {
        if (lease.bytes.length !== length) {
          return { bytes: source.chunks(lease.bytes, length, signal), release: lease.release }
        }
        await source.fill(lease.bytes, signal)
        signal.throwIfAborted()
        return lease
      } catch (error) {
        lease.release()
        throw error
      }
    }

    // Consume the source in order and overlap at most two PUTs. Only a
    // fully buffered part can release the reader before its PUT completes.
    const queuePart = async (part: ReturnType<typeof checkedParts>[number], receipts: CapturePartReceipt[]) => {
      if (pending.size >= 2) await Promise.race(pending)
      const payload = await preparePart(part.length)
      const { bytes } = payload
      const task = Promise.resolve()
        .then(() => this.put(part.url, bytes, part.length, input.type, signal))
        .then(etag => { receipts.push({ partNumber: part.partNumber, etag }) })
        .catch(error => controller.abort(error))
        .finally(() => {
          payload.release?.()
          pending.delete(task)
        })
      pending.add(task)
      if (!Buffer.isBuffer(bytes)) await task
      signal.throwIfAborted()
    }

    const send: ActiveTransfer['send'] = async batch => {
      if (busy || (session && session !== batch.uploadId)) throw new Error('INVALID_CAPTURE_SESSION')
      busy = true
      clearTimeout(timer)
      try {
        const parts = checkedParts(batch, offset, next, size)
        session = batch.uploadId
        const receipts: CapturePartReceipt[] = []
        for (const part of parts) {
          await queuePart(part, receipts)
          offset += part.length
          next++
        }
        await Promise.all(pending)
        signal.throwIfAborted()
        if (offset === size) {
          await source?.verifyEnd()
          signal.throwIfAborted()
          finish()
        } else timeout()
        return receipts.sort((a, b) => a.partNumber - b.partNumber)
      } catch (error) {
        controller.abort(error)
        // Do not let the renderer abort remote storage before every PUT has stopped.
        await Promise.allSettled(pending)
        throw new Error('CAPTURE_UPLOAD_FAILED')
      } finally {
        busy = false
      }
    }
    this.transfers.set(id, {
      send,
      renewQueueWait: () => {
        // An upload waiting for a slot can outlive the handoff deadline. Once
        // the first ticket arrives, queue messages must never prolong a stall.
        if (busy || session || signal.aborted) return false
        clearTimeout(timer)
        timeout()
        return true
      },
    })
    try {
      signal.throwIfAborted()
      timeout()
      input.ready()
      await done
      signal.throwIfAborted()
    } finally {
      clearTimeout(timer)
      this.transfers.delete(id)
      signal.removeEventListener('abort', stop)
      if (offset !== size || signal.aborted) await reader?.cancel().catch(() => undefined)
      await Promise.allSettled(pending)
      closeStream()
      reader?.releaseLock()
    }
  }
}

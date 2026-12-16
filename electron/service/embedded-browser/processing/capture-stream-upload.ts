import type { CaptureStreamReply, CaptureStreamTicket } from '../contracts/capture-upload'
import { captureTicketUrl, putCapturePart, type PutCapturePart } from './capture-part-put'
import { HlsStagingRequired } from './hls-stream-fallback'
import { CaptureReader } from './capture-reader'
import { transferBufferPool, type TransferBufferPool } from './transfer-buffer-pool'

type Offer = {
  send(ticket: CaptureStreamTicket): Promise<CaptureStreamReply>
  renew(): boolean
  stage(): boolean
}

type StreamInput = {
  id: string
  body: ReadableStream<Uint8Array>
  signal: AbortSignal
  ready(): void
  progress(received: number): void
}

/** Single-use fMP4 output. The workspace owns signing, abort and completion.
 * On an incompatible source, wait for it to retire the session before staging. */
export class CaptureStreamUploads {
  private readonly offers = new Map<string, Offer>()

  constructor(private readonly pool: TransferBufferPool = transferBufferPool, private readonly put: PutCapturePart = putCapturePart) {}

  renewQueueWait(id: string) { return this.offers.get(id)?.renew() ?? false }
  stage(id: string) { return this.offers.get(id)?.stage() ?? false }

  async send(ticket: CaptureStreamTicket) {
    const offer = this.offers.get(ticket.downloadId)
    if (!offer) throw new Error('CAPTURE_STREAM_UNAVAILABLE')
    return offer.send(ticket)
  }

  async run(input: StreamInput): Promise<'streamed' | 'stage'> {
    const { id } = input
    if (this.offers.has(id)) throw new Error('DUPLICATE_CAPTURE_STREAM')
    const controller = new AbortController()
    const signal = AbortSignal.any([input.signal, controller.signal])
    const reader = input.body.getReader()
    // HLS monitors activity on the input and encoder separately. An active
    // source may take longer than a read timeout to produce its first fragment.
    const source = new CaptureReader(reader, null, input.progress)
    const closeStream = this.pool.openStream()
    let finish!: (value: 'streamed' | 'stage') => void
    const done = new Promise<'streamed' | 'stage'>(resolve => { finish = resolve })
    let timer: ReturnType<typeof setTimeout> | undefined
    const arm = () => {
      clearTimeout(timer)
      timer = setTimeout(() => controller.abort(new Error('CAPTURE_STREAM_TIMEOUT')), 300_000)
    }
    let cancellation: Promise<void> | undefined
    const stop = () => {
      cancellation ??= reader.cancel().catch(() => undefined)
      finish('stage')
    }
    signal.addEventListener('abort', stop, { once: true })
    let session: { id: string; size: number } | undefined
    let next = 1
    let pending: Promise<CaptureStreamReply> | undefined
    let incompatible = false
    let closed = false

    const upload = async (ticket: CaptureStreamTicket, url: URL): Promise<CaptureStreamReply> => {
      const lease = await this.pool.acquire(ticket.partSize, signal)
      try {
        let part
        try {
          if (lease.bytes.length !== ticket.partSize) throw new HlsStagingRequired('CAPTURE_STREAM_BUDGET')
          part = await source.readPart(lease.bytes, signal)
        } catch (error) {
          signal.throwIfAborted()
          if (!(error instanceof HlsStagingRequired)) throw error
          incompatible = true
          arm()
          return { stage: true }
        }
        const { bytes, last } = part
        if (!last && next === 10_000) throw new Error('CAPTURE_PART_LIMIT')
        const etag = await this.put(url, bytes, bytes.length, 'video/mp4', signal)
        signal.throwIfAborted()
        next++
        if (last) {
          closed = true
          finish('streamed')
        } else arm()
        return { byteLength: bytes.length, etag, last }
      } finally {
        lease.release()
      }
    }

    this.offers.set(id, {
      renew: () => {
        if (closed || session || signal.aborted) return false
        arm()
        return true
      },
      stage: () => {
        // Only a rejected init or an explicit compatibility fallback can take this path. A failed
        // storage PUT or lost completion response must never restart the source.
        if (closed || pending || signal.aborted || (session && !incompatible)) return false
        closed = true
        stop()
        return true
      },
      send: async ticket => {
        signal.throwIfAborted()
        if (closed || pending || incompatible || typeof ticket.uploadId !== 'string' || !ticket.uploadId
          || ticket.partNumber !== next || !Number.isSafeInteger(ticket.partSize) || ticket.partSize <= 0
          || (session && (ticket.uploadId !== session.id || ticket.partSize !== session.size))
          || typeof ticket.presignedUrl !== 'string') throw new Error('INVALID_CAPTURE_TICKET')
        const url = captureTicketUrl(ticket.presignedUrl)
        session ??= { id: ticket.uploadId, size: ticket.partSize }
        clearTimeout(timer)
        pending = upload(ticket, url)
        try {
          return await pending
        } catch {
          controller.abort(new Error('CAPTURE_UPLOAD_FAILED'))
          throw new Error('CAPTURE_UPLOAD_FAILED')
        } finally {
          pending = undefined
        }
      },
    })
    try {
      signal.throwIfAborted()
      arm()
      input.ready()
      const result = await done
      signal.throwIfAborted()
      return result
    } finally {
      closed = true
      this.offers.delete(id)
      signal.removeEventListener('abort', stop)
      clearTimeout(timer)
      stop()
      await Promise.allSettled([cancellation, pending])
      reader.releaseLock()
      closeStream()
    }
  }
}

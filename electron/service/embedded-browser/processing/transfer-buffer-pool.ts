import { isSystemMemoryLow } from '../../../system-memory'
import { getBrowserTransferBufferBytes, onBrowserTransferBufferChange } from './transfer-buffer-policy'

type Lease = { bytes: Buffer; release(): void }
type Request = {
  size: number
  grant: (lease: Lease) => void
  fail: (error: unknown) => void
  detach: () => void
}

/** A single FIFO for all workspace windows. Never hold a partial allocation while waiting for more. */
export class TransferBufferPool {
  private readonly pending: Request[] = []
  private streams = 0
  private reserved = 0
  private used = 0
  private readonly idle: Buffer[] = []
  private idleBytes = 0

  constructor(
    private readonly limit = getBrowserTransferBufferBytes,
    private readonly low = isSystemMemoryLow,
  ) {}

  // Keep reusable blocks between signing batches, release the cache at the last close.
  openStream() {
    this.streams++
    return () => {
      if (--this.streams === 0) this.trim()
    }
  }

  // Fragment readers allocate their own blocks. Reserve those bytes here,
  // leaving a full PUT slot even if the user later selects the minimum limit.
  tryReserveMedia(preferred: number) {
    const mib = 1024 * 1024
    const limit = this.limit()
    const size = Math.min(preferred, Math.min(limit / 2, 48 * mib) - this.reserved, limit - this.reserved - this.used)
    if (size < 16 * mib || this.pending.length || this.low()) return
    if (this.reserved + this.used + this.idleBytes + size > limit) this.trim()
    this.reserved += size
    let released = false
    return { size, release: () => {
      if (released) return
      released = true
      this.reserved -= size
      this.drain()
    } }
  }

  // A length probe can outlive the network request while waiting in the upload
  // queue. Never queue behind it or occupy the remaining space needed by active PUTs.
  tryReservePrefix(): Lease | undefined {
    const limit = this.limit()
    const size = Math.min(16 * 1024 * 1024, Math.floor(limit / 2))
    if (!size || this.pending.length || this.low() || this.reserved + size > Math.min(limit / 2, 32 * 1024 * 1024)
      || this.reserved + this.used + size > limit) return
    if (this.reserved + this.used + this.idleBytes + size > limit) this.trim()
    let bytes: Buffer
    try { bytes = Buffer.allocUnsafeSlow(size) }
    catch { return }
    this.reserved += size
    let released = false
    return { bytes, release: () => {
      if (released) return
      released = true
      this.reserved -= size
      this.drain()
    } }
  }

  acquire(size: number, signal: AbortSignal): Promise<Lease> {
    if (signal.aborted) return Promise.reject(signal.reason)
    if (!Number.isSafeInteger(size) || size < 1) return Promise.reject(new RangeError('INVALID_BUFFER_SIZE'))
    return new Promise((grant, fail) => {
      const cancel = () => {
        const index = this.pending.indexOf(request)
        if (index < 0) return
        this.pending.splice(index, 1)
        fail(signal.reason)
        this.drain()
      }
      const request = { size, grant, fail, detach: () => signal.removeEventListener('abort', cancel) }
      signal.addEventListener('abort', cancel, { once: true })
      this.pending.push(request)
      this.drain()
    })
  }

  drain() {
    const limit = this.limit() - this.reserved
    if (limit <= 0) { this.trim(); return }
    const low = this.pending.length > 0 && this.low()
    const softLimit = low ? Math.min(limit, 16 * 1024 * 1024) : limit
    if (this.used + this.idleBytes > softLimit) this.trim()
    while (this.pending.length) {
      const next = this.pending[0]
      // Oversized service parts stream through a single reusable block. Under
      // pressure make forward progress on one block rather than waiting forever.
      const size = next.size > softLimit ? Math.min(softLimit, 1024 * 1024) : next.size
      if ((low && this.used > 0) || this.used + size > limit) return
      this.pending.shift()
      next.detach()
      const index = this.idle.findIndex(buffer => buffer.length === size)
      const cached = index >= 0 ? this.idle.splice(index, 1)[0] : undefined
      if (cached) this.idleBytes -= size
      if (this.used + this.idleBytes + size > softLimit) this.trim()
      let bytes: Buffer
      try { bytes = cached ?? Buffer.allocUnsafeSlow(size) }
      catch (error) { next.fail(error); continue }
      this.used += size
      let released = false
      next.grant({ bytes, release: () => {
        if (released) return
        released = true
        this.used -= size
        if (!this.streams && !this.used && !this.pending.length) this.trim()
        else if (this.idle.length < 2 && size >= 1024 * 1024 && size <= 16 * 1024 * 1024) {
          this.idle.push(bytes)
          this.idleBytes += size
        }
        this.drain()
      } })
    }
  }

  private trim() {
    this.idle.length = 0
    this.idleBytes = 0
  }
}

export const transferBufferPool = new TransferBufferPool()
onBrowserTransferBufferChange(() => transferBufferPool.drain())

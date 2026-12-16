export class CaptureReader {
  private remainder?: Uint8Array
  private received = 0
  private reported = 0

  constructor(
    private readonly reader: ReadableStreamDefaultReader<Uint8Array>,
    private readonly abort: AbortController | null,
    private readonly progress: (received: number) => void,
  ) {}

  private async read() {
    // Bound inactivity only. Slow PUTs and waiting for a buffer are deliberate backpressure.
    const abort = this.abort
    if (!abort) return this.reader.read()
    const timeout = setTimeout(() => abort.abort(new Error('CAPTURE_SOURCE_TIMEOUT')), 90_000)
    try { return await this.reader.read() }
    finally { clearTimeout(timeout) }
  }

  private async hasBytes() {
    while (!this.remainder?.length) {
      const { done, value } = await this.read()
      if (done) return false
      this.remainder = value
    }
    return true
  }

  async fill(target: Buffer, signal: AbortSignal, allowShort = false) {
    let offset = 0
    while (offset < target.length) {
      signal.throwIfAborted()
      if (!this.remainder?.length) {
        const available = await this.hasBytes()
        signal.throwIfAborted()
        if (!available) {
          if (!allowShort || !offset) throw new Error('CAPTURE_LENGTH_MISMATCH')
          this.progress(this.received)
          return offset
        }
      }
      const bytes = this.remainder!
      const count = Math.min(bytes.length, target.length - offset)
      target.set(bytes.subarray(0, count), offset)
      offset += count
      this.received += count
      if (offset === target.length || this.received - this.reported >= 512 * 1024) {
        this.progress(this.received)
        this.reported = this.received
      }
      this.remainder = bytes.length > count ? bytes.subarray(count) : undefined
    }
    return offset
  }

  // A one-chunk lookahead handles exact part boundaries, including part 10,000.
  // EOF must include successful encoder exit, not just a closed stdout pipe.
  async readPart(buffer: Buffer, signal: AbortSignal) {
    const size = await this.fill(buffer, signal, true)
    const last = size < buffer.length || !await this.hasBytes()
    signal.throwIfAborted()
    return { bytes: buffer.subarray(0, size), last }
  }

  async *chunks(buffer: Buffer, size: number, signal: AbortSignal) {
    while (size) {
      const piece = buffer.subarray(0, Math.min(buffer.length, size))
      await this.fill(piece, signal)
      yield piece
      size -= piece.length
    }
  }

  async verifyEnd() {
    if (await this.hasBytes()) throw new Error('CAPTURE_LENGTH_MISMATCH')
  }
}

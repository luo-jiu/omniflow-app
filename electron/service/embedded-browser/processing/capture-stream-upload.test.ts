import { afterEach, describe, expect, it, vi } from 'vitest'
import { HlsStagingRequired } from './hls-stream-fallback'
import { TransferBufferPool } from './transfer-buffer-pool'
import { CaptureStreamUploads } from './capture-stream-upload'
import type { PutCapturePart } from './capture-part-put'

const ticket = { downloadId: 'hls', uploadId: 'session', partNumber: 1, partSize: 4, presignedUrl: 'https://storage.invalid/1' }

function setup(body: ReadableStream<Uint8Array>, put: PutCapturePart = async () => 'tag') {
  const controller = new AbortController()
  const pool = new TransferBufferPool(() => 8, () => false)
  const uploads = new CaptureStreamUploads(pool, put)
  const progress = vi.fn()
  const done = uploads.run({ id: 'hls', body, signal: controller.signal, ready: vi.fn(), progress })
  return { uploads, done, controller, progress, pool }
}

afterEach(() => { vi.useRealTimers() })

describe('unknown-length capture upload', () => {
  it.each(['a', 'abcd', 'abcdef', 'abcdefgh', 'abcdefghijkl'])('detects the final byte without an empty extra PUT (%s)', async text => {
    const output: Buffer[] = []
    const { uploads, done, progress } = setup(new Response(text).body!, async (_url, body) => {
      expect(Buffer.isBuffer(body)).toBe(true)
      output.push(Buffer.from(body as Buffer))
      return 'tag'
    })
    const parts = Math.ceil(text.length / 4)
    for (let number = 1; number <= parts; number++) {
      await expect(uploads.send({ ...ticket, partNumber: number })).resolves.toMatchObject({
        byteLength: Math.min(4, text.length - 4 * (number - 1)), last: number === parts,
      })
    }
    expect(await done).toBe('streamed')
    expect(progress).toHaveBeenLastCalledWith(text.length)
    expect(Buffer.concat(output).toString()).toBe(text)
    expect(uploads.stage('hls')).toBe(false)
    await expect(uploads.send(ticket)).rejects.toThrow('UNAVAILABLE')
  })

  it('waits for the queue, but retires an offer after the owner stops renewing', async () => {
    vi.useFakeTimers()
    const cancel = vi.fn()
    const { done, uploads } = setup(new ReadableStream({ cancel }))
    const failed = expect(done).rejects.toThrow('CAPTURE_STREAM_TIMEOUT')
    await vi.advanceTimersByTimeAsync(270_000)
    expect(uploads.renewQueueWait('hls')).toBe(true)
    await vi.advanceTimersByTimeAsync(300_001)
    await failed
    expect(cancel).toHaveBeenCalledOnce()
    expect(uploads.renewQueueWait('hls')).toBe(false)
  })

  it('requires explicit retirement before restarting an incompatible source', async () => {
    let n = 0
    const put = vi.fn(async () => 'tag')
    const { done, uploads } = setup(new ReadableStream({
      pull(c) {
        if (n++ === 0) c.enqueue(Buffer.from('abcdef'))
        else c.error(new HlsStagingRequired('HLS_STREAM_FFMPEG_FAILED'))
      },
    }, { highWaterMark: 0 }), put)
    await expect(uploads.send(ticket)).resolves.toMatchObject({ last: false })
    expect(uploads.renewQueueWait('hls')).toBe(false)
    expect(uploads.stage('hls')).toBe(false)
    await expect(uploads.send({ ...ticket, partNumber: 2, presignedUrl: 'invalid url?query' }))
      .rejects.toThrow('INVALID_CAPTURE_TICKET')
    for (const bad of [{ uploadId: 'changed' }, { partNumber: 4 }, { partSize: 2 }, { presignedUrl: 'file:///x' }]) {
      await expect(uploads.send({ ...ticket, partNumber: 2, ...bad })).rejects.toThrow()
    }
    await expect(uploads.send({ ...ticket, partNumber: 2 })).resolves.toEqual({ stage: true })
    expect(uploads.stage('hls')).toBe(true)
    expect(await done).toBe('stage')
    expect(put).toHaveBeenCalledOnce()
  })

  it('does not replay a failed storage write as a staged upload', async () => {
    const { done, uploads } = setup(new Response('text').body!, async () => { throw new Error('storage failed') })
    await Promise.all([expect(uploads.send(ticket)).rejects.toThrow('UPLOAD_FAILED'), expect(done).rejects.toThrow('UPLOAD_FAILED')])
    expect(uploads.stage('hls')).toBe(false)
  })

  it('waits for cancellation and drains a pending PUT before returning its lease', async () => {
    let release!: () => void
    const finished = new Promise<void>(resolve => { release = resolve })
    const put = vi.fn(async () => { await finished; return 'tag' })
    const { uploads, done, controller, pool } = setup(new Response('abcdef').body!, put)
    const stopped = Promise.all([expect(uploads.send(ticket)).rejects.toThrow(), expect(done).rejects.toMatchObject({ name: 'AbortError' })])
    await vi.waitFor(() => expect(put).toHaveBeenCalledOnce())
    await expect(uploads.send(ticket)).rejects.toThrow()
    controller.abort()
    const gotLease = vi.fn()
    const held = pool.acquire(8, new AbortController().signal).then(l => { gotLease(); l.release() })
    await Promise.resolve()
    expect(gotLease).not.toHaveBeenCalled()
    release()
    await stopped
    await held
  })

  it('keeps output slots available after the limit drops and under system pressure', async () => {
    const mib = 1024 ** 2
    let limit = 256 * mib
    let low = false
    const pool = new TransferBufferPool(() => limit, () => low)
    const reserved = pool.tryReserveMedia(48 * mib)!
    expect(reserved.size).toBe(48 * mib)
    limit = 64 * mib
    low = true
    expect(pool.tryReserveMedia(32 * mib)).toBeUndefined()
    expect(pool.tryReservePrefix()).toBeUndefined()
    const output = await pool.acquire(16 * mib, new AbortController().signal)
    expect(output.bytes.length).toBe(16 * mib)
    output.release()
    reserved.release()
    reserved.release()
    low = false
    const next = pool.tryReserveMedia(48 * mib)!
    expect(next.size).toBe(32 * mib)
    next.release()
  })
})

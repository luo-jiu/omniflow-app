import { createServer } from 'node:http'
import { once } from 'node:events'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { CaptureUploads } from './capture-upload'
import { captureContentLength } from './capture-range-source'
import { TransferBufferPool } from './transfer-buffer-pool'
import type { CaptureUploadBatch } from '../contracts/capture-upload'

const server = createServer()
afterEach(() => {
  vi.useRealTimers()
  server.closeAllConnections()
  server.close()
  server.removeAllListeners('request')
})

async function listen() {
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  if (!address || typeof address === 'string') throw new Error()
  return 'http://127.0.0.1:' + address.port
}

function pool(limit = 64) {
  return new TransferBufferPool(() => limit, () => false)
}

function batch(start: number, lengths: number[], url = 'https://storage.invalid', first = 1): CaptureUploadBatch {
  let offset = start
  return { uploadId: 'up', downloadId: 'capture', parts: lengths.map((length, i) => {
    const byteOffset = offset
    offset += length
    return { byteOffset, byteLength: length, partNumber: first + i, presignedUrl: url + '/' + (first + i) }
  }) }
}

function start(uploads: CaptureUploads, body: ReadableStream<Uint8Array>, size: number) {
  const controller = new AbortController()
  const progress = vi.fn()
  const done = uploads.run({ id: 'capture', signal: controller.signal, size, body, ready: vi.fn(), progress })
  return { controller, progress, done }
}

describe('browser capture buffer', () => {
  it('respects dynamic limits, queue order and cancellation without revoking in-flight buffers', async () => {
    let limit = 8
    let pressure = false
    const shared = new TransferBufferPool(() => limit, () => pressure)
    const abort = new AbortController()
    const signal = new AbortController().signal
    const existing = await shared.acquire(6, signal)
    const waiting = shared.acquire(5, abort.signal)
    const marker = vi.fn()
    const later = shared.acquire(2, signal).then(lease => { marker(); return lease })
    await Promise.resolve()
    expect(marker).not.toHaveBeenCalled()
    abort.abort()
    await expect(waiting).rejects.toMatchObject({ name: 'AbortError' })
    const ready = await later
    expect(marker).toHaveBeenCalledOnce()
    limit = 4
    existing.release()
    existing.release()
    pressure = true
    const next = shared.acquire(2, signal).then(lease => { marker(); return lease })
    await Promise.resolve()
    expect(marker).toHaveBeenCalledOnce()
    ready.release()
    ;(await next).release()
    pressure = false
    const large = await shared.acquire(8, signal)
    expect(large.bytes.length).toBe(4)
    large.release()
  })

  it('retains the original body for unknown, partial or compressed responses', () => {
    for (const res of [new Response('test'), new Response('test', { status: 206, headers: { 'content-length': '4' } }),
      new Response('test', { headers: { 'content-length': '4', 'content-encoding': 'gzip' } })]) {
      expect(captureContentLength(res)).toBe(0)
      expect(res.bodyUsed).toBe(false)
    }
    expect(captureContentLength(new Response('test', { headers: { 'content-length': '4' } }))).toBe(4)
  })

  it('uploads the first part before EOF, retries the exact same bytes and signs the tail separately', async () => {
    const seen = new Map<string, string[]>()
    let push!: ReadableStreamDefaultController<Uint8Array>
    const body = new ReadableStream<Uint8Array>({ start(c) { push = c; c.enqueue(Buffer.from('abcde')) } })
    server.on('request', async (req, res) => {
      const chunks: Buffer[] = []
      for await (const chunk of req) chunks.push(chunk)
      const key = req.url!
      const history = seen.get(key) ?? []
      history.push(Buffer.concat(chunks).toString())
      seen.set(key, history)
      if (key === '/1' && history.length === 1) {
        push.enqueue(Buffer.from('fghij'))
        push.close()
        res.writeHead(503).end()
      } else res.writeHead(200, { ETag: '"tag' + key + '"' }).end()
    })
    const url = await listen()
    const uploads = new CaptureUploads(pool(8))
    const { done, progress } = start(uploads, body, 10)
    expect(await uploads.send(batch(0, [4, 4], url))).toEqual([
      { partNumber: 1, etag: 'tag/1' }, { partNumber: 2, etag: 'tag/2' },
    ])
    expect(await uploads.send(batch(8, [2], url, 3))).toEqual([{ partNumber: 3, etag: 'tag/3' }])
    await done
    expect(Object.fromEntries(seen)).toEqual({ '/1': ['abcd', 'abcd'], '/2': ['efgh'], '/3': ['ij'] })
    expect(progress).toHaveBeenLastCalledWith(10)
    await expect(uploads.send(batch(0, [4]))).rejects.toThrow('UNAVAILABLE')
  })

  it('supports a service part larger than the budget with a single reusable block', async () => {
    const input = Buffer.from('exactly 19 bytes!!!')
    const received: Buffer[] = []
    server.on('request', async (req, res) => {
      for await (const chunk of req) received.push(chunk)
      res.writeHead(200, { ETag: 'ok' }).end()
    })
    const url = await listen()
    const uploads = new CaptureUploads(pool(3))
    const { done } = start(uploads, new Response(input).body!, input.length)
    await uploads.send(batch(0, [input.length], url))
    await done
    expect(Buffer.concat(received)).toEqual(input)
  })

  it.each(['abc', 'abcde'])('requires the declared length to match before returning the last receipt (%s)', async value => {
    const uploads = new CaptureUploads(pool(), async () => 'tag')
    const { done } = start(uploads, new Response(value).body!, 4)
    await Promise.all([
      expect(uploads.send(batch(0, [4]))).rejects.toThrow(),
      expect(done).rejects.toThrow('LENGTH_MISMATCH'),
    ])
  })

  it('rejects gaps and replays without reading the next bytes', async () => {
    const put = vi.fn(async () => 'tag')
    const uploads = new CaptureUploads(pool(), put)
    const { done } = start(uploads, new Response('abcdef').body!, 6)
    await uploads.send(batch(0, [3]))
    await Promise.all([expect(uploads.send(batch(0, [3]))).rejects.toThrow(), expect(done).rejects.toThrow('INVALID_CAPTURE_PART')])
    expect(put).toHaveBeenCalledOnce()
  })

  it.each(['no bytes', 'no EOF'])('times out stalled source reads (%s) and releases the buffer', async phase => {
    vi.useFakeTimers()
    const cancel = vi.fn()
    const shared = pool(4)
    const uploads = new CaptureUploads(shared, async () => 'etag')
    const body = new ReadableStream<Uint8Array>({
      start(c) { if (phase === 'no EOF') c.enqueue(Buffer.from('abcd')) },
      cancel,
    })
    const { done } = start(uploads, body, 4)
    const failed = Promise.all([
      expect(done).rejects.toThrow('CAPTURE_SOURCE_TIMEOUT'),
      expect(uploads.send(batch(0, [4]))).rejects.toThrow('CAPTURE_UPLOAD_FAILED'),
    ])
    await vi.advanceTimersByTimeAsync(90_001)
    await failed
    expect(cancel).toHaveBeenCalledOnce()
    ;(await shared.acquire(4, new AbortController().signal)).release()
  })

  it('extends queue waits only before the first ticket and expires abandoned transfers', async () => {
    vi.useFakeTimers()
    const uploads = new CaptureUploads(pool(), async () => 'tag')
    const { done } = start(uploads, new Response('abcd').body!, 4)
    const failed = expect(done).rejects.toThrow('CAPTURE_STREAM_TIMEOUT')
    await vi.advanceTimersByTimeAsync(240_000)
    expect(uploads.renewQueueWait('unknown')).toBe(false)
    expect(uploads.renewQueueWait('capture')).toBe(true)
    await vi.advanceTimersByTimeAsync(120_000)
    await uploads.send(batch(0, [2]))
    await vi.advanceTimersByTimeAsync(240_000)
    expect(uploads.renewQueueWait('capture')).toBe(false)
    await vi.advanceTimersByTimeAsync(60_001)
    await failed
    expect(uploads.renewQueueWait('capture')).toBe(false)
  })

  it('retires an offer that the renderer never accepts', async () => {
    vi.useFakeTimers()
    const cancel = vi.fn()
    const uploads = new CaptureUploads(pool())
    const { done } = start(uploads, new ReadableStream({ cancel }), 4)
    const failed = expect(done).rejects.toThrow('CAPTURE_STREAM_TIMEOUT')
    await vi.advanceTimersByTimeAsync(300_001)
    await failed
    expect(cancel).toHaveBeenCalledOnce()
    await expect(uploads.send(batch(0, [4]))).rejects.toThrow('UNAVAILABLE')
  })

  it('does not settle a failed batch while a sibling PUT is still draining', async () => {
    let release!: () => void
    const drain = new Promise<void>(resolve => { release = resolve })
    const aborted = vi.fn()
    const uploads = new CaptureUploads(pool(), async (url, _body, _length, _type, signal) => {
      if (url.pathname === '/2') throw new Error('failed PUT')
      signal.addEventListener('abort', aborted)
      await drain
      return 'etag'
    })
    const { done } = start(uploads, new Response('abcdefgh').body!, 8)
    const settled = vi.fn()
    const failed = Promise.all([
      expect(done).rejects.toThrow('failed PUT'),
      expect(uploads.send(batch(0, [4, 4])).finally(settled)).rejects.toThrow('CAPTURE_UPLOAD_FAILED'),
    ])
    await vi.waitFor(() => expect(aborted).toHaveBeenCalledOnce())
    expect(settled).not.toHaveBeenCalled()
    release()
    await failed
    expect(settled).toHaveBeenCalledOnce()
  })

  it('reuses a released block across batches even under pressure, then evicts it on close', async () => {
    const size = 1024 * 1024
    const shared = new TransferBufferPool(() => size, () => true)
    const close = shared.openStream()
    const signal = new AbortController().signal
    const first = await shared.acquire(size, signal)
    first.release()
    const second = await shared.acquire(size, signal)
    expect(second.bytes).toBe(first.bytes)
    second.release()
    close()
    const third = await shared.acquire(size, signal)
    expect(third.bytes).not.toBe(second.bytes)
    third.release()
  })

  it('cancels a stalled reader and returns the lease', async () => {
    const cancel = vi.fn()
    const shared = pool(4)
    const uploads = new CaptureUploads(shared)
    const { done, controller } = start(uploads, new ReadableStream({ cancel }), 4)
    const sending = uploads.send(batch(0, [4]))
    await Promise.resolve()
    controller.abort()
    await Promise.all([expect(sending).rejects.toThrow(), expect(done).rejects.toMatchObject({ name: 'AbortError' })])
    expect(cancel).toHaveBeenCalledOnce()
    ;(await shared.acquire(4, new AbortController().signal)).release()
  })
})

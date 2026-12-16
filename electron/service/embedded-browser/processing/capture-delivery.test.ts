import { afterEach, describe, expect, it, vi } from 'vitest'
import type { CapturedResourceFetchResult } from '../integrations/captured-resource-access'
import { deliverCapturedFile } from './capture-delivery'
import { captureRangeSource } from './capture-range-source'
import { TransferBufferPool } from './transfer-buffer-pool'
import { CaptureUploads } from './capture-upload'

const url = 'https://example.test/file'
function result(response: Response, method = 'GET'): CapturedResourceFetchResult {
  return {
    response, finalUrl: url, redirectCount: 0,
    resource: { tabId: 'tab', id: 'file', kind: 'media', source: 'network', method, url, capturedAt: 1 },
  }
}
function range(text: string, span: string, etag = '"v1"', headers = {}) {
  return result(new Response(text, { status: 206, headers: { 'content-range': 'bytes ' + span, etag, ...headers } }))
}
function stream(...chunks: string[]) {
  return new ReadableStream<Uint8Array>({
    start(controller) {
      for (const text of chunks) controller.enqueue(Buffer.from(text))
      controller.close()
    },
  })
}
const signal = new AbortController().signal
afterEach(() => { vi.useRealTimers() })

describe('bounded length detection before upload', () => {
  it.each([['a', 'bc'], ['ab', 'cd']])('uses a single reusable lease right up to the limit (%s, %s)', async (a, b) => {
    const pool = new TransferBufferPool(() => 8, () => false)
    const stage = vi.fn()
    const received: Buffer[] = []
    const uploads = new CaptureUploads(pool, async (_, bytes) => {
      if (!Buffer.isBuffer(bytes)) throw new Error('expected buffered body')
      received.push(Buffer.from(bytes))
      return 'tag'
    })
    await deliverCapturedFile(result(new Response(stream(a, b))), signal, vi.fn(), {
      stage,
      stream: async (body, size) => {
        expect(size).toBe(a.length + b.length)
        expect(pool.tryReservePrefix()).toBeUndefined()
        const done = uploads.run({ id: 'id', body, size, signal, progress: vi.fn(), ready: vi.fn() })
        await uploads.send({ downloadId: 'id', uploadId: 'up', parts: [
          { partNumber: 1, byteOffset: 0, byteLength: size, presignedUrl: url },
        ] })
        await done
      },
    }, pool)
    expect(stage).not.toHaveBeenCalled()
    expect(Buffer.concat(received).toString()).toBe(a + b)
    const next = pool.tryReservePrefix()
    expect(next).toBeDefined()
    next?.release()
  })

  it.each([['12', '34567', '89'], ['1234', '5', '6789'], ['123456789', '', '']])(
    'hands the original prefix, overflow and suffix to staging without refetching (%s)', async (a, b, c) => {
      const pool = new TransferBufferPool(() => 8, () => false)
      const get = vi.fn()
      const direct = vi.fn()
      const received = await deliverCapturedFile(result(new Response(stream(a, b, c))), signal, get, {
        stage: response => response.text(), stream: direct,
      }, pool)
      expect(received).toBe('123456789')
      expect(direct).not.toHaveBeenCalled()
      expect(get).not.toHaveBeenCalled()
    },
  )

  it('never holds up active uploads behind a queued length probe', async () => {
    let low = false
    const pool = new TransferBufferPool(() => 8, () => low)
    const prefix = pool.tryReservePrefix()!
    low = true
    const ordinary = await pool.acquire(8, signal)
    expect(ordinary.bytes.length).toBe(4)
    const initial = result(new Response('file'))
    const stage = vi.fn(async () => {})
    await deliverCapturedFile(initial, signal, vi.fn(), { stage, stream: vi.fn() }, pool)
    expect(stage).toHaveBeenCalledWith(initial.response)
    expect(initial.response.bodyUsed).toBe(false)
    ordinary.release()
    prefix.release()
  })

  it.each(['cancel', 'timeout'])('releases a stalled probe on %s', async kind => {
    vi.useFakeTimers()
    const controller = new AbortController()
    const pool = new TransferBufferPool(() => 8, () => false)
    const cancel = vi.fn()
    const initial = result(new Response(new ReadableStream({ cancel })))
    const stage = vi.fn()
    const upload = vi.fn()
    const failed = expect(deliverCapturedFile(initial, controller.signal, vi.fn(), { stage, stream: upload }, pool)).rejects.toThrow()
    await vi.advanceTimersByTimeAsync(1)
    if (kind === 'cancel') controller.abort()
    else await vi.advanceTimersByTimeAsync(90_000)
    await failed
    expect(cancel).toHaveBeenCalledOnce()
    expect(stage).not.toHaveBeenCalled()
    expect(upload).not.toHaveBeenCalled()
    const lease = pool.tryReservePrefix()
    expect(lease).toBeDefined()
    lease?.release()
  })
})

describe('contiguous captured file delivery', () => {
  it('uses the same validation for local and staged captures without claiming upload buffers', async () => {
    const stage = vi.fn(async (response: Response, expected?: number) => {
      expect(response.headers.has('content-range')).toBe(false)
      expect(response.headers.get('content-length')).toBe('4')
      expect(expected).toBe(4)
      return response.text()
    })
    const tail = vi.fn(async () => range('cd', '2-3/4'))
    await expect(deliverCapturedFile(range('ab', '0-1/4'), signal, tail, { stage })).resolves.toBe('abcd')
    await expect(deliverCapturedFile(range('cd', '2-3/4'), signal, tail, { stage })).rejects.toThrow('INCOMPLETE')
    expect(stage).toHaveBeenCalledOnce()
    expect(tail).toHaveBeenCalledOnce()
  })

  it.each([new Response(null, { status: 204 }), new Response('', { headers: { 'content-length': '0' } })])(
    'rejects an empty capture before publishing (%#)', async response => {
      const stage = vi.fn()
      await expect(deliverCapturedFile(result(response), signal, vi.fn(), { stage })).rejects.toThrow('EMPTY_RESPONSE')
      expect(stage).not.toHaveBeenCalled()
    },
  )

  it('accepts a complete 206 even without a validator', async () => {
    const initial = range('abcd', '0-3/4', '')
    const source = await captureRangeSource(initial, vi.fn(), signal)
    expect(source?.size).toBe(4)
    expect(await new Response(source!.body).text()).toBe('abcd')
  })

  it('joins validated ranges with different boundaries and resumes a truncated GET at the exact byte', async () => {
    const initial = result(new Response('ab', { headers: { 'content-length': '8', etag: '"v1"' } }))
    const fetchTail = vi.fn().mockResolvedValueOnce(range('cde', '2-4/8')).mockResolvedValueOnce(range('fgh', '5-7/8'))
    const source = await captureRangeSource(initial, fetchTail, signal)
    expect(await new Response(source!.body).text()).toBe('abcdefgh')
    expect(fetchTail.mock.calls.map(args => args[0])).toEqual([2, 5])
  })

  it('recovers a read error without replaying the previous prefix', async () => {
    let sent = false
    const initial = result(new Response(new ReadableStream({
      pull(c) {
        if (sent) c.error(new Error('network reset'))
        else { c.enqueue(Buffer.from('abc')); sent = true }
      },
    }), { headers: { 'content-length': '6', etag: '"v1"' } }))
    const fetchTail = vi.fn(async () => range('def', '3-5/6'))
    const source = await captureRangeSource(initial, fetchTail, signal)
    expect(await new Response(source!.body).text()).toBe('abcdef')
    expect(fetchTail).toHaveBeenCalledWith(3, expect.any(AbortSignal))
  })

  it.each([
    () => range('abc', '1-3/4'), () => range('abc', '0-2/*'), () => range('abc', '0-2/4', 'W/"weak"'),
    () => range('abc', '0-2/3', '"v1"', { 'content-length': '2' }),
    () => range('abc', '0-2/3', '"v1"', { 'content-encoding': 'gzip' }),
    () => ({ ...range('ab', '0-1/4'), resource: { ...range('ab', '0-1/4').resource, method: 'POST' } }),
  ])('does not stage an unverifiable partial response (%#)', async make => {
    const stage = vi.fn()
    const send = vi.fn()
    await expect(deliverCapturedFile(make(), signal, vi.fn(), { stage, stream: send })).rejects.toThrow('INCOMPLETE')
    expect(stage).not.toHaveBeenCalled()
    expect(send).not.toHaveBeenCalled()
  })

  it.each([
    () => range('cd', '2-3/4', '"v2"'), () => range('cd', '2-3/5'), () => range('bcd', '1-3/4'),
    () => range('d', '3-3/4'), () => result(new Response('abcd')),
    () => ({ ...range('cd', '2-3/4'), finalUrl: url + '/other' }), () => range('cde', '2-3/4'),
  ])('refuses a changed or invalid continuation (%#)', async make => {
    const source = await captureRangeSource(range('ab', '0-1/4'), async () => make(), signal)
    await expect(new Response(source!.body).text()).rejects.toThrow('INCOMPLETE')
  })

  it('cancels the outstanding range fetch when the upload stops', async () => {
    const cancelled = vi.fn()
    const tail = vi.fn((_offset: number, active: AbortSignal) => new Promise<CapturedResourceFetchResult>((_, reject) => {
      active.addEventListener('abort', () => { cancelled(); reject(active.reason) }, { once: true })
    }))
    const source = await captureRangeSource(range('ab', '0-1/4'), tail, signal)
    const reader = source!.body.getReader()
    await reader.read()
    const read = reader.read()
    await vi.waitFor(() => expect(tail).toHaveBeenCalledOnce())
    await reader.cancel()
    await read
    expect(cancelled).toHaveBeenCalledOnce()
  })
})

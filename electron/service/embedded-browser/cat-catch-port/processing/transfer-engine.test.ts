import { describe, expect, it, vi } from 'vitest'

import { FragmentHttpRetryScope } from './fragment-http-retry'
import { TransferEngine } from './transfer-engine'

describe('TransferEngine', () => {
  it('transfer.concurrent-retry-abort-order', async () => {
    const attemptsByIndex = new Map<number, number>()
    const fetchImpl = vi.fn(async (input: string, _init?: RequestInit) => {
      void _init
      const index = Number(input.split('/').pop())
      const attempt = (attemptsByIndex.get(index) || 0) + 1
      attemptsByIndex.set(index, attempt)
      if (index === 0) {
        await new Promise(resolve => setTimeout(resolve, 15))
      }
      if (index === 1 && attempt === 1) {
        return new Response('temporary failure', { status: 503 })
      }
      return new Response(Uint8Array.from([index]).buffer)
    })
    const pushed: number[] = []
    const engine = new TransferEngine({
      fetch: fetchImpl,
      fragments: [0, 1, 2].map(index => ({
        byteRange: { length: 2, offset: index * 2 },
        index,
        url: `https://media.example/${index}`,
      })),
      maxRetries: 1,
      thread: 3,
    })
    const completed = new Promise<void>((resolve, reject) => {
      engine.on('sequentialPush', buffer => pushed.push(new Uint8Array(buffer)[0]))
      engine.on('allCompleted', () => resolve())
      engine.on('failed', (_fragments, errors) => reject(new Error(`unexpected failures: ${errors.size}`)))
    })

    engine.start()
    await completed

    expect(pushed).toEqual([0, 1, 2])
    expect(fetchImpl).toHaveBeenCalledTimes(4)
    expect(new Headers(fetchImpl.mock.calls[0]?.[1]?.headers).get('range')).toBe('bytes=0-1')
    expect(new Headers(fetchImpl.mock.calls.find(([input]) => input.endsWith('/1'))?.[1]?.headers).get('range'))
      .toBe('bytes=2-3')
    engine.destroy()
  })

  it('transfer.range-terminal-race', async () => {
    const fetchImpl = vi.fn(async (input: string) => (
      new Response(Uint8Array.from([Number(input.split('/').pop())]).buffer)
    ))
    const engine = new TransferEngine({
      fetch: fetchImpl,
      fragments: [0, 1, 2, 3].map(index => ({
        index,
        url: `https://media.example/${index}`,
      })),
      thread: 4,
    })
    let allCompleted = 0
    const completed = new Promise<void>((resolve, reject) => {
      engine.on('allCompleted', () => {
        allCompleted += 1
        resolve()
      })
      engine.on('failed', (_fragments, errors) => reject(new Error(`unexpected failures: ${errors.size}`)))
    })

    engine.start()
    await completed
    await new Promise(resolve => setTimeout(resolve, 0))

    expect(allCompleted).toBe(1)
    expect(engine.state).toBe('done')
    expect(engine.running).toBe(0)
    engine.destroy()
  })

  it('transfer.protocol-buffer-sink-backpressure', async () => {
    const thread = 3
    const fragmentCount = 18
    let activeSinks = 0
    let maxActiveSinks = 0
    const written = new Map<number, number>()
    const engine = new TransferEngine({
      bufferSink: async (buffer, fragment) => {
        activeSinks += 1
        maxActiveSinks = Math.max(maxActiveSinks, activeSinks)
        await new Promise(resolve => setTimeout(resolve, 4))
        written.set(Number(fragment.index), new Uint8Array(buffer)[0] || 0)
        activeSinks -= 1
      },
      fetch: async (input) => {
        const index = Number(input.split('/').pop())
        return new Response(Uint8Array.from([index]))
      },
      fragments: Array.from({ length: fragmentCount }, (_item, index) => ({
        url: `https://media.example/${index}`,
      })),
      thread,
    })
    const completed = new Promise<void>((resolve, reject) => {
      engine.on('allCompleted', () => resolve())
      engine.on('failed', (_fragments, errors) => reject(new Error(`unexpected failures: ${errors.size}`)))
    })

    engine.start()
    await completed

    expect(maxActiveSinks).toBeLessThanOrEqual(thread)
    expect(written.size).toBe(fragmentCount)
    expect(Array.from(written.entries()).sort(([left], [right]) => left - right).map(([, value]) => value))
      .toEqual(Array.from({ length: fragmentCount }, (_item, index) => index))
    expect(engine.buffer.every(buffer => buffer === null)).toBe(true)
    engine.destroy()
  })

  it('transfer.buffer-sink-failure-no-network-retry', async () => {
    const attempts = new Map<number, number>()
    const sinkErrors: Array<{ index: number; message: string }> = []
    const engine = new TransferEngine({
      bufferSink: async (_buffer, fragment) => {
        if (fragment.index === 0) throw new Error('disk full')
      },
      fetch: async (input) => {
        const index = Number(input.split('/').pop())
        attempts.set(index, (attempts.get(index) || 0) + 1)
        return new Response(Uint8Array.from([index]))
      },
      fragments: [0, 1].map(index => ({ url: `https://media.example/${index}` })),
      maxRetries: 4,
      thread: 2,
    })
    const failed = new Promise<Set<{ index?: number; url: string }>>((resolve, reject) => {
      engine.on('bufferSinkError', (fragment, error) => {
        sinkErrors.push({ index: Number(fragment.index), message: error.message })
      })
      engine.on('allCompleted', () => reject(new Error('expected sink failure')))
      engine.on('failed', (_fragments, errors) => resolve(errors))
    })

    engine.start()
    const errors = await failed

    expect(attempts).toEqual(new Map([[0, 1], [1, 1]]))
    expect(sinkErrors).toEqual([{ index: 0, message: 'disk full' }])
    expect(Array.from(errors).map(fragment => fragment.index)).toEqual([0])
    expect(engine.success).toBe(1)
    engine.destroy()

    const noRetryFetch = vi.fn(async () => new Response('failed', { status: 503 }))
    const noRetryEngine = new TransferEngine({
      fetch: noRetryFetch,
      fragments: [{ url: 'https://media.example/no-retry' }],
      maxRetries: 0,
      thread: 1,
    })
    const networkFailed = new Promise<void>((resolve, reject) => {
      noRetryEngine.on('allCompleted', () => reject(new Error('expected network failure')))
      noRetryEngine.on('failed', () => resolve())
    })
    noRetryEngine.start()
    await networkFailed
    expect(noRetryFetch).toHaveBeenCalledTimes(1)
    noRetryEngine.destroy()
  })
  it.each([401, 403])('stops issuing denied requests to the same origin (%s), keeping missing numbers for resume', async status => {
    const origins = Array.from({ length: 12 }, (_, index) => index === 9 ? 'backup' : 'cdn')
    const fetchImpl = vi.fn(async (url: string) => {
      const ok = url.includes('backup') || url.endsWith('/0')
      return new Response(ok ? 'media' : null, { status: ok ? 200 : status })
    })
    const engine = new TransferEngine({
      fetch: fetchImpl,
      fragments: origins.map((host, index) => ({ url: `https://${host}.example/${index}` })),
      httpRetryScope: new FragmentHttpRetryScope(),
      thread: 2,
    })
    const failed = new Promise<number[]>(resolve =>
      engine.on('failed', (_, errors) => resolve(Array.from(errors, item => Number(item.index)))))
    engine.start()
    expect((await failed).sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 10, 11])
    expect(engine.success).toBe(2)
    expect(fetchImpl.mock.calls.length).toBeLessThan(8)
    expect(new Set(fetchImpl.mock.calls.map(([url]) => url)).size).toBe(fetchImpl.mock.calls.length)
    engine.destroy()
  })

  it.each(['seconds', 'date'])('shares 429 backoff (%s) between tracks and sends one probe after the delay', async format => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-01T12:00:00Z'))
    const started = Date.now()
    const scope = new FragmentHttpRetryScope()
    const requests: number[] = []
    const fetchImpl = async () => {
      requests.push(Date.now() - started)
      const retryAfter = format === 'seconds' ? '2' : new Date(started + 2000).toUTCString()
      const status = requests.length <= 2 ? 429 : 200
      await new Promise(resolve => setTimeout(resolve, 10))
      return new Response(null, { headers: { 'Retry-After': retryAfter }, status })
    }
    const engines = ['video', 'audio'].map(track => new TransferEngine({
      fetch: fetchImpl,
      fragments: [1, 2].map(index => ({ url: `https://cdn.example/${track}/${index}` })),
      httpRetryScope: scope,
      thread: 1,
    }))
    try {
      engines.forEach(engine => engine.start())
      const retryAt = format === 'seconds' ? 2010 : 2000
      await vi.advanceTimersByTimeAsync(retryAt - 1)
      expect(requests).toEqual([0, 0])
      await vi.advanceTimersByTimeAsync(1)
      expect(requests).toEqual([0, 0, retryAt])
      await vi.runAllTimersAsync()
      expect(requests).toHaveLength(6)
      expect(Math.min(...requests.slice(3).map((time, i) => time - requests[i + 2]))).toBeGreaterThanOrEqual(10)
      expect(engines.map(engine => engine.success)).toEqual([2, 2])
    } finally {
      engines.forEach(engine => engine.destroy())
      vi.useRealTimers()
    }
  })

  it('recovers concurrency gradually after a transient rate limit', async () => {
    vi.useFakeTimers()
    const starts: number[] = []
    const fetchImpl = async () => {
      starts.push(Date.now())
      const first = starts.length === 1
      await new Promise(resolve => setTimeout(resolve, 10))
      return new Response(null, { status: first ? 429 : 200 })
    }
    const engine = new TransferEngine({
      fetch: fetchImpl,
      fragments: Array.from({ length: 20 }, (_, index) => ({ url: `https://cdn.example/${index}` })),
      httpRetryScope: new FragmentHttpRetryScope(),
      thread: 4,
    })
    try {
      engine.start()
      await vi.runAllTimersAsync()
      expect(engine.success).toBe(20)
      const probes = starts.slice(4)
      expect(probes[1] - probes[0]).toBeGreaterThanOrEqual(10)
      expect(probes[2] - probes[1]).toBeGreaterThanOrEqual(10)
      expect(new Set(probes.slice(3)).size).toBeLessThan(probes.length - 3)
    } finally {
      engine.destroy()
      vi.useRealTimers()
    }
  })

  it('settles an independently aborted response as a recoverable request failure', async () => {
    vi.useFakeTimers()
    const fetchImpl = vi.fn(async () => { throw new DOMException('stream closed', 'AbortError') })
    const engine = new TransferEngine({
      fetch: fetchImpl,
      fragments: [{ url: 'https://cdn.example/media.ts' }],
      httpRetryScope: new FragmentHttpRetryScope(),
      maxRetries: 1,
    })
    const errors = vi.fn()
    const failed = vi.fn()
    engine.on('downloadError', errors)
    engine.on('failed', failed)
    try {
      engine.start()
      await vi.runAllTimersAsync()
      expect(failed).toHaveBeenCalledTimes(1)
      expect(fetchImpl).toHaveBeenCalledTimes(2)
      expect(errors.mock.calls[1].slice(1)).toEqual([expect.objectContaining({ name: 'Error' }), 2, false])
      expect(engine.state).toBe('waiting')
    } finally {
      engine.destroy()
      vi.useRealTimers()
    }
  })

  it('cancels scheduled retries without waking the server again', async () => {
    vi.useFakeTimers()
    const signal = new AbortController()
    const fetchImpl = vi.fn(async () => new Response(null, { headers: { 'Retry-After': '30' }, status: 429 }))
    const engine = new TransferEngine({
      fetch: fetchImpl,
      fragments: [{ url: 'https://cdn.example/media.ts' }],
      httpRetryScope: new FragmentHttpRetryScope(),
      signal: signal.signal,
    })
    try {
      engine.start()
      await vi.advanceTimersByTimeAsync(100)
      signal.abort()
      await vi.advanceTimersByTimeAsync(31_000)
      expect(fetchImpl).toHaveBeenCalledTimes(1)
      expect(engine.state).toBe('aborted')
    } finally {
      engine.destroy()
      vi.useRealTimers()
    }
  })

})

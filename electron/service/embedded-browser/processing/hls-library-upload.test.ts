import { describe, expect, it, vi } from 'vitest'
import { parseHlsManifest } from '../cat-catch-port/hls/parser'
import { createHlsDownloadPlan } from '../cat-catch-port/hls/plan'
import { CaptureStreamUploads } from './capture-stream-upload'
import { tryStreamHlsToLibrary } from './hls-library-upload'
import { TransferBufferPool } from './transfer-buffer-pool'

const MiB = 1024 * 1024
function track(seconds = [2, 2], map = true) {
  const manifestUrl = 'https://media.invalid/list.m3u8'
  const lines = [
    '#EXTM3U', '#EXT-X-TARGETDURATION:4', ...(map ? ['#EXT-X-MAP:URI="init.mp4"'] : []),
    ...seconds.flatMap((s, i) => ['#EXTINF:' + s + ',', i + (map ? '.m4s' : '.ts')]), '#EXT-X-ENDLIST',
  ]
  const manifest = parseHlsManifest({ text: lines.join('\n'), baseUrl: manifestUrl })
  return createHlsDownloadPlan({ manifest, manifestUrl, headers: {} })
}

function fixture() {
  const pool = new TransferBufferPool(() => 256 * MiB, () => false)
  const abort = new AbortController()
  const output = { requestId: 'hls-save-test', streamReady: vi.fn(), progress: vi.fn() }
  const uploads = { run: vi.fn(async () => 'streamed' as const) }
  const fetch = vi.fn(async () => new Response(null, { status: 403 }))
  const input = { mode: 'auto' as const, output, uploads, signal: abort.signal, plan: track(), ffmpegPath: 'unused', fetch }
  return { pool, input }
}

describe('M3U8 library strategy', () => {
  it('accepts separate fMP4 tracks on the same timeline, even with different segment counts', async () => {
    const { pool, input } = fixture()
    expect(await tryStreamHlsToLibrary({ ...input, audioPlan: track([1, 1, 1, 1.02]) }, pool)).toBe(true)
    expect(input.uploads.run).toHaveBeenCalledOnce()
    expect(pool.tryReserveMedia(48 * MiB)?.size).toBe(48 * MiB)
  })

  it('only attempts separate non-MAP tracks with disk saving selected', async () => {
    const { pool, input } = fixture()
    const audioPlan = track([4], false)
    expect(await tryStreamHlsToLibrary({ ...input, audioPlan }, pool)).toBe(false)
    expect(await tryStreamHlsToLibrary({ ...input, mode: 'stream', audioPlan }, pool)).toBe(true)
    expect(input.uploads.run).toHaveBeenCalledOnce()
  })

  it('leaves misaligned, discontinuous, low-memory and compatibility requests to local processing before fetching', async () => {
    const { pool, input } = fixture()
    const shifted = track()
    shifted.fragments[0].programDateTimeSeconds = 100
    input.plan.fragments[0].programDateTimeSeconds = 101
    expect(await tryStreamHlsToLibrary({ ...input, audioPlan: shifted }, pool)).toBe(false)
    expect(await tryStreamHlsToLibrary({ ...input, audioPlan: track([2]) }, pool)).toBe(false)
    expect(await tryStreamHlsToLibrary({ ...input, mode: 'compatible' }, pool)).toBe(false)
    expect(await tryStreamHlsToLibrary(input, new TransferBufferPool(() => 256 * MiB, () => true))).toBe(false)
    input.plan.fragments[1].discontinuitySequence++
    expect(await tryStreamHlsToLibrary(input, pool)).toBe(false)
    expect(input.uploads.run).not.toHaveBeenCalled()
    expect(input.fetch).not.toHaveBeenCalled()
  })

  it.each([401, 403, 404, 429])('does not redownload HTTP %i through a temporary file', async status => {
    const { pool, input } = fixture()
    input.fetch.mockImplementation(async () => new Response(null, { status }))
    const put = vi.fn()
    const uploads = new CaptureStreamUploads(pool, put)
    const delivery = tryStreamHlsToLibrary({ ...input, maxRetries: 0, uploads }, pool)
    const sending = uploads.send({ downloadId: input.output.requestId, partSize: 16 * MiB, partNumber: 1,
      uploadId: 'test', presignedUrl: 'https://store.invalid/1' })
    await Promise.all([expect(delivery).rejects.toThrow(), expect(sending).rejects.toThrow()])
    expect(uploads.stage(input.output.requestId)).toBe(false)
    expect(input.fetch).toHaveBeenCalledOnce()
    expect(put).not.toHaveBeenCalled()
    expect(pool.tryReserveMedia(48 * MiB)?.size).toBe(48 * MiB)
  })

  it('requires confirmation before retrying an oversized input locally and releases both allocations', async () => {
    const { pool, input } = fixture()
    input.fetch.mockImplementation(async () => new Response('large', { headers: { 'Content-Length': String(64 * MiB) } }))
    const uploads = new CaptureStreamUploads(pool, vi.fn())
    const delivery = tryStreamHlsToLibrary({ ...input, uploads }, pool)
    const downloadId = input.output.requestId
    expect(await uploads.send({ downloadId, partNumber: 1, partSize: 16 * MiB,
      uploadId: 'test', presignedUrl: 'https://store.invalid/1' })).toEqual({ stage: true })
    expect(uploads.stage(downloadId)).toBe(true)
    expect(uploads.stage(downloadId)).toBe(false)
    expect(await delivery).toBe(false)
    expect(input.fetch).toHaveBeenCalledOnce()
    expect(pool.tryReserveMedia(48 * MiB)?.size).toBe(48 * MiB)
  })
})

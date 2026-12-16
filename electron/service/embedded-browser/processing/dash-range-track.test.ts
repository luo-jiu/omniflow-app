import { mkdtemp, open, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { DashRepresentation } from '../cat-catch-port/dash/parser'
import { planDashRangeTrack } from './dash-range-track'
import { appendDashRepresentationSegments, DashTaskExecutor } from './dash-task'

const url = 'https://cdn.example/video.mp4'
const video: DashRepresentation = {
  baseUrls: [url],
  contentType: 'video',
  id: 'video-1',
  initializationRange: { offset: 0, length: 2, raw: '0-1' },
  initializationUrl: 'https://cdn.example/init.mp4',
  segmentCount: 2,
  segments: [
    { index: 0, url, byteRange: { offset: 20, length: 3, raw: '20-22' } },
    { index: 1, url, byteRange: { offset: 5, length: 2, raw: '5-6' } },
  ],
  unsupportedReasons: [],
}

function rangeResponse(bytes: string, range: string) {
  return new Response(bytes, { status: 206, headers: { 'Content-Range': `bytes ${range}/32` } })
}

function fetchRange(_url: string, init?: RequestInit) {
  switch (new Headers(init?.headers).get('range')) {
    case 'bytes=0-1': return new Response('I|')
    case 'bytes=20-22': return rangeResponse('AA|', '20-22')
    case 'bytes=5-6': return rangeResponse('B|', '5-6')
    default: throw new Error('unexpected range')
  }
}

type PositionedWriter = {
  write: (bytes: Uint8Array, start: number, length: number, position: number) => Promise<{ bytesWritten: number }>
}

async function trackWriterPrototype(track: string): Promise<PositionedWriter> {
  const file = await open(track, 'wx')
  await file.close()
  return Object.getPrototypeOf(file)
}

describe('DASH positioned range writes', () => {
  let directory: string
  let track: string
  let controller: AbortController

  beforeEach(async () => {
    directory = await mkdtemp(path.join(os.tmpdir(), 'omniflow-dash-range-'))
    track = path.join(directory, 'video-track.bin')
    controller = new AbortController()
  })
  afterEach(async () => {
    vi.restoreAllMocks()
    await rm(directory, { recursive: true, force: true })
  })

  it('places the last response in its final slot while earlier downloads are still pending', async () => {
    await writeFile(track, 'prefix|')
    let release!: () => void
    const gate = new Promise<void>(resolve => { release = resolve })
    const run = appendDashRepresentationSegments(video, track, {
      appendInitialization: false,
      fetch: async (input, init) => {
        if (new Headers(init?.headers).get('range') === 'bytes=20-22') await gate
        return fetchRange(input, init)
      },
      signal: controller.signal,
      threadCount: 2,
    })
    try {
      await vi.waitFor(async () => {
        expect(await readFile(track, 'utf8')).toBe('prefix|\0\0\0B|')
      })
      expect(await readdir(directory)).toEqual(['video-track.bin'])
    } finally {
      release()
      await run
    }
    expect(await run).toEqual({ bytesReceived: 5, fragments: 2 })
    expect(await readFile(track, 'utf8')).toBe('prefix|AA|B|')
  })

  it.each([
    ['short segment', () => rangeResponse('A', '20-22')],
    ['overlong segment', () => rangeResponse('AAAA', '20-22')],
    ['wrong offset', () => rangeResponse('???', '21-23')],
    ['ignored Range', () => new Response('???')],
  ] as const)('retries just the affected fragment for a %s', async (_name, invalid) => {
    const ranges: string[] = []
    const result = await appendDashRepresentationSegments(video, track, {
      fetch: async (input, init) => {
        const range = new Headers(init?.headers).get('range')!
        ranges.push(range)
        if (range === 'bytes=20-22' && ranges.length === 2) return invalid()
        return fetchRange(input, init)
      },
      maxRetries: 1,
      signal: controller.signal,
      threadCount: 1,
    })
    expect(ranges).toEqual(['bytes=0-1', 'bytes=20-22', 'bytes=5-6', 'bytes=20-22'])
    expect(result).toEqual({ bytesReceived: 7, fragments: 3 })
    expect(await readFile(track, 'utf8')).toBe('I|AA|B|')
  })

  it('keeps an existing static track untouched if a range fails permanently', async () => {
    await writeFile(track, 'previous')
    const mergeTracks = vi.fn()
    const executor = new DashTaskExecutor({
      fetch: async (input, init) => new Headers(init?.headers).get('range') === 'bytes=5-6'
        ? rangeResponse('B', '5-6')
        : fetchRange(input, init),
      maxRetries: 1,
      mergeTracks,
      outputPath: path.join(directory, 'out.mp4'),
      plan: { hasDrm: false, manifestUrl: 'https://cdn.example/master.mpd', representations: [video] },
      selectedVideoRepresentation: video,
      workDirectoryPath: directory,
    })
    await expect(executor.run()).rejects.toThrow('#3')
    expect(mergeTracks).not.toHaveBeenCalled()
    expect(await readFile(track, 'utf8')).toBe('previous')
    expect(await readdir(directory)).toEqual(['video-track.bin'])
  })

  it.each([true, false])('rolls back a failed live delta (existing track: %s)', async (existing) => {
    if (existing) await writeFile(track, 'previous')
    const run = appendDashRepresentationSegments(video, track, {
      fetch: async (input, init) => new Headers(init?.headers).get('range') === 'bytes=5-6'
        ? new Response(null, { status: 503 })
        : fetchRange(input, init),
      signal: controller.signal,
      maxRetries: 0,
      threadCount: 1,
    })
    await expect(run).rejects.toThrow('#3')
    if (existing) expect(await readFile(track, 'utf8')).toBe('previous')
    expect(await readdir(directory)).toEqual(existing ? ['video-track.bin'] : [])
  })

  it('finishes short writes and waits for pending I/O before undoing a cancelled append', async () => {
    const prototype = await trackWriterPrototype(track)
    const write = prototype.write
    const positionsWritten: number[] = []
    vi.spyOn(prototype, 'write').mockImplementation(async function (this: PositionedWriter, bytes, start, _length, position) {
      if (position === 3) {
        controller.abort()
        await new Promise(resolve => setImmediate(resolve))
      }
      const result = await write.call(this, bytes, start, 1, position)
      positionsWritten.push(position)
      return result
    })
    await expect(appendDashRepresentationSegments(video, track, {
      fetch: async (input, init) => fetchRange(input, init),
      signal: controller.signal,
      threadCount: 1,
    })).rejects.toMatchObject({ name: 'AbortError' })
    expect(positionsWritten).toEqual([0, 1, 2, 3])
    expect(await readFile(track, 'utf8')).toBe('')
  })

  it('rejects stalled writes even if later fragments already extended the file to full length', async () => {
    const prototype = await trackWriterPrototype(track)
    const write = prototype.write
    vi.spyOn(prototype, 'write').mockImplementation(function (this: PositionedWriter, bytes, start, length, position) {
      if (position === 2) return Promise.resolve({ bytesWritten: 0 })
      return write.call(this, bytes, start, length, position)
    })
    await expect(appendDashRepresentationSegments(video, track, {
      fetch: async (input, init) => fetchRange(input, init),
      signal: controller.signal,
    })).rejects.toThrow('DASH_TRACK_WRITE_STALLED')
    expect(await readFile(track, 'utf8')).toBe('')
  })

  it('keeps the staged path for incomplete, non-HTTP or unsafe range plans', () => {
    const first = video.segments[0]
    for (const byteRange of [
      undefined, { length: 2 }, { length: 0, offset: 0 }, { length: 2, offset: -1 },
      { length: 0.5, offset: 0 }, { length: Number.MAX_SAFE_INTEGER, offset: 0 },
      { length: 1, offset: Number.MAX_SAFE_INTEGER },
    ]) {
      expect(planDashRangeTrack([first, { url, byteRange }])).toBeUndefined()
    }
    expect(planDashRangeTrack([{ ...first, url: 'blob:example' }])).toBeUndefined()
  })
})

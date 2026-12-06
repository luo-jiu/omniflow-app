import { execFileSync } from 'node:child_process'
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { resolveDesktopFfmpegPath, resolveDesktopFfprobePath } from '../../../platform/mediaExecutable'
import { StagedOutputLeaseStore } from './staged-output-lease'
import { StreamingTransfer } from './streaming-transfer'
import { processWorkspaceMediaSelection, validateWorkspaceMediaSelection } from './workspace-media-selection'
import type { WorkspaceMediaFile, WorkspaceMediaSelectionRequest } from '../contracts/media-selection'

const [ffmpeg, ffprobe] = await Promise.all([resolveDesktopFfmpegPath(), resolveDesktopFfprobePath()])
const libVideo = { source: 'library', libraryId: 12, url: 'https://files.test/video', name: 'movie.mp4' } as const
const libAudio = { source: 'library', libraryId: 12, url: 'https://files.test/audio', name: 'sound.m4a' } as const
const captured = { source: 'capture', tabId: 'tab', resourceId: 'opaque' } as const

describe('workspace media file selection', () => {
  let root: string
  beforeEach(async () => { root = await mkdtemp(path.join(os.tmpdir(), 'of-selection-')) })
  afterEach(async () => { vi.unstubAllGlobals(); await rm(root, { force: true, recursive: true }) })

  it('accepts scoped HTTP library links and opaque capture ids', () => {
    expect(validateWorkspaceMediaSelection({ operation: 'merge', video: libVideo, audio: captured })).toEqual([libVideo, captured])
    for (const url of ['file:///tmp/omni-test', '/tmp/omni-test', 'https://user:pass@files.test/in']) {
      expect(() => validateWorkspaceMediaSelection({ operation: 'transcode', file: { ...libVideo, url }, outputFormat: 'mp3' })).toThrow()
    }
    expect(() => validateWorkspaceMediaSelection({ operation: 'merge', video: captured, audio: captured })).toThrow()
    expect(() => validateWorkspaceMediaSelection({ operation: 'transcode', file: captured, outputFormat: '../mp3' })).toThrow()
    expect(() => validateWorkspaceMediaSelection({ operation: 'extract', file: captured, track: 'subtitle' } as unknown as WorkspaceMediaSelectionRequest)).toThrow('INVALID_MEDIA_TRACK')
  })

  it.skipIf(!ffmpeg || !ffprobe)('extracts only the requested track, excludes cover art and preserves a compatible video stream', async () => {
    const source = path.join(root, 'source.mp4')
    const coverOnly = path.join(root, 'cover.m4a')
    const silent = path.join(root, 'silent.mkv')
    function run(args: string[]) {
      return execFileSync(ffmpeg!, ['-v', 'error', ...args], { timeout: 10000, encoding: 'utf8' })
    }
    run(['-f', 'lavfi', '-i', 'color=size=80x48:rate=8', '-f', 'lavfi', '-i', 'sine=sample_rate=24000',
      '-f', 'lavfi', '-i', 'sine=sample_rate=48000', '-map', '0:V', '-map', '1:a', '-map', '2:a',
      '-disposition:a:0', '0', '-disposition:a:1', 'default', '-t', '0.5', '-c:v', 'libx264', '-c:a', 'aac', source])
    run(['-f', 'lavfi', '-i', 'sine=duration=0.5', '-f', 'lavfi', '-i', 'color=size=40x32',
      '-map', '0:a', '-map', '1:v', '-frames:v', '1', '-c:v', 'mjpeg', '-disposition:v', 'attached_pic', '-c:a', 'aac', coverOnly])
    run(['-f', 'lavfi', '-i', 'color=size=80x48:rate=8', '-t', '0.5', '-c:v', 'wmv2', silent])
    const probe = (file: string) => JSON.parse(execFileSync(ffprobe!, ['-v', 'error', '-show_entries',
      'stream=codec_type,codec_name,sample_rate:stream_disposition=attached_pic', '-of', 'json', file], { encoding: 'utf8' })).streams
    expect(probe(coverOnly)).toContainEqual(expect.objectContaining({ disposition: { attached_pic: 1 } }))
    const body = await readFile(source)
    vi.stubGlobal('fetch', vi.fn(async () => new Response(new Uint8Array(body))))
    let capturePath = source
    const context = {
      getCapture: vi.fn(async () => ({ name: path.basename(capturePath), response: new Response(new Uint8Array(await readFile(capturePath))) })),
      resolveOutput: (name: string) => path.join(root, name),
      store: new StagedOutputLeaseStore({ rootPath: path.join(root, 'leases') }),
      signal: new AbortController().signal, taskId: 'extract', transfer: new StreamingTransfer(),
    }
    const extract = (file: WorkspaceMediaFile, track: 'audio' | 'video') => processWorkspaceMediaSelection({ operation: 'extract', file, track }, context)
    const music = await extract(libVideo, 'audio')
    expect(path.basename(music.outputPath)).toBe('movie-audio.m4a')
    expect(probe(music.outputPath)).toEqual([{ codec_type: 'audio', codec_name: 'aac', sample_rate: '24000', disposition: { attached_pic: 0 } }])
    const picture = await extract(captured, 'video')
    expect(path.basename(picture.outputPath)).toBe('source-video.mp4')
    expect(probe(picture.outputPath)).toEqual([{ codec_type: 'video', codec_name: 'h264', disposition: { attached_pic: 0 } }])
    const videoHash = (file: string) => run(['-i', file, '-map', '0:V:0', '-c:v', 'copy', '-f', 'hash', 'pipe:1'])
    expect(videoHash(picture.outputPath)).toBe(videoHash(source))
    capturePath = coverOnly
    await expect(extract(captured, 'video')).rejects.toThrow('MEDIA_VIDEO_TRACK_MISSING')
    capturePath = silent
    await expect(extract(captured, 'audio')).rejects.toThrow('MEDIA_AUDIO_TRACK_MISSING')
    const convertedVideo = await extract(captured, 'video')
    expect(probe(convertedVideo.outputPath)).toEqual([{ codec_type: 'video', codec_name: 'h264', disposition: { attached_pic: 0 } }])
    expect(await readdir(path.join(root, 'leases'))).toEqual([])
    expect(await readdir(root)).not.toContain('cover-video.mp4')
    expect(await readdir(root)).not.toContain('silent-audio.m4a')
  })

  it.skipIf(!ffmpeg || !ffprobe)('extracts audio and maps the separate selected track when merging library and mixed inputs', async () => {
    function fixture(args: string[]) {
      return execFileSync(ffmpeg!, ['-v', 'error', ...args, '-t', '0.5', '-movflags', 'empty_moov+frag_keyframe', '-f', 'mp4', 'pipe:1'], { timeout: 10000 })
    }
    const video = fixture(['-f', 'lavfi', '-i', 'color=size=80x48:rate=8', '-f', 'lavfi', '-i', 'sine=sample_rate=24000', '-c:v', 'libx264', '-c:a', 'aac'])
    const audio = fixture(['-f', 'lavfi', '-i', 'sine=frequency=880:sample_rate=48000', '-c:a', 'aac'])
    const fetch = vi.fn(async (url: string, options: RequestInit) => {
      expect(options.credentials).toBe('omit')
      expect(options.headers).toBeUndefined()
      return new Response(new Uint8Array(url === libVideo.url ? video : audio))
    })
    vi.stubGlobal('fetch', fetch)
    const getCapture = vi.fn(async (file: WorkspaceMediaFile) => {
      expect(file).toEqual(captured)
      return { name: 'capture.m4s', response: new Response(new Uint8Array(audio)) }
    })
    const context = {
      getCapture, resolveOutput: (name: string) => path.join(root, name),
      store: new StagedOutputLeaseStore({ rootPath: path.join(root, 'leases') }),
      signal: new AbortController().signal, taskId: 'fixture', transfer: new StreamingTransfer(),
    }
    const streams = (outputPath: string) => JSON.parse(execFileSync(ffprobe!, ['-v', 'error', '-show_entries', 'stream=codec_type,codec_name,sample_rate', '-of', 'json', outputPath], { encoding: 'utf8' })).streams
    const converted = await processWorkspaceMediaSelection({ operation: 'transcode', file: libVideo, outputFormat: 'mp3' }, context)
    expect(streams(converted.outputPath)).toEqual([{ codec_type: 'audio', codec_name: 'mp3', sample_rate: '24000' }])
    const compressed = await processWorkspaceMediaSelection({ operation: 'compress', file: libVideo }, context)
    expect(path.basename(compressed.outputPath)).toBe('movie-compressed.mp4')
    expect(streams(compressed.outputPath)).toEqual([
      { codec_type: 'video', codec_name: 'h264' }, { codec_type: 'audio', codec_name: 'aac', sample_rate: '24000' },
    ])
    for (const source of [libAudio, captured]) {
      const output = await processWorkspaceMediaSelection({ operation: 'merge', video: libVideo, audio: source }, context)
      expect(streams(output.outputPath)).toEqual([
        { codec_type: 'video', codec_name: 'h264' }, { codec_type: 'audio', codec_name: 'aac', sample_rate: '48000' },
      ])
    }
    expect(getCapture).toHaveBeenCalledTimes(1)
    const [one, two] = await Promise.all([1, 2].map(() => processWorkspaceMediaSelection({
      operation: 'transcode', file: libVideo, outputFormat: 'mp3',
    }, context)))
    expect(new Set([converted.outputPath, one.outputPath, two.outputPath]).size).toBe(3)
    expect(await readFile(converted.outputPath)).toEqual(await readFile(two.outputPath))

    const target = path.join(root, 'movie.mp4')
    await writeFile(target, 'existing')
    fetch.mockImplementationOnce(async () => new Response('unsupported content'))
    await expect(processWorkspaceMediaSelection({ operation: 'merge', video: libVideo, audio: libAudio }, context)).rejects.toThrow()
    expect(await readFile(target, 'utf8')).toBe('existing')
    expect(await readdir(path.join(root, 'leases'))).toEqual([])
    expect(context.store.getSnapshot()).toEqual([])
  })
})

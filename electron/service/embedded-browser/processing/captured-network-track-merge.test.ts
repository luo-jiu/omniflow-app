import { execFileSync } from 'node:child_process'
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { resolveDesktopFfmpegPath, resolveDesktopFfprobePath } from '../../../platform/mediaExecutable'
import * as mergeService from '../../embeddedBrowserResourceMergeService'
import { CapturedResourceAccessService } from '../integrations/captured-resource-access'
import { ResourceStateStore } from '../capture/state/resource-state-store'
import { NetworkContextVault } from '../capture/state/network-context-vault'
import { mergeCapturedNetworkTracks } from './captured-network-track-merge'
import { StagedOutputLeaseStore } from './staged-output-lease'
import { StreamingTransfer } from './streaming-transfer'

const [ffmpeg, ffprobe] = await Promise.all([resolveDesktopFfmpegPath(), resolveDesktopFfprobePath()])

describe('explicit network track merge', () => {
  let root: string
  beforeEach(async () => { root = await mkdtemp(path.join(os.tmpdir(), 'of-network-track-test-')) })
  afterEach(async () => { vi.restoreAllMocks(); await rm(root, { recursive: true, force: true }) })

  function fixture(genericM4s = false) {
    const store = new ResourceStateStore()
    const { binding } = store.registerTab({ tabId: 'tab', webContentsId: 1, pageUrl: 'https://sample.test' })!
    store.setCaptureMode('tab', 'network')
    const ids = ['audio', 'video'].map(role => store.recordNetworkResource({
      binding,
      metadata: {
        kind: 'media', mimeType: genericM4s ? 'application/octet-stream' : role + '/mp4',
        url: 'https://sample.test/' + (genericM4s ? (role === 'audio' ? '1.m4s' : '2.m4s') : role),
      },
    }).resource!.id)
    const controller = new AbortController()
    const fetch = vi.fn(async (url: string) => new Response(new URL(url).pathname.slice(1)))
    const leases = new StagedOutputLeaseStore({ rootPath: root })
    return {
      binding, controller, fetch, store,
      input: {
        access: new CapturedResourceAccessService({ fetch, store, vault: new NetworkContextVault() }),
        audioId: ids[0], videoId: ids[1], outputPath: path.join(root, 'result.mp4'),
        signal: controller.signal, store: leases, tabId: 'tab', taskId: 'merge', transfer: new StreamingTransfer(),
      },
    }
  }

  it('hands local inputs to FFmpeg and releases both leases', async () => {
    const { input } = fixture()
    vi.spyOn(mergeService, 'mergeEmbeddedBrowserResourceTracks').mockImplementation(async ({ audio, video, outputPath }) => {
      expect(await readFile(audio.filePath!, 'utf8')).toBe('audio')
      expect(await readFile(video.filePath!, 'utf8')).toBe('video')
      expect(audio.url).toBeUndefined()
      expect(video.url).toBeUndefined()
      return { commandArgs: [], ffmpegPath: 'ffmpeg', outputPath, stderr: '', stdout: '' }
    })
    await mergeCapturedNetworkTracks(input)
    expect(await readdir(root)).toEqual([])
  })

  it.each([
    ['bytes 2-6/7', 'video'],
    ['bytes 0-4/100', 'video'],
    ['bytes 0-4/5', 'vid'],
    ['', 'video'],
  ])('rejects an incomplete partial response (%s) before merging', async (contentRange, data) => {
    const { input, fetch } = fixture()
    fetch.mockResolvedValueOnce(new Response(data, { status: 206, headers: { 'Content-Range': contentRange } }))
    const merge = vi.spyOn(mergeService, 'mergeEmbeddedBrowserResourceTracks')
    await expect(mergeCapturedNetworkTracks(input)).rejects.toThrow('NETWORK_TRACK_INCOMPLETE')
    expect(merge).not.toHaveBeenCalled()
    expect(await readdir(root)).toEqual([])
  })

  it.skipIf(!ffmpeg || !ffprobe)('probes generic M4S in either order, stream-copies both tracks, and rejects mismatched or empty tracks', async () => {
    const { input, fetch } = fixture(true)
    const { audioId, videoId, ...common } = input
    function generate(args: string[]) {
      return execFileSync(ffmpeg!, ['-v', 'error', '-f', 'lavfi', ...args, '-t', '0.5',
        '-movflags', 'frag_keyframe+empty_moov', '-f', 'mp4', 'pipe:1'], { timeout: 10000 })
    }
    const video = generate(['-i', 'color=size=96x54:rate=8', '-c:v', 'libx264'])
    const audio = generate(['-i', 'sine=frequency=440', '-c:a', 'aac'])
    let audioResponse = audio
    fetch.mockImplementation(async url => {
      const data = url.endsWith('/1.m4s') ? audioResponse : video
      return new Response(new Uint8Array(data), {
        status: 206, headers: { 'Content-Range': 'bytes 0-' + (data.length - 1) + '/' + data.length },
      })
    })
    for (const ids of [[audioId, videoId], [videoId, audioId]] as const) {
      await mergeCapturedNetworkTracks({ ...common, networkTrackIds: ids })
      const probe = execFileSync(ffprobe!, ['-v', 'error', '-show_entries', 'stream=codec_type,codec_name',
        '-of', 'json', input.outputPath], { encoding: 'utf8', timeout: 10000 })
      expect(JSON.parse(probe).streams).toEqual([
        { codec_type: 'video', codec_name: 'h264' },
        { codec_type: 'audio', codec_name: 'aac' },
      ])
      await rm(input.outputPath)
    }
    const merge = vi.spyOn(mergeService, 'mergeEmbeddedBrowserResourceTracks')
    const firstFragment = audio.indexOf('moof') - 4
    expect(firstFragment).toBeGreaterThan(0)
    for (const invalidAudio of [video, audio.subarray(firstFragment), audio.subarray(0, firstFragment)]) {
      audioResponse = invalidAudio
      await expect(mergeCapturedNetworkTracks({ ...common, networkTrackIds: [videoId, audioId] }))
        .rejects.toThrow('M4S_TRACKS_UNMATCHED')
      expect(merge).not.toHaveBeenCalled()
      expect(await readdir(root)).toEqual([])
    }
  })

  it('rejects stale and foreign IDs before any network read', async () => {
    const { input, binding, fetch, store } = fixture()
    await expect(mergeCapturedNetworkTracks({ ...input, tabId: 'elsewhere' })).rejects.toThrow('stale')
    store.commitNavigation({ binding, clearResources: false, pageUrl: 'https://sample.test/next' })
    await expect(mergeCapturedNetworkTracks(input)).rejects.toThrow('stale')
    expect(fetch).not.toHaveBeenCalled()
    expect(await readdir(root)).toEqual([])
  })

  it('identifies a blocked source request before FFmpeg and releases its staging lease', async () => {
    const { input, fetch } = fixture()
    fetch.mockRejectedValueOnce(new Error('net::ERR_BLOCKED_BY_CLIENT'))
    const merge = vi.spyOn(mergeService, 'mergeEmbeddedBrowserResourceTracks')
    await expect(mergeCapturedNetworkTracks(input)).rejects.toThrow('NETWORK_TRACK_REQUEST_BLOCKED')
    expect(merge).not.toHaveBeenCalled()
    expect(await readdir(root)).toEqual([])
  })

  it('releases both temporary files when the second track fails or is cancelled', async () => {
    const { input, controller, fetch } = fixture()
    fetch.mockResolvedValueOnce(new Response('video')).mockResolvedValueOnce(new Response('', { status: 404 }))
    await expect(mergeCapturedNetworkTracks(input)).rejects.toThrow('404')
    expect(await readdir(root)).toEqual([])
    fetch.mockResolvedValueOnce(new Response('video')).mockImplementationOnce(async () => {
      controller.abort()
      return new Response('audio')
    })
    await expect(mergeCapturedNetworkTracks(input)).rejects.toThrow()
    expect(await readdir(root)).toEqual([])
  })
})

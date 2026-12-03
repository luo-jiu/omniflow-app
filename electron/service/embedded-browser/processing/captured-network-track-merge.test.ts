import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import * as mergeService from '../../embeddedBrowserResourceMergeService'
import { CapturedResourceAccessService } from '../integrations/captured-resource-access'
import { ResourceStateStore } from '../capture/state/resource-state-store'
import { NetworkContextVault } from '../capture/state/network-context-vault'
import { mergeCapturedNetworkTracks } from './captured-network-track-merge'
import { StagedOutputLeaseStore } from './staged-output-lease'
import { StreamingTransfer } from './streaming-transfer'

describe('explicit network track merge', () => {
  let root: string
  beforeEach(async () => { root = await mkdtemp(path.join(os.tmpdir(), 'of-network-track-test-')) })
  afterEach(async () => { vi.restoreAllMocks(); await rm(root, { recursive: true, force: true }) })

  function fixture() {
    const store = new ResourceStateStore()
    const { binding } = store.registerTab({ tabId: 'tab', webContentsId: 1, pageUrl: 'https://sample.test' })!
    store.setCaptureMode('tab', 'network')
    const ids = ['audio', 'video'].map(role => store.recordNetworkResource({
      binding,
      metadata: { kind: 'media', mimeType: role + '/mp4', url: 'https://sample.test/' + role },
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

  it('rejects stale and foreign IDs before any network read', async () => {
    const { input, binding, fetch, store } = fixture()
    await expect(mergeCapturedNetworkTracks({ ...input, tabId: 'elsewhere' })).rejects.toThrow('stale')
    store.commitNavigation({ binding, clearResources: false, pageUrl: 'https://sample.test/next' })
    await expect(mergeCapturedNetworkTracks(input)).rejects.toThrow('stale')
    expect(fetch).not.toHaveBeenCalled()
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

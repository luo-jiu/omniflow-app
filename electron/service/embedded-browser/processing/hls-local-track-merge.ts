import path from 'node:path'

import type { EmbeddedBrowserHlsDownloadPlan } from '../contracts/hls'
import { FragmentHttpRetryScope } from '../cat-catch-port/processing/fragment-http-retry'
import type { EmbeddedBrowserFragmentFetch } from '../cat-catch-port/processing/transfer-engine'
import {
  defaultHlsTaskExecutor,
  type EmbeddedBrowserHlsLocalDownloadRequest,
} from './hls-task'
import {
  downloadEmbeddedBrowserManifestTracks,
  type EmbeddedBrowserManifestDownloadResult,
} from '../../embeddedBrowserResourceManifestDownloadService'

type HlsLocalDownloadEvent = Parameters<
  NonNullable<EmbeddedBrowserHlsLocalDownloadRequest['onEvent']>
>[0]

type HlsLocalTrack = {
  fetch: EmbeddedBrowserFragmentFetch
  plan: EmbeddedBrowserHlsDownloadPlan
}

export type EmbeddedBrowserHlsLocalTrackMergeEvent = HlsLocalDownloadEvent & {
  track?: 'audio' | 'video'
}

export async function downloadEmbeddedBrowserHlsLocalTracks(input: {
  audio: HlsLocalTrack
  ffmpegPath?: string
  fragmentIndexes?: number[]
  onEvent?: (event: EmbeddedBrowserHlsLocalTrackMergeEvent) => void
  onProgress?: (payload: {
    processedSeconds?: number
    speedText?: string
  }) => void
  outputPath: string
  signal?: AbortSignal
  video: HlsLocalTrack
  workDirectoryPath: string
}): Promise<EmbeddedBrowserManifestDownloadResult> {
  const totalFragments = input.video.plan.fragmentCount + input.audio.plan.fragmentCount
  const progressByTrack: Record<'audio' | 'video', {
    bytesReceived: number
    bytesTotal?: number
    completedFragments: number
    etaSeconds?: number
    speedBps?: number
  }> = {
    audio: { bytesReceived: 0, completedFragments: 0 },
    video: { bytesReceived: 0, completedFragments: 0 },
  }
  const failures: Record<'audio' | 'video', number[]> = { audio: [], video: [] }
  const forwardTrackEvent = (track: 'audio' | 'video') => (event: HlsLocalDownloadEvent) => {
    if (event.failedFragments) {
      failures[track] = event.failedFragments.map(index => track === 'audio' ? index + input.video.plan.fragmentCount : index)
    }
    const offset = track === 'audio' ? input.video.plan.fragmentCount : 0
    const progress = progressByTrack[track]
    if (typeof event.bytesReceived === 'number') progress.bytesReceived = event.bytesReceived
    if (typeof event.bytesTotal === 'number') progress.bytesTotal = event.bytesTotal
    if (typeof event.completedFragments === 'number') progress.completedFragments = event.completedFragments
    if (typeof event.etaSeconds === 'number') progress.etaSeconds = event.etaSeconds
    if (typeof event.speedBps === 'number') progress.speedBps = event.speedBps
    const audioProgress = progressByTrack.audio
    const videoProgress = progressByTrack.video
    const hasCompleteByteTotals = (
      typeof audioProgress.bytesTotal === 'number'
      && typeof videoProgress.bytesTotal === 'number'
    )
    input.onEvent?.({
      ...event,
      fragmentNumber: event.fragmentNumber === undefined ? undefined : event.fragmentNumber + offset,
      cachedFragmentNumbers: event.cachedFragmentNumbers?.map(number => number + offset),
      failedFragments: failures.video.length || failures.audio.length ? [...failures.video, ...failures.audio] : undefined,
      bytesReceived: audioProgress.bytesReceived + videoProgress.bytesReceived,
      bytesTotal: hasCompleteByteTotals
        ? audioProgress.bytesTotal! + videoProgress.bytesTotal!
        : undefined,
      completedFragments: videoProgress.completedFragments + audioProgress.completedFragments,
      etaSeconds: typeof audioProgress.etaSeconds === 'number' && typeof videoProgress.etaSeconds === 'number'
        ? Math.max(audioProgress.etaSeconds, videoProgress.etaSeconds)
        : undefined,
      message: `${track === 'video' ? '视频轨' : '音轨'}：${event.message}`,
      speedBps: [audioProgress.speedBps, videoProgress.speedBps]
        .filter((value): value is number => typeof value === 'number')
        .reduce((sum, value) => sum + value, 0) || undefined,
      // A local playlist describes only its own track. Finalization starts after both tracks finish.
      stage: event.stage === 'completed' || event.stage === 'rewriting-playlist'
        ? 'downloading-fragments' : event.stage,
      status: event.status === 'success' ? 'running' : event.status,
      totalFragments,
      track,
    })
  }

  const downloadAbortController = new AbortController()
  const abortDownloads = () => downloadAbortController.abort()
  input.signal?.addEventListener('abort', abortDownloads, { once: true })
  if (input.signal?.aborted) abortDownloads()
  const httpRetryScope = new FragmentHttpRetryScope()
  const downloads = [
    defaultHlsTaskExecutor.downloadToLocalWorkDirectory({
      fetch: input.video.fetch,
      fragmentIndexes: input.fragmentIndexes?.filter(index => index < input.video.plan.fragmentCount),
      requireAllFragments: true,
      httpRetryScope,
      onEvent: forwardTrackEvent('video'),
      plan: input.video.plan,
      preprocessFragments: true,
      signal: downloadAbortController.signal,
      workDirectoryPath: path.join(input.workDirectoryPath, 'video'),
    }),
    defaultHlsTaskExecutor.downloadToLocalWorkDirectory({
      fetch: input.audio.fetch,
      fragmentIndexes: input.fragmentIndexes?.filter(index => index >= input.video.plan.fragmentCount).map(index => index - input.video.plan.fragmentCount),
      requireAllFragments: true,
      httpRetryScope,
      onEvent: forwardTrackEvent('audio'),
      plan: input.audio.plan,
      preprocessFragments: true,
      signal: downloadAbortController.signal,
      workDirectoryPath: path.join(input.workDirectoryPath, 'audio'),
    }),
  ] as const
  let videoResult: Awaited<(typeof downloads)[0]>
  let audioResult: Awaited<(typeof downloads)[1]>
  try {
    [videoResult, audioResult] = await Promise.all(downloads)
  } catch (error) {
    abortDownloads()
    await Promise.allSettled(downloads)
    throw error
  } finally {
    input.signal?.removeEventListener('abort', abortDownloads)
  }

  input.onEvent?.({
    completedFragments: totalFragments,
    message: '视频轨与音轨的本地 playlist 已生成',
    stage: 'rewriting-playlist',
    status: 'running',
    totalFragments,
  })
  return downloadEmbeddedBrowserManifestTracks({
    audioManifestUrl: audioResult.playlistPath,
    durationSeconds: Math.max(
      input.video.plan.durationSeconds,
      input.audio.plan.durationSeconds,
    ),
    ffmpegPath: input.ffmpegPath,
    onProgress: input.onProgress,
    outputPath: input.outputPath,
    signal: input.signal,
    videoManifestUrl: videoResult.playlistPath,
  })
}

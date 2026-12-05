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
  onlyRequestedFragments?: boolean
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
      missingFragmentNumbers: event.missingFragmentNumbers?.map(number => number + offset),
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
      stage: event.stage === 'completed' || event.stage === 'error' || event.stage === 'rewriting-playlist'
        ? 'downloading-fragments' : event.stage,
      status: 'running',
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
      onlyRequestedFragments: input.onlyRequestedFragments,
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
      onlyRequestedFragments: input.onlyRequestedFragments,
      httpRetryScope,
      onEvent: forwardTrackEvent('audio'),
      plan: input.audio.plan,
      preprocessFragments: true,
      signal: downloadAbortController.signal,
      workDirectoryPath: path.join(input.workDirectoryPath, 'audio'),
    }),
  ] as const
  // A recoverable track failure leaves the other track's work usable for row-level retries.
  // Fatal setup errors and user cancellation still stop both transfers promptly.
  const settleTrack = (download: (typeof downloads)[number], track: 'video' | 'audio') => download.catch(error => {
    if (!failures[track].length) abortDownloads()
    throw error
  })
  const [video, audio] = await Promise.allSettled([
    settleTrack(downloads[0], 'video'), settleTrack(downloads[1], 'audio'),
  ]).finally(() => input.signal?.removeEventListener('abort', abortDownloads))
  if (video.status === 'rejected' || audio.status === 'rejected') {
    const errors = [video, audio].flatMap(result => result.status === 'rejected' ? [result.reason] : [])
    const error = errors.find(item => item?.name !== 'AbortError' && item?.name !== 'HlsPendingFragmentsError')
      ?? errors.find(item => item?.name !== 'AbortError') ?? errors[0]
    const failedFragments = [...failures.video, ...failures.audio]
    if (!input.signal?.aborted && failedFragments.length) {
      input.onEvent?.({
        error: error.message, failedFragments, message: error.message, stage: 'error', status: 'error', totalFragments,
      })
    }
    throw error
  }
  const videoResult = video.value
  const audioResult = audio.value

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

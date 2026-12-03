import os from 'node:os'
import path from 'node:path'
import { mkdtemp } from 'node:fs/promises'

import {
  type EmbeddedBrowserHlsDownloadFragment,
  type EmbeddedBrowserHlsDownloadPlan,
  type EmbeddedBrowserHlsManifest,
  type EmbeddedBrowserHlsVariableList,
} from '../contracts/hls'
import { parseHlsManifest } from '../cat-catch-port/hls/parser'
import { createHlsDownloadPlan } from '../cat-catch-port/hls/plan'
import type { EmbeddedBrowserFragmentFetch } from '../cat-catch-port/processing/transfer-engine'
import { defaultHlsTaskExecutor } from './hls-task'
import {
  fetchHlsManifestWithForceCacheFallback,
} from '../cat-catch-port/hls/cache-fallback'

export type HlsLiveTaskOptions = {
  clearSchedule?: (handle: TimerHandle) => void
  fetch?: EmbeddedBrowserFragmentFetch
  headers?: Record<string, string>
  manifestUrl: string
  manualKeyBase64?: string
  onEvent?: (event: {
    bytesReceived?: number
    bytesTotal?: number
    completedFragments?: number
    durationSeconds?: number
    error?: string
    etaSeconds?: number
    failedFragments?: number[]
    message: string
    speedBps?: number
    stage: 'preparing' | 'downloading-fragments' | 'rewriting-playlist' | 'completed' | 'error'
    status: 'running' | 'success' | 'error'
    totalFragments?: number
  }) => void
  pageUrl?: string
  resolveParentVariableList?: (
    signal?: AbortSignal,
  ) => Promise<Readonly<EmbeddedBrowserHlsVariableList> | undefined>
  schedule?: (callback: () => void, delayMs: number) => TimerHandle
  segmentQuery?: string
  suggestedThreadCount?: number
  workDirectoryPath?: string
}

type TimerHandle = ReturnType<typeof setTimeout>

export type HlsLiveTaskStopResult = {
  continuousTimeline: boolean
  programStartSeconds?: number
  durationSeconds: number
  playlistPath: string
  totalFragments: number
  workDirectoryPath: string
}

type EmbeddedBrowserHlsLiveManifestSnapshot = {
  manifest: EmbeddedBrowserHlsManifest
  parentVariableList?: Readonly<EmbeddedBrowserHlsVariableList>
  plan: EmbeddedBrowserHlsDownloadPlan
}

function createLiveFragmentKey(fragment: EmbeddedBrowserHlsDownloadFragment) {
  return `${fragment.sequence}|${fragment.url}`
}

function mergeUniqueByKey<T>(
  existing: T[],
  nextItems: T[],
  createKey: (item: T) => string,
) {
  const seen = new Set(existing.map((item) => createKey(item)))
  const appended: T[] = []
  nextItems.forEach((item) => {
    const key = createKey(item)
    if (seen.has(key)) {
      return
    }
    seen.add(key)
    appended.push(item)
  })
  return [...existing, ...appended]
}

async function fetchEmbeddedBrowserHlsLiveManifestSnapshot(input: {
  allowForceCacheFallback?: boolean
  fetch?: EmbeddedBrowserFragmentFetch
  headers?: Record<string, string>
  manifestUrl: string
  parentVariableList?: Readonly<EmbeddedBrowserHlsVariableList>
  pageUrl?: string
  signal?: AbortSignal
  segmentQuery?: string
  suggestedThreadCount?: number
}): Promise<EmbeddedBrowserHlsLiveManifestSnapshot> {
  const fetchImpl = input.fetch || ((url: string, init?: RequestInit) => fetch(url, init))
  const response = input.allowForceCacheFallback
    ? await fetchHlsManifestWithForceCacheFallback({
        fetch: fetchImpl,
        headers: input.headers,
        signal: input.signal,
        url: input.manifestUrl,
      })
    : await fetchImpl(input.manifestUrl, {
        headers: input.headers,
        signal: input.signal,
      })
  if (!response.ok) {
    throw new Error(`直播 playlist 请求失败：HTTP ${response.status}`)
  }
  const text = await response.text()
  if (!text.includes('#EXTM3U')) {
    throw new Error('当前直播返回内容不像 HLS playlist')
  }
  const manifest = parseHlsManifest({
    baseUrl: input.manifestUrl,
    parentVariableList: input.parentVariableList,
    text,
  })
  const plan = createHlsDownloadPlan({
    headers: input.headers || {},
    manifest,
    manifestUrl: input.manifestUrl,
    pageUrl: input.pageUrl,
    segmentQuery: input.segmentQuery,
  })
  if (plan.isMaster) {
    throw new Error('直播录制当前只支持具体 media playlist，不直接录制 master playlist')
  }
  if (!plan.isLive && input.allowForceCacheFallback) {
    throw new Error('当前 playlist 不是直播流')
  }
  return {
    manifest,
    parentVariableList: input.parentVariableList,
    plan: input.suggestedThreadCount && input.suggestedThreadCount > 0
      ? {
          ...plan,
          suggestedThreadCount: input.suggestedThreadCount,
        }
      : plan,
  }
}

export class HlsLiveTask {
  private activePollPromise: Promise<void> | null = null

  private abortController: AbortController | null = null

  private cumulativePlan: EmbeddedBrowserHlsDownloadPlan | null = null

  private downloadedBytes = 0

  private isRecording = false

  private manualKeyBase64?: string

  private readonly manifestUrl: string

  private readonly headers?: Record<string, string>

  private readonly fetch?: EmbeddedBrowserFragmentFetch

  private readonly clearSchedule: (handle: TimerHandle) => void

  private readonly onEvent?: HlsLiveTaskOptions['onEvent']

  private readonly pageUrl?: string

  private parentVariableList?: Readonly<EmbeddedBrowserHlsVariableList>

  private parentAuthorityResolved = false

  private finalSnapshotCaptured = false

  private frozenResult?: HlsLiveTaskStopResult

  private playlistPath = ''

  private pollIntervalMs = 4000

  private pollTimer: TimerHandle | null = null

  private readonly resolveParentVariableList?: HlsLiveTaskOptions['resolveParentVariableList']

  private readonly schedule: (callback: () => void, delayMs: number) => TimerHandle

  private readonly segmentQuery?: string

  private readonly suggestedThreadCount?: number

  private workDirectoryPath = ''

  constructor(options: HlsLiveTaskOptions) {
    this.clearSchedule = options.clearSchedule || clearTimeout
    this.headers = options.headers
    this.fetch = options.fetch
    this.manifestUrl = options.manifestUrl
    this.manualKeyBase64 = options.manualKeyBase64
    this.onEvent = options.onEvent
    this.pageUrl = options.pageUrl
    this.resolveParentVariableList = options.resolveParentVariableList
    this.schedule = options.schedule || ((callback, delayMs) => setTimeout(callback, delayMs))
    this.segmentQuery = options.segmentQuery
    this.suggestedThreadCount = options.suggestedThreadCount
    this.workDirectoryPath = options.workDirectoryPath || ''
  }

  getCurrentWorkDirectoryPath() {
    return this.workDirectoryPath
  }

  async start() {
    if (this.isRecording) {
      throw new Error('直播录制已经在进行中')
    }
    this.abortController = new AbortController()
    this.parentAuthorityResolved = false
    this.parentVariableList = undefined
    this.isRecording = true
    try {
      this.workDirectoryPath = this.workDirectoryPath || await mkdtemp(path.join(os.tmpdir(), 'omniflow-hls-live-'))
      const initialPollPromise = this.pollOnce(true)
      this.activePollPromise = initialPollPromise
      try {
        await initialPollPromise
      } catch (error) {
        // Once the manifest is known, retain any missing initial chunks for strict finalization.
        if (!this.cumulativePlan || !this.isRecording) throw error
      }
      if (this.isRecording) {
        this.scheduleNextPoll()
      }
    } catch (error) {
      this.isRecording = false
      this.abortController = null
      throw error
    } finally {
      this.activePollPromise = null
    }
  }

  async stop(signal?: AbortSignal, refreshAtStop = false): Promise<HlsLiveTaskStopResult> {
    if (this.frozenResult) return this.frozenResult
    await this.settleActiveRecording(false, signal)
    if (refreshAtStop && signal && !this.finalSnapshotCaptured) {
      await this.pollOnce(false, signal)
      this.finalSnapshotCaptured = true
    }
    if (!this.cumulativePlan?.fragments.length) {
      throw new Error('直播录制还没有可用的本地 playlist')
    }
    // An interrupted poll may have appended the plan before its last segment reached disk.
    await this.downloadFragments({ fragmentIndexes: [], requireAllFragments: true, signal, message: '' })
    const fragments = this.cumulativePlan.fragments
    let elapsed = 0
    let programStartSeconds: number | undefined
    let continuousTimeline = true
    for (const [index, fragment] of fragments.entries()) {
      const previous = fragments[index - 1]
      if (previous && (previous.sequence + 1 !== fragment.sequence || previous.discontinuitySequence !== fragment.discontinuitySequence)) {
        continuousTimeline = false
      }
      if (fragment.programDateTimeSeconds !== undefined) {
        const clock = fragment.programDateTimeSeconds - elapsed
        programStartSeconds ??= clock
        if (Math.abs(programStartSeconds - clock) > 0.25) continuousTimeline = false
      }
      elapsed += fragment.duration
    }
    this.frozenResult = {
      continuousTimeline,
      programStartSeconds,
      durationSeconds: this.cumulativePlan.durationSeconds,
      playlistPath: this.playlistPath,
      totalFragments: this.cumulativePlan.fragmentCount,
      workDirectoryPath: this.workDirectoryPath,
    }
    return this.frozenResult
  }

  async discard() {
    await this.settleActiveRecording(true)
  }

  private async settleActiveRecording(discard: boolean, signal?: AbortSignal) {
    this.isRecording = false
    if (this.pollTimer) {
      this.clearSchedule(this.pollTimer)
      this.pollTimer = null
    }
    const abortPoll = () => this.abortController?.abort()
    if (discard || signal?.aborted) abortPoll()
    signal?.addEventListener('abort', abortPoll, { once: true })
    // Finish an in-flight file write. If its upstream stalls, strict finalization can recover the missing chunk.
    const timeout = this.activePollPromise && !discard ? setTimeout(abortPoll, 15_000) : undefined
    try {
      await this.activePollPromise?.catch(() => undefined)
    } finally {
      if (timeout) clearTimeout(timeout)
      signal?.removeEventListener('abort', abortPoll)
      this.activePollPromise = null
      this.abortController = null
    }
  }

  private scheduleNextPoll() {
    if (!this.isRecording) {
      return
    }
    this.pollTimer = this.schedule(() => {
      this.activePollPromise = this.pollOnce(false)
        .catch((error) => {
          if (!this.isRecording && error instanceof Error && error.name === 'AbortError') {
            return
          }
          this.onEvent?.({
            completedFragments: this.cumulativePlan?.fragmentCount || 0,
            durationSeconds: this.cumulativePlan?.durationSeconds,
            error: error instanceof Error ? error.message : String(error),
            message: error instanceof Error ? error.message : String(error),
            stage: 'downloading-fragments',
            status: 'running',
            totalFragments: this.cumulativePlan?.fragmentCount || 0,
          })
        })
        .finally(() => {
          this.activePollPromise = null
          if (this.isRecording) {
            this.scheduleNextPoll()
          }
        })
    }, this.pollIntervalMs)
  }

  private async pollOnce(isInitial: boolean, freezeSignal?: AbortSignal) {
    if (!this.parentAuthorityResolved) {
      this.parentVariableList = await this.resolveParentVariableList?.(
        freezeSignal || this.abortController?.signal,
      )
      this.parentAuthorityResolved = true
    }
    const snapshot = await fetchEmbeddedBrowserHlsLiveManifestSnapshot({
      allowForceCacheFallback: isInitial,
      fetch: this.fetch,
      headers: this.headers,
      manifestUrl: this.manifestUrl,
      parentVariableList: this.parentVariableList,
      pageUrl: this.pageUrl,
      signal: freezeSignal || this.abortController?.signal,
      segmentQuery: this.segmentQuery,
      suggestedThreadCount: this.suggestedThreadCount,
    })
    if (!snapshot.plan.isLive) this.isRecording = false
    this.parentVariableList = snapshot.parentVariableList
    this.pollIntervalMs = Math.max(1500, Math.min(10000, (snapshot.manifest.targetDuration || 4) * 1000))

    if (!this.cumulativePlan) {
      this.cumulativePlan = {
        ...snapshot.plan,
        fragments: snapshot.plan.fragments.map((fragment, index) => ({
          ...fragment,
          index,
        })),
      }
      if (freezeSignal) return
      await this.downloadFragments({
        fragmentIndexes: undefined,
        message: '开始录制直播流',
      })
      return
    }

    const existingFragmentKeys = new Set(this.cumulativePlan.fragments.map((fragment) => createLiveFragmentKey(fragment)))
    const newFragments = snapshot.plan.fragments.filter((fragment) => !existingFragmentKeys.has(createLiveFragmentKey(fragment)))
    if (!newFragments.length) {
      this.onEvent?.({
        completedFragments: this.cumulativePlan.fragmentCount,
        durationSeconds: this.cumulativePlan.durationSeconds,
        message: isInitial ? '开始录制直播流' : '等待直播流产生新分片',
        stage: 'downloading-fragments',
        status: 'running',
        totalFragments: this.cumulativePlan.fragmentCount,
      })
      return
    }

    const nextStartIndex = this.cumulativePlan.fragments.length
    const normalizedNewFragments = newFragments.map((fragment, index) => ({
      ...fragment,
      index: nextStartIndex + index,
    }))
    this.cumulativePlan = {
      ...this.cumulativePlan,
      durationSeconds: this.cumulativePlan.durationSeconds + newFragments.reduce((sum, fragment) => sum + Number(fragment.duration || 0), 0),
      encryptedSegmentCount: this.cumulativePlan.encryptedSegmentCount + newFragments.filter((fragment) => Boolean(fragment.key?.url || fragment.key?.method)).length,
      fragmentCount: this.cumulativePlan.fragmentCount + normalizedNewFragments.length,
      fragments: [...this.cumulativePlan.fragments, ...normalizedNewFragments],
      keys: mergeUniqueByKey(
        this.cumulativePlan.keys,
        snapshot.plan.keys,
        (key) => `${key.method}|${key.url || ''}|${key.iv || ''}`,
      ),
      maps: mergeUniqueByKey(
        this.cumulativePlan.maps,
        snapshot.plan.maps,
        (map) => `${map.url}|${map.byteRange?.raw || ''}`,
      ),
      partCount: this.cumulativePlan.partCount + newFragments.filter((fragment) => fragment.part).length,
      segmentCount: this.cumulativePlan.segmentCount + newFragments.length,
      segments: [
        ...this.cumulativePlan.segments,
        ...newFragments.map((fragment) => ({
          byteRange: fragment.byteRange,
          discontinuitySequence: fragment.discontinuitySequence,
          duration: fragment.duration,
          keyUrl: fragment.key?.url,
          mapUrl: fragment.initSegment?.url,
          part: fragment.part,
          sequence: fragment.sequence,
          url: fragment.url,
        })),
      ],
      suggestedThreadCount: snapshot.plan.suggestedThreadCount,
    }

    if (freezeSignal) return
    await this.downloadFragments({
      fragmentIndexes: normalizedNewFragments.map((fragment) => Number(fragment.index || 0)),
      message: `检测到 ${normalizedNewFragments.length} 个新分片`,
    })
  }

  private async downloadFragments(input: {
    fragmentIndexes?: number[]
    message: string
    requireAllFragments?: boolean
    signal?: AbortSignal
  }) {
    if (!this.cumulativePlan) {
      throw new Error('直播录制计划还没有初始化')
    }
    const bytesOffset = this.downloadedBytes
    let lastBatchBytes = 0
    const localDownloadResult = await defaultHlsTaskExecutor.downloadToLocalWorkDirectory({
      fetch: this.fetch,
      fragmentIndexes: input.fragmentIndexes,
      requireAllFragments: input.requireAllFragments,
      manualKeyBase64: this.manualKeyBase64,
      preprocessFragments: true,
      onEvent: (event) => {
        const nextBytesReceived = typeof event.bytesReceived === 'number'
          ? bytesOffset + event.bytesReceived
          : bytesOffset
        if (typeof event.bytesReceived === 'number') {
          lastBatchBytes = event.bytesReceived
        }
        this.onEvent?.({
          bytesReceived: nextBytesReceived,
          bytesTotal: undefined,
          completedFragments: event.completedFragments ?? this.cumulativePlan?.fragmentCount,
          durationSeconds: this.cumulativePlan?.durationSeconds,
          error: event.error,
          etaSeconds: undefined,
          failedFragments: event.failedFragments,
          message: event.message || input.message,
          speedBps: event.speedBps,
          stage: 'downloading-fragments',
          status: 'running',
          totalFragments: this.cumulativePlan?.fragmentCount,
        })
      },
      plan: {
        fragments: this.cumulativePlan.fragments,
        headers: this.cumulativePlan.headers,
        manifestUrl: this.cumulativePlan.manifestUrl,
        suggestedThreadCount: this.cumulativePlan.suggestedThreadCount,
      },
      signal: input.signal || this.abortController?.signal,
      workDirectoryPath: this.workDirectoryPath,
    })
    this.playlistPath = localDownloadResult.playlistPath
    this.workDirectoryPath = localDownloadResult.workDirectoryPath
    this.downloadedBytes = bytesOffset + lastBatchBytes
    this.onEvent?.({
      bytesReceived: this.downloadedBytes,
      completedFragments: this.cumulativePlan.fragmentCount,
      durationSeconds: this.cumulativePlan.durationSeconds,
      message: input.message,
      stage: 'downloading-fragments',
      status: 'running',
      totalFragments: this.cumulativePlan.fragmentCount,
    })
  }
}

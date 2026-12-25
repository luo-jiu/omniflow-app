import type { EmbeddedBrowserHlsTaskEventInput } from '../../embeddedBrowserMainTypes'
import { downloadEmbeddedBrowserManifestResource } from '../../embeddedBrowserResourceManifestDownloadService'
import type { EmbeddedBrowserFragmentFetch } from '../cat-catch-port/processing/transfer-engine'
import { createHlsFragmentProgress } from '../processing/hls-fragment-progress'
import { downloadEmbeddedBrowserHlsLocalTracks } from '../processing/hls-local-track-merge'
import { defaultHlsTaskExecutor, type HlsTaskExecutionEvent } from '../processing/hls-task'
import type { HlsSessions, HlsPlan } from './hls-sessions'

type Emit = HlsSessions['emit']

export function createPlanProgress(emit: Emit, input: {
  audioPlan?: HlsPlan
  displayName: string
  onFailedFragments: (failedFragments: number[] | undefined) => void
  previousStates?: string
  plan: HlsPlan
  requestId?: string
  tabId: string
  usingManualKey: boolean
}) {
  function publish(event: HlsTaskExecutionEvent, fragmentStates: string, fragmentLayout?: EmbeddedBrowserHlsTaskEventInput['fragmentLayout']) {
    if (event.stage === 'ffmpeg' || event.stage === 'completed' || (input.audioPlan && event.stage === 'rewriting-playlist')) {
      input.onFailedFragments(undefined)
    } else if (event.status === 'error' && event.failedFragments?.length) {
      input.onFailedFragments(event.failedFragments)
    }
    if (event.stage === 'completed') return
    emit({
      bytesReceived: event.bytesReceived,
      bytesTotal: event.bytesTotal,
      completedFragments: event.completedFragments,
      displayName: input.displayName,
      error: event.error,
      etaSeconds: event.etaSeconds,
      failedFragments: event.failedFragments,
      ffmpegSpeedText: event.ffmpegSpeedText,
      fragmentLayout,
      fragmentStates,
      message: event.message,
      processedSeconds: event.processedSeconds,
      speedBps: event.speedBps,
      stage: event.stage,
      status: event.status,
      durationSeconds: input.plan.durationSeconds,
      manifestUrl: input.plan.manifestUrl,
      mode: 'local-plan',
      requestId: input.requestId,
      tabId: input.tabId,
      totalFragments: fragmentStates.length,
      usingManualKey: input.usingManualKey,
    })
  }
  return createHlsFragmentProgress(input.plan, input.audioPlan, publish, input.previousStates)
}

type HlsOutputInput = Parameters<typeof defaultHlsTaskExecutor.executePlanToOutput>[0] & {
  audioPlan?: HlsPlan
  fetch: EmbeddedBrowserFragmentFetch
}

export async function executeHlsOutput(input: Omit<HlsOutputInput, 'runFfmpeg'> & {
  progress: ReturnType<typeof createPlanProgress>
}) {
  try {
    return await writeHlsOutput({
      ...input,
      onEvent: input.progress.accept,
      runFfmpeg: options => downloadEmbeddedBrowserManifestResource({ ...options, kind: 'hls' }),
    })
  } finally {
    input.progress.flush()
  }
}

async function writeHlsOutput(input: HlsOutputInput) {
  if (!input.audioPlan) return defaultHlsTaskExecutor.executePlanToOutput(input)
  const totalFragments = input.plan.fragmentCount + input.audioPlan.fragmentCount
  const result = await downloadEmbeddedBrowserHlsLocalTracks({
    audio: { fetch: input.fetch, plan: input.audioPlan },
    ffmpegPath: input.ffmpegPath,
    fragmentIndexes: input.fragmentIndexes,
    onlyRequestedFragments: input.onlyRequestedFragments,
    onEvent: input.onEvent,
    onProgress: progress => input.onEvent?.({
      completedFragments: totalFragments, ffmpegSpeedText: progress.speedText, processedSeconds: progress.processedSeconds,
      stage: 'ffmpeg', status: 'running', totalFragments,
    }),
    outputPath: input.outputPath,
    signal: input.signal,
    video: { fetch: input.fetch, plan: input.plan },
    workDirectoryPath: input.workDirectoryPath,
  })
  input.onEvent?.({ completedFragments: totalFragments, outputPath: result.outputPath, stage: 'completed', status: 'success', totalFragments })
  return result
}

type PlanSource = { plan: HlsPlan; audioPlan?: HlsPlan }

export function emitPlanCompletion(
  emit: Emit,
  tabId: string,
  requestId: string | undefined,
  source: PlanSource,
  outputPath: string,
  message: string,
) {
  const totalFragments = source.plan.fragmentCount + (source.audioPlan?.fragmentCount || 0)
  emit({
    completedFragments: totalFragments,
    durationSeconds: source.plan.durationSeconds, manifestUrl: source.plan.manifestUrl,
    message, mode: 'local-plan', outputPath,
    requestId, stage: 'completed', status: 'success', tabId, totalFragments,
  })
}

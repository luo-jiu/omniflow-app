import { useI18n } from '@/shared/i18n/react'
import type { MessageKey, Translate } from '@/shared/i18n'
import type { HlsTaskStage, useHlsDownloadTask } from './hooks/useHlsDownloadTask'

type HlsTask = ReturnType<typeof useHlsDownloadTask>

const stages: Record<HlsTaskStage, MessageKey> = {
  preparing: 'capture.downloads.preparing',
  'downloading-fragments': 'capture.downloads.downloading',
  'rewriting-playlist': 'media.hls.assembling',
  ffmpeg: 'capture.downloads.finalizing',
  completed: 'media.hls.saving',
  error: 'capture.downloads.failed',
}

export function useHlsPlaylistAction(task: HlsTask, loadingDestination: boolean) {
  const { t } = useI18n()
  const { hlsLiveRecordingState: recording, hlsTaskStatus: status, handlers } = task
  if (task.isLive) {
    const retryExport = Boolean(status.canRetryLiveExport)
    const separateAudio = hasSeparateHlsAudio(task)
    const label: MessageKey = retryExport ? 'capture.hls.recordingRetry'
      : recording === 'recording' ? 'capture.hls.stopRecording'
      : recording === 'starting' ? 'capture.hls.startingRecording'
      : recording === 'stopping' ? 'capture.hls.exportingRecording'
      : separateAudio ? 'capture.hls.recordBoth' : 'capture.hls.startRecording'
    const busy = recording === 'starting' || recording === 'stopping'
    return {
      label: t(label), danger: recording === 'recording', busy,
      disabled: busy || (recording === 'idle' && !retryExport && loadingDestination),
      onClick: recording === 'recording' || retryExport ? handlers.onStopLiveRecording : () => handlers.onStartLiveRecording(),
    }
  }
  const label: MessageKey = task.checkingSelection ? 'media.hls.checking' : task.canRetryFailedFragments
    ? 'capture.downloads.retry' : 'common.save'
  return {
    label: t(label), danger: false, busy: task.savingHls,
    disabled: !task.hlsRequest || task.checkingSelection || task.configurationLocked || (!task.canRetryFailedFragments && loadingDestination),
    onClick: task.canRetryFailedFragments ? handlers.onRetryAllFailed : handlers.onSaveHls,
  }
}

export function hasSeparateHlsAudio(task: HlsTask) {
  const audioUrl = task.hlsSelectedAudioRendition?.url
  return Boolean(audioUrl && audioUrl !== (task.hlsSelectedVariant?.url || task.selectedHlsVariantUrl))
}

type ProgressTask = Pick<HlsTask, 'hlsTaskStatus' | 'hlsLiveRecordingState' | 'savingHls' | 'checkingSelection'>
type RowProgress = { label: string; value?: number; max: number; count?: string }

export function describeHlsPlaylistProgress(task: ProgressTask, t: Translate): RowProgress {
  const { hlsTaskStatus: status, hlsLiveRecordingState: recording } = task
  const { state, stage, completedFragments, totalFragments } = status
  const liveLabels = {
    starting: 'capture.hls.startingRecording',
    recording: 'capture.hls.recordingActive',
    stopping: 'capture.hls.exportingRecording',
  } as const
  if (status.canRetryLiveExport) return { label: t('capture.hls.exportPending'), value: 0, max: 1 }
  if (recording !== 'idle') return { label: t(liveLabels[recording]), max: 1 }
  if (state === 'idle') return { label: t(task.checkingSelection ? 'media.hls.checking' : 'media.hls.notStarted'), value: 0, max: 1 }

  const done = Math.max(0, Math.min(completedFragments, totalFragments))
  const count = totalFragments > 0 ? t('capture.downloads.progress', { done, total: totalFragments }) : undefined
  if (state === 'success') return { label: t(task.savingHls ? 'media.hls.saving' : 'capture.downloads.completed'), value: 1, max: 1, count }

  const label = t(state === 'error' ? 'capture.downloads.failed' : stages[stage || 'preparing'])
  if (state === 'running' && stage === 'ffmpeg') {
    const { processedSeconds, durationSeconds } = status
    if (processedSeconds != null && durationSeconds != null && durationSeconds > 0) {
      return { label, value: Math.max(0, Math.min(processedSeconds, durationSeconds)), max: durationSeconds, count }
    }
    return { label, max: 1, count }
  }
  if (totalFragments > 0) return { label, value: done, max: totalFragments, count }
  return { label, max: 1, value: state === 'error' ? 0 : undefined }
}

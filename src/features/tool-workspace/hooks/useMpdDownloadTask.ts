import { useBrowserWindowFeedback } from '@/features/embedded-browser/browser-window-feedback';
import React from 'react';
import { useLiveI18n } from '@/shared/i18n/react';
import type { Translate } from '@/shared/i18n';

import {
  downloadEmbeddedBrowserMpdPlan, reserveEmbeddedBrowserTaskStart, releaseEmbeddedBrowserTaskStart,
  subscribeEmbeddedBrowserDashTask,
} from '@/features/embedded-browser/resources/services/embedded-browser-resource.api';

import type {
  HlsWorkspaceDestination,
  ToolWorkspaceMediaMpdRequest,
} from '../types';

export type MpdTaskStatus = {
  completedSegments?: number;
  destination?: HlsWorkspaceDestination;
  error?: string;
  lastOutputPath?: string;
  stage?: 'preparing' | 'downloading' | 'merging' | 'saving';
  totalSegments?: number;
  state: 'idle' | 'running' | 'success' | 'error';
};

type UseMpdDownloadTaskInput = {
  destination?: HlsWorkspaceDestination;
  createOutputTargetSnapshot?: () => Promise<{
    cleanupOutputDirectory: () => Promise<void>;
    outputDirectoryPath?: string;
    stagedForImport?: boolean;
    persistOutput: (outputPath: string) => Promise<void>;
  }>;
  mpdRequest: ToolWorkspaceMediaMpdRequest | null;
  onCleanupOutputDirectory?: (outputDirectoryPath: string) => Promise<void>;
  resolveOutputDirectoryPath?: () => Promise<string | undefined>;
  onPersistOutput: (outputPath: string) => Promise<void>;
};

export type MpdRepresentationOption = {
  label: string;
  value: string;
};

function formatMpdBandwidth(value?: number) {
  if (!value || !Number.isFinite(value)) {
    return ''
  }
  const mbps = value / 1000 / 1000
  return mbps >= 1 ? `${mbps.toFixed(1)} Mbps` : `${Math.round(value / 1000)} Kbps`
}

function formatMpdRepresentationLabel(
  representation: ToolWorkspaceMediaMpdRequest['plan']['representations'][number],
  index: number,
  t: Translate,
) {
  const parts: string[] = []
  if (representation.contentType === 'video') {
    if (representation.width && representation.height) {
      parts.push(`${representation.width}x${representation.height}`)
    } else {
      parts.push(t('media.mpd.videoNumber', { index: index + 1 }))
    }
    const bandwidthLabel = formatMpdBandwidth(representation.bandwidth)
    if (bandwidthLabel) {
      parts.push(bandwidthLabel)
    }
    if (representation.codecs) {
      parts.push(representation.codecs)
    }
    return parts.join(' · ')
  }

  if (representation.contentType === 'audio') {
    if (representation.language) {
      parts.push(representation.language)
    } else {
      parts.push(t('media.mpd.audioNumber', { index: index + 1 }))
    }
    const bandwidthLabel = formatMpdBandwidth(representation.bandwidth)
    if (bandwidthLabel) {
      parts.push(bandwidthLabel)
    }
    if (representation.codecs) {
      parts.push(representation.codecs)
    }
    return parts.join(' · ')
  }

  return t('media.hls.track', { index: index + 1 })
}

function pickDefaultMpdRepresentation(representations: ToolWorkspaceMediaMpdRequest['plan']['representations']) {
  return representations.reduce<(typeof representations)[number] | null>((best, item) =>
    !best || (item.bandwidth ?? 0) > (best.bandwidth ?? 0) ? item : best, null)
}

function deriveMpdOutputFileName(input: {
  audioRepresentation: ToolWorkspaceMediaMpdRequest['plan']['representations'][number] | null;
  resourceUrl: string;
  videoRepresentation: ToolWorkspaceMediaMpdRequest['plan']['representations'][number] | null;
}) {
  let baseName = 'dash-media'
  try {
    const decoded = decodeURIComponent(new URL(input.resourceUrl).pathname.split('/').filter(Boolean).pop() || '')
      .replace(/\.mpd$/i, '')
      .replace(/[\\/:*?"<>|]+/g, '_')
      .trim()
    if (decoded) {
      baseName = decoded
    }
  } catch {
    // Keep stable fallback.
  }

  const primaryRepresentation = input.videoRepresentation || input.audioRepresentation
  const mimeType = String(primaryRepresentation?.mimeType || '').toLowerCase()
  let extension = 'mp4'
  if (!input.videoRepresentation && input.audioRepresentation) {
    extension = mimeType.includes('webm') ? 'webm' : 'm4a'
  } else if (mimeType.includes('webm')) {
    extension = 'webm'
  }
  return `${baseName}.${extension}`
}

export function useMpdDownloadTask(input: UseMpdDownloadTaskInput) {
  const { toast: Toast } = useBrowserWindowFeedback();
  const { t, translate } = useLiveI18n();
  const {
    createOutputTargetSnapshot,
    destination,
    mpdRequest,
    onCleanupOutputDirectory,
    onPersistOutput,
    resolveOutputDirectoryPath,
  } = input
  const [savingMpd, setSavingMpd] = React.useState(false)
  const [audioChoice, setSelectedAudioRepresentationId] = React.useState<string>()
  const [videoChoice, setSelectedVideoRepresentationId] = React.useState<string>()
  const [mpdTaskStatus, setMpdTaskStatus] = React.useState<MpdTaskStatus>({ state: 'idle' })
  const activeRequestIdRef = React.useRef<string>('')
  const activeRunTokenRef = React.useRef<string | null>(null)

  const videoRepresentations = React.useMemo(() => (
    mpdRequest?.plan.representations.filter((item) => item.contentType === 'video') || []
  ), [mpdRequest])
  const audioRepresentations = React.useMemo(() => (
    mpdRequest?.plan.representations.filter((item) => item.contentType === 'audio') || []
  ), [mpdRequest])

  const requestOwnerId = String(mpdRequest?.id ?? '')
  React.useEffect(() => {
    activeRequestIdRef.current = requestOwnerId
    activeRunTokenRef.current = null
    setSelectedVideoRepresentationId(undefined)
    setSelectedAudioRepresentationId(undefined)
    setSavingMpd(false)
    setMpdTaskStatus({ state: 'idle' })
    return () => { activeRunTokenRef.current = null }
  }, [requestOwnerId])

  const selectedVideoRepresentation = React.useMemo(() => (
    videoChoice === undefined ? pickDefaultMpdRepresentation(videoRepresentations)
      : videoRepresentations.find((item) => item.id === videoChoice) ?? null
  ), [videoChoice, videoRepresentations])
  const selectedAudioRepresentation = React.useMemo(() => (
    audioChoice === undefined ? pickDefaultMpdRepresentation(audioRepresentations)
      : audioRepresentations.find((item) => item.id === audioChoice) ?? null
  ), [audioChoice, audioRepresentations])
  const selectedVideoRepresentationId = selectedVideoRepresentation?.id ?? ''
  const selectedAudioRepresentationId = selectedAudioRepresentation?.id ?? ''

  const videoRepresentationOptions = React.useMemo<MpdRepresentationOption[]>(() => (
    videoRepresentations.map((representation, index) => ({
      label: formatMpdRepresentationLabel(representation, index, t),
      value: representation.id,
    }))
  ), [t, videoRepresentations])

  const audioRepresentationOptions = React.useMemo<MpdRepresentationOption[]>(() => (
    audioRepresentations.map((representation, index) => ({
      label: formatMpdRepresentationLabel(representation, index, t),
      value: representation.id,
    }))
  ), [audioRepresentations, t])

  function selectTrack(kind: 'audio' | 'video', value: string) {
    const current = kind === 'audio' ? selectedAudioRepresentationId : selectedVideoRepresentationId
    if (activeRunTokenRef.current || value === current) return
    if (kind === 'audio') setSelectedAudioRepresentationId(value)
    else setSelectedVideoRepresentationId(value)
    setMpdTaskStatus({ state: 'idle' })
  }

  const handleSaveMpd = React.useCallback(async () => {
    if (activeRunTokenRef.current) return
    if (!mpdRequest) {
      Toast.warning(translate('media.mpd.empty'))
      return
    }
    if (mpdRequest.plan.hasDrm) {
      Toast.warning(translate('media.mpd.drmDownloadUnavailable'))
      return
    }
    if (!selectedVideoRepresentation && !selectedAudioRepresentation) {
      Toast.warning(translate('media.mpd.selectTrack'))
      return
    }

    const runToken = `${requestOwnerId}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
    const isStillActive = () => (
      activeRunTokenRef.current === runToken
      && activeRequestIdRef.current === requestOwnerId
    )
    activeRunTokenRef.current = runToken
    setSavingMpd(true)
    setMpdTaskStatus({ destination, stage: 'preparing', state: 'running' })

    let outputProduced = false
    let unsubscribe: (() => void) | undefined
    let outputTarget: {
      cleanupOutputDirectory: () => Promise<void>;
      outputDirectoryPath?: string;
      stagedForImport?: boolean;
      persistOutput: (outputPath: string) => Promise<void>;
    } | null = null
    try {
      await reserveEmbeddedBrowserTaskStart(mpdRequest.resource.tabId, runToken)
      outputTarget = createOutputTargetSnapshot
        ? await createOutputTargetSnapshot()
        : {
          cleanupOutputDirectory: async () => {
            if (outputTarget?.outputDirectoryPath) {
              await onCleanupOutputDirectory?.(outputTarget.outputDirectoryPath)
            }
          },
          outputDirectoryPath: await resolveOutputDirectoryPath?.(),
          persistOutput: onPersistOutput,
        }
      unsubscribe = subscribeEmbeddedBrowserDashTask(event => {
        if (!isStillActive() || event.requestId !== runToken || event.tabId !== mpdRequest.resource.tabId) return
        const stage = event.stage
        setMpdTaskStatus(current => ({
          ...current,
          completedSegments: event.completedSegments ?? current.completedSegments,
          totalSegments: event.totalSegments ?? current.totalSegments,
          stage: stage === 'downloading' || stage === 'merging' ? stage : current.stage,
        }))
      })
      const result = await downloadEmbeddedBrowserMpdPlan(mpdRequest.resource.tabId, {
        outputDirectoryPath: outputTarget.outputDirectoryPath,
        plan: mpdRequest.plan,
        resourceId: mpdRequest.resource.id,
        requestId: runToken,
        selectedAudioRepresentationId: selectedAudioRepresentation?.id,
        selectedVideoRepresentationId: selectedVideoRepresentation?.id,
        suggestedFileName: deriveMpdOutputFileName({
          audioRepresentation: selectedAudioRepresentation,
          resourceUrl: mpdRequest.resource.url,
          videoRepresentation: selectedVideoRepresentation,
        }),
        useSystemSaveDialog: false,
      })
      if (result.cancelled) {
        await outputTarget.cleanupOutputDirectory()
        if (isStillActive()) {
          setMpdTaskStatus({ state: 'idle' })
        }
        return
      }
      if (!result.ok || !result.outputPath) {
        throw new Error(result.error || translate('capture.manifest.saveMpdFailed'))
      }
      outputProduced = true
      unsubscribe()
      unsubscribe = undefined
      if (isStillActive()) setMpdTaskStatus(current => ({ ...current, stage: 'saving' }))
      await outputTarget.persistOutput(result.outputPath)
      if (isStillActive()) {
        const lastOutputPath = outputTarget.stagedForImport ? undefined : result.outputPath
        setMpdTaskStatus(current => ({
          ...current,
          lastOutputPath,
          state: 'success',
        }))
      }
    } catch (error) {
      if (outputTarget && !outputProduced) {
        await outputTarget.cleanupOutputDirectory()
      }
      if (isStillActive()) {
        setMpdTaskStatus(current => ({
          ...current,
          error: error instanceof Error ? error.message : String(error),
          state: 'error',
        }))
        Toast.error(error instanceof Error ? error.message : translate('capture.manifest.saveMpdFailed'))
      }
    } finally {
      void releaseEmbeddedBrowserTaskStart(mpdRequest.resource.tabId, runToken).catch(() => undefined)
      unsubscribe?.()
      if (isStillActive()) {
        activeRunTokenRef.current = null
        setSavingMpd(false)
      }
    }
  }, [
    Toast,
    createOutputTargetSnapshot,
    destination,
    mpdRequest,
    requestOwnerId,
    onCleanupOutputDirectory,
    onPersistOutput,
    resolveOutputDirectoryPath,
    selectedAudioRepresentation,
    selectedVideoRepresentation,
    translate,
  ])

  return {
    audioRepresentationOptions,
    audioRepresentations,
    mpdRequest,
    mpdTaskDestination: mpdTaskStatus.destination,
    mpdTaskStatus,
    savingMpd,
    selectedAudioRepresentation,
    selectedAudioRepresentationId,
    selectedVideoRepresentation,
    selectedVideoRepresentationId,
    videoRepresentationOptions,
    videoRepresentations,
    handlers: {
      onSaveMpd: handleSaveMpd,
      onSetSelectedAudioRepresentationId: (value: string) => selectTrack('audio', value),
      onSetSelectedVideoRepresentationId: (value: string) => selectTrack('video', value),
    },
  }
}

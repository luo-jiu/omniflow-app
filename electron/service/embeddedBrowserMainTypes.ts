import type { AppLocale } from '../../src/shared/i18n'
import type { BrowserWindow } from 'electron'
import type { EmbeddedBrowserHlsDownloadPlan } from './embedded-browser/contracts/hls'
import type { EmbeddedBrowserMpdDownloadPlan } from '@/features/embedded-browser/resources/model/embedded-browser-mpd-manifest'
export type { EmbeddedBrowserStatePayload } from './embedded-browser/contracts/tab-state'

export type EmbeddedBrowserMainControllerOptions = {
  getLocale?: (sender: Electron.WebContents) => AppLocale | undefined
  getPasswordRevealReason: (sender: Electron.WebContents) => string
  credentialPreloadPath: string
  debugEnabled: boolean
  getMainWindow: () => BrowserWindow | null
  resolveOwner?: (sender: Electron.WebContents) => BrowserWindow | null
  getLayoutWindow?: (owner: BrowserWindow, id: string, libraryId: number) => BrowserWindow | null
}

export type EmbeddedBrowserFaviconResolvePayload = {
  iconUrl?: string
  pageUrl?: string
}

export type EmbeddedBrowserFaviconResolveResult = {
  dataUrl: string
  iconUrl: string
}

export type EmbeddedBrowserBounds = {
  x: number
  y: number
  width: number
  height: number
}

export type EmbeddedBrowserCapturedResourceMergePayload = {
  audioResourceId?: string
  ffmpegPath?: string
  outputDirectoryPath?: string
  suggestedFileName?: string
  useSystemSaveDialog?: boolean
  videoResourceId?: string
}

export type EmbeddedBrowserCapturedResourceMergeTrackPayload = {
  fileName?: string
  mimeType?: string
  requestHeaders?: Record<string, string>
  resourceKey?: string
  streamType?: 'audio' | 'video'
  url?: string
}

export type EmbeddedBrowserCapturedResourceMergeResponse = {
  cancelled?: boolean
  error?: string
  ffmpegPath?: string
  ok: boolean
  outputPath?: string
}

export type EmbeddedBrowserCapturedResourceTranscodeFormat = string

export type EmbeddedBrowserCapturedResourceTranscodePayload = {
  ffmpegPath?: string
  outputDirectoryPath?: string
  outputFormat?: EmbeddedBrowserCapturedResourceTranscodeFormat
  resourceId?: string
  suggestedFileName?: string
  useSystemSaveDialog?: boolean
}

export type EmbeddedBrowserCapturedResourceTranscodeResponse = EmbeddedBrowserCapturedResourceMergeResponse

export type EmbeddedBrowserCapturedResourceSavePayload = {
  resourceId?: string
  suggestedFileName?: string
}

export type EmbeddedBrowserCapturedResourceSaveResponse = {
  cancelled?: boolean
  error?: string
  ok: boolean
  outputPath?: string
}

export type EmbeddedBrowserHlsSelectionPayload = {
  resourceId: string
  variantUrl?: string
  audioRenditionUrl?: string
}

export type EmbeddedBrowserHlsDownloadPayload = EmbeddedBrowserHlsSelectionPayload & {
  manualKeyBase64?: string
  segmentQuery?: string
  durationSeconds?: number
  ffmpegPath?: string
  outputDirectoryPath?: string
  requestId?: string
  suggestedFileName?: string
  useSystemSaveDialog?: boolean
}

export type EmbeddedBrowserHlsDownloadResponse = {
  failedFragments?: number[]
  cancelled?: boolean
  error?: string
  ffmpegPath?: string
  ok: boolean
  outputPath?: string
}

export type EmbeddedBrowserHlsPlanDownloadPayload = {
  ffmpegPath?: string
  manualKeyBase64?: string
  outputDirectoryPath?: string
  plan: EmbeddedBrowserHlsDownloadPlan
  resourceId?: string
  requestId?: string
  suggestedFileName?: string
  useSystemSaveDialog?: boolean
}

export type EmbeddedBrowserHlsPlanDownloadResponse = EmbeddedBrowserHlsDownloadResponse

export type EmbeddedBrowserHlsPlanRetryPayload = {
  requestId?: string
}

export type EmbeddedBrowserHlsPlanRetryResponse = EmbeddedBrowserHlsDownloadResponse

export type EmbeddedBrowserHlsRetrySessionCleanupPayload = {
  requestId?: string
}

export type EmbeddedBrowserHlsRecordingStartPayload = {
  audioRenditionUrl?: string
  ffmpegPath?: string
  manifestUrl: string
  manualKeyBase64?: string
  outputDirectoryPath?: string
  resourceId: string
  requestId: string
  segmentQuery?: string
  suggestedFileName?: string
  suggestedThreadCount?: number
  useSystemSaveDialog?: boolean
}

export type EmbeddedBrowserHlsRecordingStartResponse = {
  cancelled?: boolean
  error?: string
  ok: boolean
  requestId?: string
}

export type EmbeddedBrowserHlsRecordingStopPayload = {
  requestId?: string
}

export type EmbeddedBrowserHlsRecordingStopResponse = EmbeddedBrowserHlsDownloadResponse

export type EmbeddedBrowserHlsRecordingDiscardPayload = {
  requestId?: string
}

export type EmbeddedBrowserHlsRecordingDiscardResponse = {
  error?: string
  ok: boolean
}

export type EmbeddedBrowserHlsTrackMergePayload = {
  audioResourceId: string
  durationSeconds?: number
  ffmpegPath?: string
  outputDirectoryPath?: string
  requestId?: string
  segmentQuery?: string
  sourceResourceId?: string
  suggestedFileName?: string
  useSystemSaveDialog?: boolean
  videoResourceId: string
}

export type EmbeddedBrowserHlsTrackMergeResponse = EmbeddedBrowserHlsDownloadResponse

export type EmbeddedBrowserDirectFileDownloadPayload = {
  headers?: Record<string, string>
  outputDirectoryPath?: string
  suggestedFileName?: string
  url?: string
  useSystemSaveDialog?: boolean
}

export type EmbeddedBrowserCapturedResourceDownloadPayload = {
  outputDirectoryPath?: string
  resourceId: string
  suggestedFileName?: string
  useSystemSaveDialog?: boolean
}

export type EmbeddedBrowserDirectFileDownloadResponse = EmbeddedBrowserHlsDownloadResponse

export type EmbeddedBrowserHlsTaskEventInput = {
  bytesReceived?: number
  bytesTotal?: number
  completedFragments?: number
  durationSeconds?: number
  error?: string
  etaSeconds?: number
  ffmpegSpeedText?: string
  failedFragments?: number[]
  manifestUrl: string
  message?: string
  mode: 'direct-manifest' | 'local-plan'
  outputPath?: string
  processedSeconds?: number
  requestId?: string
  speedBps?: number
  stage:
    | 'preparing'
    | 'downloading-fragments'
    | 'rewriting-playlist'
    | 'ffmpeg'
    | 'completed'
    | 'error'
  status: 'running' | 'success' | 'error'
  tabId: string
  totalFragments?: number
  usingManualKey?: boolean
}

export type EmbeddedBrowserHlsTaskEventPayload = EmbeddedBrowserHlsTaskEventInput & {
  revision: number
}

export type EmbeddedBrowserMpdDownloadPayload = {
  durationSeconds?: number
  ffmpegPath?: string
  headers?: Record<string, string>
  manifestUrl?: string
  outputDirectoryPath?: string
  resourceId?: string
  requestId?: string
  suggestedFileName?: string
  useSystemSaveDialog?: boolean
}

export type EmbeddedBrowserMpdDownloadResponse = EmbeddedBrowserHlsDownloadResponse

export type EmbeddedBrowserMpdPlanDownloadPayload = {
  ffmpegPath?: string
  outputDirectoryPath?: string
  plan: EmbeddedBrowserMpdDownloadPlan
  resourceId?: string
  requestId?: string
  selectedAudioRepresentationId?: string
  selectedVideoRepresentationId?: string
  suggestedFileName?: string
  useSystemSaveDialog?: boolean
}

export type EmbeddedBrowserMpdPlanDownloadResponse = EmbeddedBrowserMpdDownloadResponse

export type EmbeddedBrowserDashRecordingStartPayload = {
  ffmpegPath?: string
  manifestUrl: string
  outputDirectoryPath?: string
  resourceId: string
  requestId: string
  selectedAudioRepresentationId?: string
  selectedVideoRepresentationId?: string
  suggestedFileName?: string
  useSystemSaveDialog?: boolean
}

export type EmbeddedBrowserDashRecordingStartResponse = {
  cancelled?: boolean
  error?: string
  ok: boolean
  requestId?: string
}

export type EmbeddedBrowserDashRecordingStopPayload = {
  requestId?: string
}

export type EmbeddedBrowserDashRecordingStopResponse = EmbeddedBrowserHlsDownloadResponse

export type EmbeddedBrowserDashRecordingDiscardPayload = {
  requestId?: string
}

export type EmbeddedBrowserDashRecordingDiscardResponse = {
  error?: string
  ok: boolean
}

export type EmbeddedBrowserDashTaskEventInput = {
  bytesReceived?: number
  completedSegments?: number
  durationSeconds?: number
  error?: string
  manifestUrl: string
  message: string
  outputPath?: string
  requestId?: string
  stage: 'preparing' | 'refreshing' | 'downloading' | 'stopped' | 'merging' | 'completed' | 'error'
  status: 'running' | 'success' | 'error'
  tabId: string
  totalSegments?: number
  unsupportedReasons?: string[]
}

export type EmbeddedBrowserDashTaskEventPayload = EmbeddedBrowserDashTaskEventInput & {
  revision: number
}

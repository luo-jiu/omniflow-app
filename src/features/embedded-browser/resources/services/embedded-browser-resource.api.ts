import type { BufferedLibrarySelection } from '../../../../../electron/service/embedded-browser/contracts/captured-resource';
import { getTranslator } from '@/shared/i18n';
import { getCurrentAppLanguage } from '@/features/user/preferences/app-language';
import type {
  CaptureFeature,
  EmbeddedBrowserResourceStateChange,
  EmbeddedBrowserResourceStateSnapshot,
} from '../types';

export type EmbeddedBrowserHlsTaskProjection = {
  bytesReceived?: number;
  bytesTotal?: number;
  completedFragments?: number;
  durationSeconds?: number;
  error?: string;
  etaSeconds?: number;
  ffmpegSpeedText?: string;
  failedFragments?: number[];
  manifestUrl: string;
  message?: string;
  mode: 'direct-manifest' | 'local-plan';
  outputPath?: string;
  processedSeconds?: number;
  requestId?: string;
  revision: number;
  speedBps?: number;
  stage: 'preparing' | 'downloading-fragments' | 'rewriting-playlist' | 'ffmpeg' | 'completed' | 'error';
  status: 'running' | 'success' | 'error';
  tabId: string;
  totalFragments?: number;
  usingManualKey?: boolean;
};

function assertDesktopSupport() {
  if (!window.electronEmbeddedBrowser) {
    throw new Error('当前环境不支持浏览器资源捕获');
  }
}

export function subscribeEmbeddedBrowserResources(
  listener: (payload: EmbeddedBrowserResourceStateChange) => void,
) {
  assertDesktopSupport();
  return window.electronEmbeddedBrowser.onResourceStateChange(listener);
}

export async function listEmbeddedBrowserCapturedResources(tabId: string) {
  assertDesktopSupport();
  return window.electronEmbeddedBrowser.listCapturedResources(tabId) as Promise<EmbeddedBrowserResourceStateSnapshot | null>;
}

export function subscribeEmbeddedBrowserHlsRetryReleased(listener: (payload: { tabId: string; requestId: string }) => void) {
  assertDesktopSupport();
  return window.electronEmbeddedBrowser.onHlsRetryReleased(listener);
}

export function subscribeEmbeddedBrowserHlsTask(
  listener: (payload: EmbeddedBrowserHlsTaskProjection) => void,
) {
  assertDesktopSupport();
  return window.electronEmbeddedBrowser.onHlsTask(listener);
}

export async function listEmbeddedBrowserHlsTaskSnapshots(tabId: string) {
  assertDesktopSupport();
  return window.electronEmbeddedBrowser.listHlsTaskSnapshots(tabId) as Promise<EmbeddedBrowserHlsTaskProjection[]>;
}

export function subscribeEmbeddedBrowserDashTask(
  listener: (payload: import('../../../../../electron/service/embeddedBrowserMainTypes').EmbeddedBrowserDashTaskEventPayload) => void,
) {
  assertDesktopSupport();
  return window.electronEmbeddedBrowser.onDashTask(listener);
}

export async function listEmbeddedBrowserDashTaskSnapshots(tabId: string) {
  assertDesktopSupport();
  return window.electronEmbeddedBrowser.listDashTaskSnapshots(tabId);
}

export async function setEmbeddedBrowserCaptureFeature(tabId: string, feature: CaptureFeature, enabled: boolean) {
  assertDesktopSupport();
  return window.electronEmbeddedBrowser.setCaptureFeature(tabId, feature, enabled);
}

export async function clearEmbeddedBrowserCapturedResources(tabId: string) {
  assertDesktopSupport();
  return window.electronEmbeddedBrowser.clearCapturedResources(tabId) as Promise<EmbeddedBrowserResourceStateSnapshot | null>;
}

export async function inspectEmbeddedBrowserCapturedResource(
  tabId: string,
  resourceId: string,
  encoding: 'base64' | 'utf8',
) {
  assertDesktopSupport();
  return window.electronEmbeddedBrowser.inspectCapturedResource(tabId, resourceId, encoding);
}

export async function clearEmbeddedBrowserCacheAndReload(tabId: string) {
  assertDesktopSupport();
  return window.electronEmbeddedBrowser.clearCacheAndReload(tabId) as Promise<boolean>;
}

export async function resetEmbeddedBrowserPageStorageAndReload(tabId: string) {
  assertDesktopSupport();
  return window.electronEmbeddedBrowser.resetPageStorageAndReload(tabId) as Promise<boolean>;
}

export async function openEmbeddedBrowserCapturedResource(tabId: string, resourceId: string) {
  assertDesktopSupport();
  return window.electronEmbeddedBrowser.openCapturedResource(tabId, resourceId) as Promise<boolean>;
}

export async function stageBufferedLibraryExport(tabId: string, selection: BufferedLibrarySelection) {
  assertDesktopSupport();
  return window.electronEmbeddedBrowser.stageBufferedLibraryExport(tabId, selection);
}

export async function finishBufferedLibraryExport(tabId: string, receiptId: string, imported: boolean) {
  assertDesktopSupport();
  return window.electronEmbeddedBrowser.finishBufferedLibraryExport(tabId, receiptId, imported);
}

export async function exportEmbeddedBrowserCapturedResource(tabId: string, resourceId: string) {
  assertDesktopSupport();
  return window.electronEmbeddedBrowser.exportCapturedResource(tabId, resourceId) as Promise<boolean>;
}

export async function readEmbeddedBrowserCapturedResource(tabId: string, resourceId: string) {
  assertDesktopSupport();
  return window.electronEmbeddedBrowser.readCapturedResource(tabId, resourceId) as Promise<{
    base64: string;
    fileName: string;
    pageUrl?: string;
    mimeType?: string;
    streamType?: 'audio' | 'video';
  } | null>;
}

export async function saveEmbeddedBrowserCapturedResource(
  tabId: string,
  payload: {
    resourceId?: string;
    suggestedFileName?: string;
  },
) {
  assertDesktopSupport();
  return window.electronEmbeddedBrowser.saveCapturedResource(tabId, payload) as Promise<{
    cancelled?: boolean;
    error?: string;
    ok: boolean;
    outputPath?: string;
  }>;
}

export async function previewEmbeddedBrowserCapturedResource(
  tabId: string,
  payload: {
    mimeType?: string;
    streamType?: 'audio' | 'video';
    title?: string;
    url: string;
  },
) {
  assertDesktopSupport();
  return window.electronEmbeddedBrowser.previewCapturedResource(tabId, payload) as Promise<boolean>;
}

export async function mergeEmbeddedBrowserCapturedMseResources(
  tabId: string,
  payload: {
    audioResourceId?: string;
    ffmpegPath?: string;
    outputDirectoryPath?: string;
    suggestedFileName?: string;
    useSystemSaveDialog?: boolean;
    videoResourceId?: string;
  },
) {
  assertDesktopSupport();
  return window.electronEmbeddedBrowser.mergeCapturedMseResources(tabId, payload) as Promise<{
    cancelled?: boolean;
    error?: string;
    ffmpegPath?: string;
    ok: boolean;
    outputPath?: string;
  }>;
}

export async function transcodeEmbeddedBrowserCapturedResource(
  tabId: string,
  payload: {
    ffmpegPath?: string;
    outputDirectoryPath?: string;
    outputFormat?: string;
    resourceId?: string;
    suggestedFileName?: string;
    useSystemSaveDialog?: boolean;
  },
) {
  assertDesktopSupport();
  return window.electronEmbeddedBrowser.transcodeCapturedResource(tabId, payload) as Promise<{
    cancelled?: boolean;
    error?: string;
    ffmpegPath?: string;
    ok: boolean;
    outputPath?: string;
  }>;
}

const hlsErrors = {
  HLS_CAPTURE_EXPIRED: 'capture.hls.expired',
  HLS_DUAL_ADVANCED: 'capture.hls.dualAdvanced',
  HLS_FFMPEG_UNAVAILABLE: 'capture.hls.needsFfmpeg',
  HLS_FFPROBE_UNAVAILABLE: 'capture.hls.needsRecordingFfprobe',
  HLS_LIVE_BUSY: 'capture.hls.recordingBusy',
  HLS_LIVE_ALIGNMENT: 'capture.hls.recordingAlignment',
  HLS_FRAGMENT_INVALID_BODY: 'capture.hls.invalidFragmentBody',
  HLS_INVALID_SELECTION: 'capture.hls.invalidSelection',
  HLS_INVALID_PLAYLIST: 'capture.hls.invalidMedia',
  HLS_INCOMPLETE: 'capture.hls.incomplete',
  HLS_LIVE_RECORDING_REQUIRED: 'capture.hls.needsRecording',
} as const;

export function formatHlsDownloadError(message: string | undefined, t: ReturnType<typeof getTranslator>) {
  if (!message) return t('capture.manifest.saveHlsFailed');
  const key = hlsErrors[message as keyof typeof hlsErrors];
  if (key) return t(key);
  const http = /\bHTTP\s+(\d{3})\b/i.exec(message);
  if (http) return t('capture.downloads.httpError', { status: http[1] });
  return message;
}

function localizeHlsError<T extends { error?: string }>(result: T) {
  const key = hlsErrors[result.error as keyof typeof hlsErrors];
  return key ? { ...result, error: getTranslator(getCurrentAppLanguage())(key) } : result;
}

export async function inspectEmbeddedBrowserHlsSelection(tabId: string, payload: {
  resourceId: string; variantUrl?: string; audioRenditionUrl?: string;
}) {
  assertDesktopSupport();
  return localizeHlsError(await window.electronEmbeddedBrowser.inspectHlsSelection(tabId, payload));
}

export async function downloadEmbeddedBrowserHlsManifest(
  tabId: string,
  payload: {
    variantUrl?: string;
    audioRenditionUrl?: string;
    manualKeyBase64?: string;
    segmentQuery?: string;
    durationSeconds?: number;
    ffmpegPath?: string;
    outputDirectoryPath?: string;
    resourceId: string;
    requestId?: string;
    suggestedFileName?: string;
    useSystemSaveDialog?: boolean;
  },
) {
  assertDesktopSupport();
  const result = await window.electronEmbeddedBrowser.downloadHlsManifest(tabId, payload) as {
    failedFragments?: number[];
    cancelled?: boolean;
    error?: string;
    ffmpegPath?: string;
    ok: boolean;
    outputPath?: string;
  };
  return localizeHlsError(result);
}

export async function startEmbeddedBrowserHlsRecording(
  tabId: string,
  payload: {
    audioRenditionUrl?: string;
    ffmpegPath?: string;
    manifestUrl: string;
    manualKeyBase64?: string;
    outputDirectoryPath?: string;
    resourceId: string;
    requestId: string;
    segmentQuery?: string;
    suggestedFileName?: string;
    suggestedThreadCount?: number;
    useSystemSaveDialog?: boolean;
  },
) {
  assertDesktopSupport();
  const result = await window.electronEmbeddedBrowser.startHlsRecording(tabId, payload) as {
    cancelled?: boolean;
    error?: string;
    ok: boolean;
    requestId?: string;
  };
  return localizeHlsError(result);
}

export async function stopEmbeddedBrowserHlsRecording(
  tabId: string,
  payload: {
    requestId?: string;
  },
) {
  assertDesktopSupport();
  const result = await window.electronEmbeddedBrowser.stopHlsRecording(tabId, payload) as {
    cancelled?: boolean;
    error?: string;
    ffmpegPath?: string;
    ok: boolean;
    outputPath?: string;
  };
  return localizeHlsError(result);
}

export async function discardEmbeddedBrowserHlsRecording(
  tabId: string,
  payload: {
    requestId?: string;
  },
) {
  assertDesktopSupport();
  return window.electronEmbeddedBrowser.discardHlsRecording(tabId, payload) as Promise<{
    error?: string;
    ok: boolean;
  }>;
}

export async function startEmbeddedBrowserDashRecording(
  tabId: string,
  payload: {
    ffmpegPath?: string;
    manifestUrl: string;
    outputDirectoryPath?: string;
    resourceId: string;
    requestId: string;
    selectedAudioRepresentationId?: string;
    selectedVideoRepresentationId?: string;
    suggestedFileName?: string;
    useSystemSaveDialog?: boolean;
  },
) {
  assertDesktopSupport();
  return window.electronEmbeddedBrowser.startDashRecording(tabId, payload);
}

export async function stopEmbeddedBrowserDashRecording(
  tabId: string,
  payload: { requestId?: string },
) {
  assertDesktopSupport();
  return window.electronEmbeddedBrowser.stopDashRecording(tabId, payload);
}

export async function discardEmbeddedBrowserDashRecording(
  tabId: string,
  payload: { requestId?: string },
) {
  assertDesktopSupport();
  return window.electronEmbeddedBrowser.discardDashRecording(tabId, payload);
}

export async function downloadEmbeddedBrowserHlsPlan(
  tabId: string,
  payload: {
    ffmpegPath?: string;
    manualKeyBase64?: string;
    outputDirectoryPath?: string;
    plan: import('../../../../../electron/service/embedded-browser/contracts/hls').EmbeddedBrowserHlsDownloadPlan;
    resourceId?: string;
    requestId?: string;
    suggestedFileName?: string;
    useSystemSaveDialog?: boolean;
  },
) {
  assertDesktopSupport();
  const result = await window.electronEmbeddedBrowser.downloadHlsPlan(tabId, payload) as {
    failedFragments?: number[];
    cancelled?: boolean;
    error?: string;
    ffmpegPath?: string;
    ok: boolean;
    outputPath?: string;
  };
  return localizeHlsError(result);
}

export async function downloadEmbeddedBrowserDirectFile(
  tabId: string,
  payload: {
    headers?: Record<string, string>;
    outputDirectoryPath?: string;
    suggestedFileName?: string;
    url?: string;
    useSystemSaveDialog?: boolean;
  },
) {
  assertDesktopSupport();
  return window.electronEmbeddedBrowser.downloadDirectFile(tabId, payload) as Promise<{
    cancelled?: boolean;
    error?: string;
    ffmpegPath?: string;
    ok: boolean;
    outputPath?: string;
  }>;
}

export async function downloadEmbeddedBrowserCapturedResource(
  tabId: string,
  payload: {
    outputDirectoryPath?: string;
    resourceId: string;
    suggestedFileName?: string;
    useSystemSaveDialog?: boolean;
  },
) {
  assertDesktopSupport();
  return window.electronEmbeddedBrowser.downloadCapturedResource(tabId, payload) as Promise<{
    cancelled?: boolean;
    error?: string;
    ok: boolean;
    outputPath?: string;
  }>;
}

export async function retryEmbeddedBrowserHlsPlanFailed(
  tabId: string,
  payload: {
    requestId?: string;
  },
) {
  assertDesktopSupport();
  const result = await window.electronEmbeddedBrowser.retryHlsPlanFailed(tabId, payload) as {
    failedFragments?: number[];
    cancelled?: boolean;
    error?: string;
    ffmpegPath?: string;
    ok: boolean;
    outputPath?: string;
  };
  return localizeHlsError(result);
}

export async function downloadEmbeddedBrowserMpdManifest(
  tabId: string,
  payload: {
    ffmpegPath?: string;
    headers?: Record<string, string>;
    manifestUrl?: string;
    outputDirectoryPath?: string;
    resourceId?: string;
    suggestedFileName?: string;
    useSystemSaveDialog?: boolean;
  },
) {
  assertDesktopSupport();
  return window.electronEmbeddedBrowser.downloadMpdManifest(tabId, payload) as Promise<{
    cancelled?: boolean;
    error?: string;
    ffmpegPath?: string;
    ok: boolean;
    outputPath?: string;
  }>;
}

export async function downloadEmbeddedBrowserMpdPlan(
  tabId: string,
  payload: {
    ffmpegPath?: string;
    outputDirectoryPath?: string;
    plan: import('../model/embedded-browser-mpd-manifest').EmbeddedBrowserMpdDownloadPlan;
    resourceId?: string;
    requestId?: string;
    selectedAudioRepresentationId?: string;
    selectedVideoRepresentationId?: string;
    suggestedFileName?: string;
    useSystemSaveDialog?: boolean;
  },
) {
  assertDesktopSupport();
  return window.electronEmbeddedBrowser.downloadMpdPlan(tabId, payload) as Promise<{
    cancelled?: boolean;
    error?: string;
    ffmpegPath?: string;
    ok: boolean;
    outputPath?: string;
  }>;
}

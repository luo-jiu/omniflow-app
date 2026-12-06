import type { BufferedLibrarySelection } from '../../../../../electron/service/embedded-browser/contracts/captured-resource';
import type { EmbeddedBrowserHlsTaskEventPayload } from '../../../../../electron/service/embedded-browser/contracts/hls';
import { getTranslator } from '@/shared/i18n';
import { getCurrentAppLanguage } from '@/features/user/preferences/app-language';
import type {
  CaptureFeature,
  EmbeddedBrowserCapturedResourceMergePayload,
  EmbeddedBrowserResourceStateChange,
  EmbeddedBrowserResourceStateSnapshot,
} from '../types';

export type EmbeddedBrowserHlsTaskProjection = EmbeddedBrowserHlsTaskEventPayload;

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

type HlsTaskListener = (payload: EmbeddedBrowserHlsTaskProjection) => void;
type HlsFeed = {
  listeners: Set<HlsTaskListener>;
  stop?: () => void;
  snapshotReads: Map<string, Promise<EmbeddedBrowserHlsTaskProjection[]>>;
};

const hlsFeeds = new WeakMap<NonNullable<Window['electronEmbeddedBrowser']>, HlsFeed>();

function getHlsFeed() {
  assertDesktopSupport();
  const bridge = window.electronEmbeddedBrowser;
  let feed = hlsFeeds.get(bridge);
  if (!feed) {
    feed = { listeners: new Set(), snapshotReads: new Map() };
    hlsFeeds.set(bridge, feed);
  }
  return { bridge, feed };
}

// All playlist rows in a renderer share one host listener and the initial snapshot read per tab.
export function subscribeEmbeddedBrowserHlsTask(listener: HlsTaskListener) {
  const { bridge, feed } = getHlsFeed();
  feed.stop ??= bridge.onHlsTask(event => {
    for (const notify of feed.listeners) notify(event);
  });
  const notify: HlsTaskListener = event => listener(event);
  feed.listeners.add(notify);
  return () => {
    if (feed.listeners.delete(notify) && !feed.listeners.size) {
      feed.stop?.();
      feed.stop = undefined;
    }
  };
}

export async function listEmbeddedBrowserHlsTaskSnapshots(tabId: string) {
  const { bridge, feed } = getHlsFeed();
  let read = feed.snapshotReads.get(tabId);
  if (!read) {
    read = bridge.listHlsTaskSnapshots(tabId).finally(() => feed.snapshotReads.delete(tabId));
    feed.snapshotReads.set(tabId, read);
  }
  return read;
}

export async function reserveEmbeddedBrowserTaskStart(tabId: string, requestId: string) {
  assertDesktopSupport();
  await window.electronEmbeddedBrowser.reserveTaskStart(tabId, requestId);
}

export async function releaseEmbeddedBrowserTaskStart(tabId: string, requestId: string) {
  assertDesktopSupport();
  await window.electronEmbeddedBrowser.releaseTaskStart(tabId, requestId);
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
  previewRequestId?: string,
) {
  assertDesktopSupport();
  return window.electronEmbeddedBrowser.inspectCapturedResource(tabId, resourceId, encoding, previewRequestId);
}

export async function cancelCapturedResourcePreview(tabId: string, requestId: string) {
  assertDesktopSupport();
  return window.electronEmbeddedBrowser.cancelCapturedResourcePreview(tabId, requestId);
}

export async function probeCapturedVideoSize(tabId: string, resourceId: string, requestId: string) {
  assertDesktopSupport();
  return window.electronEmbeddedBrowser.probeCapturedVideoSize(tabId, resourceId, requestId);
}

export async function openCapturedMediaPreview(tabId: string, resourceId: string) {
  assertDesktopSupport();
  return window.electronEmbeddedBrowser.openCapturedMediaPreview(tabId, resourceId);
}

export async function closeCapturedMediaPreview(tabId: string, sessionId: string) {
  assertDesktopSupport();
  return window.electronEmbeddedBrowser.closeCapturedMediaPreview(tabId, sessionId);
}

export async function clearEmbeddedBrowserCacheAndReload(tabId: string) {
  assertDesktopSupport();
  return window.electronEmbeddedBrowser.clearCacheAndReload(tabId) as Promise<boolean>;
}

export async function reloadEmbeddedBrowserWithDeepSearch(tabId: string, url: string) {
  assertDesktopSupport();
  return window.electronEmbeddedBrowser.reloadWithDeepSearch(tabId, url);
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

export async function releaseBufferedImportForCleanup(directory: string) {
  assertDesktopSupport();
  return window.electronEmbeddedBrowser.releaseBufferedImportForCleanup(directory);
}

export async function inspectCaptureTempFiles() {
  assertDesktopSupport();
  return window.electronEmbeddedBrowser.inspectCaptureTempFiles();
}

export async function clearCaptureTempFiles() {
  assertDesktopSupport();
  return window.electronEmbeddedBrowser.clearCaptureTempFiles();
}

export async function openLegacyCaptureTempFolder() {
  assertDesktopSupport();
  return window.electronEmbeddedBrowser.openLegacyCaptureTempFolder();
}

export async function openLegacyCaptureWorkFolder() {
  assertDesktopSupport();
  return window.electronEmbeddedBrowser.openLegacyCaptureWorkFolder();
}

export async function exportEmbeddedBrowserCapturedResource(tabId: string, resourceId: string) {
  assertDesktopSupport();
  return window.electronEmbeddedBrowser.exportCapturedResource(tabId, resourceId) as Promise<boolean>;
}

export async function readEmbeddedBrowserCapturedResource(tabId: string, resourceId: string) {
  assertDesktopSupport();
  return window.electronEmbeddedBrowser.readCapturedResource(tabId, resourceId);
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

export async function mergeEmbeddedBrowserCapturedMseResources(
  tabId: string,
  payload: EmbeddedBrowserCapturedResourceMergePayload,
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
    startId?: string;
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
  CAPTURE_METHOD_UNSUPPORTED: 'capture.downloads.requestCannotReplay',
  CAPTURE_POST_REDIRECT: 'capture.downloads.postRedirect',
  HLS_CAPTURE_EXPIRED: 'capture.hls.expired',
  HLS_DUAL_ADVANCED: 'capture.hls.dualAdvanced',
  HLS_FFMPEG_UNAVAILABLE: 'capture.hls.needsFfmpeg',
  HLS_FFPROBE_UNAVAILABLE: 'capture.hls.needsRecordingFfprobe',
  HLS_LIVE_BUSY: 'capture.hls.recordingBusy',
  HLS_LIVE_ALIGNMENT: 'capture.hls.recordingAlignment',
  HLS_FRAGMENT_INVALID_BODY: 'capture.hls.invalidFragmentBody',
  HLS_INVALID_DESTINATION: 'capture.hls.retryOriginalTarget',
  HLS_INVALID_SELECTION: 'capture.hls.invalidSelection',
  HLS_INVALID_PLAYLIST: 'capture.hls.invalidMedia',
  HLS_INCOMPLETE: 'capture.hls.incomplete',
  HLS_LIVE_RECORDING_REQUIRED: 'capture.hls.needsRecording',
} as const;

export function hlsDownloadErrorKey(message?: string) {
  if (message && Object.prototype.hasOwnProperty.call(hlsErrors, message)) return hlsErrors[message as keyof typeof hlsErrors];
}

export function formatHlsDownloadError(message: string | undefined, t: ReturnType<typeof getTranslator>) {
  if (!message) return t('capture.manifest.saveHlsFailed');
  const key = hlsDownloadErrorKey(message);
  if (key) return t(key);
  const http = /\bHTTP\s+(\d{3})\b/i.exec(message);
  if (http) return t('capture.downloads.httpError', { status: http[1] });
  return message;
}

function localizeHlsError<T extends { error?: string }>(result: T) {
  const key = hlsDownloadErrorKey(result.error);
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
    captureSave?: import('../../../../../electron/service/embeddedBrowserMainTypes').CapturedResourceSaveRequest;
    outputDirectoryPath?: string;
    resourceId: string;
    suggestedFileName?: string;
    useSystemSaveDialog?: boolean;
  },
) {
  assertDesktopSupport();
  const result = await window.electronEmbeddedBrowser.downloadCapturedResource(tabId, payload) as {
    cancelled?: boolean;
    error?: string;
    ok: boolean;
    outputPath?: string;
  };
  return localizeHlsError(result);
}

export async function retryEmbeddedBrowserHlsPlanFailed(
  tabId: string,
  payload: {
    requestId?: string;
    onlyFailedFragments?: boolean;
    fragmentNumber?: number;
  },
) {
  assertDesktopSupport();
  const result = await window.electronEmbeddedBrowser.retryHlsPlanFailed(tabId, payload) as {
    failedFragments?: number[];
    remainingOnly?: boolean;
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

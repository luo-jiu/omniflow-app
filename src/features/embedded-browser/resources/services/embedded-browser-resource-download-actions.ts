import { workspaceLibraryId } from '@/shared/workspace-library-route';
import { capturedOutputWorkflowCoordinator as downloads } from '../../workflows/captured-output-workflow-coordinator';
import type { BrowserDownloadTarget } from '../../downloads/types';
import type { HlsMediaSelection } from '../../../../../electron/service/embedded-browser/processing/hls-media-selection';
import { getTranslator, type Translate } from '@/shared/i18n';
import { getCurrentAppLanguage } from '@/features/user/preferences/app-language';
import { defaultBrowserFeedback, type BrowserWindowFeedback } from '@/features/embedded-browser/browser-window-feedback';
import { isPageContextManagedResource } from '../model/embedded-browser-resource.presentation';
import { formatResourceTitle, type CapturedMediaPair } from '../model/embedded-browser-resource-display';
import {
  exportEmbeddedBrowserCapturedResource,
  downloadEmbeddedBrowserCapturedResource,
  mergeEmbeddedBrowserCapturedMseResources,
  openEmbeddedBrowserCapturedResource,
  transcodeEmbeddedBrowserCapturedResource,
} from './embedded-browser-resource.api';
import {
  isHttpResource,
} from './embedded-browser-resource-request';
import { isHlsResource } from './embedded-browser-resource-manifest-actions';
import type { EmbeddedBrowserCapturedResource, EmbeddedBrowserCapturedResourceMergePayload } from '../types';

const t: Translate = (key, values) => getTranslator(getCurrentAppLanguage())(key, values);

function sanitizeDownloadFileName(input: string) {
  return String(input || '')
    .trim()
    .replace(/[\\/:*?"<>|]+/g, '_')
    .replace(/\s+/g, ' ')
    || 'resource';
}

function getResourceDownloadFileName(resource: EmbeddedBrowserCapturedResource, index = 0) {
  const rawTitle = formatResourceTitle(resource);
  const hasExtension = /\.[a-z0-9]{2,8}(?:$|[?#])/i.test(rawTitle);
  const fallbackExtension = resource.ext || (resource.kind === 'manifest' ? 'm3u8' : 'bin');
  const fallbackName = hasExtension ? rawTitle : `${rawTitle}.${fallbackExtension}`;
  const prefix = index > 0 ? `${String(index + 1).padStart(2, '0')}-` : '';
  return sanitizeDownloadFileName(`${prefix}${fallbackName}`);
}

export async function copyResourceUrl(url: string, feedback = defaultBrowserFeedback) {
  try {
    await feedback.writeText(url);
    feedback.toast.success(t('capture.feedback.linkCopied'));
  } catch {
    feedback.toast.error(t('capture.feedback.copyFailed'));
  }
}

function shellEscape(value: string) {
  return `'${String(value || '').replace(/'/g, `'"'"'`)}'`;
}

function buildResourceCurlCommand(resource: EmbeddedBrowserCapturedResource) {
  const lines = ['curl'];
  const method = String(resource.method || 'GET').trim().toUpperCase();
  if (method && method !== 'GET') {
    lines.push(`  -X ${method}`);
  }
  // Header values are intentionally unavailable in the renderer projection.
  lines.push(`  ${shellEscape(resource.url)}`);
  return lines.join(' \\\n');
}

export async function copyResourceCurl(resource: EmbeddedBrowserCapturedResource, feedback = defaultBrowserFeedback) {
  try {
    await feedback.writeText(buildResourceCurlCommand(resource));
    feedback.toast.success(t('capture.feedback.curlCopied'));
  } catch {
    feedback.toast.error(t('capture.feedback.copyFailed'));
  }
}

function openResourceUrl(url: string) {
  window.open(url, '_blank', 'noopener,noreferrer');
}

export async function openCapturedResource(resource: EmbeddedBrowserCapturedResource, feedback = defaultBrowserFeedback) {
  if (!isPageContextManagedResource(resource)) {
    openResourceUrl(resource.url);
    return;
  }
  const opened = await openEmbeddedBrowserCapturedResource(resource.tabId, resource.id);
  if (!opened) {
    throw new Error(t('capture.feedback.streamNotReady'));
  }
  feedback.toast.success(t('capture.feedback.previewOpened'));
}

export async function exportCapturedResource(resource: EmbeddedBrowserCapturedResource, feedback = defaultBrowserFeedback) {
  if (!isPageContextManagedResource(resource)) {
    await copyResourceUrl(resource.url, feedback);
    return;
  }
  const exported = await exportEmbeddedBrowserCapturedResource(resource.tabId, resource.id);
  if (!exported) {
    throw new Error(t('capture.feedback.streamNotReady'));
  }
  feedback.toast.success(t('capture.feedback.exportStarted'));
}

export type CapturedSaveTarget =
  | { kind: 'local'; directoryPath: string }
  | ({ kind: 'library'; storageProvider: string } & BrowserDownloadTarget);

export async function saveSelectedResources(
  resources: EmbeddedBrowserCapturedResource[],
  target: CapturedSaveTarget,
  feedback = defaultBrowserFeedback,
  hlsSelections: ReadonlyMap<string, HlsMediaSelection> = new Map(),
  hlsMode: import('@/shared/browser-transfer-buffer').HlsSaveMode = 'auto',
) {
  if (!resources.length) return;
  if (target.kind === 'library') {
    if (!Number.isSafeInteger(target.libraryId) || target.libraryId <= 0 || !Number.isSafeInteger(target.id) || target.id <= 0) {
      throw new Error(t('media.tool.needDestination'));
    }
    if (!target.storageProvider?.trim()) throw new Error(t('upload.confirm.selectProvider'));
  } else if (!target.directoryPath?.trim()) {
    throw new Error(t('media.tool.pickDestination'));
  }
  const session = downloads.captureSession();
  let failed = 0;
  let completed = 0;
  let skipped = 0;
  let hlsError: string | undefined;
  // Reserve the whole confirmed batch before its first async save. Each following
  // item belongs to the library at that click, even when the user navigates away.
  const libraryId = typeof window !== 'undefined' ? workspaceLibraryId(window.location.href) ?? undefined : undefined;
  const bridge = typeof window !== 'undefined' ? window.electronEmbeddedBrowser : undefined;
  const jobs = resources.flatMap((resource, index) => {
    const kind = isHttpResource(resource) ? (isHlsResource(resource) ? 'hls' as const : 'file' as const)
      : isPageContextManagedResource(resource) ? 'page' as const : undefined;
    if (!kind) { skipped++; return []; }
    const downloadId = (kind === 'hls' ? 'hls-save-' : 'capture-save-') + crypto.randomUUID();
    return [{ index, resource, kind, downloadId }];
  });
  const starts = await Promise.allSettled(jobs.map(({ resource, downloadId }) => bridge?.reserveTaskStart(resource.tabId, downloadId)));
  // Each stream already overlaps two part transfers. Bound outstanding source
  // requests too, without fanning out HLS work directories or local dialogs.
  const streaming = target.kind === 'library' && !!bridge?.sendCaptureUploadParts;
  const workers = streaming && jobs.every(job => job.kind === 'file') ? 4 : 1;
  let cursor = 0;
  const run = async () => {
    while (cursor < jobs.length) {
      const position = cursor++;
      const { index, resource, kind, downloadId } = jobs[position];
      if (starts[position].status === 'rejected') { failed++; continue; }
      const name = getResourceDownloadFileName(resource, index);
      const fileName = kind === 'hls' ? name.replace(/\.(?:m3u8?|mp4)$/i, '') + '.mp4' : name;
      const mimeType = kind === 'hls' ? 'video/mp4' : resource.mimeType;
      const started = downloads.beginCapture({ downloadId, libraryId, fileName, mimeType, tabId: resource.tabId, url: resource.url },
        target.kind === 'library' ? target : undefined, session);
      if (!started) { cursor = jobs.length; return; }
      try {
        const result = await downloadEmbeddedBrowserCapturedResource(resource.tabId, {
          allowStream: streaming && kind === 'file',
          captureSave: {
            downloadId, kind, destination: target.kind, ...hlsSelections.get(resource.id),
            ...(kind === 'hls' && target.kind === 'library' && bridge?.sendCaptureStreamPart && { hlsMode }),
          },
          outputDirectoryPath: target.kind === 'local' ? target.directoryPath : undefined,
          resourceId: resource.id, suggestedFileName: fileName, useSystemSaveDialog: false,
        });
        if (result.cancelled) {
          downloads.cancelledCapture(downloadId);
          continue;
        }
        if (!result.ok) throw new Error(result.error || t('capture.panel.downloadFailed'));
        if (target.kind === 'local') downloads.finishLocalCapture(downloadId);
        completed++;
      } catch (error) {
        const message = error instanceof Error ? error.message : t('capture.panel.downloadFailed');
        downloads.failCapture(downloadId, message);
        if (resources.length === 1 && kind === 'hls') hlsError = message;
        failed++;
      }
    }
  };
  try {
    await Promise.all(Array.from({ length: Math.min(workers, jobs.length) }, run));
  } finally {
    await Promise.allSettled(jobs.map(({ resource, downloadId }) => bridge?.releaseTaskStart(resource.tabId, downloadId)));
  }
  if (downloads.captureSession() !== session || (libraryId && workspaceLibraryId(window.location.href) !== libraryId)) return;
  if (skipped) feedback.toast.warning(t('capture.feedback.downloadSkipped', { count: skipped }));
  if (failed) feedback.toast.error(hlsError || t('capture.downloads.partial', { completed, failed }));
}

type EmbeddedBrowserResourceOutputOptions = {
  startId?: string;
  outputDirectoryPath?: string;
  suppressSuccessToast?: boolean;
  toast?: BrowserWindowFeedback['toast'];
  useSystemSaveDialog?: boolean;
};

export async function mergeCapturedResources(resources: CapturedMediaPair, options?: EmbeddedBrowserResourceOutputOptions) {
  const tabId = 'networkTracks' in resources ? resources.networkTracks[0].tabId : resources.video.tabId;
  const selection: EmbeddedBrowserCapturedResourceMergePayload = 'networkTracks' in resources
    ? { networkTrackIds: [resources.networkTracks[0].id, resources.networkTracks[1].id] }
    : { audioResourceId: resources.audio.id, videoResourceId: resources.video.id };
  const mergeResult = await mergeEmbeddedBrowserCapturedMseResources(tabId, {
    ...selection,
    startId: options?.startId,
    outputDirectoryPath: options?.outputDirectoryPath,
    useSystemSaveDialog: options?.useSystemSaveDialog,
  });
  if (mergeResult.cancelled) {
    return mergeResult;
  }
  if (!mergeResult.ok) {
    throw new Error(mergeResult.error || t('capture.panel.mergeFailed'));
  }
  if (!options?.suppressSuccessToast) {
    (options?.toast ?? defaultBrowserFeedback.toast).success(t('capture.feedback.merged'));
  }
  return mergeResult;
}

function normalizeTranscodeOutputFormat(input: string) {
  const normalized = String(input || '').trim().replace(/^\.+/, '').toLowerCase();
  if (!/^[a-z0-9]{1,12}$/.test(normalized)) {
    throw new Error(t('capture.feedback.invalidFormat'));
  }
  return normalized;
}

function deriveTranscodeSuggestedFileName(fileName: string, outputFormat: string) {
  const normalizedName = String(fileName || '').trim() || 'media';
  if (/\.[a-z0-9]{2,12}$/i.test(normalizedName)) {
    return normalizedName.replace(/\.[a-z0-9]{2,12}$/i, `.${outputFormat}`);
  }
  return `${normalizedName}.${outputFormat}`;
}

export async function transcodeCapturedResource(
  resource: EmbeddedBrowserCapturedResource,
  outputFormat: string,
  options?: EmbeddedBrowserResourceOutputOptions,
) {
  const normalizedFormat = normalizeTranscodeOutputFormat(outputFormat);
  const result = await transcodeEmbeddedBrowserCapturedResource(resource.tabId, {
    startId: options?.startId,
    outputDirectoryPath: options?.outputDirectoryPath,
    outputFormat: normalizedFormat,
    resourceId: resource.id,
    suggestedFileName: deriveTranscodeSuggestedFileName(getResourceDownloadFileName(resource), normalizedFormat),
    useSystemSaveDialog: options?.useSystemSaveDialog,
  });
  if (result.cancelled) {
    return result;
  }
  if (!result.ok) {
    throw new Error(result.error || t('capture.feedback.convertFailed'));
  }
  if (!options?.suppressSuccessToast) {
    (options?.toast ?? defaultBrowserFeedback.toast).success(t('capture.feedback.converted'));
  }
  return result;
}

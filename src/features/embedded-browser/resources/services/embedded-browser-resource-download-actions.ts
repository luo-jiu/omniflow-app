import { getTranslator, type Translate } from '@/shared/i18n';
import { getCurrentAppLanguage } from '@/features/user/preferences/app-language';
import { defaultBrowserFeedback, type BrowserWindowFeedback } from '@/features/embedded-browser/browser-window-feedback';
import {
  isMseCapturedResource,
  isPageContextManagedResource,
} from '../model/embedded-browser-resource.presentation';
import { formatResourceTitle, type CapturedMediaPair } from '../model/embedded-browser-resource-display';
import {
  exportEmbeddedBrowserCapturedResource,
  downloadEmbeddedBrowserCapturedResource,
  mergeEmbeddedBrowserCapturedMseResources,
  openEmbeddedBrowserCapturedResource,
  previewEmbeddedBrowserCapturedResource,
  transcodeEmbeddedBrowserCapturedResource,
} from './embedded-browser-resource.api';
import {
  isHttpResource,
} from './embedded-browser-resource-request';
import { isHlsResource, saveHlsResourceWithFfmpeg } from './embedded-browser-resource-manifest-actions';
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

export function openResourceUrl(url: string) {
  window.open(url, '_blank', 'noopener,noreferrer');
}

export async function previewResource(resource: EmbeddedBrowserCapturedResource, feedback = defaultBrowserFeedback) {
  if (isMseCapturedResource(resource)) {
    await openCapturedResource(resource, feedback);
    return;
  }
  const previewed = await previewEmbeddedBrowserCapturedResource(resource.tabId, {
    mimeType: resource.mimeType,
    streamType: resource.streamType,
    title: resource.name || resource.url,
    url: resource.url,
  });
  if (!previewed) {
    throw new Error(t('capture.card.previewFailed'));
  }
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

export async function downloadSelectedResources(resources: EmbeddedBrowserCapturedResource[], feedback = defaultBrowserFeedback) {
  if (!resources.length) {
    feedback.toast.warning(t('capture.feedback.selectDownload'));
    return;
  }
  const pageManagedResources = resources.filter((resource) => (
    isPageContextManagedResource(resource) && !isHttpResource(resource)
  ));
  const httpResources = resources.filter(isHttpResource);
  const unsupportedResources = resources.filter((resource) => (
    !isHttpResource(resource) && !isPageContextManagedResource(resource)
  ));

  for (const resource of pageManagedResources) {
    await exportCapturedResource(resource, feedback);
  }

  let processed = pageManagedResources.length;
  if (httpResources.length > 0) {
    if (!window.electronAPI?.pickDownloadDirectory) {
      throw new Error(t('capture.feedback.downloadUnavailable'));
    }
    const pickResult = await window.electronAPI.pickDownloadDirectory();
    if (!pickResult || pickResult.canceled || !pickResult.directoryPath) {
      return;
    }
    for (const [index, resource] of httpResources.entries()) {
      const result = isHlsResource(resource)
        ? await saveHlsResourceWithFfmpeg(resource, {
            outputDirectoryPath: pickResult.directoryPath,
            suggestedFileName: getResourceDownloadFileName(resource, httpResources.length > 1 ? index : 0).replace(/\.(?:m3u8?|mp4)$/i, '') + '.mp4',
            useSystemSaveDialog: false,
          })
        : await downloadEmbeddedBrowserCapturedResource(resource.tabId, {
        outputDirectoryPath: pickResult.directoryPath,
        resourceId: resource.id,
        suggestedFileName: getResourceDownloadFileName(resource, httpResources.length > 1 ? index : 0),
        useSystemSaveDialog: false,
      });
      if (result.cancelled) continue;
      if (!result.ok) {
        throw new Error((getCurrentAppLanguage() === 'zh-CN' && result.error) || t('capture.panel.downloadFailed'));
      }
      processed += 1;
    }
  }

  if (unsupportedResources.length > 0) {
    feedback.toast.warning(t('capture.feedback.downloadSkipped', { count: unsupportedResources.length }));
  }
  if (processed) feedback.toast.success(t('capture.feedback.downloadProcessed', { count: processed }));
}

type EmbeddedBrowserResourceOutputOptions = {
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

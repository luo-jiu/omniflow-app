import { getCapturedTrackRole, isHlsResource, isNetworkM4sPair } from '../../../../../electron/service/embedded-browser/contracts/captured-resource';
import { findMergeableResourcePair, type EmbeddedBrowserMergeableResourcePair } from './embedded-browser-resource.presentation';
import { DEFAULT_LOCALE, getDateTimeFormatter, getNumberFormatter, getTranslator, type AppLocale, type MessageKey } from '@/shared/i18n';
import type { EmbeddedBrowserCapturedResource } from '../types';

const spoolErrorMessages = new Map<string, MessageKey>([
  ['MSE_SPOOL_TRACK_LIMIT', 'capture.toolkit.spoolTrackLimit'],
  ['MSE_SPOOL_TOTAL_LIMIT', 'capture.toolkit.spoolTotalLimit'],
  ['MSE_SPOOL_DISK_FULL', 'capture.toolkit.spoolDiskFull'],
  ['MSE_SPOOL_WRITE_FAILED', 'capture.toolkit.spoolWriteFailed'],
  ['MSE_CAPTURE_INCOMPLETE', 'capture.toolkit.spoolIncomplete'],
]);

export function formatCaptureProcessingError(message: string | undefined, locale: AppLocale, fallback: string) {
  const spoolError = message && spoolErrorMessages.get(message);
  if (spoolError) return getTranslator(locale)(spoolError);
  if (message === 'MSE_CAPTURE_EXPIRED') return getTranslator(locale)('capture.toolkit.sourceExpired');
  if (message === 'MSE_MULTIPLE_INITIALIZATIONS') return getTranslator(locale)('capture.toolkit.multipleSegments');
  if (message === 'M4S_FFPROBE_REQUIRED') return getTranslator(locale)('capture.merge.probeRequired');
  if (message === 'M4S_TRACKS_UNMATCHED') return getTranslator(locale)('capture.merge.tracksUnmatched');
  if (message === 'NETWORK_TRACK_INCOMPLETE') return getTranslator(locale)('capture.merge.incomplete');
  if (message === 'NETWORK_TRACK_REQUEST_BLOCKED') return getTranslator(locale)('capture.merge.requestBlocked');
  if (message === 'MEDIA_AUDIO_TRACK_MISSING') return getTranslator(locale)('media.capture.missingAudio');
  if (message === 'MEDIA_VIDEO_TRACK_MISSING') return getTranslator(locale)('media.capture.missingVideo');
  return (locale === 'zh-CN' && message) || fallback;
}

export function formatBytes(value?: number, locale: AppLocale = DEFAULT_LOCALE) {
  if (!value || value <= 0) {
    return getTranslator(locale)('capture.card.unknownSize');
  }
  const units = ['B', 'KB', 'MB', 'GB'];
  let size = value;
  let unitIndex = 0;
  while (size >= 1024 && unitIndex < units.length - 1) {
    size /= 1024;
    unitIndex += 1;
  }
  const decimals = size >= 100 || unitIndex === 0 ? 0 : 1;
  return `${getNumberFormatter(locale, { minimumFractionDigits: decimals, maximumFractionDigits: decimals }).format(size)} ${units[unitIndex]}`;
}

export function formatBufferedBytes(bytes: number | undefined, locale: AppLocale) {
  return bytes === 0
    ? getNumberFormatter(locale, { style: 'unit', unit: 'byte', unitDisplay: 'short' }).format(0)
    : formatBytes(bytes, locale);
}

export function formatCapturedAt(value: number, locale: AppLocale = DEFAULT_LOCALE) {
  if (!value) {
    return getTranslator(locale)('capture.card.justNow');
  }
  return getDateTimeFormatter(locale, { hour: 'numeric', minute: '2-digit', second: '2-digit' }).format(value);
}

export function formatResourceTitle(resource: EmbeddedBrowserCapturedResource) {
  if (resource.name?.trim()) return resource.name.trim();
  try {
    const pathname = new URL(resource.url).pathname;
    const fileName = decodeURIComponent(pathname.split('/').filter(Boolean).pop() || '');
    if (fileName) {
      return fileName;
    }
  } catch {
    // Fall through to the URL fallback.
  }
  return resource.url.replace(/^https?:\/\//i, '').slice(0, 96);
}

export function formatResourceOrigin(resource: EmbeddedBrowserCapturedResource) {
  try {
    const url = new URL(resource.url);
    if (url.protocol === 'blob:') return new URL(url.pathname).host;
    return url.protocol === 'mse:' ? '' : url.host;
  } catch {
    return resource.source;
  }
}

function isMediaLikeResource(resource: EmbeddedBrowserCapturedResource) {
  if (resource.kind === 'media' || resource.kind === 'manifest' || resource.kind === 'subtitle' || resource.kind === 'key') {
    return true;
  }
  const mimeType = String(resource.mimeType || '').toLowerCase();
  if (mimeType.startsWith('video/') || mimeType.startsWith('audio/')) {
    return true;
  }
  return false;
}

export function getResourceExtensionFilterKey(resource: EmbeddedBrowserCapturedResource) {
  if (isHlsResource(resource)) return resource.ext?.toLowerCase() === 'm3u' ? 'm3u' : 'm3u8';
  if (resource.ext) {
    return resource.ext.toLowerCase();
  }
  if (resource.kind === 'manifest') {
    return 'manifest';
  }
  if (resource.kind === 'key') {
    return 'key';
  }
  if (resource.streamType) {
    return resource.streamType;
  }
  return resource.kind || 'other';
}

export type CapturedMediaPair = EmbeddedBrowserMergeableResourcePair | {
  networkTracks: readonly [EmbeddedBrowserCapturedResource, EmbeddedBrowserCapturedResource];
};

export function createManualMergePair(resources: EmbeddedBrowserCapturedResource[]): CapturedMediaPair | null {
  if (resources.length !== 2) return null;
  const [first, second] = resources;
  if (first.tabId !== second.tabId || first.id === second.id) return null;
  if (first.source === 'probe' || second.source === 'probe') return findMergeableResourcePair(resources);
  if (isNetworkM4sPair(resources)) return { networkTracks: [first, second] };
  if (!resources.every(resource => resource.kind === 'media' && /^https?:\/\//i.test(resource.url))) return null;
  const firstRole = getCapturedTrackRole(first);
  const secondRole = getCapturedTrackRole(second);
  if (firstRole === 'audio' && secondRole === 'video') return { audio: first, video: second };
  if (firstRole === 'video' && secondRole === 'audio') return { audio: second, video: first };
  return null;
}

export function matchesResourceFilter(resource: EmbeddedBrowserCapturedResource, pattern: RegExp | null) {
  if (!isMediaLikeResource(resource)) {
    return false;
  }
  if (!pattern) {
    return true;
  }
  const candidate = [
    resource.url,
    resource.mimeType || '',
    resource.ext || '',
    resource.resourceType || '',
    resource.kind,
    resource.streamType || '',
  ].join('\n');
  return pattern.test(candidate);
}

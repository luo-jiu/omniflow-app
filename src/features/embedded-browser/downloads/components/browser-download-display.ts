import type { BrowserDownloadItem, BrowserDownloadStatus } from '../types';
import type { MessageKey } from '@/shared/i18n';
import { hlsDownloadErrorKey } from '../../resources/services/embedded-browser-resource.api';

export interface BrowserDownloadDisplayItem {
  id: string;
  fileName: string;
  mimeType?: string;
  sourceHost: string;
  status: BrowserDownloadStatus;
  receivedBytes: number;
  totalBytes: number;
  expiresAt?: number;
  uploadPercent?: number;
  destination?: string;
  streamActive?: boolean;
  hlsTransferLabel?: ReturnType<typeof hlsTransferLabel>;
  canReveal: boolean;
  capture?: Omit<NonNullable<BrowserDownloadItem['capture']>, 'revision'>;
  errorKey?: Extract<MessageKey, `browser.download.error.${string}`> | ReturnType<typeof hlsDownloadErrorKey>;
}

/** Keep the same transfer label in the toolbar and the capture sidebar. */
export function hlsTransferLabel(item: BrowserDownloadItem, stage = item.capture?.stage) {
  if (item.capture?.kind !== 'hls' || (stage && stage !== 'preparing' && stage !== 'downloading-fragments')) return;
  if (item.status === 'importing' && item.download.streamReady && !item.committing) return 'capture.downloads.streaming' as const;
  if (item.status === 'downloading' && item.capture.fallback) return 'capture.downloads.staging' as const;
}

function sourceHost(value: string | undefined) {
  if (!value) return '';
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.host : '';
  } catch { return ''; }
}

// Native and upload error messages can contain local paths, request headers or signed URLs.
function displayError(item: BrowserDownloadItem): BrowserDownloadDisplayItem['errorKey'] {
  if (!item.error && !item.errorReason) return;
  if (item.status === 'unknown' || item.unavailableFrom === 'unknown') return 'browser.download.error.unknown';
  if (item.status === 'import-failed') {
    // A previous producer included cancellation only in its diagnostic.
    if (item.errorReason === 'import-cancelled' || item.error === '已取消存入，可重试') return 'browser.download.error.importCancelled';
    return 'browser.download.error.importFailed';
  }
  if (item.status === 'downloading') return 'browser.download.error.cancelFailed';
  if (item.status === 'failed' && item.capture?.kind === 'hls') {
    const hint = hlsDownloadErrorKey(item.error);
    if (hint) return hint;
  }
  if (item.status === 'failed' && !item.capture?.canRetry) return 'browser.download.error.retry';
  if (item.status === 'pending') return 'browser.download.error.saveFailed';
}

export function toBrowserDownloadDisplayItem(item: BrowserDownloadItem): BrowserDownloadDisplayItem {
  const { download } = item;
  const capture = item.capture;
  return {
    id: download.downloadId,
    fileName: download.fileName,
    mimeType: download.mimeType,
    sourceHost: sourceHost(download.pageUrl) || sourceHost(download.url),
    receivedBytes: download.receivedBytes,
    totalBytes: download.totalBytes,
    expiresAt: download.expiresAt,
    status: item.status,
    capture: capture && { kind: capture.kind, stage: capture.stage, completedFragments: capture.completedFragments,
      totalFragments: capture.totalFragments, canRetry: capture.canRetry },
    destination: item.target?.pathLabel,
    uploadPercent: item.uploadPercent,
    hlsTransferLabel: hlsTransferLabel(item),
    streamActive: item.status === 'importing' && download.streamReady && !item.committing,
    canReveal: item.status === 'imported' && !!item.nodeId && !!item.target,
    errorKey: displayError(item),
  };
}

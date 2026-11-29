import type { BrowserDownloadItem, BrowserDownloadStatus } from '../types';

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
  canReveal: boolean;
  error?: string;
}

function sourceHost(value: string | undefined) {
  if (!value) return '';
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.host : '';
  } catch { return ''; }
}

// Native and upload error messages can contain local paths, request headers or signed URLs.
function displayError(item: BrowserDownloadItem) {
  if (!item.error) return;
  if (item.status === 'unknown' || item.unavailableFrom === 'unknown') return '请到目标目录核对存入结果';
  if (item.status === 'import-failed') {
    if (item.error === '已取消存入，可重试') return item.error;
    return '可在上传中心查看失败原因，或重新选择目录';
  }
  if (item.status === 'downloading') return '取消失败，请重试';
  if (item.status === 'failed') return '可回到来源页面重新下载';
  if (item.status === 'pending') return '未能另存到本机，请重试';
}

export function toBrowserDownloadDisplayItem(item: BrowserDownloadItem): BrowserDownloadDisplayItem {
  const { download } = item;
  return {
    id: download.downloadId,
    fileName: download.fileName,
    mimeType: download.mimeType,
    sourceHost: sourceHost(download.pageUrl) || sourceHost(download.url),
    receivedBytes: download.receivedBytes,
    totalBytes: download.totalBytes,
    expiresAt: download.expiresAt,
    status: item.status,
    destination: item.target?.pathLabel,
    uploadPercent: item.uploadPercent,
    canReveal: item.status === 'imported' && !!item.nodeId && !!item.target,
    error: displayError(item),
  };
}

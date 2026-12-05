import type { BrowserDownloadItem, BrowserDownloadTarget, EmbeddedBrowserDownloadEvent } from '../downloads/types';

export type CapturedOutputWorkflowStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
export const DOWNLOAD_JOURNAL_KEY = 'omniflow:embedded-browser:captured-output-workflow:v1';
export const DOWNLOAD_RETENTION_MS = 24 * 60 * 60 * 1000;
export const DOWNLOAD_HISTORY_LIMIT = 64;

export type JournalRow = { row: BrowserDownloadItem; queuedAt: number };

export function isHistory(row: BrowserDownloadItem) {
  return ['imported', 'saved', 'failed', 'cancelled', 'expired', 'unavailable'].includes(row.status);
}

// Fixed recovery messages can be restored without persisting raw network errors.
export function missingDownloadMessage(from: BrowserDownloadItem['unavailableFrom']) {
  if (from === 'downloading') return '下载已中断，可回到来源页面重新下载';
  if (from === 'unknown') return '请到目标目录核对存入结果';
  return undefined;
}

function originOnly(raw?: string) {
  try {
    const url = new URL(raw || '');
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.origin : '';
  } catch {
    return '';
  }
}

function publicMetadata(download: EmbeddedBrowserDownloadEvent): EmbeddedBrowserDownloadEvent {
  return {
    downloadId: download.downloadId,
    fileName: download.fileName,
    expiresAt: download.expiresAt,
    receivedBytes: download.receivedBytes,
    totalBytes: download.totalBytes,
    state: download.state,
    url: originOnly(download.url),
    pageUrl: originOnly(download.pageUrl),
    tabId: download.tabId,
    libraryId: download.libraryId,
  };
}

function validTarget(target?: BrowserDownloadTarget) {
  return target && Number.isSafeInteger(target.id) && target.id > 0
    && Number.isSafeInteger(target.libraryId) && target.libraryId > 0
    && typeof target.name === 'string' && typeof target.pathLabel === 'string';
}

export function readDownloadJournal(
  storage: CapturedOutputWorkflowStorage | undefined, owner: string, now: number, maxAge: number,
  rejectPreviousOwner: (id: string) => void,
): JournalRow[] {
  try {
    const data = JSON.parse(storage?.getItem(DOWNLOAD_JOURNAL_KEY) || 'null');
    if (!Array.isArray(data?.items)) return [];
    // v1 stored completed local paths and full URLs. Recover only non-sensitive metadata;
    // paths and actionable completion are always replayed by the main process.
    const legacy = data.version === 1;
    if (!legacy && data.version !== 2) return [];
    if (!legacy && data.owner !== owner) {
      for (const entry of data.items) {
        const id = entry?.row?.download?.downloadId;
        if (typeof id === 'string' && id) rejectPreviousOwner(id);
      }
      return [];
    }
    const entries: JournalRow[] = legacy
      ? data.items.map((row: BrowserDownloadItem & { queuedAt: number }) => ({ row, queuedAt: row.queuedAt }))
      : data.items;
    return entries.flatMap(entry => {
      if (!entry) return [];
      const { row, queuedAt } = entry;
      if (!row?.download?.downloadId || !row.download.fileName || !Number.isFinite(queuedAt)) return [];
      if (isHistory(row) && now - queuedAt > maxAge) return [];
      const target = validTarget(row.target) ? row.target : undefined;
      const status = row.status === 'importing' ? 'unknown' : row.status === 'saving' ? 'pending' : row.status;
      return [{
        row: {
          download: publicMetadata(row.download), status, target,
          capture: row.capture?.kind === 'file' || row.capture?.kind === 'hls' ? { kind: row.capture.kind } : undefined,
          nodeId: row.nodeId, unavailableFrom: row.unavailableFrom,
          error: missingDownloadMessage(row.unavailableFrom ?? (status === 'unknown' ? 'unknown' : undefined)),
        },
        queuedAt,
      }];
    });
  } catch {
    return [];
  }
}

export function writeDownloadJournal(
  storage: CapturedOutputWorkflowStorage | undefined,
  owner: string,
  rows: BrowserDownloadItem[],
  times: Map<string, number>,
) {
  if (!storage) return;
  try {
    if (!rows.length) {
      storage.removeItem(DOWNLOAD_JOURNAL_KEY);
      return;
    }
    const prioritized = [...rows.filter(row => !isHistory(row)), ...rows.filter(isHistory).slice(0, DOWNLOAD_HISTORY_LIMIT)];
    const items = prioritized.map((row) => ({
      queuedAt: times.get(row.download.downloadId),
      row: {
        download: publicMetadata(row.download), status: row.status === 'saving' ? row.statusBeforeSave : row.status,
        target: row.target, nodeId: row.nodeId, unavailableFrom: row.unavailableFrom,
        capture: row.capture ? { kind: row.capture.kind } : undefined,
      },
    }));
    storage.setItem(DOWNLOAD_JOURNAL_KEY, JSON.stringify({ version: 2, owner, items }));
  } catch {
    // Private browsing and a full disk must not interrupt a running transfer.
  }
}

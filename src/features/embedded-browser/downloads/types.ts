import type { NativeDownloadSessionPayload as EmbeddedBrowserDownloadEvent } from '../../../../electron/service/embedded-browser/processing/native-download-session';
import type { EmbeddedBrowserHlsTaskEventInput } from '../../../../electron/service/embedded-browser/contracts/hls';

export type { EmbeddedBrowserDownloadEvent };

export type LibraryFolderEntry = {
  id: number;
  name: string;
};

export type BrowserDownloadStatus =
  | 'downloading' | 'pending' | 'importing' | 'saving'
  | 'imported' | 'saved' | 'import-failed' | 'unknown' | 'failed' | 'cancelled' | 'expired' | 'unavailable';

export type BrowserDownloadTarget = LibraryFolderEntry & {
  libraryId: number;
  pathLabel: string;
  storageProvider?: string;
};

export type BrowserDownloadItem = {
  download: EmbeddedBrowserDownloadEvent;
  status: BrowserDownloadStatus;
  capture?: {
    kind: 'file' | 'hls';
    stage?: EmbeddedBrowserHlsTaskEventInput['stage'];
    completedFragments?: number;
    totalFragments?: number;
    canRetry?: boolean;
    revision?: number;
  };
  target?: BrowserDownloadTarget;
  uploadPercent?: number;
  statusBeforeSave?: BrowserDownloadStatus;
  /** Previous stage when the host no longer has the download or staged file. */
  unavailableFrom?: 'downloading' | 'pending' | 'unknown' | 'import-failed';
  nodeId?: number;
  error?: string;
  errorReason?: 'import-cancelled';
};

export function downloadBelongsToLibrary(row: BrowserDownloadItem, libraryId: number, tabIds: ReadonlySet<string>) {
  const source = row.download.libraryId ?? row.target?.libraryId;
  return source ? source === libraryId : !!row.download.tabId && tabIds.has(row.download.tabId);
}

export function isDeliveredDownload(row: BrowserDownloadItem) {
  return row.status === 'saved' || row.status === 'imported';
}

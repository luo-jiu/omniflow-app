import type { NativeDownloadSessionPayload as EmbeddedBrowserDownloadEvent } from '../../../../electron/service/embedded-browser/processing/native-download-session';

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
};

export type BrowserDownloadItem = {
  download: EmbeddedBrowserDownloadEvent;
  status: BrowserDownloadStatus;
  target?: BrowserDownloadTarget;
  uploadPercent?: number;
  statusBeforeSave?: BrowserDownloadStatus;
  /** Previous stage when the host no longer has the download or staged file. */
  unavailableFrom?: 'downloading' | 'pending' | 'unknown' | 'import-failed';
  nodeId?: number;
  error?: string;
  errorReason?: 'import-cancelled';
};

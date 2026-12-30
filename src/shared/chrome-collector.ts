import type { DirectoryMenuIconTheme } from './directory-menu';

// Only the public projection crosses Native Messaging. Staged paths, file IDs and
// upload proofs belong to the signed-in desktop workspace.
export const collectorErrors = [
  'invalidRequest', 'versionMismatch', 'desktopOffline', 'notSignedIn', 'notConnected',
  'accessDenied', 'sessionChanged', 'targetInvalid', 'invalidSource', 'blockedSource', 'notImage',
  'tooLarge', 'unavailable', 'catalogUnavailable', 'uploadFailed', 'cancelled', 'timeout', 'busy', 'internalError', 'taskMissing', 'conflict',
] as const;
export type CollectorError = typeof collectorErrors[number];
export class CollectorFailure extends Error {
  constructor(readonly code: CollectorError) { super(code); }
}

export interface StagedImage {
  filePath: string;
  fileName: string;
  size: number;
  mimeType: string;
  cleanupPath: string;
}
export interface CollectorLibrary { id: number; name: string }
export interface CollectorFolder { id: number; name: string }
export type CollectorTreeEntry =
  | { type: 'dir'; id: number; name: string; icon: string }
  | { type: 'file'; name: string; icon: string };
export function isCollectorTreeName(name: unknown, type: CollectorTreeEntry['type'] = 'dir'): name is string {
  // A file's display name can include the separately stored suffix.
  return typeof name === 'string' && name.length <= (type === 'file' ? 512 + 1 + 80 : 512)
    && !!name.trim() && !/[\\/\p{Cc}\p{Bidi_Control}\u2028\u2029]/u.test(name) && !/^\.\.?$/u.test(name.trim());
}

export interface CollectorTarget { libraryId: number; parentId: number }
export interface CollectorLocation extends CollectorTarget { libraryName: string; path: string }
export interface CollectorProof { uploadId: string; storageKey: string; fileSize: number }
export type CollectorUploadResult =
  | { state: 'saved'; nodeId: number; fileName: string }
  | { state: 'unknown'; proof?: CollectorProof }
  | { state: 'cancelled' }
  | { state: 'failed'; error: CollectorError };

export type CollectorSave = CollectorTarget & { action: 'save'; requestId: string; source: string };
export type CollectorCommand =
  | { action: 'libraries'; cursor?: number }
  | { action: 'folders'; libraryId: number; parentId?: number; cursor?: string; includeFiles?: true }
  | ({ action: 'resolve' } & CollectorTarget)
  | CollectorSave
  | { action: 'tasks' }
  | { action: 'recheck' | 'cancel' | 'locate'; requestId: string };

export interface CollectorTask extends CollectorTarget {
  requestId: string;
  createdAt: number;
  state: 'queued' | 'reading' | 'uploading' | CollectorUploadResult['state'];
  location?: CollectorLocation;
  percent?: number;
  fileName?: string;
  error?: CollectorError;
}

export type CollectorRejected = { ok: false; error: CollectorError };
export type CollectorReply =
  | CollectorRejected
  | { ok: true; libraries: CollectorLibrary[]; next?: number }
  | { ok: true; location: CollectorLocation; folders?: CollectorFolder[]; next?: string }
  | { ok: true; location: CollectorLocation; entries: CollectorTreeEntry[]; iconTheme?: DirectoryMenuIconTheme; next?: string }
  | { ok: true; task: CollectorTask }
  | { ok: true; tasks: CollectorTask[] }
  | { ok: true; connectionId: string; accountScope: string }
  | { ok: true };

export const COLLECTOR_IPC = {
  bind: 'chrome-collector:bind',
  dispatch: 'chrome-collector:dispatch',
  reply: 'chrome-collector:reply',
  stage: 'chrome-collector:stage',
  cancel: 'chrome-collector:cancel',
} as const;

export interface CollectorOwner { sessionId: string; accountId: number; username: string }
export interface CollectorDispatch {
  callId: string;
  sessionId: string;
  accountScope: string;
  command: CollectorCommand;
}
export interface ChromeCollectorBridge {
  bind: (owner: CollectorOwner | null) => Promise<boolean>;
  onRequest: (listener: (request: CollectorDispatch) => void) => () => void;
  reply: (callId: string, result: CollectorReply) => Promise<boolean>;
  stageDroppedImage: (source: string, readId?: string) => Promise<({ ok: true } & StagedImage) | CollectorRejected>;
  cancelRead: (readId: string) => Promise<boolean>;
}

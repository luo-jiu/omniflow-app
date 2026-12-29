import type { WorkspaceTabGroup } from '../features/workspace-tabs/layout';
import type { TagItem } from '../features/tag-management/services/tag.api';
import type { FileLabelTransferState } from '../features/file-labels/services/file-label-transfer';
import type { FileViewerTab } from '../contexts/file-viewer.context';
import type { ViewerSessionSnapshot } from '../features/file-viewer/session/viewer-session.types';
import type { WorkspaceWindowPoint } from './workspace-tab-window';

export const FILE_TRANSFER = 'workspace-file-transfer';
export interface TransferRail {
  windowId: string;
  scope: string;
  libraryId: number;
  x: number;
  y: number;
  width: number;
  height: number;
}
export interface TransferPointer {
  point: WorkspaceWindowPoint;
  carrier: string | null;
  label: string;
  blocked: string | null;
}
export interface TransferredAudio {
  src: string;
  currentTime: number;
  sourceNodeId: number | null;
  trackName: string | null;
  thumbnailUrl: string | null;
  coverNodeId?: number | null;
  album?: string;
  artist?: string;
  ownerType: 'default' | 'asmr';
  ownerKey: string | null;
}
/** A paused media tab may continue its current play session in the receiving renderer. */
export interface TransferredMediaSession {
  kind: 'audio' | 'video';
  libraryId: number;
  workId: number;
  itemId: number;
  sessionId: string;
  version: string;
}
export interface TransferredFile {
  mediaSession?: TransferredMediaSession;
  audio?: TransferredAudio;
  tab: FileViewerTab;
  snapshot: ViewerSessionSnapshot | null;
}
export type TransferredContent = { kind: 'file'; file: TransferredFile }
  | { kind: 'label'; tag: TagItem; state: FileLabelTransferState };
export interface FileTransferPayload {
  libraryId: number;
  group: WorkspaceTabGroup;
  contents: TransferredContent[];
}
export type TransferHit = 'local' | 'peer' | 'outside';
export type TransferResult = 'local' | 'outside' | 'accepted' | 'rejected';
export type NativeTransferResult = Exclude<TransferResult, 'accepted'> | { received: string };
export type TransferEvent =
  | { type: 'clear' }
  | { type: 'settled'; ticket: string; keep: boolean }
  | { type: 'preview'; windowId: string; x: number; label: string; blocked: string | null }
  | { type: 'receive'; windowId: string; x: number; ticket: string; until: number; scope: string; payload: FileTransferPayload };
export interface WorkspaceFileTransferBridge {
  rail(value: TransferRail[] | null): void;
  preview(value: TransferPointer | null): Promise<TransferHit>;
  drop(value: TransferPointer, payload: FileTransferPayload | null): Promise<NativeTransferResult>;
  respond(ticket: string, accepted: boolean): void;
  complete(ticket: string, released: boolean): void;
  onEvent(listener: (event: TransferEvent) => void): () => void;
}

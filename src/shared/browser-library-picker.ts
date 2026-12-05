import type {
  LibraryNodePickerSelection, PickerBranch, PickerNode,
} from '../features/file-explorer/components/library-node-picker-modal/model';
import type { OverlayStorageProvider } from '../service/overlay/types';

export interface BrowserPickerStorage {
  state: 'loading' | 'ready' | 'failed';
  preferred: string;
  options: Array<{ value: string; label: string }>;
  providers?: OverlayStorageProvider[];
  defaultProvider?: string;
}

export interface BrowserLibraryPickerProps {
  libraryId: number;
  initialNodeId?: number | null;
  mode: 'capture' | 'download' | 'capture-save';
  storage?: BrowserPickerStorage;
  initialDestination?: { kind: 'local' | 'library'; provider?: string };
}

export type BrowserLibraryPickerAction =
  | { type: 'root' }
  | { type: 'branch'; folderId: number }
  | { type: 'start-path'; initialNodeId: number }
  | { type: 'verify-provider'; alias: string }
  | { type: 'local-directory' }
  | { type: 'pick-local-directory' }
  | { type: 'retry-providers' };

export type BrowserLibraryPickerOwnerAction = Exclude<BrowserLibraryPickerAction, { type: 'pick-local-directory' }>
  | { type: 'pick-local-directory'; directoryPath: string | null };

export type BrowserLibraryPickerReply =
  | { type: 'root'; node: PickerNode }
  | { type: 'branch'; branch: PickerBranch }
  | { type: 'start-path'; nodes: PickerNode[] }
  | { type: 'verified'; available: boolean; reason?: 'error' | 'unknown' }
  | { type: 'local-directory'; directoryPath: string }
  | { type: 'ack' }
  | { type: 'failed' };

export type BrowserLibraryPickerResult =
  | { type: 'confirm'; selection: LibraryNodePickerSelection; storageProvider?: string }
  | { type: 'local' }
  | { type: 'cancel' };

export interface PickerActionRequest {
  requestId: string;
  action: BrowserLibraryPickerAction;
}

export interface PickerActionAttempt {
  requestId: string;
  action: BrowserLibraryPickerOwnerAction;
  attemptId: string;
}

export interface PickerActionResponse {
  requestId: string;
  attemptId: string;
  result: BrowserLibraryPickerReply;
}

export const REQUEST_PICKER_ACTION = 'overlay:host:browser-library-picker:request';
export const DISPATCH_PICKER_ACTION = 'overlay:browser-library-picker:dispatch';
export const REPLY_PICKER_ACTION = 'overlay:browser-library-picker:reply';

export type LibraryAccessAction = 'enable' | 'unlock' | 'disable';
export const LIBRARY_ACCESS_RECHECK_EVENT = 'omniflow:library-access-recheck';

export interface LibraryAccessRequest {
  libraryId: number;
  context?: 'picker-target';
  username: string;
  token: string;
}

export interface LibraryAccessState {
  supported: boolean;
  accessLocked: boolean;
  unlocked: boolean;
}

export interface LibraryAccessLockBridge {
  status: (request: LibraryAccessRequest) => Promise<LibraryAccessState>;
  verify: (request: LibraryAccessRequest, action: LibraryAccessAction) => Promise<LibraryAccessState | null>;
  lock: (request: LibraryAccessRequest) => Promise<void>;
  clear: () => Promise<void>;
  onRelock: (listener: (libraryIds: readonly number[]) => void) => () => void;
}

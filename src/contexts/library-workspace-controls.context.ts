import { createContext, useContext } from 'react';

export interface GalleryGridReturnAction {
  tabId: string;
  disabled: boolean;
  onReturn: () => void;
}

interface LibraryWorkspaceControlsContextValue {
  openWebUrl?: (url: string) => void;
  registerGalleryGridReturn?: (action: GalleryGridReturnAction) => () => void;
  setVideoWideMode?: (enabled: boolean) => void;
}

export const LibraryWorkspaceControlsContext = createContext<LibraryWorkspaceControlsContextValue>({});

export function useLibraryWorkspaceControls() {
  return useContext(LibraryWorkspaceControlsContext);
}

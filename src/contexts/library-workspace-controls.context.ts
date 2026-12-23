import { createContext, useContext } from 'react';
import type { FileLabelPresetKey } from '@/shared/file-label-presets';
import type { FileLabelBadgeStore } from '@/features/file-labels/services/file-label-badge-store';
import type { TagItem } from '@/features/tag-management/services/tag.api';

export interface GalleryGridReturnAction {
  tabId: string;
  disabled: boolean;
  onReturn: () => void;
}

export interface WorkspaceFileLabelPicker {
  libraryId: number;
  open: (target: number | readonly number[], targetName?: string) => void | Promise<void>;
  togglePreset?: (nodeId: number, presetKey: FileLabelPresetKey) => void | Promise<void>;
  getCheckedPresets?: (nodeId: number) => readonly FileLabelPresetKey[];
  quickLabels?: readonly TagItem[];
  isQuickLabelChecked?: (nodeId: number, label: TagItem) => boolean;
  toggleQuickLabel?: (nodeId: number, label: TagItem) => void | Promise<void>;
  prefetch?: (nodeId: number) => void;
}

interface LibraryWorkspaceControlsContextValue {
  workspaceWindowId?: string;
  nativeViewsObscured?: boolean;
  openWebUrl?: (url: string) => void;
  registerGalleryGridReturn?: (action: GalleryGridReturnAction) => () => void;
  archiveViewToolbarHost?: HTMLDivElement | null;
  setVideoWideMode?: (enabled: boolean) => void;
  fileLabelPicker?: WorkspaceFileLabelPicker;
  fileLabelBadges?: { libraryId: number; store: FileLabelBadgeStore };
}

export const LibraryWorkspaceControlsContext = createContext<LibraryWorkspaceControlsContextValue>({});

export function useLibraryWorkspaceControls() {
  return useContext(LibraryWorkspaceControlsContext);
}

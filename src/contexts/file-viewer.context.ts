import { createContext } from 'react';
import type { FileViewerFileType } from '@/shared/file-viewer-types';

export interface FileViewerReturnTarget {
  fileUrl: string;
  fileName: string | null;
  fileType: FileViewerFileType;
  nodeId: number | null;
  tabTypeLabel?: string | null;
  returnTarget?: FileViewerReturnTarget | null;
}

export interface FileViewerSubtitleSource {
  id: string;
  sourceType: 'library';
  fileName: string;
  nodeId: number;
  libraryId: number;
  sortOrder?: number | null;
}

export interface FileViewerVideoPlaylistItem {
  nodeId: number;
  libraryId: number;
  title: string;
  sortOrder?: number | null;
  durationSeconds?: number | null;
  coverNodeId?: number;
  subtitleCardNodeId?: number | null;
  subtitleSources?: FileViewerSubtitleSource[];
}

export interface FileViewerVideoPlaylist {
  id: string;
  title: string;
  items: FileViewerVideoPlaylistItem[];
  /** Opening the whole series follows its position. Choosing an episode follows that file. */
  openedFromCollection?: boolean;
  coverNodeId?: number;
  total?: number | null;
  nextOffset?: number | null;
  hasMore?: boolean;
  source?: {
    kind: 'video_archive_collection';
    nodeId: number;
    libraryId: number;
  } | null;
}

export interface FileViewerOpenOptions {
  recordRecent?: boolean;
  viewerId?: string;
  contentRevision?: string | null;
  tabTypeLabel?: string | null;
  returnTarget?: FileViewerReturnTarget | null;
  replaceTabId?: string | null;
  videoMediaNodeId?: number;
  videoCoverNodeId?: number;
  videoSubtitleSources?: FileViewerSubtitleSource[];
  videoPlaylist?: FileViewerVideoPlaylist | null;
  videoAutoPlay?: boolean;
  videoTransitionRatio?: number;
}

export interface FileViewerVideoTransition {
  id: string;
  ratio: number;
}

export interface FileViewerTabResourceUpdate {
  expectedSource?: Pick<FileViewerTab, 'libraryId' | 'fileUrl' | 'contentRevision' | 'videoMediaNodeId' | 'reloadToken'>;
  contentRevision: string | null;
  expectedNodeId: number | null;
  fileUrl: string;
}

export interface FileViewerState {
  nodeId: number | null;
  fileUrl: string | null;
  fileName: string | null;
  fileType: FileViewerFileType | null;
  tabTypeLabel?: string | null;
  videoMediaNodeId?: number;
  videoCoverNodeId?: number;
  videoSubtitleSources?: FileViewerSubtitleSource[];
  videoPlaylist?: FileViewerVideoPlaylist | null;
  videoAutoPlay?: boolean;
  loading: boolean;
}

export interface FileViewerTab {
  viewerId?: string;
  viewerGeneration?: number;
  id: string;
  libraryId: number | null;
  nodeId: number | null;
  fileUrl: string;
  fileName: string | null;
  fileType: FileViewerFileType | null;
  tabTypeLabel?: string | null;
  returnTarget?: FileViewerReturnTarget | null;
  videoMediaNodeId?: number;
  videoCoverNodeId?: number;
  videoSubtitleSources?: FileViewerSubtitleSource[];
  videoPlaylist?: FileViewerVideoPlaylist | null;
  videoAutoPlay?: boolean;
  videoTransition?: FileViewerVideoTransition;
  loading: boolean;
  reloadToken?: number;
  contentRevision: string | null;
}

export interface FileViewerContextType {
  fileState: FileViewerState;
  tabs: FileViewerTab[];
  activeTabId: string | null;
  setFileUrl: (
    url: string | null,
    fileName: string | null,
    fileType: FileViewerFileType | null,
    nodeId?: number | null,
    options?: FileViewerOpenOptions,
  ) => void;
  updateFileTabResource: (
    tabId: string,
    update: FileViewerTabResourceUpdate,
  ) => void;
  setLoading: (loading: boolean, targetId?: string) => void;
  activateTab: (tabId: string) => void;
  closeTab: (tabId: string) => void;
  onViewerReclaimed: (tab: FileViewerTab) => void;
  releaseTransferredTab?: (tabId: string) => void;
  closeTabByNodeId: (nodeId: number) => void;
  reloadActiveTab: (targetId?: string) => void;
  selectViewer: (tabId: string, viewerId: string, remember?: boolean) => void;
  consumeVideoTransition: (tabId: string, transitionId: string) => void;
  commitTabOrder: (contentIds: readonly string[]) => void;
  reorderTabs: (
    draggedTabId: string,
    targetTabId: string,
    position: 'before' | 'after',
  ) => void;
}

export const FileViewerContext = createContext<FileViewerContextType | undefined>(undefined);

export function resolveFileTabId(url: string, nodeId?: number | null): string {
  if (nodeId !== null && nodeId !== undefined) {
    return `node:${nodeId}`;
  }
  return `url:${url}`;
}

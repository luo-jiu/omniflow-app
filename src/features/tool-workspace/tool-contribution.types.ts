import type { ComponentType, ReactNode } from 'react';
import type { SelectedTreeNode } from '@/features/file-explorer';
import type { MediaProcessingQueue } from './media-processing-queue';
import type { useSubtitleTranslation } from './hooks/useSubtitleTranslation';
import type { ToolWorkspaceToolId, ToolWorkspaceLibraryMediaRequest, ToolWorkspaceMediaHlsRequest, ToolWorkspaceMediaMpdRequest, ToolWorkspaceMediaMode } from './types';
import type { PluginCommandOpenRequest } from '@/features/plugin-commands/command-open-request';

export interface ToolContributionContext {
  libraryId: number;
  rootNodeId: number | null;
  selectedTreeNode: SelectedTreeNode | null;
  selectedNodeIds?: number[];
  pluginCommandRequest?: PluginCommandOpenRequest | null;
  onRefreshDirectory?: (id: number) => void | Promise<void>;
  subtitleTranslation: ReturnType<typeof useSubtitleTranslation>;
  mediaProcessingMode: ToolWorkspaceMediaMode;
  mediaProcessingHlsRequest: ToolWorkspaceMediaHlsRequest | null;
  mediaProcessingMpdRequest: ToolWorkspaceMediaMpdRequest | null;
  mediaQueue: MediaProcessingQueue;
  setMediaProcessingMode: (mode: ToolWorkspaceMediaMode) => void;
  libraryMediaRequest: ToolWorkspaceLibraryMediaRequest | null;
}
export interface ToolContribution {
  readonly id: ToolWorkspaceToolId;
  readonly title: string;
  readonly icon: ReactNode;
  readonly View: ComponentType<ToolContributionContext>;
}

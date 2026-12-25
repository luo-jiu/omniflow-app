import React from 'react';
import type { EmbeddedBrowserCapturedResource } from '@/features/embedded-browser/resources/types';
import type { SelectedTreeNode } from '@/features/file-explorer';
import type { PluginCommandOpenRequest } from '@/features/plugin-commands/command-open-request';
import type { ToolSession } from '@/features/tool-workspace/retained-workspace-store';
import type { HlsWorkspaceSource, MpdWorkspaceSource } from '@/features/tool-workspace/types';
import { pluginCommandApi } from '@/service/plugins/plugin-command.api';

export function useWorkspaceToolCommands(
  libraryId: number, toolSession: Pick<ToolSession, 'libraryId' | 'send'>,
  openToolsWorkspace: () => void, clearTreeSelection: () => void,
) {
  const [pluginCommandRequest, setPluginCommandRequest] = React.useState<PluginCommandOpenRequest | null>(null);

  const openMediaProcessingWorkspace = React.useCallback((resources: EmbeddedBrowserCapturedResource[]) => {
    if (!resources.length) return;
    toolSession.send({ kind: 'resources', resources });
    openToolsWorkspace();
  }, [openToolsWorkspace, toolSession]);

  const openLibraryMediaProcessingWorkspace = React.useCallback((node: SelectedTreeNode) => {
    if (node.libraryId !== toolSession.libraryId) return;
    toolSession.send({ kind: 'library-file', node });
    openToolsWorkspace();
  }, [openToolsWorkspace, toolSession]);

  const openPluginCommandWorkspace = React.useCallback((request: PluginCommandOpenRequest) => {
    setPluginCommandRequest(request);
    openToolsWorkspace();
  }, [openToolsWorkspace]);

  React.useEffect(() => {
    setPluginCommandRequest(null);
    clearTreeSelection();
    return () => { void pluginCommandApi.releaseLibrary(libraryId).catch(() => undefined); };
  }, [clearTreeSelection, libraryId]);

  const openHlsDownloadWorkspace = React.useCallback((sources: HlsWorkspaceSource[]) => {
    if (!sources.length) return;
    toolSession.send({ kind: 'hls-download', sources });
    openToolsWorkspace();
  }, [openToolsWorkspace, toolSession]);

  const openMpdDownloadWorkspace = React.useCallback((sources: MpdWorkspaceSource[]) => {
    if (!sources.length) return;
    toolSession.send({ kind: 'mpd-download', sources });
    openToolsWorkspace();
  }, [openToolsWorkspace, toolSession]);

  return {
    pluginCommandRequest, openPluginCommandWorkspace, openMediaProcessingWorkspace,
    openLibraryMediaProcessingWorkspace, openHlsDownloadWorkspace, openMpdDownloadWorkspace,
  };
}

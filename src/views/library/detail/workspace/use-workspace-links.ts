import React from 'react';
import type { Location, NavigateFunction } from 'react-router-dom';
import { Toast } from '@douyinfe/semi-ui';
import { resolveFileTabId, type FileViewerContextType } from '@/contexts/file-viewer.context';
import type { MediaEntry } from '@/contexts/media-registry.context';
import { resolveAgentLibraryPath } from '@/features/agent/services/agent-library.api';
import { getFileLink } from '@/features/file-explorer/services/file.api';
import { locateNodeInDirectoryTree, type TreeLocateNodeDetail } from '@/features/file-explorer/services/tree-locate';
import { afterLocalEdits } from '@/features/file-viewer/services/local-text-edits';
import { getCurrentAppLanguage } from '@/features/user/preferences/app-language';
import type { useLocalFileCommands } from '@/features/workspace-tabs/use-local-file-commands';
import type { AgentFileLink } from '@/shared/agent/agent-file-link';
import { getTranslator } from '@/shared/i18n';
import { resolvePreviewFileType } from '@/utils/preview-file-type';
import type { RouteOpen } from './use-library-tab-windows';

export function useMediaReveal(
  libraryId: number, location: Location, navigate: NavigateFunction, mediaEntries: MediaEntry[],
  { tabs, activateTab, routeOpen, openFileWorkspace }: Pick<FileViewerContextType, 'tabs' | 'activateTab'> & {
    routeOpen: RouteOpen;
    openFileWorkspace: () => void;
  },
  browserDataById: ReadonlyMap<string, unknown>, revealBrowserMedia: (tabId: string) => void,
) {
  const revealMedia = React.useCallback((entry: MediaEntry) => {
    if (entry.libraryId != null && entry.libraryId !== libraryId) {
      afterLocalEdits(undefined, () => navigate(`/libraries/${entry.libraryId}`, { state: { mediaEntryId: entry.entryId, mediaTabId: entry.tabId } }));
    } else if (entry.source === 'browser') {
      revealBrowserMedia(entry.tabId);
    } else {
      const windowId = routeOpen(entry.tabId);
      activateTab(entry.tabId);
      if (windowId === 'main') openFileWorkspace();
    }
  }, [activateTab, libraryId, navigate, openFileWorkspace, revealBrowserMedia, routeOpen]);

  React.useEffect(() => {
    const state = location.state;
    if (!state?.mediaEntryId) return;
    const entry = mediaEntries.find(item => item.entryId === state.mediaEntryId
      && item.tabId === state.mediaTabId && item.libraryId === libraryId);
    if (entry) {
      const loaded = entry.source === 'browser' ? browserDataById.has(entry.tabId) : tabs.some(tab => tab.id === entry.tabId);
      if (!loaded) return;
      revealMedia(entry);
    }
    navigate(location.pathname + location.search, { replace: true, state: null });
  }, [browserDataById, libraryId, location, mediaEntries, navigate, revealMedia, tabs]);
  return revealMedia;
}

export function useBrowserDownloadReveal(
  libraryId: number, location: Location, navigate: NavigateFunction, treeRootNodeId: number | null,
) {
  const revealBrowserDownload = React.useCallback((target: TreeLocateNodeDetail) => {
    if (target.libraryId === libraryId) {
      locateNodeInDirectoryTree(target);
      return;
    }
    afterLocalEdits(undefined, () => navigate(`/libraries/${target.libraryId}`, { state: { revealBrowserDownload: target } }));
  }, [libraryId, navigate]);

  React.useEffect(() => {
    const target = location.state?.revealBrowserDownload;
    if (!treeRootNodeId || target?.libraryId !== libraryId || !Number.isSafeInteger(target.nodeId)) return;
    locateNodeInDirectoryTree(target);
    navigate(location.pathname + location.search + location.hash, { replace: true, state: null });
  }, [libraryId, location, navigate, treeRootNodeId]);
  return revealBrowserDownload;
}

function currentLibraryId() {
  return Number(window.location.hash.match(/libraries\/(\d+)/u)?.[1]);
}

export function useAgentFileLink(
  libraryId: number, localFiles: Pick<ReturnType<typeof useLocalFileCommands>, 'openPaths'>,
  routeOpen: RouteOpen, setFileUrl: FileViewerContextType['setFileUrl'],
  expandSidePanelForAgent: () => void, openFileWorkspace: () => void,
) {
  return React.useCallback((link: AgentFileLink) => {
    void (async () => {
      try {
        if (link.scope === 'local') {
          localFiles.openPaths([link.path]);
          return;
        }
        const node = await resolveAgentLibraryPath(libraryId, link.path);
        if (currentLibraryId() !== libraryId) return;
        expandSidePanelForAgent();
        locateNodeInDirectoryTree({ libraryId, nodeId: node.id });
        if (node.type === 'dir') return;
        if (node.type === 'file') {
          const url = await getFileLink(node.id, libraryId);
          if (currentLibraryId() !== libraryId) return;
          const name = node.ext && !node.name.endsWith(`.${node.ext}`) ? `${node.name}.${node.ext}` : node.name;
          routeOpen(resolveFileTabId(url, node.id));
          setFileUrl(url, name, resolvePreviewFileType(undefined, node.ext, name), node.id);
        }
        openFileWorkspace();
      } catch { Toast.error(getTranslator(getCurrentAppLanguage())('shell.workspace.missingFile')); }
    })();
  }, [expandSidePanelForAgent, libraryId, localFiles, openFileWorkspace, routeOpen, setFileUrl]);
}

import React from 'react';
import { Toast } from '@douyinfe/semi-ui';
import { API_CONFIG } from '@/config/api';
import type { FileViewerTab } from '@/contexts/file-viewer.context';
import type { DirectorySidebarHandle } from '@/features/file-explorer';
import { invalidateRecentFileMetadata } from '@/features/file-viewer/services/recent-files';
import { reconcileOpenViewerNodes } from '@/features/file-viewer/services/reconcile-open-viewers';
import { useLocalFileCommands } from '@/features/workspace-tabs/use-local-file-commands';
import type { openLocalTabs } from '@/features/workspace-tabs/open-local-files';
import type { WorkspaceWindows } from '@/features/workspace-tabs/WorkspaceWindowView';
import { controlWorkspaceTabWindow } from '@/service/workspace-tab-windows';
import type { Translate } from '@/shared/i18n';
import type { useFileNavigation } from './use-file-navigation';

export function useOpenViewerRefresh(
  tabs: FileViewerTab[], accountScope: string | null, scopeKey: string, libraryId: number, backendScope: string,
) {
  const previewTabs = React.useRef(tabs);
  const recentCheck = React.useRef<{ scopeKey: string; treeRevision: string }>();
  previewTabs.current = tabs;
  return React.useCallback(async (isCurrent: () => boolean, treeRevision: string) => {
    if (!accountScope || !isCurrent()) return false;
    // A failed open-tab check retries independently of recent files.
    if (recentCheck.current?.scopeKey !== scopeKey || recentCheck.current.treeRevision !== treeRevision) {
      recentCheck.current = { scopeKey, treeRevision };
      invalidateRecentFileMetadata(scopeKey, 'reconcile');
    }
    return reconcileOpenViewerNodes({ accountScope, backendScope, libraryId },
      () => previewTabs.current, () => isCurrent() && API_CONFIG.BASE_URL === backendScope);
  }, [backendScope, accountScope, scopeKey, libraryId]);
}

interface PreviewAvailability {
  scopeKey: string;
  mainContentId: string | null;
  isFileWorkspaceActive: boolean;
  browserModeOpen: boolean;
  nativeViewsObscured: boolean;
}

type LocalOpen = Parameters<typeof useLocalFileCommands>[0]['onOpen'];

export function useFilePreviewCommands(
  workspace: Pick<WorkspaceWindows, 'current' | 'change' | 'primaryContentRef' | 'windowIds' | 'auxiliary'>,
  { scopeKey, mainContentId, isFileWorkspaceActive, browserModeOpen, nativeViewsObscured }: PreviewAvailability,
  directorySidebarRef: React.RefObject<Pick<DirectorySidebarHandle, 'openNodePreviewById'>>,
  handleFileOpen: ReturnType<typeof useFileNavigation>['handleFileOpen'],
  openLocal: (...args: Parameters<LocalOpen>) => ReturnType<typeof openLocalTabs>,
  openFileWorkspace: () => void, t: Translate,
) {
  const { current: layoutRef, change: changeLayout } = workspace;
  const pendingNodePreviews = React.useRef(new Map<string, symbol>());
  const cancelNodePreview = (windowId: string) => { pendingNodePreviews.current.delete(windowId); };
  const localFiles = useLocalFileCommands({
    workspace,
    receiving: !browserModeOpen && isFileWorkspaceActive,
    menuEnabled: !browserModeOpen,
    blocked: nativeViewsObscured,
    onOpen(files, windowId, target) {
      const result = openLocal(files, windowId, target);
      if (!result) return;
      cancelNodePreview(result.windowId);
      changeLayout(() => result.layout);
      if (result.windowId === 'main') openFileWorkspace();
      if (windowId !== result.windowId) controlWorkspaceTabWindow(result.windowId, 'focus');
    },
  });
  React.useLayoutEffect(() => {
    const requests = pendingNodePreviews.current;
    return () => requests.clear();
  }, [scopeKey]);
  React.useLayoutEffect(() => {
    const requests = pendingNodePreviews.current;
    return () => { requests.delete('main'); };
  }, [isFileWorkspaceActive, mainContentId]);

  const openWorkspaceNodePreview = (nodeId: number, windowId: string, source?: 'recent') => {
    const request = Symbol();
    const requests = pendingNodePreviews.current;
    const origin = layoutRef.current.windows[windowId]?.activeId;
    requests.set(windowId, request);
    const isCurrent = () => requests.get(windowId) === request && layoutRef.current.windows[windowId]?.activeId === origin;
    void directorySidebarRef.current?.openNodePreviewById(nodeId, isCurrent, (url, name, type, id, options) =>
      handleFileOpen(url, name, type, id, options, windowId), source).catch(error => {
      if (isCurrent()) Toast.error(error instanceof Error ? error.message : t('shell.workspace.openRecentFailed'));
    }).finally(() => { if (requests.get(windowId) === request) requests.delete(windowId); });
  };
  return { localFiles, openWorkspaceNodePreview, cancelNodePreview };
}

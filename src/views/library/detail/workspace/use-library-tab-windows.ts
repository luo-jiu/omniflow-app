import React from 'react';
import type { FileViewerContextType } from '@/contexts/file-viewer.context';
import { panelTabId, type LibraryPanelTab } from '@/features/library-workspace/panel-tabs';
import { focusedContent, locateWorkspaceTab, openWorkspaceContent, replaceWorkspaceContent } from '@/features/workspace-tabs/layout';
import { useWorkspaceTabWindows } from '@/features/workspace-tabs/use-workspace-tab-windows';
import { controlWorkspaceTabWindow } from '@/service/workspace-tab-windows';

export function useLibraryTabWindows(
  tabs: FileViewerContextType['tabs'], activeTabId: string | null, commitTabOrder: FileViewerContextType['commitTabOrder'],
) {
  const [panelTabs, setPanelTabs] = React.useState<LibraryPanelTab[]>([]);
  const workspaceTabIds = React.useMemo(() => [
    ...tabs.map(tab => tab.id),
    ...panelTabs.map(panelTabId),
  ], [panelTabs, tabs]);
  const closeContentsRef = React.useRef<(ids: string[]) => void>(() => {});
  const workspace = useWorkspaceTabWindows(workspaceTabIds, activeTabId, ids => closeContentsRef.current(ids), commitTabOrder);
  const { current: layoutRef, change: changeLayout } = workspace;
  const routeOpen = React.useCallback((id: string, windowId = 'main', replaceId?: string | null, mode?: 'focus-existing') => {
    changeLayout(layout => replaceId ? replaceWorkspaceContent(layout, windowId, replaceId, id) : openWorkspaceContent(layout, windowId, id, mode));
    const target = locateWorkspaceTab(layoutRef.current, id)?.windowId ?? windowId;
    if (target !== windowId) controlWorkspaceTabWindow(target, 'focus');
    return target;
  }, [changeLayout, layoutRef]);
  const mainGroup = workspace.layout.windows.main.tabs.find(group => group.id === workspace.layout.windows.main.activeId);
  const mainContentId = mainGroup ? focusedContent(mainGroup) : null;

  return {
    workspace, routeOpen, closeContentsRef,
    panels: { panelTabs, setPanelTabs, workspaceTabIds, mainGroup, mainContentId },
  };
}

export type LibraryPanels = ReturnType<typeof useLibraryTabWindows>['panels'];
export type RouteOpen = ReturnType<typeof useLibraryTabWindows>['routeOpen'];

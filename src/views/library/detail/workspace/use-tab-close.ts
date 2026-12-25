import React from 'react';
import type { FileViewerContextType } from '@/contexts/file-viewer.context';
import { afterLocalEdits } from '@/features/file-viewer/services/local-text-edits';
import { panelTabId, type LibraryPanelTab } from '@/features/library-workspace/panel-tabs';
import type { WorkspaceDisplayMode } from '@/features/library-workspace/workspace-state';
import type { SystemWorkspaceReturnMode } from '@/features/system-workspace/types';
import { activateWorkspaceTab, locateWorkspaceTab } from '@/features/workspace-tabs/layout';
import type { WorkspaceWindows } from '@/features/workspace-tabs/WorkspaceWindowView';
import type { LibraryPanels } from './use-library-tab-windows';

export function useTabClose(
  { panelTabs, setPanelTabs, mainContentId, mainGroup, workspaceTabIds }: LibraryPanels,
  { current: layoutRef, change: changeLayout }: Pick<WorkspaceWindows, 'current' | 'change'>,
  { tabs, closeTab }: Pick<FileViewerContextType, 'tabs' | 'closeTab'>,
  scopeKey: string, workspaceDisplayMode: WorkspaceDisplayMode, systemWorkspaceReturnMode: SystemWorkspaceReturnMode,
  activateWorkspaceFileTab: (id: string) => void, restoreAfterSystemWorkspaceClose: () => void,
) {
  const activeWorkspaceTabId = (workspaceDisplayMode === 'file-viewer' || workspaceDisplayMode === 'system') ? mainContentId : null;
  const recentWorkspaceTabs = React.useRef<{ scopeKey: string; ids: string[] }>();
  React.useLayoutEffect(() => {
    const previous = recentWorkspaceTabs.current;
    const open = new Set(workspaceTabIds);
    const ids = previous?.scopeKey === scopeKey
      ? previous.ids.filter(id => id !== activeWorkspaceTabId && open.has(id))
      : [];
    if (activeWorkspaceTabId && open.has(activeWorkspaceTabId)) ids.unshift(activeWorkspaceTabId);
    recentWorkspaceTabs.current = { scopeKey, ids };
  }, [activeWorkspaceTabId, scopeKey, workspaceTabIds]);

  const closePanelTabs = React.useCallback((targets: readonly LibraryPanelTab[], closing = new Set(targets.map(panelTabId))) => {
    const remaining = panelTabs.filter(tab => !targets.includes(tab));
    if (remaining.length === panelTabs.length) return;
    setPanelTabs(current => current.filter(tab => !targets.includes(tab)));
    if (workspaceDisplayMode !== 'system' || !mainContentId || !closing.has(mainContentId)) return;
    const mainIds = new Set(layoutRef.current.windows.main.tabs.flatMap(group => group.right ? [group.left, group.right] : [group.left]));
    const recent = recentWorkspaceTabs.current;
    const history = recent?.scopeKey === scopeKey ? recent.ids : [];
    const remainingPanels = remaining.map(panelTabId).filter(id => mainIds.has(id));
    const openFiles = new Set(tabs.map(tab => tab.id).filter(id => mainIds.has(id) && !closing.has(id)));
    const sibling = mainGroup?.right && (mainGroup.left === mainContentId ? mainGroup.right : mainGroup.left);
    const previous = sibling && !closing.has(sibling) ? sibling : history.find(id => remainingPanels.includes(id) || openFiles.has(id));
    if (previous && openFiles.has(previous) && (previous === sibling || remainingPanels.length > 0 || systemWorkspaceReturnMode === 'file-viewer')) {
      activateWorkspaceFileTab(previous);
    } else if (remainingPanels.length === 0) {
      restoreAfterSystemWorkspaceClose();
    }
  }, [mainContentId, mainGroup, layoutRef, activateWorkspaceFileTab, scopeKey, panelTabs, setPanelTabs, restoreAfterSystemWorkspaceClose, systemWorkspaceReturnMode, tabs, workspaceDisplayMode]);

  const closeContents = (ids: string[]) => afterLocalEdits(ids, () => {
    const closing = new Set(ids);
    tabs.filter(tab => closing.has(tab.id)).forEach(tab => closeTab(tab.id));
    const panels = panelTabs.filter(tab => closing.has(panelTabId(tab)));
    if (panels.length) closePanelTabs(panels, closing);
    const recent = recentWorkspaceTabs.current;
    if (mainGroup?.split || !closing.has(mainContentId ?? '') || recent?.scopeKey !== scopeKey) return;
    for (const id of recent.ids) {
      if (closing.has(id)) continue;
      const located = locateWorkspaceTab(layoutRef.current, id);
      if (located?.windowId !== 'main') continue;
      changeLayout(layout => activateWorkspaceTab(layout, 'main', located.tab.id));
      break;
    }
  });
  return { closePanelTabs, closeContents };
}

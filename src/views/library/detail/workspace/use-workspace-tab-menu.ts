import React from 'react';
import type { FileViewerContextType } from '@/contexts/file-viewer.context';
import type { DirectorySidebarHandle } from '@/features/file-explorer';
import type { FileLabelOrderKey } from '@/features/file-labels/services/file-label-quick-actions';
import { invalidateRecentFileMetadata } from '@/features/file-viewer/services/recent-files';
import { marksId, panelTabId, recentId } from '@/features/library-workspace/panel-tabs';
import { beginWorkspaceSplit, focusedContent, getWorkspaceSplitState, removeWorkspaceSplit, swapWorkspaceSplit } from '@/features/workspace-tabs/layout';
import type { WorkspaceWindowProps, WorkspaceWindows } from '@/features/workspace-tabs/WorkspaceWindowView';
import type { WorkspaceTabMenuAction } from '@/service/overlay/types';

export function useWorkspaceTabMenu(
  { current: layoutRef, change: changeLayout }: Pick<WorkspaceWindows, 'current' | 'change'>,
  { tabs, reloadActiveTab }: Pick<FileViewerContextType, 'tabs' | 'reloadActiveTab'>,
  scopeKey: string, openLabelKeys: readonly FileLabelOrderKey[],
  directorySidebarRef: React.RefObject<Pick<DirectorySidebarHandle, 'openTabContextMenu'>>,
  closeContentsRef: React.MutableRefObject<WorkspaceWindowProps['onCloseContents']>,
  onSelectContent: WorkspaceWindowProps['onSelect'], pickLocalFiles: (windowId: string) => void,
) {
  const [labelReloads, setLabelReloads] = React.useState<ReadonlyMap<string, number>>(() => new Map());
  const [marksRevision, refreshMarks] = React.useReducer((version: number) => version + 1, 0);
  const refreshRecent = () => invalidateRecentFileMetadata(scopeKey);
  const pageRefreshes = new Map<string, () => void>([[recentId, refreshRecent], [marksId, refreshMarks]]);
  for (const tab of tabs) pageRefreshes.set(tab.id, () => reloadActiveTab(tab.id));
  const labelIds = openLabelKeys.map(panelTabId);
  for (const id of labelIds) {
    // Only invalidate this result set. Closed labels need no retained revision.
    pageRefreshes.set(id, () => setLabelReloads(previous => {
      const next = new Map(labelIds.map(key => [key, previous.get(key) ?? 0]));
      next.set(id, (previous.get(id) ?? 0) + 1);
      return next;
    }));
  }
  const liveTabMenu = React.useRef({ open: true, onSelectContent });
  liveTabMenu.current = { open: true, onSelectContent };
  React.useLayoutEffect(() => {
    liveTabMenu.current.open = true;
    return () => { liveTabMenu.current.open = false; };
  }, []);
  const openWorkspaceTabContextMenu: WorkspaceWindowProps['onContextMenu'] = (event, item, windowId) => {
    const original = layoutRef.current.windows[windowId];
    const group = original?.tabs.find(tab => tab.id === item?.id);
    if (!original?.tabs.length) return;
    const targetId = group && focusedContent(group);
    const file = tabs.find(tab => tab.id === targetId);
    const refresh = targetId ? pageRefreshes.get(targetId) : undefined;
    const isCurrent = () => {
      if (!liveTabMenu.current.open) return false;
      const current = layoutRef.current.windows[windowId];
      if (!group) return Boolean(current?.tabs.length);
      const match = current?.tabs.find(tab => tab.id === group.id);
      return !!match && match.left === group.left && match.right === group.right && match.split === group.split
        && focusedContent(match) === targetId;
    };
    const act = (action: WorkspaceTabMenuAction) => {
      if (!isCurrent()) return;
      if (action === 'open-local-files') {
        void pickLocalFiles(windowId);
        return;
      }
      if (action === 'refresh-tab') {
        refresh?.();
        return;
      }
      if (group && (action === 'split-tab' || action === 'unsplit-tab' || action === 'swap-split')) {
        const update = action === 'split-tab' ? beginWorkspaceSplit : action === 'swap-split' ? swapWorkspaceSplit : removeWorkspaceSplit;
        changeLayout(layout => update(layout, windowId, group.id));
        const win = layoutRef.current.windows[windowId];
        const active = win.tabs.find(tab => tab.id === win.activeId);
        if (active) liveTabMenu.current.onSelectContent(focusedContent(active), windowId);
        return;
      }
      const selected = layoutRef.current.windows[windowId].tabs.filter(tab =>
        action === 'close-all-tabs' || (action === 'close-other-tabs' ? tab.id !== group?.id : tab.id === group?.id));
      closeContentsRef.current(selected.flatMap(tab => tab.right ? [tab.left, tab.right] : [tab.left]));
    };
    void directorySidebarRef.current?.openTabContextMenu({
      x: event.clientX, y: event.clientY, workspaceWindowId: windowId === 'main' ? undefined : windowId,
      tab: group?.split ? null : file ?? null,
      tabMenu: { hasTarget: !!group, canRefresh: !!refresh, hasOtherTabs: original.tabs.length > 1, splitState: group && getWorkspaceSplitState(group) },
      isCurrent, onTabAction: act,
    });
  };
  return { openWorkspaceTabContextMenu, labelReloads, marksRevision, refreshRecent, pageRefreshes };
}

import React from 'react';
import type { FileTabsBarExtraTab } from '@/components/business/app-main/FileTabsBar';
import { FileLabelSwatch } from '@/components/ui/file-label-swatch';
import OutlineIcon from '@/components/ui/outline-icon';
import type { FileLabelOrderKey } from '@/features/file-labels/services/file-label-quick-actions';
import type { TagItem } from '@/features/tag-management/services/tag.api';
import { panelTabId, isLabelTab, type LibraryPanelTab } from '@/features/library-workspace/panel-tabs';
import type { WorkspaceDisplayMode } from '@/features/library-workspace/workspace-state';
import type { SystemWorkspaceReturnMode } from '@/features/system-workspace/types';
import { systemWorkspaceMeta } from '@/features/system-workspace/registry';
import { readTransferSelection } from '@/modules/transfer-center/navigation';
import type { Translate } from '@/shared/i18n';
import type { LibraryPanels, RouteOpen } from './use-library-tab-windows';

export function usePanelNavigation(
  { panelTabs, setPanelTabs, mainGroup }: Pick<LibraryPanels, 'panelTabs' | 'setPanelTabs' | 'mainGroup'>,
  routeOpen: RouteOpen, workspaceDisplayMode: WorkspaceDisplayMode, search: string,
  setSystemWorkspaceReturnMode: React.Dispatch<React.SetStateAction<SystemWorkspaceReturnMode>>,
  showSystemWorkspace: () => void, openFileWorkspace: () => void, activateWorkspaceFileTab: (id: string, windowId: string) => void,
) {
  const openPanelTab = React.useCallback((view: LibraryPanelTab, windowId = 'main') => {
    const targetWindow = routeOpen(panelTabId(view), windowId);
    setPanelTabs(current => current.includes(view) ? current : [...current, view]);
    if (targetWindow !== 'main') return;
    setSystemWorkspaceReturnMode(current => workspaceDisplayMode === 'system' ? current : workspaceDisplayMode);
    showSystemWorkspace();
  }, [routeOpen, setPanelTabs, setSystemWorkspaceReturnMode, showSystemWorkspace, workspaceDisplayMode]);

  React.useEffect(() => {
    if (readTransferSelection(new URLSearchParams(search))) openPanelTab('uploads');
  }, [search, openPanelTab]);

  const openRecentFiles = () => {
    if (!mainGroup && !panelTabs.includes('recent')) openFileWorkspace();
    else openPanelTab('recent');
  };
  const onSelectContent = (id: string, windowId: string) => {
    const panel = panelTabs.find(tab => panelTabId(tab) === id);
    if (panel === undefined) activateWorkspaceFileTab(id, windowId);
    else if (windowId === 'main') showSystemWorkspace();
  };
  return { openPanelTab, openRecentFiles, onSelectContent };
}

export function usePanelTabItems(
  { panelTabs, mainContentId }: Pick<LibraryPanels, 'panelTabs' | 'mainContentId'>,
  workspaceDisplayMode: WorkspaceDisplayMode, labelsByKey: ReadonlyMap<FileLabelOrderKey, TagItem>,
  openPanelTab: (tab: LibraryPanelTab) => void, closePanelTabs: (tabs: LibraryPanelTab[]) => void,
  recentTitle: string, t: Translate,
) {
  return React.useMemo<FileTabsBarExtraTab[]>(() => (
    panelTabs.flatMap(tab => {
      const id = panelTabId(tab);
      const isLabel = isLabelTab(tab);
      const label = isLabel ? labelsByKey.get(tab) : undefined;
      const systemView = tab === 'recent' || tab === 'marks' || isLabel ? undefined : systemWorkspaceMeta[tab];
      const title = tab === 'recent' ? recentTitle : tab === 'marks' ? t('marks.title') : label?.name ?? (systemView && t(systemView.titleKey));
      if (!title) return [];
      return [{
        id,
        title,
        icon: tab === 'recent' ? <OutlineIcon name="recent-files" variant="rounded" inheritColor />
          : tab === 'marks' ? <OutlineIcon name="bookmark" inheritColor />
          : label ? <FileLabelSwatch color={label.color} presetKey={label.presetKey} /> : systemView?.icon,
        compactIcon: Boolean(label),
        active: workspaceDisplayMode === 'system' && mainContentId === id,
        onActivate: () => openPanelTab(tab),
        onClose: () => closePanelTabs([tab]),
      }];
    })
  ), [mainContentId, closePanelTabs, labelsByKey, openPanelTab, panelTabs, recentTitle, t, workspaceDisplayMode]);
}

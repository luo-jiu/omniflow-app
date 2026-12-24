import React from 'react';
import { useI18n } from '@/shared/i18n/react';
import FileTabsBar, { ExtraTabIcon, FileTabIcon, type FileTabsBarExtraTab, type FileTabsBarItem } from '@/components/business/app-main/FileTabsBar';
import type { FileViewerTab } from '@/contexts/file-viewer.context';
import { getDisplayName } from '@/components/business/app-main/file-tab-name';
import { WORKSPACE_TABS_HEIGHT, WORKSPACE_TOOLBAR_HEIGHT } from '@/components/ui/workspace-scroll-fade';
import { removeWorkspaceSplit, focusedContent, activateWorkspaceTab, focusWorkspacePane, openWorkspaceContent, resizeWorkspaceSplit } from './layout';
import { WorkspaceSplitView } from './WorkspaceSplitView';
import { WorkspaceSlot } from './workspace-surfaces';
import type { useWorkspaceTabWindows } from './use-workspace-tab-windows';

export type WorkspaceWindows = ReturnType<typeof useWorkspaceTabWindows>;
export interface WorkspaceWindowProps {
  owner: WorkspaceWindows;
  windowId: string;
  files: FileViewerTab[];
  panels: FileTabsBarExtraTab[];
  onSelect: (id: string, windowId: string) => void;
  onCloseContents: (ids: string[]) => void;
  onContextMenu: (event: React.MouseEvent<HTMLDivElement>, item: FileTabsBarItem | null, windowId: string) => void;
}

function useWindowItems(props: WorkspaceWindowProps) {
  const { files, panels, owner, windowId } = props;
  const windowLayout = owner.layout.windows[windowId];
  const filesById = React.useMemo(() => new Map(files.map(tab => [tab.id, tab])), [files]);
  const panelsById = React.useMemo(() => new Map(panels.map(tab => [tab.id, tab])), [panels]);
  function describe(id: string) {
    const file = filesById.get(id);
    const panel = panelsById.get(id);
    const icon = file ? <FileTabIcon tab={file} showTooltip={false} />
      : panel && <ExtraTabIcon tab={panel} showTooltip={false} />;
    return { id, title: file ? getDisplayName(file) : panel?.title ?? '', icon };
  }
  return { windowLayout, filesById, panelsById, describe };
}

export function WorkspaceRail(props: WorkspaceWindowProps) {
  const { t } = useI18n();
  const { owner, windowId, onSelect, onCloseContents } = props;
  const { windowLayout, filesById, panelsById, describe } = useWindowItems(props);
  const groups = windowLayout?.tabs ?? [];
  // Keep the docking coordinates for a return drag, without reserving a row above Recent.
  if (!groups.length && windowId === 'main') {
    return <div data-workspace-tab-rail="" aria-hidden="true"
      style={{ position: 'absolute', insetInline: 0, top: `var(--workspace-toolbar-height, ${WORKSPACE_TOOLBAR_HEIGHT}px)`, height: WORKSPACE_TABS_HEIGHT, pointerEvents: 'none' }} />;
  }
  const files: FileViewerTab[] = [];
  const extraTabs: FileTabsBarExtraTab[] = [];
  const activate = (id: string) => {
    const tab = groups.find(group => group.id === id);
    if (!tab) return;
    owner.change(value => activateWorkspaceTab(value, windowId, id));
    onSelect(focusedContent(tab), windowId);
  };
  const close = (id: string) => {
    const tab = groups.find(group => group.id === id);
    if (tab) onCloseContents(tab.right ? [tab.left, tab.right] : [tab.left]);
  };
  for (const group of groups) {
    const file = filesById.get(group.left);
    if (file && !group.split) { files.push(file); continue; }
    const start = describe(group.left);
    const end = group.right ? describe(group.right) : undefined;
    const panel = panelsById.get(group.left);
    const active = group.id === windowLayout?.activeId;
    const closeMember = (id: string, survivor: string | null) => {
      onCloseContents([id]);
      if (active && survivor) onSelect(survivor, windowId);
    };
    extraTabs.push({
      id: group.id,
      title: group.split ? t('shell.workspace.split.members', { left: start.title, right: end?.title ?? t('shell.workspace.split.pickTab') }) : start.title,
      splitMembers: group.split ? [
        { ...start, closeLabel: t('shell.workspace.split.closeLeft', { title: start.title }), onClose: () => closeMember(start.id, group.right) },
        end ? { ...end, closeLabel: t('shell.workspace.split.closeRight', { title: end.title }), onClose: () => closeMember(end.id, start.id) }
          : { title: t('shell.workspace.split.pickTab'), closeLabel: t('shell.workspace.split.cancel'), onClose: () => owner.change(value => removeWorkspaceSplit(value, windowId, group.id)) },
      ] : undefined,
      icon: panel?.icon, compactIcon: panel?.compactIcon, active,
      onActivate: () => activate(group.id), onClose: () => close(group.id),
    });
  }
  return <FileTabsBar tabs={files} extraTabs={extraTabs} itemOrder={groups.map(group => group.id)}
    viewerMounts={owner.surfaces}
    activeTabId={files.some(file => file.id === windowLayout?.activeId) ? windowLayout!.activeId : null}
    onActivate={activate} onClose={close}
    onContextMenu={(event, item) => props.onContextMenu(event, item, windowId)}
    onWorkspaceTabPointerDown={owner.desktop ? (event, id) => owner.start(event, id, windowId) : undefined}
    onItemReorder={(id, targetId, position) => {
      const remaining = groups.filter(tab => tab.id !== id);
      const index = remaining.findIndex(tab => tab.id === targetId);
      if (index >= 0) owner.reorder(id, windowId, remaining[position === 'after' ? index + 1 : index]?.id ?? null);
    }} />;
}

export function WorkspaceWindowBody(props: WorkspaceWindowProps & { empty?: React.ReactNode }) {
  const { owner, windowId } = props;
  const { windowLayout, describe } = useWindowItems(props);
  const tab = windowLayout?.tabs.find(item => item.id === windowLayout.activeId);
  if (!tab) return <>{props.empty}</>;
  if (!tab.split) return <WorkspaceSlot id={tab.left} surfaces={owner.surfaces} />;
  return <WorkspaceSplitView tab={tab} canOpenFromTree={windowId === 'main'}
    onCancel={() => owner.change(value => removeWorkspaceSplit(value, windowId, tab.id))}
    candidates={windowLayout!.tabs.filter(item => !item.split && item.id !== tab.id).map(item => describe(item.left))}
    renderPane={(id, side) => <WorkspaceSlot id={id} surfaces={owner.surfaces} onInteract={() => {
      if (tab.focus !== side) {
        owner.change(value => focusWorkspacePane(value, windowId, tab.id, side));
        props.onSelect(id, windowId);
      }
    }} />}
    onFocus={side => {
      const id = side === 'left' ? tab.left : tab.right;
      if (!id || side === tab.focus) return;
      owner.change(value => focusWorkspacePane(value, windowId, tab.id, side));
      props.onSelect(id, windowId);
    }}
    onChoose={id => {
      owner.change(value => openWorkspaceContent(value, windowId, id));
      props.onSelect(id, windowId);
    }}
    onResize={ratio => owner.change(value => resizeWorkspaceSplit(value, windowId, tab.id, ratio))} />;
}

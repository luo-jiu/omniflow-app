import styled from 'styled-components';
import type { MouseEventHandler, Ref } from 'react';
import OutlineIcon from '@/components/ui/outline-icon';
import { WORKSPACE_TOOLBAR_BUTTON_GAP, workspaceToolbarIconButtonStyles } from '@/components/ui/workspace-toolbar-styles';

const ToolbarGroup = styled.div`
  position: relative;
  z-index: 1;
  display: flex;
  flex: 0 1 auto;
  min-inline-size: 0;
  align-items: center;
  gap: ${WORKSPACE_TOOLBAR_BUTTON_GAP}px;
  margin-inline-start: auto;

  &,
  & * {
    -webkit-app-region: no-drag;
  }
`;

const ToolbarButton = styled.button.attrs({ type: 'button' })`
  ${workspaceToolbarIconButtonStyles}
  min-inline-size: 24px;
`;

export function DirectoryTreeToolbar({
  groupRef,
  onOpenCreateMenu,
  onSearch,
  onExpand,
  onCollapse,
  expanding,
  expandDisabled,
  collapseAll,
  collapseDisabled,
}: {
  groupRef: Ref<HTMLDivElement>;
  onOpenCreateMenu: MouseEventHandler<HTMLButtonElement>;
  onSearch: () => void;
  onExpand: () => void;
  onCollapse: () => void;
  expanding: boolean;
  expandDisabled: boolean;
  collapseAll: boolean;
  collapseDisabled: boolean;
}) {
  const collapseLabel = collapseAll ? '收起全部目录' : '收起选中目录';
  return (
    <ToolbarGroup ref={groupRef} role="group" aria-label="目录树操作">
      <ToolbarButton title="新建菜单" aria-label="新建菜单" aria-haspopup="menu"
        onClick={onOpenCreateMenu} onContextMenu={onOpenCreateMenu}>
        <OutlineIcon name="plus" variant="rounded" />
      </ToolbarButton>
      <ToolbarButton title="搜索" aria-label="搜索目录" aria-haspopup="dialog" onClick={onSearch}>
        <OutlineIcon name="search" variant="rounded" />
      </ToolbarButton>
      <ToolbarButton
        title={expanding ? '正在展开下一层' : '展开选中目录的下一层'}
        aria-label="展开下一层"
        aria-busy={expanding}
        disabled={expandDisabled || expanding}
        onClick={onExpand}
      >
        <OutlineIcon name="tree-expand-level" variant="rounded" />
      </ToolbarButton>
      <ToolbarButton
        title={collapseLabel}
        aria-label={collapseLabel}
        disabled={collapseDisabled}
        onClick={onCollapse}
      >
        <OutlineIcon name="tree-collapse-all" variant="rounded" />
      </ToolbarButton>
    </ToolbarGroup>
  );
}

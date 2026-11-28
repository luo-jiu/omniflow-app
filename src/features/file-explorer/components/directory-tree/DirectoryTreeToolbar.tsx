import styled from 'styled-components';
import type { Ref } from 'react';
import OutlineIcon from '@/components/ui/outline-icon';
import { WORKSPACE_TOOLBAR_BUTTON_GAP, workspaceToolbarIconButtonStyles } from '@/components/ui/workspace-toolbar-styles';

const ToolbarGroup = styled.div`
  position: relative;
  z-index: 1;
  display: flex;
  flex: none;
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
`;

export function DirectoryTreeToolbar({
  groupRef,
  onSearch,
  onExpand,
  onCollapse,
  expanding,
  expandDisabled,
  collapseAll,
  collapseDisabled,
}: {
  groupRef: Ref<HTMLDivElement>;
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

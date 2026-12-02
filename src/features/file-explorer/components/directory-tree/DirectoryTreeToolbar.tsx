import { useI18n } from '@/shared/i18n/react';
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
  const { t } = useI18n();
  const collapseLabel = collapseAll ? t('files.tree.collapseAll') : t('files.tree.collapseSelected');
  return (
    <ToolbarGroup ref={groupRef} role="group" aria-label={t('files.tree.actions')}>
      <ToolbarButton title={t('files.tree.createMenu')} aria-label={t('files.tree.createMenu')} aria-haspopup="menu"
        onClick={onOpenCreateMenu} onContextMenu={onOpenCreateMenu}>
        <OutlineIcon name="plus" variant="rounded" />
      </ToolbarButton>
      <ToolbarButton title={t('files.tree.searchButton')} aria-label={t('files.tree.search')} aria-haspopup="dialog" onClick={onSearch}>
        <OutlineIcon name="search" variant="rounded" />
      </ToolbarButton>
      <ToolbarButton
        title={expanding ? t('files.tree.expandingNext') : t('files.tree.expandSelectedNext')}
        aria-label={t('files.tree.expandNext')}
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

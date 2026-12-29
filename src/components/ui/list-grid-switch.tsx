import { useI18n } from '@/shared/i18n/react';
import OutlineIcon from './outline-icon';
import { WorkspaceViewModeButton, WorkspaceViewModeGroup } from './workspace-view-mode-controls';

export type ListGridMode = 'list' | 'grid';

interface ListGridSwitchProps {
  label: string;
  mode: ListGridMode;
  onChange: (mode: ListGridMode) => void;
  disabled?: boolean;
}

export function ListGridSwitch({ label, mode, onChange, disabled }: ListGridSwitchProps) {
  const { t } = useI18n();
  const listLabel = t('common.view.list');
  const gridLabel = t('common.view.compactGrid');
  return (
    <WorkspaceViewModeGroup as="span" role="group" aria-label={label} data-list-grid-switch="">
      <WorkspaceViewModeButton title={gridLabel} aria-label={gridLabel} aria-pressed={mode === 'grid'}
        disabled={disabled} onClick={() => onChange('grid')}>
        <OutlineIcon name="archive-compact" variant="rounded" inheritColor />
      </WorkspaceViewModeButton>
      <WorkspaceViewModeButton title={listLabel} aria-label={listLabel} aria-pressed={mode === 'list'}
        disabled={disabled} onClick={() => onChange('list')}>
        <OutlineIcon name="archive-list" variant="rounded" inheritColor />
      </WorkspaceViewModeButton>
    </WorkspaceViewModeGroup>
  );
}

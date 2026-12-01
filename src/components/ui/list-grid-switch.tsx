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
  return (
    <WorkspaceViewModeGroup as="span" role="group" aria-label={label}>
      <WorkspaceViewModeButton title="列表" aria-label="列表" aria-pressed={mode === 'list'}
        disabled={disabled} onClick={() => onChange('list')}>
        <OutlineIcon name="archive-list" variant="rounded" inheritColor />
      </WorkspaceViewModeButton>
      <WorkspaceViewModeButton title="紧凑网格" aria-label="紧凑网格" aria-pressed={mode === 'grid'}
        disabled={disabled} onClick={() => onChange('grid')}>
        <OutlineIcon name="archive-compact" variant="rounded" inheritColor />
      </WorkspaceViewModeButton>
    </WorkspaceViewModeGroup>
  );
}

import styled from 'styled-components';
import { FloatingViewerDockButton } from '@/components/ui/floating-viewer-dock';
import OutlineIcon from '@/components/ui/outline-icon';
import { selectedItemStyles } from '@/components/ui/theme-foundation-styles';
import type { ArchiveViewMode } from '../session/archive-card-session';

const SwitchGroup = styled.div`
  display: inline-flex;
  flex-direction: inherit;
  flex: none;
  gap: 2px;
  border-radius: var(--app-radius-medium);
  background: color-mix(in srgb, var(--app-text) 5%, transparent);
`;

const ViewButton = styled(FloatingViewerDockButton)`
  color: var(--app-text-secondary);

  &:hover { color: var(--app-text); }

  &[aria-pressed='true'] {
    ${selectedItemStyles}
    color: var(--app-accent);
  }
`;

export default function ArchiveViewModeSwitch({ mode, onChange }: {
  mode: ArchiveViewMode;
  onChange: (mode: ArchiveViewMode) => void;
}) {
  return (
    <SwitchGroup role="group" aria-label="归档显示方式">
      <ViewButton title="紧凑网格" aria-label="紧凑网格" aria-pressed={mode === 'compact'} onClick={() => onChange('compact')}>
        <OutlineIcon name="archive-compact" variant="rounded" inheritColor />
      </ViewButton>
      <ViewButton title="卡片视图" aria-label="卡片视图" aria-pressed={mode === 'grid'} onClick={() => onChange('grid')}>
        <OutlineIcon name="archive-cards" variant="rounded" inheritColor />
      </ViewButton>
      <ViewButton title="列表视图" aria-label="列表视图" aria-pressed={mode === 'list'} onClick={() => onChange('list')}>
        <OutlineIcon name="archive-list" variant="rounded" inheritColor />
      </ViewButton>
    </SwitchGroup>
  );
}

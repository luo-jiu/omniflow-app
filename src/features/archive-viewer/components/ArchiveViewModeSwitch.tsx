import { createPortal } from 'react-dom';
import FloatingViewerDock from '@/components/ui/floating-viewer-dock';
import OutlineIcon from '@/components/ui/outline-icon';
import { WorkspaceViewModeButton, WorkspaceViewModeGroup } from '@/components/ui/workspace-view-mode-controls';
import { useLibraryWorkspaceControls } from '@/contexts/library-workspace-controls.context';
import type { ArchiveViewMode } from '../session/archive-card-session';

export default function ArchiveViewModeSwitch({ active, label, title, mode, onChange, placement = 'bottom', total }: {
  active: boolean;
  label: string;
  title: string;
  mode: ArchiveViewMode;
  onChange: (mode: ArchiveViewMode) => void;
  placement?: 'bottom' | 'right';
  total?: number;
}) {
  const { archiveViewToolbarHost } = useLibraryWorkspaceControls();
  const standalone = archiveViewToolbarHost === undefined;
  if (!standalone && (!active || !archiveViewToolbarHost)) return null;

  const count = total === undefined ? undefined : `共 ${total} 项`;
  const controls = (
    <WorkspaceViewModeGroup
      role="group"
      aria-label="归档显示方式"
      aria-description={standalone ? undefined : count}
      title={standalone ? undefined : count}
      data-orientation={standalone && placement === 'right' ? 'vertical' : undefined}
    >
      <WorkspaceViewModeButton title="封面图标" aria-label="封面图标" aria-pressed={mode === 'compact'} onClick={() => onChange('compact')}>
        <OutlineIcon name="archive-compact" variant="rounded" inheritColor />
      </WorkspaceViewModeButton>
      <WorkspaceViewModeButton title="卡片视图" aria-label="卡片视图" aria-pressed={mode === 'grid'} onClick={() => onChange('grid')}>
        <OutlineIcon name="archive-cards" variant="rounded" inheritColor />
      </WorkspaceViewModeButton>
      <WorkspaceViewModeButton title="列表视图" aria-label="列表视图" aria-pressed={mode === 'list'} onClick={() => onChange('list')}>
        <OutlineIcon name="archive-list" variant="rounded" inheritColor />
      </WorkspaceViewModeButton>
    </WorkspaceViewModeGroup>
  );

  if (archiveViewToolbarHost) return createPortal(controls, archiveViewToolbarHost);
  return (
    <FloatingViewerDock label={label} title={title} icon={placement === 'right' ? 'book' : 'archive'} placement={placement} detail={count}>
      {controls}
    </FloatingViewerDock>
  );
}

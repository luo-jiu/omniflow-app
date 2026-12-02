import { createPortal } from 'react-dom';
import FloatingViewerDock from '@/components/ui/floating-viewer-dock';
import OutlineIcon from '@/components/ui/outline-icon';
import { WorkspaceViewModeButton, WorkspaceViewModeGroup } from '@/components/ui/workspace-view-mode-controls';
import { useLibraryWorkspaceControls } from '@/contexts/library-workspace-controls.context';
import { useI18n } from '@/shared/i18n/react';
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
  const { t } = useI18n();
  const { archiveViewToolbarHost } = useLibraryWorkspaceControls();
  const standalone = archiveViewToolbarHost === undefined;
  if (!standalone && (!active || !archiveViewToolbarHost)) return null;

  const count = total === undefined ? undefined : t('archive.view.total', { count: total });
  const controls = (
    <WorkspaceViewModeGroup
      role="group"
      aria-label={t('archive.view.group')}
      aria-description={standalone ? undefined : count}
      title={standalone ? undefined : count}
      data-orientation={standalone && placement === 'right' ? 'vertical' : undefined}
    >
      <WorkspaceViewModeButton title={t('archive.view.icons')} aria-label={t('archive.view.icons')} aria-pressed={mode === 'compact'} onClick={() => onChange('compact')}>
        <OutlineIcon name="archive-compact" variant="rounded" inheritColor />
      </WorkspaceViewModeButton>
      <WorkspaceViewModeButton title={t('archive.view.cards')} aria-label={t('archive.view.cards')} aria-pressed={mode === 'grid'} onClick={() => onChange('grid')}>
        <OutlineIcon name="archive-cards" variant="rounded" inheritColor />
      </WorkspaceViewModeButton>
      <WorkspaceViewModeButton title={t('archive.view.list')} aria-label={t('archive.view.list')} aria-pressed={mode === 'list'} onClick={() => onChange('list')}>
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

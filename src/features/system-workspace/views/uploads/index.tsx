import { useContext, useEffect, useId, useState } from 'react';
import { createPortal } from 'react-dom';
import { useSearchParams } from 'react-router-dom';
import styled from 'styled-components';
import OutlineIcon from '@/components/ui/outline-icon';
import { PageTabs } from '@/components/ui/page-tabs';
import { WorkspaceVisibilityContext } from '@/components/ui/workspace-visibility';
import { useLibraryWorkspaceControls } from '@/contexts/library-workspace-controls.context';
import CopyTaskList from '@/modules/transfer-center/components/CopyTaskList';
import MigrationTaskList from '@/modules/transfer-center/components/MigrationTaskList';
import { readTransferSelection, type TransferSelection } from '@/modules/transfer-center/navigation';
import UploadCenterBody from '@/modules/upload-center/components/UploadCenterBody';
import { useI18n } from '@/shared/i18n/react';
import type { SystemWorkspaceViewProps } from '../../types';

const sections = ['upload', 'copy', 'migration'] as const;
const sectionIcons = {
  upload: <OutlineIcon name="upload" variant="rounded" inheritColor />,
  copy: <OutlineIcon name="copy" inheritColor />,
  migration: <OutlineIcon name="hard-drive" inheritColor />,
};

const TaskPanel = styled.div`
  display: flex;
  flex: 1;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
`;

export default function UploadsWorkspace({ libraryId }: SystemWorkspaceViewProps) {
  const { t } = useI18n();
  const panelId = useId();
  const visible = useContext(WorkspaceVisibilityContext);
  const { archiveViewToolbarHost } = useLibraryWorkspaceControls();
  const toolbar = visible && archiveViewToolbarHost;
  const [params, setParams] = useSearchParams();
  const [view, setView] = useState<TransferSelection>(() => readTransferSelection(params) ?? { section: 'upload' });
  useEffect(() => {
    const requested = readTransferSelection(params);
    if (!visible || !requested) return;
    setView(requested);
    // Consume the deep link so a later click can open the same task again.
    const rest = new URLSearchParams(params);
    for (const key of ['tasks', 'operationId', 'targetLibraryId']) rest.delete(key);
    setParams(rest, { replace: true });
  }, [params, setParams, visible]);

  return (
    <>
      {toolbar && createPortal(
        <PageTabs label={t('transfer.title')} panelId={panelId} value={view.section}
          items={sections.map(section => [section, t(`transfer.${section}`)] as const)}
          toolbarIcons={sectionIcons} onChange={section => setView({ section })} />,
        toolbar,
      )}
      <TaskPanel role="tabpanel" id={panelId} aria-labelledby={toolbar ? `${panelId}-tab-${view.section}` : undefined}
        aria-label={toolbar ? undefined : t(`transfer.${view.section}`)}>
        {view.section === 'upload' && <UploadCenterBody />}
        {visible && view.section === 'copy' && (
          <CopyTaskList key={`${libraryId}/${view.operationId ?? ''}/${view.targetLibraryId ?? ''}`} libraryId={libraryId} operationId={view.operationId}
            targetLibraryId={view.targetLibraryId} onShowAll={() => setView({ section: 'copy' })} />
        )}
        {visible && view.section === 'migration' && <MigrationTaskList key={libraryId} libraryId={libraryId} />}
      </TaskPanel>
    </>
  );
}

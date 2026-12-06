import { useContext, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import styled from 'styled-components';
import { SegmentedControl, TextSegmentButton } from '@/components/ui/segmented-control';
import { WorkspaceVisibilityContext } from '@/components/ui/workspace-visibility';
import CopyTaskList from '@/modules/transfer-center/components/CopyTaskList';
import MigrationTaskList from '@/modules/transfer-center/components/MigrationTaskList';
import { readTransferSelection, type TransferSelection } from '@/modules/transfer-center/navigation';
import UploadCenterBody from '@/modules/upload-center/components/UploadCenterBody';
import { useI18n } from '@/shared/i18n/react';
import type { SystemWorkspaceViewProps } from '../../types';

const UploadsWorkspaceWrapper = styled.div`
  width: 100%;
  > ${SegmentedControl} { margin-bottom: 10px; }
`;

const sections = ['upload', 'copy', 'migration'] as const;

export default function UploadsWorkspace({ libraryId }: SystemWorkspaceViewProps) {
  const { t } = useI18n();
  const visible = useContext(WorkspaceVisibilityContext);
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
    <UploadsWorkspaceWrapper>
      <SegmentedControl role="group" aria-label={t('shell.system.uploads.title')}>
        {sections.map(section => (
          <TextSegmentButton key={section} aria-pressed={section === view.section} onClick={() => setView({ section })}>
            {t(`transfer.${section}`)}
          </TextSegmentButton>
        ))}
      </SegmentedControl>
      {view.section === 'upload' && <UploadCenterBody />}
      {visible && view.section === 'copy' && (
        <CopyTaskList key={view.operationId ?? 'list'} libraryId={libraryId} operationId={view.operationId}
          targetLibraryId={view.targetLibraryId} onShowAll={() => setView({ section: 'copy' })} />
      )}
      {visible && view.section === 'migration' && <MigrationTaskList key={libraryId} libraryId={libraryId} />}
    </UploadsWorkspaceWrapper>
  );
}

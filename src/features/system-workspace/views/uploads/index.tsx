import { useContext, useEffect, useId, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { PageTabs } from '@/components/ui/page-tabs';
import { RecordsPage } from '@/components/ui/records-page';
import { WorkspaceVisibilityContext } from '@/components/ui/workspace-visibility';
import CopyTaskList from '@/modules/transfer-center/components/CopyTaskList';
import MigrationTaskList from '@/modules/transfer-center/components/MigrationTaskList';
import { readTransferSelection, type TransferSelection } from '@/modules/transfer-center/navigation';
import UploadCenterBody from '@/modules/upload-center/components/UploadCenterBody';
import { useI18n } from '@/shared/i18n/react';
import type { SystemWorkspaceViewProps } from '../../types';

const sections = ['upload', 'copy', 'migration'] as const;

export default function UploadsWorkspace({ libraryId }: SystemWorkspaceViewProps) {
  const { t } = useI18n();
  const panelId = useId();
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
    <RecordsPage kind="transfer" title={t('transfer.title')} subtitle={
      <PageTabs label={t('shell.system.uploads.title')} panelId={panelId} value={view.section}
        items={sections.map(section => [section, t(`transfer.${section}`)] as const)}
        onChange={section => setView({ section })} />
    }>
      <div role="tabpanel" id={panelId} aria-labelledby={`${panelId}-tab-${view.section}`}>
        {view.section === 'upload' && <UploadCenterBody />}
        {visible && view.section === 'copy' && (
          <CopyTaskList key={`${libraryId}/${view.operationId ?? ''}/${view.targetLibraryId ?? ''}`} libraryId={libraryId} operationId={view.operationId}
            targetLibraryId={view.targetLibraryId} onShowAll={() => setView({ section: 'copy' })} />
        )}
        {visible && view.section === 'migration' && <MigrationTaskList key={libraryId} libraryId={libraryId} />}
      </div>
    </RecordsPage>
  );
}

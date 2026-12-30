import { memo, useEffect, useState } from 'react';
import { ThemeButton } from '@/components/ui/theme-foundation';
import type { FileViewerContextType, FileViewerTab } from '@/contexts/file-viewer.context';
import { getFileLink } from '@/features/file-explorer/services/file.api';
import { useI18n } from '@/shared/i18n/react';
import { floatingVideoService } from '../../services/floating-video.service';
import { needsViewerLinkRefresh } from '../../services/viewer-link-expiry';
import { ReaderWakeContext, useReaderWake } from '../../session/reader-wake';
import FileDispatcher from './index';

interface Props extends Pick<FileViewerContextType, 'selectViewer' | 'updateFileTabResource'> {
  tab: FileViewerTab;
  accountScope: string | null;
  active: boolean;
}

// Check at mount only. A live editor or player must not reload just because its URL aged.
export const FileTabViewer = memo(function FileTabViewer({ tab, active, accountScope, selectViewer, updateFileTabResource }: Props) {
  const { t } = useI18n();
  const waking = useReaderWake(tab);
  const [staleLink] = useState(() => {
    if (!needsViewerLinkRefresh(tab)) return null;
    if (tab.fileType === 'video' && floatingVideoService.retainsPlaybackSource(tab.id, tab.libraryId, tab.fileUrl)) return null;
    return tab.fileUrl;
  });
  const [failed, setFailed] = useState(false);
  const renewing = staleLink !== null && staleLink === tab.fileUrl;
  useEffect(() => {
    if (!renewing || !active || !accountScope || !tab.nodeId || !tab.libraryId || tab.loading || failed) return;
    let current = true;
    const nodeId = tab.fileType === 'video' ? tab.videoMediaNodeId ?? tab.nodeId : tab.nodeId;
    void getFileLink(nodeId, tab.libraryId).then(fileUrl => {
      if (!current) return;
      if (!fileUrl?.trim() || fileUrl === tab.fileUrl) { setFailed(true); return; }
      updateFileTabResource(tab.id, {
        expectedSource: tab, expectedNodeId: tab.nodeId, fileUrl, contentRevision: tab.contentRevision,
      });
    }).catch(() => { if (current) setFailed(true); });
    return () => { current = false; };
  }, [accountScope, active, failed, renewing, tab, updateFileTabResource]);

  if (renewing && (failed || !accountScope)) return <div role="alert">
    {t('viewer.dispatcher.refreshLinkFailed')} {accountScope && <ThemeButton onClick={() => setFailed(false)}>{t('common.retry')}</ThemeButton>}
  </div>;
  return <ReaderWakeContext.Provider value={waking}>
    <FileDispatcher
      {...tab} tabId={tab.id} active={active} accountScope={accountScope}
      loading={tab.loading || renewing} reloadToken={tab.reloadToken ?? 0}
      onSelectViewer={(viewerId, remember) => selectViewer(tab.id, viewerId, remember)}
    />
  </ReaderWakeContext.Provider>;
});

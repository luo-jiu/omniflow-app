import { useMemo, type MouseEvent } from 'react';
import { useViewerContextMenu } from '@/components/ui/context-menu/viewer-context-menu';
import type { FileViewerVideoPlaylistItem } from '@/contexts/file-viewer.context';
import { useLibraryDownload } from '@/features/file-explorer/hooks/useLibraryDownload';
import { useI18n } from '@/shared/i18n/react';

export function useVideoDownloadMenu({
  active, libraryId, tabId, nodeId, mediaNodeId, contentRevision, reloadToken,
}: {
  active: boolean;
  libraryId: number | null;
  tabId: string;
  nodeId?: number | null;
  mediaNodeId?: number;
  contentRevision: string | null;
  reloadToken: number;
}) {
  const { t } = useI18n();
  const resource = useMemo(
    () => ({ tabId, nodeId, mediaNodeId, contentRevision }),
    [tabId, nodeId, mediaNodeId, contentRevision],
  );
  const { openMenu, closeMenu, fallback } = useViewerContextMenu(active, resource, libraryId, reloadToken);
  const download = useLibraryDownload(active, libraryId, resource, reloadToken);

  const open = (event: MouseEvent, item?: FileViewerVideoPlaylistItem) => {
    if (!libraryId || (item && item.libraryId !== libraryId)) return;
    // A folder can own the tab. Only the playable file should be saved.
    const id = item ? item.nodeId : mediaNodeId ?? nodeId;
    if (!id || id < 1 || !Number.isSafeInteger(id)) return;
    openMenu(event, [{
      key: 'download',
      actionIcon: 'download',
      label: t('files.menu.download'),
      onClick: () => download({ id, type: 'file' }),
    }]);
  };

  return { open, closeMenu, fallback };
}

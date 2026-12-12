import { useCallback, type MouseEvent } from 'react';
import { useViewerContextMenu } from '@/components/ui/context-menu/viewer-context-menu';
import { buildViewerNodeMenu } from '@/features/file-viewer/viewer-node-menu';
import { useLibraryDownload } from '@/features/file-explorer/hooks/useLibraryDownload';
import { useNodePropertiesOverlay } from '@/features/file-explorer/hooks/useNodePropertiesOverlay';
import { locateNodeInDirectoryTree } from '@/features/file-explorer/services/tree-locate';
import { isDownloadExcluded } from '@/features/file-identity/download-policy';
import { useFileLabelMenuItems } from '@/features/file-labels/hooks/useFileLabelMenuItems';
import { useLiveI18n } from '@/shared/i18n/react';

interface AsmrNodeMenuTarget {
  id: number;
  label: string;
  builtInType?: string;
  archiveMode?: number;
  openFolder?: () => Promise<void>;
}

export function useAsmrFileMenu({
  enabled,
  libraryId,
  resourceScope,
}: {
  enabled: boolean;
  libraryId: number | null;
  resourceScope: unknown;
}) {
  const { t } = useLiveI18n();
  const { showNodeProperties } = useNodePropertiesOverlay({ libraryId });
  const fileLabelMenuItems = useFileLabelMenuItems();
  const { openMenu, closeMenu, fallback } = useViewerContextMenu(enabled, resourceScope, libraryId);
  const download = useLibraryDownload(enabled, libraryId, resourceScope);

  const openMediaDownload = (event: MouseEvent, id: number | null) => {
    if (!libraryId || !id || id < 1 || !Number.isSafeInteger(id)) return;
    openMenu(event, buildViewerNodeMenu(t, { download: () => download({ id, type: 'file' }) }));
  };

  const open = useCallback((event: MouseEvent, target: AsmrNodeMenuTarget) => {
    if (!enabled || !libraryId || !Number.isSafeInteger(target.id) || target.id <= 0) {
      event.preventDefault();
      event.stopPropagation();
      return;
    }

    openMenu(event, buildViewerNodeMenu(t, {
      primary: target.openFolder ? [{ key: 'open', label: t('media.menu.open'), actionIcon: 'open', onClick: target.openFolder }] : [],
      properties: { key: 'properties', onClick: async () => { await showNodeProperties({ id: target.id, label: target.label }); } },
      locate: { key: 'locate', onClick: () => locateNodeInDirectoryTree({ libraryId, nodeId: target.id }) },
      download: target.openFolder && isDownloadExcluded(target)
        ? undefined
        : () => download({ id: target.id, type: target.openFolder ? 'dir' : 'file', name: target.label }),
      labels: fileLabelMenuItems(libraryId, target.id, target.label),
    }));
  }, [download, enabled, fileLabelMenuItems, libraryId, openMenu, showNodeProperties, t]);

  return { open, openMediaDownload, close: closeMenu, fallback };
}

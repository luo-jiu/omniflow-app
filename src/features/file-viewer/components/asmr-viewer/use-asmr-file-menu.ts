import { useCallback, useLayoutEffect, useRef, type MouseEvent } from 'react';
import { Toast } from '@douyinfe/semi-ui';
import { useViewerContextMenu, type ViewerMenuItem } from '@/components/ui/context-menu/viewer-context-menu';
import { useNodePropertiesOverlay } from '@/features/file-explorer/hooks/useNodePropertiesOverlay';
import { downloadUrlToDesktopPath, pickDownloadDirectoryFromDesktop } from '@/features/file-explorer/services/desktop-download.api';
import { getFileLink } from '@/features/file-explorer/services/file.api';
import { locateNodeInDirectoryTree } from '@/features/file-explorer/services/tree-locate';
import { useFileLabelMenuItems } from '@/features/file-labels/hooks/useFileLabelMenuItems';
import { localizeApiError } from '@/service/request/localize-api-error';
import type { Translate } from '@/shared/i18n';
import { useLiveI18n } from '@/shared/i18n/react';
import { runtimeLogger } from '@/utils/runtimeLogger';

interface AsmrNodeMenuTarget {
  id: number;
  label: string;
  openFolder?: () => Promise<void>;
}

async function downloadFile(target: AsmrNodeMenuTarget, libraryId: number, isCurrent: () => boolean, t: Translate) {
  try {
    const directory = await pickDownloadDirectoryFromDesktop();
    if (directory.canceled || !directory.directoryPath || !isCurrent()) return;
    const url = await getFileLink(target.id, libraryId);
    if (!isCurrent()) return;
    if (!url) {
      Toast.error(t('media.download.fileLinkMissing'));
      return;
    }
    await downloadUrlToDesktopPath(url, directory.directoryPath, target.label);
    if (isCurrent()) Toast.success(t('files.feedback.downloaded', { name: target.label }));
  } catch (error) {
    if (!isCurrent()) return;
    runtimeLogger.error('下载 ASMR 文件失败:', error);
    Toast.error(localizeApiError(error, t, t('media.download.failed')));
  }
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
  const { t, translate } = useLiveI18n();
  const { showNodeProperties } = useNodePropertiesOverlay({ libraryId });
  const fileLabelMenuItems = useFileLabelMenuItems();
  const { openMenu, closeMenu, fallback } = useViewerContextMenu(enabled, resourceScope, libraryId);
  const generation = useRef(0);

  useLayoutEffect(() => () => {
    generation.current += 1;
  }, [enabled, libraryId, resourceScope]);

  const open = useCallback((event: MouseEvent, target: AsmrNodeMenuTarget) => {
    if (!enabled || !libraryId || !Number.isSafeInteger(target.id) || target.id <= 0) {
      event.preventDefault();
      event.stopPropagation();
      return;
    }

    const openedGeneration = generation.current;
    const isCurrent = () => generation.current === openedGeneration;
    const items: ViewerMenuItem[] = [
      target.openFolder
        ? { key: 'open', label: t('media.menu.open'), actionIcon: 'open', onClick: target.openFolder }
        : { key: 'download', label: t('files.menu.download'), actionIcon: 'download', onClick: () => downloadFile(target, libraryId, isCurrent, translate) },
      {
        key: 'locate',
        label: t('media.menu.locate'),
        actionIcon: 'locate-in-tree',
        onClick: () => locateNodeInDirectoryTree({ libraryId, nodeId: target.id }),
      },
      {
        key: 'properties',
        label: t('files.menu.properties'),
        actionIcon: 'props',
        onClick: async () => { await showNodeProperties({ id: target.id, label: target.label }); },
      },
      ...fileLabelMenuItems(libraryId, target.id, target.label),
    ];
    openMenu(event, items);
  }, [enabled, fileLabelMenuItems, libraryId, openMenu, showNodeProperties, t, translate]);

  return { open, close: closeMenu, fallback };
}

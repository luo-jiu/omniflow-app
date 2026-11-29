import { useCallback, useLayoutEffect, useRef, type MouseEvent } from 'react';
import { Toast } from '@douyinfe/semi-ui';
import { useViewerContextMenu, type ViewerMenuItem } from '@/components/ui/context-menu/viewer-context-menu';
import { useNodePropertiesOverlay } from '@/features/file-explorer/hooks/useNodePropertiesOverlay';
import { downloadUrlToDesktopPath, pickDownloadDirectoryFromDesktop } from '@/features/file-explorer/services/desktop-download.api';
import { getFileLink } from '@/features/file-explorer/services/file.api';
import { locateNodeInDirectoryTree } from '@/features/file-explorer/services/tree-locate';
import { useFileLabelMenuItems } from '@/features/file-labels/hooks/useFileLabelMenuItems';

interface AsmrNodeMenuTarget {
  id: number;
  label: string;
  openFolder?: () => Promise<void>;
}

async function downloadFile(target: AsmrNodeMenuTarget, libraryId: number, isCurrent: () => boolean) {
  try {
    const directory = await pickDownloadDirectoryFromDesktop();
    if (directory.canceled || !directory.directoryPath || !isCurrent()) return;
    const url = await getFileLink(target.id, libraryId);
    if (!isCurrent()) return;
    if (!url) throw new Error('无法获取文件访问地址');
    await downloadUrlToDesktopPath(url, directory.directoryPath, target.label);
    if (isCurrent()) Toast.success(`下载完成：${target.label}`);
  } catch (error) {
    if (isCurrent()) throw error;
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
        ? { key: 'open', label: '打开', actionIcon: 'open', onClick: target.openFolder }
        : { key: 'download', label: '下载', actionIcon: 'download', onClick: () => downloadFile(target, libraryId, isCurrent) },
      {
        key: 'locate',
        label: '在目录树中定位',
        actionIcon: 'locate-in-tree',
        onClick: () => locateNodeInDirectoryTree({ libraryId, nodeId: target.id }),
      },
      {
        key: 'properties',
        label: '属性',
        actionIcon: 'props',
        onClick: async () => { await showNodeProperties({ id: target.id, label: target.label }); },
      },
      ...fileLabelMenuItems(libraryId, target.id, target.label),
    ];
    openMenu(event, items);
  }, [enabled, fileLabelMenuItems, libraryId, openMenu, showNodeProperties]);

  return { open, close: closeMenu, fallback };
}

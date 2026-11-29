import { useCallback, useLayoutEffect, useRef, type MouseEvent } from 'react';
import { Toast } from '@douyinfe/semi-ui';
import { useViewerContextMenu, type ViewerMenuItem } from '@/components/ui/context-menu/viewer-context-menu';
import { useNodePropertiesOverlay } from '@/features/file-explorer/hooks/useNodePropertiesOverlay';
import { downloadUrlToDesktopPath, pickDownloadDirectoryFromDesktop } from '@/features/file-explorer/services/desktop-download.api';
import { fetchNodeDetailById, getFileLink } from '@/features/file-explorer/services/file.api';
import { locateNodeInDirectoryTree } from '@/features/file-explorer/services/tree-locate';
import { useFileLabelMenuItems } from '@/features/file-labels/hooks/useFileLabelMenuItems';
import { buildFileFullName } from '@/utils/fileTreeSettings';
import type { AudioArchiveCard } from './audio-viewer-content';

async function downloadAudio(card: AudioArchiveCard, libraryId: number, isCurrent: () => boolean) {
  try {
    const mediaId = card.mediaNodeId || card.id;
    const media = await fetchNodeDetailById(mediaId);
    if (!isCurrent()) return;
    if (media.id !== mediaId || media.libraryId !== libraryId || media.type !== 'file') {
      throw new Error('未找到这首歌对应的音频文件');
    }
    const directory = await pickDownloadDirectoryFromDesktop();
    if (directory.canceled || !directory.directoryPath || !isCurrent()) return;
    const fileName = buildFileFullName(media.name, media.ext || '');
    const url = await getFileLink(mediaId, libraryId);
    if (!isCurrent()) return;
    await downloadUrlToDesktopPath(url, directory.directoryPath, fileName);
    if (isCurrent()) Toast.success(`下载完成：${fileName}`);
  } catch (error) {
    if (isCurrent()) throw error;
  }
}

export function useAudioCardMenu({
  enabled,
  resourceScope,
  libraryId,
  isPlaying,
  onPlaybackChange,
}: {
  enabled: boolean;
  resourceScope: object;
  libraryId: number | null;
  isPlaying: (card: AudioArchiveCard) => boolean;
  onPlaybackChange: (card: AudioArchiveCard, playing: boolean) => void | Promise<void>;
}) {
  const { showNodeProperties } = useNodePropertiesOverlay({ libraryId });
  const fileLabelMenuItems = useFileLabelMenuItems();
  const { openMenu, closeMenu, fallback } = useViewerContextMenu(enabled, resourceScope, libraryId);
  const scope = useRef(0);

  useLayoutEffect(() => () => {
    scope.current += 1;
  }, [enabled, libraryId, resourceScope]);

  const open = useCallback((event: MouseEvent, card: AudioArchiveCard) => {
    if (!enabled || !libraryId || !Number.isSafeInteger(card.id) || card.id <= 0) {
      event.preventDefault();
      event.stopPropagation();
      return;
    }

    const openedScope = scope.current;
    const isCurrent = () => scope.current === openedScope;
    const anchor = event.type === 'click' ? event.currentTarget.getBoundingClientRect() : null;
    const position = anchor ? { x: anchor.left, y: anchor.bottom } : undefined;
    const playing = isPlaying(card);
    const items: ViewerMenuItem[] = [
      { key: playing ? 'pause' : 'play', label: playing ? '暂停' : '播放', onClick: () => onPlaybackChange(card, !playing) },
      { key: 'audio-divider', type: 'divider' },
      { key: 'download', label: '下载音频', onClick: () => downloadAudio(card, libraryId, isCurrent) },
      { key: 'locate', label: '在目录树中定位', onClick: () => locateNodeInDirectoryTree({ libraryId, nodeId: card.id }) },
      ...fileLabelMenuItems(libraryId, card.id, card.title),
      { key: 'properties', label: '属性', onClick: async () => { await showNodeProperties({ id: card.id, label: card.title }); } },
    ];
    openMenu(event, items, position);
  }, [enabled, fileLabelMenuItems, isPlaying, libraryId, onPlaybackChange, openMenu, showNodeProperties]);

  return { open, close: closeMenu, fallback };
}

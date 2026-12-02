import { useCallback, useLayoutEffect, useRef, type MouseEvent } from 'react';
import { Toast } from '@douyinfe/semi-ui';
import { useViewerContextMenu, type ViewerMenuItem } from '@/components/ui/context-menu/viewer-context-menu';
import { useNodePropertiesOverlay } from '@/features/file-explorer/hooks/useNodePropertiesOverlay';
import { downloadUrlToDesktopPath, pickDownloadDirectoryFromDesktop } from '@/features/file-explorer/services/desktop-download.api';
import { fetchNodeDetailById, getFileLink } from '@/features/file-explorer/services/file.api';
import { locateNodeInDirectoryTree } from '@/features/file-explorer/services/tree-locate';
import { useFileLabelMenuItems } from '@/features/file-labels/hooks/useFileLabelMenuItems';
import { localizeApiError } from '@/service/request/localize-api-error';
import type { Translate } from '@/shared/i18n';
import { useLiveI18n } from '@/shared/i18n/react';
import { buildFileFullName } from '@/utils/fileTreeSettings';
import { runtimeLogger } from '@/utils/runtimeLogger';
import type { AudioArchiveCard } from './audio-viewer-content';

async function downloadAudio(card: AudioArchiveCard, libraryId: number, isCurrent: () => boolean, t: Translate) {
  try {
    const mediaId = card.mediaNodeId || card.id;
    const media = await fetchNodeDetailById(mediaId);
    if (!isCurrent()) return;
    if (media.id !== mediaId || media.libraryId !== libraryId || media.type !== 'file') {
      Toast.error(t('media.download.audioFileMissing'));
      return;
    }
    const directory = await pickDownloadDirectoryFromDesktop();
    if (directory.canceled || !directory.directoryPath || !isCurrent()) return;
    const fileName = buildFileFullName(media.name, media.ext || '');
    const url = await getFileLink(mediaId, libraryId);
    if (!isCurrent()) return;
    if (!url) {
      Toast.error(t('media.download.fileLinkMissing'));
      return;
    }
    await downloadUrlToDesktopPath(url, directory.directoryPath, fileName);
    if (isCurrent()) Toast.success(t('files.feedback.downloaded', { name: fileName }));
  } catch (error) {
    if (!isCurrent()) return;
    runtimeLogger.error('下载音频失败:', error);
    Toast.error(localizeApiError(error, t, t('media.download.failed')));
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
  const { t, translate } = useLiveI18n();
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
    const changePlayback = async () => {
      try {
        await onPlaybackChange(card, !playing);
      } catch (error) {
        if (!isCurrent()) return;
        runtimeLogger.error('切换音频播放失败:', error);
        const fallback = translate(playing ? 'media.playback.pauseFailed' : 'media.playback.playFailed');
        Toast.error(localizeApiError(error, translate, fallback));
      }
    };
    const items: ViewerMenuItem[] = [
      { key: playing ? 'pause' : 'play', label: t(playing ? 'media.playback.pause' : 'media.playback.play'), onClick: changePlayback },
      { key: 'audio-divider', type: 'divider' },
      { key: 'download', label: t('media.download.audio'), onClick: () => downloadAudio(card, libraryId, isCurrent, translate) },
      { key: 'locate', label: t('tags.results.reveal'), onClick: () => locateNodeInDirectoryTree({ libraryId, nodeId: card.id }) },
      ...fileLabelMenuItems(libraryId, card.id, card.title),
      { key: 'properties', label: t('files.menu.properties'), onClick: async () => { await showNodeProperties({ id: card.id, label: card.title }); } },
    ];
    openMenu(event, items, position);
  }, [enabled, fileLabelMenuItems, isPlaying, libraryId, onPlaybackChange, openMenu, showNodeProperties, t, translate]);

  return { open, close: closeMenu, fallback };
}

import { activityMenuItems, type ActivitySummary } from '@/features/personal-activity';
import { useCallback, useLayoutEffect, useRef, type MouseEvent } from 'react';
import { Toast } from '@douyinfe/semi-ui';
import { useViewerContextMenu } from '@/components/ui/context-menu/viewer-context-menu';
import { buildViewerNodeMenu } from '@/features/file-viewer/viewer-node-menu';
import { useLibraryDownload } from '@/features/file-explorer/hooks/useLibraryDownload';
import { useNodePropertiesOverlay } from '@/features/file-explorer/hooks/useNodePropertiesOverlay';
import { locateNodeInDirectoryTree } from '@/features/file-explorer/services/tree-locate';
import { useFileLabelMenuItems } from '@/features/file-labels/hooks/useFileLabelMenuItems';
import { localizeApiError } from '@/service/request/localize-api-error';
import { useLiveI18n } from '@/shared/i18n/react';
import { runtimeLogger } from '@/utils/runtimeLogger';
import type { AudioArchiveCard } from './audio-viewer-content';

export function useAudioCardMenu({
  enabled,
  resourceScope,
  summaries,
  libraryId,
  isPlaying,
  onPlaybackChange,
}: {
  enabled: boolean;
  resourceScope: object;
  summaries?: ReadonlyMap<number, ActivitySummary>;
  libraryId: number | null;
  isPlaying: (card: AudioArchiveCard) => boolean;
  onPlaybackChange: (card: AudioArchiveCard, playing: boolean) => void | Promise<void>;
}) {
  const { t, translate } = useLiveI18n();
  const { showNodeProperties } = useNodePropertiesOverlay({ libraryId });
  const fileLabelMenuItems = useFileLabelMenuItems();
  const { openMenu, closeMenu, fallback } = useViewerContextMenu(enabled, resourceScope, libraryId);
  const download = useLibraryDownload(enabled, libraryId, resourceScope);
  const scope = useRef(0);

  useLayoutEffect(() => () => {
    scope.current += 1;
  }, [enabled, libraryId, resourceScope]);

  const open = useCallback((event: MouseEvent, card: AudioArchiveCard, source: 'row' | 'player' = 'row') => {
    if (!enabled || !libraryId || !Number.isSafeInteger(card.id) || card.id <= 0) {
      event.preventDefault();
      event.stopPropagation();
      return;
    }

    const downloadTrack = () => download({ id: card.mediaNodeId || card.id, type: 'file' });
    if (source === 'player') {
      openMenu(event, buildViewerNodeMenu(t, { download: downloadTrack }));
      return;
    }

    const openedScope = scope.current;
    const isCurrent = () => scope.current === openedScope;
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
    const playbackAction = playing ? 'pause' : 'play';
    openMenu(event, buildViewerNodeMenu(t, {
      primary: [{
        key: playbackAction, label: t(playing ? 'media.playback.pause' : 'media.playback.play'),
        actionIcon: playbackAction, onClick: changePlayback,
      }],
      properties: { key: 'properties', onClick: async () => { await showNodeProperties({ id: card.id, label: card.sourceTitle ?? card.title }); } },
      locate: { key: 'locate', onClick: () => locateNodeInDirectoryTree({ libraryId, nodeId: card.id }) },
      download: downloadTrack,
      labels: fileLabelMenuItems(libraryId, card.id, card.sourceTitle ?? card.title),
      activity: summaries && activityMenuItems(libraryId, card.id, summaries.get(card.id), t),
    }));
  }, [download, enabled, fileLabelMenuItems, summaries, isPlaying, libraryId, onPlaybackChange, openMenu, showNodeProperties, t, translate]);

  return { open, close: closeMenu, fallback };
}

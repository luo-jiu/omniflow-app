import { useCallback, useEffect, useRef } from 'react';
import { useViewerTranslator } from '@/features/file-viewer/components/useViewerTranslator';
import { localizeApiError } from '@/service/request/localize-api-error';
import type { MediaActivitySource } from '@/features/file-viewer/services/media-activity';
import { loadMediaResume, type MediaPosition } from '@/features/file-viewer/services/media-resume';
import { Toast } from '@douyinfe/semi-ui';
import { getFileLink } from '@/features/file-explorer/services/file.api';
import { runtimeLogger } from '@/utils/runtimeLogger';
import type { AudioTrackPresentation, GlobalAudioPlayer } from '@/features/file-viewer/services/global-audio-player';
import { AUDIO_LINK_EXPIRY_MINUTES, type AudioArchiveCard } from './audio-viewer-content';

export function audioActivitySource(libraryId: number | null, card: AudioArchiveCard): MediaActivitySource | undefined {
  if (!libraryId) return;
  return { libraryId, itemId: card.mediaNodeId || card.id, workId: card.id, kind: 'audio', totalItems: 1 };
}

interface UseAudioCardPlaybackOptions {
  restorePosition: GlobalAudioPlayer['restorePosition'];
  presentation?: AudioTrackPresentation;
  audioOwnerKey: string | null;
  bareAudioMode: boolean;
  beginPlaybackRequest: () => number;
  cancelPlaybackRequest: (playbackRequestId: number) => boolean;
  ensureSource: (
    url: string,
    trackName?: string | null,
    thumbnailUrl?: string | null,
    sourceNodeId?: number | null,
    playbackRequestId?: number,
    presentation?: AudioTrackPresentation,
  ) => boolean;
  fileUrl: string;
  getEndedSerial: () => number;
  libraryId: number | null;
  isPlaybackRequestCurrent: (playbackRequestId: number) => boolean;
  onPendingChange: (pending: boolean) => void;
  onStarted: (payload: {
    card: AudioArchiveCard;
    endedSerial: number;
    url: string;
    automatic: boolean;
  }) => void;
  play: (playbackRequestId?: number) => Promise<boolean>;
  seekTo: (time: number) => void;
}

export function useAudioCardPlayback({
  audioOwnerKey,
  restorePosition,
  presentation,
  bareAudioMode,
  beginPlaybackRequest,
  cancelPlaybackRequest,
  ensureSource,
  fileUrl,
  getEndedSerial,
  libraryId,
  isPlaybackRequestCurrent,
  onPendingChange,
  onStarted,
  play,
  seekTo,
}: UseAudioCardPlaybackOptions) {
  const { translate } = useViewerTranslator();
  const activeRequestIdRef = useRef<number | null>(null);

  const cancelPendingPlayback = useCallback(() => {
    const requestId = activeRequestIdRef.current;
    activeRequestIdRef.current = null;
    if (requestId !== null) {
      cancelPlaybackRequest(requestId);
      onPendingChange(false);
    }
  }, [cancelPlaybackRequest, onPendingChange]);

  useEffect(() => cancelPendingPlayback, [
    audioOwnerKey,
    cancelPendingPlayback,
    fileUrl,
    libraryId,
  ]);

  const playCard = useCallback(async (
    card: AudioArchiveCard,
    options: { restart?: boolean; automatic?: boolean; locate?: MediaPosition } = {},
  ): Promise<boolean> => {
    if (!libraryId || !audioOwnerKey) {
      Toast.error(translate('activity-media.playFailed'));
      return false;
    }
    const requestId = beginPlaybackRequest();
    const resume = new AbortController();
    activeRequestIdRef.current = requestId;
    onPendingChange(true);

    try {
      const activity = audioActivitySource(libraryId, card);
      const restart = options.restart || options.automatic;
      const [nextUrl, position] = await Promise.all([
        bareAudioMode ? fileUrl : getFileLink(card.mediaNodeId || card.id, libraryId, AUDIO_LINK_EXPIRY_MINUTES),
        options.locate ?? (restart ? undefined : loadMediaResume(activity, 'work', resume)),
      ]);
      if (!nextUrl) throw new Error(translate('media.download.fileLinkMissing'));
      if (!isPlaybackRequestCurrent(requestId)) return false;

      const claimed = ensureSource(
        nextUrl,
        card.title,
        card.coverUrl ?? null,
        card.mediaNodeId || card.id,
        requestId,
        {
          ...presentation, activity, artist: card.artist, album: card.album ?? presentation?.album,
          cardNodeId: card.id, coverNodeId: card.coverNodeId,
        },
      );
      if (!claimed) return false;
      if (position) {
        const status = await restorePosition(requestId, position, !!options.locate);
        if (status === 'stale') return false;
        if (status === 'invalid' && options.locate) {
          Toast.error(translate('activity-media.unavailable'));
          return false;
        }
      } else if (restart) seekTo(0);
      if (options.locate === undefined) {
        const started = await play(requestId);
        if (!started || !isPlaybackRequestCurrent(requestId)) return false;
      }

      onStarted({
        card,
        endedSerial: getEndedSerial(),
        url: nextUrl,
        automatic: options.automatic === true,
      });
      return true;
    } catch (error: any) {
      if (!isPlaybackRequestCurrent(requestId)) return false;
      runtimeLogger.error('播放音频失败:', error);
      Toast.error(localizeApiError(error, translate, translate('activity-media.playFailed')));
      return false;
    } finally {
      resume.abort();
      if (activeRequestIdRef.current === requestId) {
        activeRequestIdRef.current = null;
        onPendingChange(false);
      }
    }
  }, [
    audioOwnerKey,
    bareAudioMode,
    beginPlaybackRequest,
    ensureSource,
    fileUrl,
    getEndedSerial,
    libraryId,
    isPlaybackRequestCurrent,
    onPendingChange,
    onStarted,
    play,
    presentation,
    restorePosition,
    seekTo,
    translate,
  ]);

  return {
    cancelPendingPlayback,
    playCard,
  };
}

import { useCallback, useEffect, useRef } from 'react';
import { Toast } from '@douyinfe/semi-ui';
import { getFileLink } from '@/features/file-explorer/services/file.api';
import { runtimeLogger } from '@/utils/runtimeLogger';
import type { AudioTrackPresentation } from '@/features/file-viewer/services/global-audio-player';
import { AUDIO_LINK_EXPIRY_MINUTES, type AudioArchiveCard } from './audio-viewer-content';

interface UseAudioCardPlaybackOptions {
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
    options: { restart?: boolean; automatic?: boolean } = {},
  ): Promise<boolean> => {
    if (!libraryId || !audioOwnerKey) {
      Toast.error('当前库参数异常');
      return false;
    }
    const requestId = beginPlaybackRequest();
    activeRequestIdRef.current = requestId;
    onPendingChange(true);

    try {
      const nextUrl = bareAudioMode
        ? fileUrl
        : await getFileLink(card.mediaNodeId || card.id, libraryId, AUDIO_LINK_EXPIRY_MINUTES);
      if (!nextUrl) throw new Error('未获取到音频访问链接');
      if (!isPlaybackRequestCurrent(requestId)) return false;

      const claimed = ensureSource(
        nextUrl,
        card.title,
        card.coverUrl ?? null,
        card.mediaNodeId || card.id,
        requestId,
        {
          ...presentation, artist: card.artist, album: card.album ?? presentation?.album,
          cardNodeId: card.id, coverNodeId: card.coverNodeId,
        },
      );
      if (!claimed) return false;
      if (options.restart) seekTo(0);
      const started = await play(requestId);
      if (!started || !isPlaybackRequestCurrent(requestId)) return false;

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
      Toast.error(error?.message || '播放音频失败');
      return false;
    } finally {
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
    seekTo,
  ]);

  const restartCard = useCallback((card: AudioArchiveCard) => (
    playCard(card, { restart: true })
  ), [playCard]);

  return {
    cancelPendingPlayback,
    playCard,
    restartCard,
  };
}

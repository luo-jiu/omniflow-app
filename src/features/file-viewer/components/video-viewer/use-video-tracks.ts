import { useCallback, useEffect, useState } from 'react';
import type { VideoTrackInfo } from '@/shared/video-tracks';
import { isLocalFileUrl } from '@/shared/local-file-preview';
import { openCompatibleVideoAudio, probeVideoTracks } from '../../services/video-tracks';

interface Discovery {
  url: string;
  libraryId: number | null;
  info: VideoTrackInfo | null;
}

export function useVideoTracks(url: string, fileName: string | null | undefined, libraryId: number | null) {
  const [result, setResult] = useState<Discovery>();
  // Archive and folder tabs can carry a display title and an opaque content
  // URL. Only direct local previews reliably expose the original extension.
  const local = isLocalFileUrl(url) && /\.(?:mkv|webm|mp4|m4v|mov)$/i.test(fileName ?? '');
  const enabled = (local || (!!libraryId && /^https?:\/\//i.test(url)))
    && typeof window !== 'undefined' && !!window.electronAPI?.readVideoTrack;
  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    const publish = (info: VideoTrackInfo | null) => {
      if (!controller.signal.aborted) setResult({ url, libraryId, info });
    };
    void probeVideoTracks(url, libraryId, controller.signal).then(publish, () => publish(null));
    return () => controller.abort();
  }, [enabled, url, libraryId]);
  const current = enabled && result?.url === url && result.libraryId === libraryId ? result : undefined;
  const video = current?.info?.video;
  const audio = current?.info?.audio;
  const openStream = useCallback((source: string, start: number, signal: AbortSignal, sessionId: string) => {
    if (!audio || source !== url) return Promise.reject(new Error('Video source changed'));
    return openCompatibleVideoAudio(source, libraryId, audio.index, start, signal, sessionId);
  }, [audio, libraryId, url]);
  return {
    videoCodec: video?.codec || undefined,
    frameRate: video?.frameRate,
    audioCodec: audio?.codec,
    audioChannels: audio?.channels || undefined,
    openStream,
    embeddedTracks: current?.info?.subtitles,
    embeddedLoading: enabled && !current,
    embeddedError: current?.info === null,
  };
}

import { useEffect, useState, type RefObject } from 'react';
import { attachCompatibleVideoAudio } from '../../services/compatible-video-audio';
import { releaseVideoAudioSession } from '../../services/video-tracks';

export function useCompatibleVideoAudio(
  videoRef: RefObject<HTMLVideoElement>,
  url: string,
  audioCodec: string | null | undefined,
  openStream: (source: string, start: number, signal: AbortSignal, sessionId: string) => Promise<string>,
  videoElementKey: string,
) {
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    setFailed(false);
    const video = videoRef.current;
    if (!video) return;
    let sessionId: string | undefined;
    return attachCompatibleVideoAudio(video, videoElementKey, url, audioCodec,
      (source, start, signal) => openStream(source, start, signal, sessionId ??= crypto.randomUUID()),
      setFailed, () => { if (sessionId) releaseVideoAudioSession(sessionId); });
  }, [videoRef, url, audioCodec, openStream, videoElementKey]);
  return failed;
}

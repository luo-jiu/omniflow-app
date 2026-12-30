import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { runtimeLogger } from '@/utils/runtimeLogger';

interface VideoStartOptions {
  videoRef: RefObject<HTMLVideoElement>;
  url: string;
  autoPlay: boolean;
  locating: boolean;
  beginPlaybackTask: () => () => void;
  prepare: (signal: AbortSignal) => Promise<void> | undefined;
  onStart: () => void;
}

/** Automatic and explicit play must both start on the restored frame. The
 * user can cancel the pending intent before the media element starts. */
export function useVideoStart({
  videoRef, url, autoPlay, locating, beginPlaybackTask, prepare, onStart,
}: VideoStartOptions) {
  const pending = useRef<(() => void) | null>(null);
  const [starting, setStarting] = useState(false);
  const start = useCallback((automatic: boolean) => {
    const video = videoRef.current;
    if (!video || video.error || !video.paused || locating || pending.current) return;
    const finish = beginPlaybackTask();
    const controller = new AbortController();
    let timer: number | undefined;
    const removeReadyListeners = () => {
      video.removeEventListener('loadedmetadata', play);
      video.removeEventListener('canplay', play);
    };
    const stop = () => {
      if (controller.signal.aborted) return;
      controller.abort();
      if (timer !== undefined) window.clearTimeout(timer);
      removeReadyListeners();
      video.removeEventListener('error', stop);
      video.removeEventListener('abort', onAbort);
      video.removeEventListener('pause', stop);
      pending.current = null;
      setStarting(false);
      finish();
    };
    const onAbort = () => {
      // Replacing src can queue an abort from the old request after load().
      if (video.networkState !== HTMLMediaElement.NETWORK_LOADING || video.error) stop();
    };
    const play = async () => {
      removeReadyListeners();
      try {
        const waiting = prepare(controller.signal);
        if (waiting) await waiting;
        if (controller.signal.aborted || !video.paused || video.error || video.getAttribute('src') !== url) return;
        onStart();
        await video.play();
      } catch (error) {
        if (!controller.signal.aborted) runtimeLogger.warn('视频起播失败:', error);
      } finally {
        stop();
      }
    };
    pending.current = stop;
    setStarting(true);
    video.addEventListener('error', stop);
    video.addEventListener('abort', onAbort);
    video.addEventListener('pause', stop);
    if (!automatic) {
      void play();
    } else if (video.readyState >= HTMLMediaElement.HAVE_METADATA) {
      timer = window.setTimeout(play, 0);
    } else {
      // A metadata-only preload may never reach canplay until play() runs.
      video.addEventListener('loadedmetadata', play);
      video.addEventListener('canplay', play);
    }
  }, [beginPlaybackTask, locating, onStart, prepare, url, videoRef]);

  useEffect(() => {
    if (autoPlay) start(true);
    return () => pending.current?.();
  }, [autoPlay, start]);

  const playOrCancel = useCallback(() => {
    if (pending.current) pending.current();
    else start(false);
  }, [start]);
  return { starting, playOrCancel };
}

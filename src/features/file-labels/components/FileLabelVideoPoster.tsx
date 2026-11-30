import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import type { VideoSourceUpdate, useFileLabelVideoSources } from '../hooks/useFileLabelVideoSources';

type VideoSources = NonNullable<ReturnType<typeof useFileLabelVideoSources>>;
type PosterUpdate = { sources: VideoSources; key: string; value: VideoSourceUpdate };

export function FileLabelVideoPoster({ nodeId, updatedAt, sources, fallback }: {
  nodeId: number;
  updatedAt?: string;
  sources: ReturnType<typeof useFileLabelVideoSources>;
  fallback: ReactNode;
}) {
  const slot = useRef<HTMLSpanElement>(null);
  const key = JSON.stringify([nodeId, updatedAt]);
  const [update, setUpdate] = useState<PosterUpdate>();
  const source = update && update.sources === sources && update.key === key ? update.value : undefined;
  const url = source?.url;
  useLayoutEffect(() => {
    setUpdate(undefined);
    if (slot.current && sources) {
      return sources.observe(slot.current, nodeId, value => setUpdate({ sources, key, value }), key);
    }
  }, [sources, nodeId, key]);

  useEffect(() => {
    const target = slot.current;
    if (!url || !target || !sources) return;
    let settled = false;
    const video = document.createElement('video');
    video.muted = true;
    video.preload = 'metadata';
    video.onloadedmetadata = () => {
      if (Number.isFinite(video.duration) && video.duration > 0) {
        try { video.currentTime = Math.min(0.2, video.duration / 2); } catch { /* Use the first available frame. */ }
      }
    };
    const failed = () => {
      if (settled) return;
      settled = true;
      sources.frameSettled(target);
      setUpdate(undefined);
    };
    const capture = () => {
      if (settled || video.seeking || !video.videoWidth || !video.videoHeight) return;
      const poster = document.createElement('canvas');
      const scale = 40 / Math.max(video.videoWidth, video.videoHeight);
      poster.width = Math.max(1, Math.round(video.videoWidth * scale));
      poster.height = Math.max(1, Math.round(video.videoHeight * scale));
      const context = poster.getContext('2d');
      if (!context) return failed();
      try {
        context.drawImage(video, 0, 0, poster.width, poster.height);
      } catch { return failed(); }
      settled = true;
      sources.cachePoster(target, poster);
    };
    video.onloadeddata = video.onseeked = capture;
    video.onerror = failed;
    video.src = url;
    return () => {
      settled = true;
      video.onloadedmetadata = video.onloadeddata = video.onseeked = video.onerror = null;
      video.removeAttribute('src');
      video.load();
    };
  }, [url, sources, key]);

  const poster = source ? source.poster : sources?.getPoster(key);
  const paint = useCallback((canvas: HTMLCanvasElement | null) => {
    if (canvas && poster) canvas.getContext('2d')?.drawImage(poster, 0, 0);
  }, [poster]);
  return <span ref={slot} className="file-label-video-poster">
    {poster ? <canvas ref={paint} width={poster.width} height={poster.height} /> : fallback}
  </span>;
}

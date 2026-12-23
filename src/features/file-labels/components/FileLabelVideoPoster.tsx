import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import type { VideoSourceUpdate, useFileLabelVideoSources } from '../hooks/useFileLabelVideoSources';
import { captureVideoPoster, type VideoPosterVariant } from '../services/capture-video-poster';

type VideoSources = NonNullable<ReturnType<typeof useFileLabelVideoSources>>;
type PosterUpdate = { sources: VideoSources; key: string; value: VideoSourceUpdate };

export function FileLabelVideoPoster({ nodeId, updatedAt, sources, fallback, variant = 'list' }: {
  nodeId: number;
  updatedAt?: string;
  sources: ReturnType<typeof useFileLabelVideoSources>;
  fallback: ReactNode;
  variant?: VideoPosterVariant;
}) {
  const slot = useRef<HTMLSpanElement>(null);
  const key = JSON.stringify([nodeId, updatedAt, variant]);
  const [update, setUpdate] = useState<PosterUpdate>();
  const source = update && update.sources === sources && update.key === key ? update.value : undefined;
  const url = source?.url;
  useLayoutEffect(() => {
    setUpdate(undefined);
    if (slot.current && sources) {
      return sources.observe(slot.current, nodeId, value => setUpdate({ sources, key, value }), { posterKey: key });
    }
  }, [sources, nodeId, key]);

  useEffect(() => {
    const target = slot.current;
    if (!url || !target || !sources) return;
    return captureVideoPoster(url, variant, poster => {
      if (poster) return sources.cachePoster(target, poster);
      sources.frameSettled(target);
      setUpdate(undefined);
    });
  }, [url, sources, key, variant]);

  const poster = source ? source.poster : sources?.getPoster(key);
  const paint = useCallback((canvas: HTMLCanvasElement | null) => {
    if (canvas && poster) canvas.getContext('2d')?.drawImage(poster, 0, 0);
  }, [poster]);
  return <span ref={slot} className="file-label-video-poster">
    {poster ? <canvas ref={paint} width={poster.width} height={poster.height} /> : fallback}
  </span>;
}

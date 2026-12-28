import { useEffect, useState, type RefObject } from 'react';

const empty = { duration: 0, width: 0, height: 0 };

/** A pooled player can already have metadata on mount, or still belong to the previous episode. */
export function useVideoMetadata(ref: RefObject<HTMLVideoElement>, url: string) {
  const [metadata, setMetadata] = useState<typeof empty & { url: string }>();
  useEffect(() => {
    const video = ref.current;
    if (!video) return;
    const read = () => {
      if (video.getAttribute('src') !== url || video.readyState < HTMLMediaElement.HAVE_METADATA) {
        setMetadata(undefined);
        return;
      }
      const duration = Number.isFinite(video.duration) ? video.duration : 0;
      const width = video.videoWidth || 0;
      const height = video.videoHeight || 0;
      setMetadata(previous => previous?.url === url && previous.duration === duration
        && previous.width === width && previous.height === height ? previous : { url, duration, width, height });
    };
    const events = ['loadedmetadata', 'durationchange', 'resize', 'emptied'];
    events.forEach(name => video.addEventListener(name, read));
    read();
    return () => events.forEach(name => video.removeEventListener(name, read));
  }, [ref, url]);
  return metadata?.url === url ? metadata : empty;
}

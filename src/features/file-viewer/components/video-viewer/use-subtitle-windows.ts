import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { loadEmbeddedSubtitle } from '../../services/video-tracks';
import { parseTimedText, type TimedTextCue } from '../../timed-text/subtitle';

interface Options {
  url: string;
  libraryId: number | null;
  currentTime: number;
  enabled: boolean;
  sourceId: string | null;
  pending: string | null;
}

// Overlap both ends. A cue may start before a seek, and the previous window
// must still cover playback while the next HTTP range is being demuxed.
const STEP = 45;
function subtitleRange(page: number) {
  const start = Math.max(0, page * STEP - 15);
  return { start, duration: (page + 1) * STEP + 12 - start };
}

interface Segment {
  session: object;
  index: number;
  page: number;
  cues: TimedTextCue[];
}

export function useSubtitleWindows({ url, libraryId, currentTime, enabled, sourceId, pending }: Options) {
  const session = useMemo(() => ({ url, libraryId }), [url, libraryId]);
  const page = Number.isFinite(currentTime) ? Math.max(0, Math.floor(currentTime / STEP)) : 0;
  const latestPage = useRef(page);
  latestPage.current = page;
  const [segment, setSegment] = useState<Segment>();
  const [error, setError] = useState(false);
  const index = sourceId?.startsWith('embedded:') ? Number(sourceId.slice(9)) : null;
  const current = segment?.session === session && segment.index === index ? segment : undefined;

  const readTrack = useCallback(async (track: number, signal: AbortSignal) => {
    const at = latestPage.current;
    const raw = await loadEmbeddedSubtitle(session.url, track, signal, session.libraryId, subtitleRange(at));
    signal.throwIfAborted();
    setSegment({ session, index: track, page: at, cues: parseTimedText(raw) });
    setError(false);
    return raw;
  }, [session]);

  useEffect(() => {
    setError(false);
    if (pending || !enabled || index === null || current?.page === page) return;
    const controller = new AbortController();
    void readTrack(index, controller.signal).catch(() => {
      if (!controller.signal.aborted) setError(true);
    });
    return () => controller.abort();
  }, [current?.page, enabled, index, page, pending, readTrack]);

  return { readTrack, cues: current?.cues ?? null, error };
}

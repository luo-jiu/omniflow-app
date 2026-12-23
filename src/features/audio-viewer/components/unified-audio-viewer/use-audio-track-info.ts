import { useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { getFileLink } from '@/features/file-explorer/services/file.api';
import { observeFileLabelNodes } from '@/features/file-labels/services/observe-file-label-nodes';
import type { AudioLyricsReader } from '@/features/file-viewer/services/audio-lyrics';
import { useI18n } from '@/shared/i18n/react';
import { readAudioMetadata, type AudioMetadata } from '../../services/audio-metadata';
import { loadAudioMetadataDuration, normalizeAudioDuration } from './audio-duration';
import { cleanAudioField, describeAudioCard, type AudioTrackInfo } from './audio-track-info';
import { AUDIO_LINK_EXPIRY_MINUTES, type AudioArchiveCard } from './audio-viewer-content';

interface Options {
  cards: AudioArchiveCard[];
  current?: AudioArchiveCard;
  active: boolean;
  showList: boolean;
  viewport: RefObject<HTMLElement>;
  libraryId: number | null;
  directUrl?: string;
  scope: string;
  lyricsReader?: AudioLyricsReader;
  lyricMetadata?: AudioMetadata;
  mediaFileName?: string;
  subtitleFileName?: string;
}

type Details = AudioTrackInfo & { loaded?: boolean };

function readCompanion(reader: AudioLyricsReader, card: AudioArchiveCard, signal: AbortSignal) {
  return new Promise<AudioTrackInfo>(resolve => {
    const stop = reader.subscribe(card.id, card.mediaNodeId, lyrics => {
      stop();
      signal.removeEventListener('abort', abort);
      resolve({ lyrics: lyrics.metadata, mediaFileName: lyrics.mediaFileName, subtitleFileName: lyrics.fileName });
    });
    function abort() { stop(); resolve({}); }
    signal.addEventListener('abort', abort, { once: true });
  });
}

export function useAudioTrackInfo({
  cards, current, active, showList, viewport, libraryId, directUrl, scope,
  lyricsReader, lyricMetadata, mediaFileName, subtitleFileName,
}: Options) {
  const { locale } = useI18n();
  const [nearby, setNearby] = useState<readonly number[]>([]);
  const [loadedScope, setLoadedScope] = useState(scope);
  const [details, setDetails] = useState(() => new Map<number, Details>());
  const jobs = useRef(new Map<number, AbortController>());
  const currentId = current?.id;
  useEffect(() => {
    setLoadedScope(scope);
    setDetails(new Map());
    const running = jobs.current;
    return () => {
      running.forEach(job => job.abort());
      running.clear();
    };
  }, [scope]);

  useEffect(() => {
    if (showList && viewport.current?.ownerDocument) return observeFileLabelNodes(viewport.current, setNearby);
    setNearby([]);
  }, [showList, viewport]);

  // Keep just the credits when changing tracks. The lyrics reader owns the timed text.
  useEffect(() => {
    if (!currentId || (!mediaFileName && !lyricMetadata && !subtitleFileName)) return;
    setDetails(previous => new Map(previous).set(currentId, {
      ...previous.get(currentId), lyrics: lyricMetadata, mediaFileName, subtitleFileName,
    }));
  }, [currentId, lyricMetadata, mediaFileName, subtitleFileName]);

  const targets = useMemo(() => {
    if (!active) return [];
    const ids = new Set(nearby);
    const rows = cards.filter(card => card.id !== currentId && ids.has(card.id));
    return current ? [current, ...rows] : rows;
  }, [active, cards, current, currentId, nearby]);

  useEffect(() => {
    const running = jobs.current;
    for (const [id, job] of running) {
      // Keep the slot until React has committed the result, including between batched updates.
      if (!details.get(id)?.loaded) {
        if (targets.some(card => card.id === id)) continue;
        job.abort();
      }
      running.delete(id);
    }
    if (!libraryId || loadedScope !== scope) return;
    for (const card of targets) {
      if (running.size >= 4) break;
      const { id, mediaNodeId } = card;
      if (running.has(id) || details.get(id)?.loaded) continue;
      const controller = new AbortController();
      const { signal } = controller;
      running.set(id, controller);
      const save = (patch: Details) => {
        if (!signal.aborted) setDetails(previous => new Map(previous).set(id, { ...previous.get(id), ...patch }));
      };
      const load = async () => {
        // Share the link with the existing duration probe. Neither read owns playback.
        const url = directUrl || await getFileLink(mediaNodeId, libraryId, AUDIO_LINK_EXPIRY_MINUTES).catch(() => null);
        if (signal.aborted) return;
        const duration = url && normalizeAudioDuration(card.durationSeconds) === null
          ? loadAudioMetadataDuration(url, { signal }).then(durationSeconds => save({ durationSeconds })) : undefined;
        const embedded = url ? await readAudioMetadata(url, signal) : {};
        save({ embedded });
        const needsLyrics = !cleanAudioField(embedded.artist)
          || (card.subtitleCount > 0 && (!cleanAudioField(embedded.title) || !cleanAudioField(embedded.album)));
        if (!signal.aborted && id !== mediaNodeId && lyricsReader && needsLyrics) {
          save(await readCompanion(lyricsReader, card, signal));
        }
        await duration;
      };
      void load().catch(() => { /* Keep the file name when optional metadata is unavailable. */ }).finally(() => {
        save({ loaded: true });
      });
    }
  }, [targets, details, directUrl, libraryId, lyricsReader, loadedScope, scope]);

  return useMemo(() => cards.map(card => describeAudioCard(card, details.get(card.id), locale)), [cards, details, locale]);
}

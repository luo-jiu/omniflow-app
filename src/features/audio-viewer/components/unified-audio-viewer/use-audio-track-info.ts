import { useCallback, useEffect, useMemo, useState } from 'react';
import { getFileLink } from '@/features/file-explorer/services/file.api';
import { useI18n } from '@/shared/i18n/react';
import { readAudioMetadata, type AudioMetadata } from '../../services/audio-metadata';
import { loadAudioMetadataDuration, normalizeAudioDuration } from './audio-duration';
import { describeAudioCard, type AudioTrackInfo } from './audio-track-info';
import { AUDIO_LINK_EXPIRY_MINUTES, type AudioArchiveCard } from './audio-viewer-content';

interface Options {
  cards: AudioArchiveCard[];
  current?: AudioArchiveCard;
  active: boolean;
  libraryId: number | null;
  directUrl?: string;
  scope: string;
  lyricMetadata?: AudioMetadata;
  mediaFileName?: string;
  subtitleFileName?: string;
}

type Details = AudioTrackInfo & { loaded?: boolean };

function trackKey(card: AudioArchiveCard) {
  return card.id + '/' + card.mediaNodeId;
}

export function useAudioTrackInfo({
  cards, current, active, libraryId, directUrl, scope, lyricMetadata, mediaFileName, subtitleFileName,
}: Options) {
  const { locale } = useI18n();
  const [cache, setCache] = useState(() => ({ scope, details: new Map<string, Details>() }));
  const details = cache.scope === scope ? cache.details : undefined;
  const key = current && trackKey(current);
  const loaded = key && details?.get(key)?.loaded;
  const mediaNodeId = current?.mediaNodeId;
  const needsDuration = normalizeAudioDuration(current?.durationSeconds) === null;
  const save = useCallback((patch: Details) => {
    if (!key) return;
    setCache(previous => {
      const next = new Map(previous.scope === scope ? previous.details : undefined);
      next.set(key, { ...next.get(key), ...patch });
      return { scope, details: next };
    });
  }, [key, scope]);

  // Reuse the current song's lyric subscription. A list row never opens a file on its own.
  useEffect(() => {
    if (mediaFileName || lyricMetadata || subtitleFileName) {
      save({ lyrics: lyricMetadata, mediaFileName, subtitleFileName });
    }
  }, [lyricMetadata, mediaFileName, save, subtitleFileName]);

  useEffect(() => {
    if (!active || !libraryId || !mediaNodeId || loaded) return;
    const controller = new AbortController();
    const { signal } = controller;
    const load = async () => {
      const url = directUrl || await getFileLink(mediaNodeId, libraryId, AUDIO_LINK_EXPIRY_MINUTES);
      if (!url || signal.aborted) return;
      const duration = needsDuration ? loadAudioMetadataDuration(url, { signal }) : undefined;
      const embedded = await readAudioMetadata(url, signal);
      if (!signal.aborted) save({ embedded });
      const durationSeconds = await duration;
      if (!signal.aborted) save({ durationSeconds, loaded: true });
    };
    void load().catch(() => { /* Keep the file name when optional metadata is unavailable. */ });
    return () => controller.abort();
  }, [active, directUrl, libraryId, loaded, mediaNodeId, needsDuration, save]);

  return useMemo(() => cards.map(card => describeAudioCard(card, details?.get(trackKey(card)), locale)), [cards, details, locale]);
}

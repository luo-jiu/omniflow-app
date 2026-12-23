import { useEffect, useMemo, useState } from 'react';
import type { FileViewerSubtitleSource } from '@/contexts/file-viewer.context';
import { createAudioLyricsReader, type AudioLyrics } from '@/features/file-viewer/services/audio-lyrics';
import { findActiveTimedTextCue } from '@/features/file-viewer/timed-text/subtitle';
import { useI18n } from '@/shared/i18n/react';
import type { AudioViewerMode } from './audio-viewer-content';

interface AudioCardSubtitleOptions {
  cardNodeId: number | null;
  mediaNodeId: number | null;
  currentTime: number;
  folderSubtitleSources: FileViewerSubtitleSource[] | undefined;
  libraryId: number | null;
  resourceKey: string;
  viewerMode: AudioViewerMode;
}

const emptyLyrics: AudioLyrics = { cues: [] };

export function useAudioCardSubtitles({
  cardNodeId,
  mediaNodeId,
  currentTime,
  folderSubtitleSources,
  libraryId,
  resourceKey,
  viewerMode,
}: AudioCardSubtitleOptions) {
  const { t } = useI18n();
  const lyricsReader = useMemo(() => {
    if (!libraryId || viewerMode === 'bare') return undefined;
    return createAudioLyricsReader({
      libraryId, resourceKey, archive: viewerMode === 'archive', folderSubtitleSources,
    });
  }, [folderSubtitleSources, libraryId, resourceKey, viewerMode]);

  const song = useMemo(() => ({ lyricsReader, cardNodeId, mediaNodeId }), [lyricsReader, cardNodeId, mediaNodeId]);
  const [loaded, setLoaded] = useState<{ song: typeof song; lyrics: AudioLyrics }>();
  useEffect(() => {
    if (!song.cardNodeId || !song.mediaNodeId) return;
    return song.lyricsReader?.subscribe(song.cardNodeId, song.mediaNodeId, lyrics => setLoaded({ song, lyrics }));
  }, [song]);
  const lyrics = loaded?.song === song ? loaded.lyrics : emptyLyrics;
  return {
    lyricsReader,
    lyricMetadata: lyrics.metadata,
    mediaFileName: lyrics.mediaFileName,
    activeSubtitleCue: findActiveTimedTextCue(lyrics.cues, currentTime),
    subtitleCues: lyrics.cues,
    subtitleError: lyrics.error ? t(lyrics.error) : null,
    subtitleFileName: lyrics.fileName ?? '',
  };
}

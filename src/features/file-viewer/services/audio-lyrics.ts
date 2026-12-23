import type { FileViewerSubtitleSource } from '@/contexts/file-viewer.context';
import { getChildrenByNodeId } from '@/features/file-explorer/services/file.api';
import { buildFileFullName } from '@/utils/fileTreeSettings';
import { runtimeLogger } from '@/utils/runtimeLogger';
import { orderedLibrarySubtitles, readLibrarySubtitle } from '../timed-text/library-subtitle';
import { parseTimedLyrics, type LyricMetadata, type TimedTextCue } from '../timed-text/subtitle';
import { buildVideoSubtitleSources, type VideoSubtitleSourceNode } from '../utils/video-subtitle-sources';

export interface AudioLyrics {
  cues: TimedTextCue[];
  fileName?: string;
  mediaFileName?: string;
  metadata?: LyricMetadata;
  error?: 'viewer.video.invalidSubtitle' | 'viewer.video.librarySubtitleFailed';
}

interface LyricsOptions {
  libraryId: number;
  resourceKey: string;
  archive: boolean;
  folderSubtitleSources?: FileViewerSubtitleSource[];
}

// Preview and playback share one read per song, including while discovery is pending.
// A background player can keep its subscription after the viewer unmounts.
export function createAudioLyricsReader(options: LyricsOptions) {
  const { libraryId, archive, folderSubtitleSources } = options;
  const songs = new Map<string, { result: Promise<AudioLyrics>; readers: number; controller: AbortController }>();

  async function load(cardId: number, mediaId: number, signal: AbortSignal): Promise<AudioLyrics> {
    let source: FileViewerSubtitleSource | undefined;
    let mediaFileName: string | undefined;
    try {
      if (archive) {
        const children: VideoSubtitleSourceNode[] = await getChildrenByNodeId(cardId, libraryId);
        if (signal.aborted) return { cues: [] };
        const media = children.find(child => child.id === mediaId && child.type === 'file');
        if (media?.name) mediaFileName = buildFileFullName(media.name, media.ext);
        source = buildVideoSubtitleSources(children, libraryId)[0];
      } else {
        source = orderedLibrarySubtitles(folderSubtitleSources)[0];
      }
      if (!source || source.libraryId !== libraryId) return { cues: [], mediaFileName };
      const raw = await readLibrarySubtitle(source);
      if (signal.aborted) return { cues: [] };
      const lyrics = parseTimedLyrics(raw);
      return lyrics.cues.length
        ? { ...lyrics, mediaFileName, fileName: source.fileName }
        : { ...lyrics, mediaFileName, error: 'viewer.video.invalidSubtitle' };
    } catch (error) {
      if (!signal.aborted) runtimeLogger.warn('加载歌曲文件夹歌词失败:', error);
      return { cues: [], mediaFileName, error: source ? 'viewer.video.librarySubtitleFailed' : undefined };
    }
  }

  return {
    libraryId,
    subscribe(cardId: number, mediaId: number, receive: (lyrics: AudioLyrics) => void) {
      if (archive && cardId === mediaId) return () => {};
      const key = JSON.stringify([options.resourceKey, cardId, mediaId]);
      let entry = songs.get(key);
      if (!entry) {
        const controller = new AbortController();
        entry = { result: load(cardId, mediaId, controller.signal), readers: 0, controller };
        songs.set(key, entry);
      }
      entry.readers += 1;
      let active = true;
      void entry.result.then(lyrics => { if (active) receive(lyrics); });
      return () => {
        if (!active) return;
        active = false;
        entry.readers -= 1;
        if (entry.readers === 0) {
          entry.controller.abort();
          songs.delete(key);
        }
      };
    },
  };
}

export type AudioLyricsReader = ReturnType<typeof createAudioLyricsReader>;

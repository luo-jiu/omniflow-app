import type { FileViewerSubtitleSource } from '@/contexts/file-viewer.context';
import { getChildrenByNodeId } from '@/features/file-explorer/services/file.api';
import { runtimeLogger } from '@/utils/runtimeLogger';
import { orderedLibrarySubtitles, readLibrarySubtitle } from '../timed-text/library-subtitle';
import { parseTimedText, type TimedTextCue } from '../timed-text/subtitle';
import { buildVideoSubtitleSources } from '../utils/video-subtitle-sources';

export interface AudioLyrics {
  cues: TimedTextCue[];
  fileName?: string;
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

  async function load(cardId: number, signal: AbortSignal): Promise<AudioLyrics> {
    let source: FileViewerSubtitleSource | undefined;
    try {
      source = archive
        ? buildVideoSubtitleSources(await getChildrenByNodeId(cardId, libraryId), libraryId)[0]
        : orderedLibrarySubtitles(folderSubtitleSources)[0];
      if (!source || source.libraryId !== libraryId || signal.aborted) return { cues: [] };
      const raw = await readLibrarySubtitle(source);
      if (signal.aborted) return { cues: [] };
      const cues = parseTimedText(raw);
      return cues.length ? { cues, fileName: source.fileName } : { cues, error: 'viewer.video.invalidSubtitle' };
    } catch (error) {
      if (!signal.aborted) runtimeLogger.warn('加载歌曲文件夹歌词失败:', error);
      return { cues: [], error: source ? 'viewer.video.librarySubtitleFailed' : undefined };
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
        entry = { result: load(cardId, controller.signal), readers: 0, controller };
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

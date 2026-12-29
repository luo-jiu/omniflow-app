import { useMemo, useState } from 'react';
import type { FileViewerVideoPlaylist } from '@/contexts/file-viewer.context';
import { useActivityJump, type ActivityMark } from '@/features/personal-activity';
import type { MediaActivitySource } from '../../services/media-activity';

// A mark may open the actual media file directly. Keep its original collection
// when the user starts watching after the one-shot jump has been consumed.
export function useVideoActivity(libraryId: number | null, itemId?: number | null, playlist?: FileViewerVideoPlaylist | null, active = true) {
  const jump = useActivityJump(libraryId ?? undefined, itemId ?? undefined);
  const [origin, setOrigin] = useState<MediaActivitySource>();
  const mark = active && jump?.anchor.kind === 'video' && jump.itemId === itemId ? jump : undefined;
  const source = useMemo((): MediaActivitySource | undefined => {
    if (!libraryId || !itemId) return;
    if (mark) return markedSource(libraryId, mark);
    if (origin?.libraryId === libraryId && origin.itemId === itemId) return origin;
    const collection = playlist?.source;
    if (!playlist || !collection || collection.kind !== 'video_archive_collection' || collection.libraryId !== libraryId) {
      return { libraryId, itemId, kind: 'video', workId: itemId, totalItems: 1 };
    }
    const index = playlist.items.findIndex(item => item.nodeId === itemId && item.libraryId === libraryId);
    const totalItems = playlist.total || (!playlist.hasMore ? playlist.items.length : undefined);
    return {
      libraryId, itemId, kind: 'video', workId: collection.nodeId, totalItems,
      index: index >= 0 && totalItems !== 1 ? index + 1 : undefined,
    };
  }, [itemId, libraryId, mark, origin, playlist]);
  const related = useActivityJump(libraryId, source?.workId);
  const episodeMark = active && related?.anchor.kind === 'video' && related.workId === source?.workId
    && related.itemId !== itemId ? related : undefined;
  return { source, mark, episodeMark, setOrigin };
}

function markedSource(libraryId: number, mark: ActivityMark): MediaActivitySource {
  return {
    libraryId, itemId: mark.itemId, workId: mark.workId, kind: 'video', index: mark.anchor.index,
    totalItems: mark.workId === mark.itemId ? 1 : undefined,
  };
}

import type { FileViewerVideoPlaylist, FileViewerVideoPlaylistItem } from '@/contexts/file-viewer.context';
import { fetchArchiveCardsPage, type ArchiveCardDTO } from '@/features/file-explorer/services/file.api';

function mapArchiveCardToPlaylistItem(item: ArchiveCardDTO, libraryId: number): FileViewerVideoPlaylistItem | null {
  if (String(item.cardKind || '').trim().toLowerCase() === 'collection') {
    return null;
  }
  const cardId = Number(item.id);
  const mediaNodeId = Number.isFinite(Number(item.mediaNodeId)) && Number(item.mediaNodeId) > 0
    ? Number(item.mediaNodeId)
    : cardId;
  if (!Number.isFinite(mediaNodeId) || mediaNodeId <= 0 || !Number.isFinite(libraryId) || libraryId <= 0) {
    return null;
  }
  const cardOwnsMediaFolder = mediaNodeId !== cardId;
  return {
    nodeId: mediaNodeId,
    libraryId,
    title: String(item.name || ''),
    sortOrder: Number(item.sortOrder ?? 0),
    durationSeconds: Number(item.durationSeconds ?? 0) > 0 ? Number(item.durationSeconds) : null,
    coverNodeId: item.coverNodeId,
    subtitleCardNodeId: cardOwnsMediaFolder ? cardId : null,
  };
}

export async function extendVideoCollectionPlaylist(playlist: FileViewerVideoPlaylist, isCurrent: () => boolean) {
  const { source } = playlist;
  if (!source || !playlist.hasMore) return playlist;
  const known = new Set(playlist.items.map(item => item.nodeId));
  const items = [...playlist.items];
  let offset = playlist.nextOffset ?? items.length;
  let total = playlist.total;
  let hasMore = true;
  while (hasMore && items.length === playlist.items.length && isCurrent()) {
    const page = await fetchArchiveCardsPage({
      nodeId: source.nodeId, libraryId: source.libraryId, builtInType: 'VIDEO', offset, limit: 80,
    });
    for (const card of page.items) {
      const item = mapArchiveCardToPlaylistItem(card, source.libraryId);
      if (!item || known.has(item.nodeId)) continue;
      known.add(item.nodeId);
      items.push(item);
    }
    const nextOffset = page.offset + page.items.length;
    hasMore = page.hasMore && page.items.length > 0 && nextOffset > offset;
    offset = nextOffset;
    total = page.total;
  }
  return { ...playlist, items, total, nextOffset: offset, hasMore };
}

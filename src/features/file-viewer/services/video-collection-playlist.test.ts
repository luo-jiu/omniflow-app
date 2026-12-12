import { expect, it, vi } from 'vitest';
import type { FileViewerVideoPlaylist } from '@/contexts/file-viewer.context';
import { fetchArchiveCardsPage } from '@/features/file-explorer/services/file.api';
import { extendVideoCollectionPlaylist } from './video-collection-playlist';

vi.mock('@/features/file-explorer/services/file.api', () => ({ fetchArchiveCardsPage: vi.fn() }));

it('finds the next playable episode across collection-only and duplicate rows', async () => {
  const playlist: FileViewerVideoPlaylist = {
    id: 'collection', title: 'Season', items: [{ nodeId: 20, libraryId: 3, title: 'First' }],
    source: { kind: 'video_archive_collection', libraryId: 3, nodeId: 10 }, hasMore: true, nextOffset: 80,
  };
  vi.mocked(fetchArchiveCardsPage)
    .mockResolvedValueOnce({ items: [{ id: 30, name: 'Nested', cardKind: 'collection' }], total: 83, offset: 80, limit: 80, hasMore: true })
    .mockResolvedValueOnce({ items: [{ id: 20, name: 'First' }, { id: 99, name: 'Next', mediaNodeId: 100, coverNodeId: 101 }], total: 83, offset: 81, limit: 80, hasMore: false });
  const next = await extendVideoCollectionPlaylist(playlist, () => true);
  expect(next.items).toEqual([playlist.items[0], expect.objectContaining({ title: 'Next', nodeId: 100, coverNodeId: 101 })]);
  expect(next.hasMore).toBe(false);
  expect(vi.mocked(fetchArchiveCardsPage).mock.calls.map(([request]) => request.offset)).toEqual([80, 81]);
});

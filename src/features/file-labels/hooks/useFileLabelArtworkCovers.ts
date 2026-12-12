import { useMemo, type RefObject } from 'react';
import { useArchiveCoverThumbnails } from '@/features/archive-viewer/hooks/useArchiveCoverThumbnails';
import type { FileLabelResult } from '../services/file-label-results.api';

interface FileLabelArtworkOptions {
  viewportRef: RefObject<HTMLElement | null>;
  libraryId: number | null;
  folderNodeId: number | null;
  accountScope: string | null;
  reloadToken: number;
  active: boolean;
  retainPreviews: boolean;
  nodes?: readonly FileLabelResult[];
  orderedCovers?: ReadonlyMap<number, readonly number[]>;
  cards: readonly { coverNodeId?: number | null }[];
  variant: 'grid' | 'cover';
}

export function useFileLabelArtworkCovers({ nodes, ...options }: FileLabelArtworkOptions) {
  const artworkCovers = useMemo(() => {
    const covers = new Map<number, readonly number[]>();
    for (const node of nodes ?? []) {
      if (node.coverNodeIds?.length && !options.orderedCovers?.has(node.id)) covers.set(node.id, node.coverNodeIds);
    }
    return covers;
  }, [nodes, options.orderedCovers]);
  const { getCover, thumbnailLoadFailed, coverUnavailable } = useArchiveCoverThumbnails({
    ...options, artworkCovers, allowOriginalFallback: false, onlyRenderNearby: true,
  });

  return {
    getCover, thumbnailLoadFailed, coverUnavailable,
    getCoverUrls: (folderId: number) => (artworkCovers.get(folderId) ?? []).flatMap(id => {
      const cover = getCover(id);
      return cover ? [cover.url] : [];
    }),
    coverLoadFailed: (folderId: number, url: string) => {
      const id = artworkCovers.get(folderId)?.find(coverId => getCover(coverId)?.url === url);
      if (id !== undefined) thumbnailLoadFailed(id, url);
    },
  };
}

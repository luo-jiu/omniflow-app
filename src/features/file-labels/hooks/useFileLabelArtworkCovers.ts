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

export function useFileLabelArtworkCovers({ nodes, orderedCovers, ...options }: FileLabelArtworkOptions) {
  // An explicit list (including an empty one) takes precedence in Recent Files.
  const candidates = useMemo(() => {
    const covers = new Map(orderedCovers);
    for (const node of nodes ?? []) {
      if (node.coverNodeIds?.length && !covers.has(node.id)) covers.set(node.id, node.coverNodeIds);
    }
    return covers;
  }, [nodes, orderedCovers]);
  const thumbnails = useArchiveCoverThumbnails({
    ...options, orderedCovers: candidates, allowOriginalFallback: false, onlyRenderNearby: true,
  });

  return {
    ...thumbnails,
    getArtworkCoverId: (folderId: number) => candidates.get(folderId)?.find(id => !thumbnails.coverUnavailable(id)),
  };
}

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
  cards: readonly { coverNodeId?: number | null; coverUpdatedAt?: string }[];
  variant: 'grid' | 'cover';
}

export function useFileLabelArtworkCovers({ nodes, ...options }: FileLabelArtworkOptions) {
  const candidates = useMemo(() => {
    const covers = new Map<number, readonly number[]>();
    for (const node of nodes ?? []) {
      let ids = node.coverNodeIds;
      if (node.type === 'dir' && node.builtInType === 'VIDEO') {
        // An empty preview list is authoritative. Only older servers need a legacy cover.
        ids = node.previewCoverNodeIds ?? (node.previewVideoNodeId ? [] : ids?.slice(0, 1));
      }
      if (ids?.length) covers.set(node.id, ids);
    }
    return covers;
  }, [nodes]);
  const thumbnails = useArchiveCoverThumbnails({
    ...options, orderedCovers: candidates, allowOriginalFallback: false, onlyRenderNearby: options.variant === 'grid',
  });

  return {
    ...thumbnails,
    hasArtworkCover: (nodeId: number) => candidates.has(nodeId),
    getArtworkCoverId: (nodeId: number) => candidates.get(nodeId)?.find(id => !thumbnails.coverUnavailable(id)),
  };
}

import { useCallback, useEffect, useMemo, useState, type RefObject } from 'react';
import { API_CONFIG } from '@/config/api';
import { useImageThumbnails } from '@/features/file-viewer/hooks/use-image-thumbnails';
import { subscribeLibraryFileContentChanged } from '@/features/file-viewer/services/file-content-events';

interface ArchiveCoverThumbnailOptions {
  viewportRef: RefObject<HTMLElement | null>;
  libraryId: number | null;
  accountScope: string | null;
  folderNodeId: number | null;
  reloadToken: number;
  active: boolean;
  cards: readonly { coverNodeId?: number | null }[];
}

const EMPTY_IDS: readonly number[] = [];

export function useArchiveCoverThumbnails({
  viewportRef, libraryId, accountScope, folderNodeId, reloadToken, active, cards,
}: ArchiveCoverThumbnailOptions) {
  const backendScope = API_CONFIG.BASE_URL;
  const scopeKey = JSON.stringify([backendScope, accountScope, libraryId, folderNodeId, reloadToken]);
  const shouldObserve = active && libraryId !== null && folderNodeId !== null;
  const [viewportTargets, setViewportTargets] = useState<{ scopeKey: string; ids: readonly number[] }>();
  const targetIds = shouldObserve && viewportTargets?.scopeKey === scopeKey ? viewportTargets.ids : EMPTY_IDS;
  const { thumbnails, thumbnailLoadFailed: retryCoverAfterError, invalidateThumbnail } = useImageThumbnails({
    scopeKey,
    libraryId,
    targetIds,
    variant: 'cover',
  });

  useEffect(() => {
    const viewport = viewportRef.current;
    if (!shouldObserve) {
      setViewportTargets(undefined);
      return;
    }
    if (!viewport || typeof IntersectionObserver === 'undefined') return;
    const coverCards = viewport.querySelectorAll<HTMLElement>('[data-cover-node-id]');
    const visibleCards = new Set<Element>();
    let observing = true;
    const observer = new IntersectionObserver(entries => {
      if (!observing) return;
      for (const entry of entries) {
        if (entry.isIntersecting) visibleCards.add(entry.target);
        else visibleCards.delete(entry.target);
      }
      const ids = [...new Set(Array.from(visibleCards, card => Number((card as HTMLElement).dataset.coverNodeId)))];
      setViewportTargets(current => (
        current?.scopeKey === scopeKey && current.ids.length === ids.length
        && ids.every((id, index) => current.ids[index] === id) ? current : { scopeKey, ids }
      ));
    }, { root: viewport, rootMargin: '120px 0px' });

    coverCards.forEach(card => observer.observe(card));
    return () => {
      observing = false;
      observer.disconnect();
    };
  }, [cards, scopeKey, shouldObserve, viewportRef]);

  const coverNodeIds = useMemo(() => new Set(cards.map(card => card.coverNodeId)), [cards]);
  useEffect(() => subscribeLibraryFileContentChanged(change => {
    if (change.accountScope === accountScope && change.backendScope === backendScope
      && change.libraryId === libraryId && coverNodeIds.has(change.nodeId)) {
      invalidateThumbnail(change.nodeId);
    }
  }), [accountScope, backendScope, coverNodeIds, invalidateThumbnail, libraryId]);

  const getCover = (nodeId: number | null | undefined) => {
    const thumbnail = nodeId == null ? undefined : thumbnails.get(nodeId);
    return thumbnail?.status === 'ready' ? thumbnail : null;
  };
  const thumbnailLoadFailed = useCallback((nodeId: number | null | undefined, url: string) => {
    if (nodeId != null) retryCoverAfterError(nodeId, url);
  }, [retryCoverAfterError]);

  return { getCover, thumbnailLoadFailed };
}

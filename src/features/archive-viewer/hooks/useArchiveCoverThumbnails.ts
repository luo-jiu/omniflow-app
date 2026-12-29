import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { API_CONFIG } from '@/config/api';
import { useViewerLayoutWindow } from '@/contexts/viewer-input.context';
import { isThumbnailUnavailable, useImageThumbnails } from '@/features/file-viewer/hooks/use-image-thumbnails';
import { subscribeLibraryFileContentChanged } from '@/features/file-viewer/services/file-content-events';

interface ArchiveCoverThumbnailOptions {
  viewportRef: RefObject<HTMLElement | null>;
  libraryId: number | null;
  accountScope: string | null;
  folderNodeId: number | null;
  reloadToken: number;
  active: boolean;
  retainPreviews?: boolean;
  cards: readonly { coverNodeId?: number | null; coverUpdatedAt?: string }[];
  orderedCovers?: ReadonlyMap<number, readonly number[]>;
  allowOriginalFallback?: boolean;
  onlyRenderNearby?: boolean;
  variant?: 'cover' | 'grid';
}

const EMPTY_IDS: readonly number[] = [];

export function useArchiveCoverThumbnails({
  viewportRef, libraryId, accountScope, folderNodeId, reloadToken, active, retainPreviews, cards,
  allowOriginalFallback = true, onlyRenderNearby = false, orderedCovers, variant = 'cover',
}: ArchiveCoverThumbnailOptions) {
  const backendScope = API_CONFIG.BASE_URL;
  const layoutWindow = useViewerLayoutWindow();
  const scopeKey = JSON.stringify([backendScope, accountScope, libraryId, folderNodeId, reloadToken, variant]);
  const shouldObserve = active && libraryId !== null && folderNodeId !== null;
  const [viewportTargets, setViewportTargets] = useState<{ scopeKey: string; ids: readonly number[] }>();
  const keepViewport = shouldObserve || retainPreviews === true;
  const targetIds = keepViewport && viewportTargets?.scopeKey === scopeKey ? viewportTargets.ids : EMPTY_IDS;
  const nearbyIds = useMemo(() => onlyRenderNearby
    ? new Set(orderedCovers ? targetIds.flatMap(id => orderedCovers.get(id) ?? [id]) : targetIds) : null,
  [onlyRenderNearby, orderedCovers, targetIds]);
  const { thumbnails, thumbnailLoadFailed: retryCoverAfterError, invalidateThumbnail } = useImageThumbnails({
    scopeKey,
    libraryId: !active && retainPreviews === false ? null : libraryId,
    targetIds,
    orderedCovers,
    paused: !active,
    variant,
    allowOriginalFallback,
  });

  useLayoutEffect(() => {
    const viewport = viewportRef.current;
    if (!shouldObserve) {
      if (!keepViewport) setViewportTargets(undefined);
      return;
    }
    if (!viewport || typeof layoutWindow.IntersectionObserver === 'undefined') return;
    const selector = orderedCovers?.size ? '[data-cover-node-id], [data-artwork-node-id]' : '[data-cover-node-id]';
    const coverCards = viewport.querySelectorAll<HTMLElement>(selector);
    const visibleCards = new Set<Element>();
    let observing = true;
    const observer = new layoutWindow.IntersectionObserver(entries => {
      if (!observing) return;
      for (const entry of entries) {
        if (entry.isIntersecting) visibleCards.add(entry.target);
        else visibleCards.delete(entry.target);
      }
      const ids = [...new Set(Array.from(visibleCards).flatMap(card => {
        const { artworkNodeId, coverNodeId } = (card as HTMLElement).dataset;
        if (coverNodeId) return [Number(coverNodeId)];
        const nodeId = Number(artworkNodeId);
        return orderedCovers?.has(nodeId) ? [nodeId] : [];
      }))];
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
  }, [cards, keepViewport, layoutWindow, orderedCovers, scopeKey, shouldObserve, viewportRef]);

  const coverNodeIds = useMemo(() => {
    const ids = new Set(cards.map(card => card.coverNodeId));
    orderedCovers?.forEach(covers => covers.forEach(id => ids.add(id)));
    return ids;
  }, [cards, orderedCovers]);
  // A remote edit may keep the same image ID and arrive without a local content event.
  const previousCovers = useRef<{ scopeKey: string; versions: Map<number, string> }>();
  useEffect(() => {
    const previous = previousCovers.current?.scopeKey === scopeKey ? previousCovers.current.versions : undefined;
    const versions = new Map<number, string>();
    for (const { coverNodeId, coverUpdatedAt } of cards) {
      if (coverNodeId == null || !coverUpdatedAt) continue;
      versions.set(coverNodeId, coverUpdatedAt);
      if (previous?.has(coverNodeId) && previous.get(coverNodeId) !== coverUpdatedAt) invalidateThumbnail(coverNodeId);
    }
    previousCovers.current = { scopeKey, versions };
  }, [cards, invalidateThumbnail, scopeKey]);
  useEffect(() => subscribeLibraryFileContentChanged(change => {
    if (change.accountScope === accountScope && change.backendScope === backendScope
      && change.libraryId === libraryId && coverNodeIds.has(change.nodeId)) {
      invalidateThumbnail(change.nodeId);
    }
  }), [accountScope, backendScope, coverNodeIds, invalidateThumbnail, libraryId]);

  const getCover = (nodeId: number | null | undefined) => {
    if (nodeId == null || (nearbyIds && !nearbyIds.has(nodeId))) return null;
    const thumbnail = thumbnails.get(nodeId);
    return thumbnail?.status === 'ready' ? thumbnail : null;
  };
  const thumbnailLoadFailed = useCallback((nodeId: number | null | undefined, url: string) => {
    if (nodeId != null) retryCoverAfterError(nodeId, url);
  }, [retryCoverAfterError]);

  const coverUnavailable = (nodeId: number) => isThumbnailUnavailable(thumbnails.get(nodeId));
  return { getCover, thumbnailLoadFailed, coverUnavailable };
}

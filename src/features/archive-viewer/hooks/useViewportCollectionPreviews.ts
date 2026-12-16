import { useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { runtimeLogger } from '@/utils/runtimeLogger';
import { useViewerLayoutWindow } from '@/contexts/viewer-input.context';

const MAX_PREVIEW_REQUESTS = 3;
const EMPTY_PREVIEWS: ReadonlyMap<number, readonly never[]> = new Map();

interface PreviewRequests {
  started: Set<number>;
  inFlight: number;
  pump?: () => void;
}

export function useViewportCollectionPreviews<T>(
  viewportRef: RefObject<HTMLElement | null>,
  collectionIds: ReadonlySet<number>,
  active: boolean,
  scopeKey: string,
  loadPreview: (id: number, isCurrent: () => boolean) => Promise<readonly T[]>,
) {
  const layoutWindow = useViewerLayoutWindow();
  const requests = useMemo<PreviewRequests>(() => {
    // 换库、切换目录或刷新后重新解析合集封面。
    void scopeKey;
    return { started: new Set(), inFlight: 0 };
  }, [scopeKey]);
  const currentRequests = useRef<PreviewRequests | null>(requests);
  const [previews, setPreviews] = useState<{ requests: PreviewRequests; tiles: ReadonlyMap<number, readonly T[]> }>();

  useLayoutEffect(() => {
    currentRequests.current = requests;
    return () => { currentRequests.current = null; };
  }, [requests]);

  useEffect(() => {
    const viewport = viewportRef.current;
    if (!active || !viewport || collectionIds.size === 0) return;
    if (typeof layoutWindow.IntersectionObserver === 'undefined') return;
    const queue = new Set<number>();
    const isCurrent = () => currentRequests.current === requests;
    const pump = () => {
      for (const id of queue) {
        if (requests.inFlight >= MAX_PREVIEW_REQUESTS || !isCurrent()) break;
        queue.delete(id);
        if (requests.started.has(id)) continue;
        requests.started.add(id);
        requests.inFlight += 1;
        void loadPreview(id, isCurrent).then(tiles => {
          if (tiles.length === 0 || !isCurrent()) return;
          setPreviews(previous => {
            if (!isCurrent()) return previous;
            const next = new Map(previous?.requests === requests ? previous.tiles : EMPTY_PREVIEWS);
            next.set(id, tiles);
            return { requests, tiles: next };
          });
        }).catch(error => {
          if (isCurrent()) runtimeLogger.warn('加载归档合集封面失败:', error);
        }).finally(() => {
          requests.inFlight -= 1;
          requests.pump?.();
        });
      }
    };

    requests.pump = pump;
    let observing = true;
    const observer = new layoutWindow.IntersectionObserver(entries => {
      if (!observing) return;
      for (const entry of entries) {
        const id = Number((entry.target as HTMLElement).dataset.collectionPreviewId);
        if (entry.isIntersecting && collectionIds.has(id) && !requests.started.has(id)) queue.add(id);
        else queue.delete(id);
      }
      pump();
    }, { root: viewport, rootMargin: '120px 0px' });
    viewport.querySelectorAll('[data-collection-preview-id]').forEach(element => observer.observe(element));
    return () => {
      observing = false;
      observer.disconnect();
      requests.pump = undefined;
    };
  }, [active, collectionIds, layoutWindow, loadPreview, requests, viewportRef]);

  const removePreviewTile = (id: number, tile: T) => {
    setPreviews(previous => {
      if (previous?.requests !== requests) return previous;
      const current = previous.tiles.get(id);
      if (!current?.includes(tile)) return previous;
      const next = new Map(previous.tiles);
      const remaining = current.filter(candidate => candidate !== tile);
      if (remaining.length > 0) next.set(id, remaining);
      else next.delete(id);
      return { requests, tiles: next };
    });
  };
  return { previews: previews?.requests === requests ? previews.tiles : EMPTY_PREVIEWS, removePreviewTile };
}

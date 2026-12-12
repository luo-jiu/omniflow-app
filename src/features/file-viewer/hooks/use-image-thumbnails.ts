import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { getFileLink } from '@/features/file-explorer/services/file.api';
import { fetchGalleryThumbnail, type ImageThumbnailVariant } from '@/features/file-viewer/services/gallery-thumbnail.api';

const MAX_REQUESTS = 4;
const MAX_CACHE_ENTRIES = 128;
const MAX_CACHE_BYTES = 12 * 1024 * 1024;

export type ImageThumbnailState =
  | { status: 'ready'; url: string }
  | { status: 'loading' | 'fallback' | 'failed' };

export function isThumbnailUnavailable(thumbnail?: ImageThumbnailState) {
  return thumbnail?.status === 'failed' || thumbnail?.status === 'fallback';
}

interface ImageThumbnailOptions {
  scopeKey: string;
  libraryId: number | null;
  targetIds: readonly number[];
  orderedCovers?: ReadonlyMap<number, readonly number[]>;
  variant?: ImageThumbnailVariant;
  allowOriginalFallback?: boolean;
  paused?: boolean;
}

type ThumbnailEntry =
  | { status: 'queued' | 'loading'; canRetry: boolean }
  | { status: 'ready'; url: string; bytes: number; objectUrl: boolean; canRetry: boolean }
  | { status: 'fallback' | 'failed' };

interface ThumbnailSnapshot {
  scopeKey: string | null;
  libraryId: number | null;
  thumbnails: ReadonlyMap<number, ImageThumbnailState>;
}

const EMPTY_THUMBNAILS: ReadonlyMap<number, ImageThumbnailState> = new Map();

function createThumbnailQueue() {
  const entries = new Map<number, ThumbnailEntry>();
  const inFlight = new Set<{ nodeId: number; generation: number }>();
  const listeners = new Set<() => void>();
  let targets = new Set<number>();
  let scopeKey: string | null = null;
  let libraryId: number | null = null;
  let variant: ImageThumbnailVariant = 'grid';
  let allowOriginalFallback = false;
  let paused = false;
  let generation = 0;
  let dirty = false;
  let snapshot: ThumbnailSnapshot = { scopeKey, libraryId, thumbnails: EMPTY_THUMBNAILS };

  function publish() {
    if (!dirty) return;
    dirty = false;
    const thumbnails = new Map<number, ImageThumbnailState>();
    for (const [nodeId, entry] of entries) {
      thumbnails.set(nodeId, entry.status === 'ready'
        ? { status: 'ready', url: entry.url }
        : { status: entry.status === 'queued' ? 'loading' : entry.status });
    }
    snapshot = { scopeKey, libraryId, thumbnails };
    for (const listener of listeners) listener();
  }

  function remove(nodeId: number) {
    const entry = entries.get(nodeId);
    if (!entry) return;
    if (entry.status === 'ready' && entry.objectUrl) URL.revokeObjectURL(entry.url);
    entries.delete(nodeId);
    dirty = true;
  }

  function setEntry(nodeId: number, entry: ThumbnailEntry) {
    remove(nodeId);
    entries.set(nodeId, entry);
    dirty = true;
  }

  function trimCache() {
    let bytes = 0;
    for (const entry of entries.values()) {
      if (entry.status === 'ready') bytes += entry.bytes;
    }
    for (const [nodeId, entry] of entries) {
      if (entries.size <= MAX_CACHE_ENTRIES && bytes <= MAX_CACHE_BYTES) break;
      // 保留当前网格在用的 URL，避免压力下反复回收并请求同一张图。
      if (targets.has(nodeId) || entry.status === 'loading') continue;
      if (entry.status === 'ready') bytes -= entry.bytes;
      remove(nodeId);
    }
  }

  async function run(nodeId: number, requestLibraryId: number, requestVariant: ImageThumbnailVariant, canRetry: boolean) {
    const job = { nodeId, generation };
    const entry = { status: 'loading', canRetry } as const;
    inFlight.add(job);
    setEntry(nodeId, entry);
    try {
      const blob = requestVariant === 'cover'
        ? await fetchGalleryThumbnail(requestLibraryId, nodeId, requestVariant)
        : await fetchGalleryThumbnail(requestLibraryId, nodeId);
      if (entries.get(nodeId) !== entry) return;
      if (blob) {
        setEntry(nodeId, {
          status: 'ready',
          url: URL.createObjectURL(blob),
          bytes: blob.size,
          objectUrl: true,
          canRetry,
        });
      } else if (requestVariant === 'cover' && allowOriginalFallback) {
        // 兼容旧版服务端和不支持生成小图的封面，沿用同一队列的并发和缓存上限。
        const url = await getFileLink(nodeId, requestLibraryId, 120);
        if (entries.get(nodeId) !== entry) return;
        if (typeof url !== 'string' || !url) throw new Error('封面链接不可用');
        setEntry(nodeId, { status: 'ready', url, bytes: 0, objectUrl: false, canRetry });
      } else {
        setEntry(nodeId, { status: 'fallback' });
      }
    } catch {
      if (entries.get(nodeId) === entry) {
        setEntry(nodeId, canRetry && targets.has(nodeId)
          ? { status: 'queued', canRetry: false }
          : { status: 'failed' });
      }
    } finally {
      inFlight.delete(job);
      trimCache();
      pump();
    }
  }

  function pump() {
    if (libraryId !== null && !paused) {
      for (const nodeId of targets) {
        if (inFlight.size >= MAX_REQUESTS) break;
        const entry = entries.get(nodeId);
        if (entry && entry.status !== 'queued') continue;
        if ([...inFlight].some(job => job.nodeId === nodeId && job.generation === generation)) continue;
        void run(nodeId, libraryId, variant, entry?.canRetry ?? true);
      }
    }
    publish();
  }

  function hasScope(key: string, id: number | null) {
    return scopeKey === key && libraryId === id;
  }

  function clear() {
    targets.clear();
    for (const nodeId of entries.keys()) remove(nodeId);
    generation += 1;
    scopeKey = null;
    libraryId = null;
    dirty = true;
  }

  return {
    getSnapshot: () => snapshot,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    update({ scopeKey: key, libraryId: id, targetIds, variant: nextVariant = 'grid', allowOriginalFallback: originalFallback = false, paused: nextPaused = false }: ImageThumbnailOptions) {
      if (!hasScope(key, id)) {
        clear();
        scopeKey = key;
        libraryId = id;
        variant = nextVariant;
        allowOriginalFallback = originalFallback;
      }
      paused = nextPaused;
      const previousTargets = targets;
      targets = new Set(id === null ? [] : targetIds);
      for (const [nodeId, entry] of entries) {
        if (entry.status === 'queued' && !targets.has(nodeId)) remove(nodeId);
      }
      // 重新进入网格范围时刷新访问顺序，优先保留较新的可见项。
      for (const nodeId of Array.from(targets).reverse()) {
        if (previousTargets.has(nodeId)) continue;
        const entry = entries.get(nodeId);
        if (!entry) continue;
        entries.delete(nodeId);
        entries.set(nodeId, entry);
      }
      trimCache();
      pump();
    },
    retry(key: string, id: number | null, nodeId: number) {
      if (!hasScope(key, id) || !targets.has(nodeId) || entries.get(nodeId)?.status !== 'failed') return;
      setEntry(nodeId, { status: 'queued', canRetry: false });
      pump();
    },
    loadFailed(key: string, id: number | null, nodeId: number, url: string) {
      const entry = entries.get(nodeId);
      if (!hasScope(key, id) || entry?.status !== 'ready' || entry.url !== url) return;
      setEntry(nodeId, entry.canRetry && targets.has(nodeId)
        ? { status: 'queued', canRetry: false }
        : { status: 'failed' });
      pump();
    },
    invalidate(key: string, id: number | null, nodeId: number) {
      if (!hasScope(key, id)) return;
      remove(nodeId);
      pump();
    },
    dispose() {
      clear();
      publish();
    },
  };
}

export function useImageThumbnails({ scopeKey: key, libraryId, targetIds, orderedCovers, variant = 'grid',
  allowOriginalFallback = variant === 'cover', paused = false }: ImageThumbnailOptions) {
  const scopeKey = JSON.stringify([key, variant, allowOriginalFallback]);
  const [queue] = useState(createThumbnailQueue);
  const snapshot = useSyncExternalStore(queue.subscribe, queue.getSnapshot, queue.getSnapshot);
  const thumbnails = snapshot.scopeKey === scopeKey && snapshot.libraryId === libraryId ? snapshot.thumbnails : EMPTY_THUMBNAILS;
  const requestIds = useMemo(() => {
    if (!orderedCovers?.size) return targetIds;
    const ids = new Set<number>();
    for (const target of targetIds) {
      const candidates = orderedCovers.get(target);
      if (!candidates) {
        ids.add(target);
        continue;
      }
      for (const candidate of candidates) {
        // Keep failed candidates in the visible cache so eviction cannot restart the chain.
        ids.add(candidate);
        if (!isThumbnailUnavailable(thumbnails.get(candidate))) break;
      }
    }
    return [...ids];
  }, [orderedCovers, targetIds, thumbnails]);
  useEffect(() => () => queue.dispose(), [queue]);
  useEffect(() => {
    queue.update({ scopeKey, libraryId, targetIds: requestIds, variant, allowOriginalFallback, paused });
  }, [queue, scopeKey, libraryId, requestIds, variant, allowOriginalFallback, paused]);

  const retryThumbnail = useCallback((nodeId: number) => queue.retry(scopeKey, libraryId, nodeId), [queue, scopeKey, libraryId]);
  const thumbnailLoadFailed = useCallback((nodeId: number, url: string) => queue.loadFailed(scopeKey, libraryId, nodeId, url), [queue, scopeKey, libraryId]);
  const invalidateThumbnail = useCallback((nodeId: number) => queue.invalidate(scopeKey, libraryId, nodeId), [queue, scopeKey, libraryId]);
  return { thumbnails, retryThumbnail, thumbnailLoadFailed, invalidateThumbnail };
}

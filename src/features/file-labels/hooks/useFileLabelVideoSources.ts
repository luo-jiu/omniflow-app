import { useLayoutEffect, useMemo, type RefObject } from 'react';
import { useViewerLayoutWindow } from '@/contexts/viewer-input.context';
import { batchGetFileLinks } from '@/features/file-explorer/services/file.api';
import { resolveNodeFileIdentity } from '@/features/file-identity';
import type { FileLabelResult } from '../services/file-label-results.api';

const VIDEO_EXTENSIONS = new Set(['mp4', 'm4v', 'mov', 'webm', 'ogv']);
const VIDEO_TYPES = new Set(['video/mp4', 'video/x-m4v', 'video/quicktime', 'video/webm', 'video/ogg']);
const COVER_CONCURRENCY = 3;
const COVER_TIMEOUT_MS = 20_000;
const MAX_POSTERS = 64;
const MAX_OFFSCREEN_PIXELS = 4 * 1024 * 1024;

export function isFileLabelVideoPreviewSupported(node: FileLabelResult) {
  const extension = node.ext?.replace(/^\./, '') || node.name.split('.').at(-1);
  return node.type === 'file' && resolveNodeFileIdentity(node).previewKind === 'video'
    && (VIDEO_EXTENSIONS.has(extension?.toLowerCase() ?? '') || VIDEO_TYPES.has(node.mimeType?.split(';')[0].trim().toLowerCase() ?? ''));
}

// A single-video folder keeps its own identity for selection and opening. Only the
// media request targets the playable file. Archive folders also have a first video.
export function getSingleVideoNodeId(node: FileLabelResult) {
  if (node.type === 'dir') {
    return node.builtInType === 'VIDEO' && node.archiveMode !== 1 ? node.previewVideoNodeId : undefined;
  }
  return isFileLabelVideoPreviewSupported(node) ? node.id : undefined;
}

export type VideoSourceUpdate = { visible: boolean; url?: string; failed?: boolean; poster?: HTMLCanvasElement };
type PosterOptions = {
  posterKey?: string;
  gridPoster?: RefObject<HTMLCanvasElement>;
};
type ObservedCard = PosterOptions & {
  element: HTMLElement;
  id: number;
  update: (state: VideoSourceUpdate) => void;
  visible?: boolean;
  loading: boolean;
  url?: string;
  expires: number;
};

function createVideoSources(libraryId: number, posters: Map<string, HTMLCanvasElement>, active: boolean, layoutWindow: typeof globalThis) {
  const cards = new Map<Element, ObservedCard>();
  const waiting = new Set<ObservedCard>();
  const decoding = new Map<ObservedCard, ReturnType<typeof setTimeout>>();
  // The card keeps its own canvas. Count only offscreen pixels, never evict a visible frame.
  const offscreen = new Map<ObservedCard, number>();
  let preferred: ObservedCard | undefined;
  let observer: IntersectionObserver | undefined;

  function release(card: ObservedCard) {
    clearTimeout(decoding.get(card));
    decoding.delete(card);
    waiting.delete(card);
    if (card === preferred) preferred = undefined;
  }
  function trimOffscreen() {
    let pixels = 0;
    for (const size of offscreen.values()) pixels += size;
    for (const [card, size] of offscreen) {
      if (offscreen.size <= MAX_POSTERS && pixels <= MAX_OFFSCREEN_PIXELS) break;
      offscreen.delete(card);
      pixels -= size;
      card.update({ visible: false });
    }
  }
  function startFrame(card: ObservedCard) {
    waiting.delete(card);
    decoding.set(card, setTimeout(() => {
      release(card);
      card.update({ visible: true, failed: true });
      pump();
    }, COVER_TIMEOUT_MS));
    card.update({ visible: true, url: card.url });
  }
  function showCachedPoster(card: ObservedCard) {
    if (!card.posterKey) return false;
    const poster = posters.get(card.posterKey);
    if (!poster) return false;
    posters.delete(card.posterKey);
    posters.set(card.posterKey, poster);
    card.update({ visible: true, poster });
    return true;
  }
  function pump() {
    // Reserve one extra decoder for a user pressing play while other posters load.
    if (preferred && waiting.has(preferred) && decoding.size < COVER_CONCURRENCY + 1) startFrame(preferred);
    for (const card of waiting) {
      if (decoding.size >= COVER_CONCURRENCY) break;
      // Expanded folders can show the same tagged file in two visible rows.
      if (card.posterKey && [...decoding.keys()].some(active => active.posterKey === card.posterKey)) continue;
      startFrame(card);
    }
  }
  async function load(visible: ObservedCard[]) {
    const missing = visible.filter(card => !card.loading);
    if (!missing.length) return;
    missing.forEach(card => { card.loading = true; });
    const expires = Date.now() + 55 * 60_000;
    const links = await batchGetFileLinks({ libraryId, nodeIds: [...new Set(missing.map(card => card.id))], expiry: 60 })
      .catch(() => new Map<number, string>());
    for (const card of missing) {
      if (cards.get(card.element) !== card) continue;
      card.loading = false;
      card.url = links.get(card.id);
      card.expires = expires;
      if (!card.visible || showCachedPoster(card)) continue;
      if (card.url) waiting.add(card);
      else card.update({ visible: true, failed: true });
    }
    pump();
  }
  return {
    getPoster(key: string) { return posters.get(key); },
    observe(element: HTMLElement, id: number, update: ObservedCard['update'], options?: PosterOptions) {
      if (!active) return;
      cards.set(element, { element, id, update, ...options, loading: false, expires: 0 });
      if (!observer && typeof layoutWindow.IntersectionObserver !== 'undefined') {
        observer = new layoutWindow.IntersectionObserver(entries => {
          const missing: ObservedCard[] = [];
          for (const entry of entries) {
            const card = cards.get(entry.target);
            if (!card || card.visible === entry.isIntersecting) continue;
            const poster = card.posterKey ? posters.get(card.posterKey) : card.gridPoster?.current;
            card.visible = entry.isIntersecting;
            if (!card.visible) {
              release(card);
              if (poster?.width) offscreen.set(card, poster.width * poster.height);
              card.update({ visible: false, poster: poster?.width ? poster : undefined });
              continue;
            }
            offscreen.delete(card);
            if (card.gridPoster && poster?.width) {
              // A playable card only needs another decoder on play or enlargement.
              card.update({ visible: true, poster });
            } else if (!showCachedPoster(card)) {
              if (card.url && card.expires > Date.now()) waiting.add(card);
              else missing.push(card);
            }
          }
          trimOffscreen();
          pump();
          for (let i = 0; i < missing.length; i += 100) void load(missing.slice(i, i + 100));
        });
      }
      observer?.observe(element);
      return () => {
        observer?.unobserve(element);
        const card = cards.get(element);
        if (card) {
          release(card);
          offscreen.delete(card);
        }
        cards.delete(element);
        if (!cards.size) { observer?.disconnect(); observer = undefined; }
        else queueMicrotask(pump);
      };
    },
    requestFrame(element: HTMLElement, reason: 'play' | 'retry' | 'resize') {
      const card = cards.get(element);
      if (!card?.visible || decoding.has(card)) return;
      if (reason !== 'resize') preferred = card;
      if (reason === 'retry' || !card.url || card.expires <= Date.now()) {
        void load([card]);
      } else {
        waiting.add(card);
        pump();
      }
    },
    cachePoster(element: HTMLElement, poster: HTMLCanvasElement) {
      const card = cards.get(element);
      if (!card?.visible || !card.posterKey || !decoding.has(card)) return;
      posters.set(card.posterKey, poster);
      if (posters.size > MAX_POSTERS) posters.delete(posters.keys().next().value!);
      release(card);
      card.update({ visible: true, poster });
      for (const queued of waiting) {
        if (queued.posterKey === card.posterKey) {
          waiting.delete(queued);
          queued.update({ visible: true, poster });
        }
      }
      pump();
    },
    frameSettled(element: HTMLElement) {
      const card = cards.get(element);
      if (!card) return;
      release(card);
      pump();
    },
  };
}

export function useFileLabelVideoSources(libraryId: number, active: boolean, revision = 0, retainPreviews = active) {
  const layoutWindow = useViewerLayoutWindow();
  // A refreshed result set can contain replaced media under the same node ID.
  const keepPosters = active || retainPreviews;
  const posters = useMemo(() => keepPosters ? new Map<string, HTMLCanvasElement>() : null,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [libraryId, revision, keepPosters]);
  useLayoutEffect(() => () => posters?.clear(), [posters]);
  return useMemo(() => posters ? createVideoSources(libraryId, posters, active, layoutWindow) : null, [libraryId, posters, active, layoutWindow]);
}

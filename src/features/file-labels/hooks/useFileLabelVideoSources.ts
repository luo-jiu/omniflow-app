import { useMemo } from 'react';
import { batchGetFileLinks } from '@/features/file-explorer/services/file.api';
import { resolveNodeFileIdentity } from '@/features/file-identity';
import type { FileLabelResult } from '../services/file-label-results.api';

const VIDEO_EXTENSIONS = new Set(['mp4', 'm4v', 'mov', 'webm', 'ogv']);
const VIDEO_TYPES = new Set(['video/mp4', 'video/x-m4v', 'video/quicktime', 'video/webm', 'video/ogg']);
const COVER_CONCURRENCY = 3;
const COVER_TIMEOUT_MS = 20_000;

export function isFileLabelVideoPreviewSupported(node: FileLabelResult) {
  const extension = node.ext?.replace(/^\./, '') || node.name.split('.').at(-1);
  return node.type === 'file' && resolveNodeFileIdentity(node).previewKind === 'video'
    && (VIDEO_EXTENSIONS.has(extension?.toLowerCase() ?? '') || VIDEO_TYPES.has(node.mimeType?.split(';')[0].trim().toLowerCase() ?? ''));
}

export type VideoSourceUpdate = { visible: boolean; url?: string; failed?: boolean };
type ObservedCard = {
  element: HTMLElement;
  id: number;
  update: (state: VideoSourceUpdate) => void;
  visible?: boolean;
  loading: boolean;
  url?: string;
  expires: number;
};

function createVideoSources(libraryId: number) {
  const cards = new Map<Element, ObservedCard>();
  const waiting = new Set<ObservedCard>();
  const decoding = new Map<ObservedCard, ReturnType<typeof setTimeout>>();
  let preferred: ObservedCard | undefined;
  let observer: IntersectionObserver | undefined;

  function release(card: ObservedCard) {
    clearTimeout(decoding.get(card));
    decoding.delete(card);
    waiting.delete(card);
    if (card === preferred) preferred = undefined;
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
  function pump() {
    // Reserve one extra decoder for a user pressing play while other posters load.
    if (preferred && waiting.has(preferred) && decoding.size < COVER_CONCURRENCY + 1) startFrame(preferred);
    for (const card of waiting) {
      if (decoding.size >= COVER_CONCURRENCY) break;
      startFrame(card);
    }
  }
  async function load(visible: ObservedCard[]) {
    const missing = visible.filter(card => !card.loading);
    if (!missing.length) return;
    missing.forEach(card => { card.loading = true; });
    const expires = Date.now() + 55 * 60_000;
    const links = await batchGetFileLinks({ libraryId, nodeIds: missing.map(card => card.id), expiry: 60 })
      .catch(() => new Map<number, string>());
    for (const card of missing) {
      if (cards.get(card.element) !== card) continue;
      card.loading = false;
      card.url = links.get(card.id);
      card.expires = expires;
      if (!card.visible) continue;
      if (card.url) waiting.add(card);
      else card.update({ visible: true, failed: true });
    }
    pump();
  }
  return {
    observe(element: HTMLElement, id: number, update: ObservedCard['update']) {
      cards.set(element, { element, id, update, loading: false, expires: 0 });
      if (!observer && typeof IntersectionObserver !== 'undefined') {
        observer = new IntersectionObserver(entries => {
          const missing: ObservedCard[] = [];
          for (const entry of entries) {
            const card = cards.get(entry.target);
            if (!card || card.visible === entry.isIntersecting) continue;
            card.visible = entry.isIntersecting;
            if (!card.visible) {
              release(card);
              card.update({ visible: false });
            } else if (card.url && card.expires > Date.now()) waiting.add(card);
            else missing.push(card);
          }
          pump();
          for (let i = 0; i < missing.length; i += 100) void load(missing.slice(i, i + 100));
        });
      }
      observer?.observe(element);
      return () => {
        observer?.unobserve(element);
        const card = cards.get(element);
        if (card) release(card);
        cards.delete(element);
        if (!cards.size) { observer?.disconnect(); observer = undefined; }
        else queueMicrotask(pump);
      };
    },
    requestPlay(element: HTMLElement, retry: boolean) {
      const card = cards.get(element);
      if (!card) return;
      preferred = card;
      if (!card.visible || retry) {
        card.visible = true;
        void load([card]);
      } else pump();
    },
    frameSettled(element: HTMLElement) {
      const card = cards.get(element);
      if (!card) return;
      release(card);
      pump();
    },
  };
}

export function useFileLabelVideoSources(libraryId: number, active: boolean) {
  return useMemo(() => active ? createVideoSources(libraryId) : null, [libraryId, active]);
}

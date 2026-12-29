import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { useViewerLayoutWindow } from '@/contexts/viewer-input.context';
import { fetchArchiveCardsPage } from '@/features/file-explorer/services/file.api';
import type { MessageKey } from '@/shared/i18n';
import { galleryArchiveCards, type GalleryArchiveCard } from './gallery-archive-cards';

const PAGE_SIZE = 24;

interface Page {
  scope: string;
  cards: GalleryArchiveCard[];
  offset: number;
  hasMore: boolean;
  loading: boolean;
  error?: MessageKey;
}

const initial: Page = { scope: '', cards: [], offset: 0, hasMore: false, loading: true };

export function useGalleryPages(scope: string, libraryId: number | null, folderNodeId: number | null, active: boolean,
  viewport: RefObject<HTMLElement | null>) {
  const host = useViewerLayoutWindow();
  const sentinel = useRef<HTMLDivElement>(null);
  const pending = useRef<symbol>();
  const currentScope = useRef<string>();
  const [state, setState] = useState(initial);
  const page = state.scope === scope ? state : initial;

  const load = useCallback(async (offset: number) => {
    if (!libraryId || !folderNodeId || pending.current || currentScope.current !== scope) return;
    const request = pending.current = Symbol();
    setState(prev => ({ ...prev, loading: true, error: undefined }));
    try {
      const result = await fetchArchiveCardsPage({ nodeId: folderNodeId, libraryId, builtInType: 'GALLERY', offset, limit: PAGE_SIZE });
      if (pending.current !== request) return;
      if (result.hasMore && !result.items.length) throw new Error('Empty gallery archive page');
      const cards = galleryArchiveCards(result.items);
      setState(prev => {
        const merged = new Map(prev.cards.map(card => [card.id, card]));
        cards.forEach(card => merged.set(card.id, card));
        return { scope, cards: [...merged.values()], offset: offset + result.items.length, hasMore: result.hasMore, loading: false };
      });
    } catch {
      if (pending.current === request) setState(prev => ({ ...prev, loading: false, error: 'archive.state.loadFailed' }));
    } finally {
      if (pending.current === request) pending.current = undefined;
    }
  }, [scope, folderNodeId, libraryId]);

  useLayoutEffect(() => {
    currentScope.current = scope;
    if (viewport.current) viewport.current.scrollTop = 0;
    setState(!libraryId || !folderNodeId ? { ...initial, scope, loading: false, error: 'archive.state.invalid' } : { ...initial, scope });
    void load(0);
    return () => { pending.current = undefined; currentScope.current = undefined; };
  }, [scope, folderNodeId, libraryId, load, viewport]);

  const next = useCallback(() => { void load(page.offset); }, [load, page.offset]);
  useEffect(() => {
    if (!active || !page.hasMore || page.loading || page.error || !viewport.current || !sentinel.current
      || typeof host.IntersectionObserver === 'undefined') return;
    let observing = true;
    const observer = new host.IntersectionObserver(entries => {
      if (observing && entries.some(entry => entry.isIntersecting)) next();
    }, { root: viewport.current, rootMargin: '240px 0px' });
    observer.observe(sentinel.current);
    return () => { observing = false; observer.disconnect(); };
  }, [active, viewport, host, page.hasMore, page.loading, page.error, next]);

  const remove = useCallback((id: number) => {
    if (currentScope.current !== scope) return;
    // Ignore a response started before removal and re-read the next page at its new offset.
    pending.current = undefined;
    setState(prev => {
      const cards = prev.cards.filter(card => card.id !== id);
      return { ...prev, cards, offset: prev.offset - (prev.cards.length - cards.length), loading: false };
    });
  }, [scope]);
  return { ...page, sentinel, next, remove };
}

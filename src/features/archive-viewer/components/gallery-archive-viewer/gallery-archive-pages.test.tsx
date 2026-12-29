import { useRef } from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { afterEach, expect, it, vi } from 'vitest';
import { batchGetFileLinks, fetchArchiveCardsPage } from '@/features/file-explorer/services/file.api';
import { galleryArchiveCards } from './gallery-archive-cards';
import { galleryCoverLinks, useGalleryCovers } from './use-gallery-covers';
import { useGalleryPages } from './use-gallery-pages';

vi.mock('@/features/file-explorer/services/file.api', () => ({
  fetchArchiveCardsPage: vi.fn(), batchGetFileLinks: vi.fn(),
}));

const read = vi.mocked(fetchArchiveCardsPage);
const page = (offset: number, ids: number[], hasMore = false) => ({
  offset, hasMore, total: 4, limit: 24, items: ids.map(id => ({ id, name: 'Photo ' + id, cardKind: 'media', imageCount: 21 })),
});
let view: ReactTestRenderer;
let result: ReturnType<typeof useGalleryPages>;
function Gallery({ id = 8 }: { id?: number }) {
  const viewport = useRef<HTMLElement>(null);
  result = useGalleryPages(String(id), 3, id, true, viewport);
  return <section ref={viewport}>{result.hasMore && <div ref={result.sentinel} />}</section>;
}

afterEach(() => {
  act(() => view?.unmount());
  read.mockReset();
  vi.mocked(batchGetFileLinks).mockReset();
  vi.unstubAllGlobals();
});

it('loads one page of counts, deduplicates intersection callbacks, and keeps prior cards on a failed append', async () => {
  let intersect!: () => void;
  vi.stubGlobal('IntersectionObserver', class {
    constructor(callback: IntersectionObserverCallback) {
      intersect = () => callback([{ isIntersecting: true }] as IntersectionObserverEntry[], this as unknown as IntersectionObserver);
    }
    observe() {}
    disconnect() {}
  });
  read.mockResolvedValueOnce(page(0, [4, 5], true)).mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValueOnce(page(2, [5, 7]));
  await act(async () => { view = create(<Gallery />, { createNodeMock: () => ({}) }); });
  expect(read).toHaveBeenCalledTimes(1);
  expect(read).toHaveBeenCalledWith({ libraryId: 3, nodeId: 8, builtInType: 'GALLERY', offset: 0, limit: 24 });
  expect(result.cards.map(card => card.imageCount)).toEqual([21, 21]);
  const previous = intersect;
  await act(async () => { previous(); previous(); });
  expect(read).toHaveBeenCalledTimes(2);
  expect(result.error).toBe('archive.state.loadFailed');
  expect(result.cards).toHaveLength(2);
  await act(async () => result.next());
  expect(read).toHaveBeenLastCalledWith(expect.objectContaining({ offset: 2 }));
  expect(result.cards.map(card => card.id)).toEqual([4, 5, 7]);
  expect(result.hasMore).toBe(false);
  await act(async () => previous());
  expect(read).toHaveBeenCalledTimes(3);
});

it('adjusts the next offset after deletion and ignores an old folder response', async () => {
  let finish!: (response: ReturnType<typeof page>) => void;
  read.mockResolvedValueOnce(page(0, [4, 5], true))
    .mockImplementationOnce(() => new Promise(done => { finish = done; }))
    .mockResolvedValueOnce(page(0, [39]));
  await act(async () => { view = create(<Gallery />); });
  const previous = result;
  act(() => result.remove(4));
  act(() => result.next());
  expect(read).toHaveBeenLastCalledWith(expect.objectContaining({ offset: 1 }));
  await act(async () => view.update(<Gallery id={19} />));
  act(() => { previous.remove(39); previous.next(); });
  await act(async () => finish(page(1, [6, 7])));
  expect(read).toHaveBeenCalledTimes(3);
  expect(result.cards.map(card => card.id)).toEqual([39]);
});

it('batches nearby preview links and never signs a link for a missing library', async () => {
  vi.mocked(batchGetFileLinks).mockResolvedValueOnce(new Map([[7, 'first'], [11, 'second']]));
  const link = galleryCoverLinks(3);
  expect(await Promise.all([link(7), link(11), link(7)])).toEqual(['first', 'second', 'first']);
  expect(await galleryCoverLinks(null)(7)).toBeUndefined();
  expect(batchGetFileLinks).toHaveBeenCalledTimes(1);
  expect(batchGetFileLinks).toHaveBeenCalledWith({ libraryId: 3, nodeIds: [7, 11], expiry: 240 });
});

it('loads only nearby fallback covers and converts HEIC through the desktop preview service', async () => {
  const prepare = vi.fn(async () => ({ ok: true, previewUrl: 'omniflow-preview://test' }));
  vi.stubGlobal('window', { electronAPI: { prepareImagePreview: prepare } });
  vi.mocked(batchGetFileLinks).mockResolvedValueOnce(new Map([[81, 'original'], [82, 'avif']]));
  const cards = galleryArchiveCards(['heic', 'avif', 'heif'].map((ext, i) => ({
    id: i + 1, name: 'Album', cardKind: 'media', coverNodeId: 81 + i,
    coverNode: { name: 'cover', id: 81 + i, type: 'file', ext },
  })));
  const targets = cards.map(card => ({ dataset: { collectionPreviewId: String(card.coverNodeId) } }));
  const viewport = { current: { querySelectorAll: (selector: string) =>
    selector === '[data-collection-preview-id]' ? targets : [] } as unknown as HTMLElement };
  let visible!: () => void;
  vi.stubGlobal('IntersectionObserver', class {
    constructor(private callback: (entries: { target: (typeof targets)[number]; isIntersecting: boolean }[]) => void) {}
    observe() {
      visible = () => this.callback(targets.slice(0, 2).map(target => ({ target, isIntersecting: true })));
    }
    disconnect() {}
  });
  let cover!: ReturnType<typeof useGalleryCovers>;
  function Grid() {
    cover = useGalleryCovers({ cards, viewportRef: viewport, active: true, libraryId: 3, accountScope: 'fixture',
      folderNodeId: 5, reloadToken: 0 }, 'fixture');
    return null;
  }
  await act(async () => { view = create(<Grid />); });
  expect(batchGetFileLinks).not.toHaveBeenCalled();
  await act(async () => visible());
  expect(batchGetFileLinks).toHaveBeenCalledWith({ libraryId: 3, nodeIds: [81, 82], expiry: 240 });
  expect(prepare).toHaveBeenCalledWith(expect.objectContaining({ nodeId: 81, fileName: 'cover.heic', url: 'original' }));
  expect(cover(81).url).toBe('omniflow-preview://test');
  expect(cover(82).url).toBe('avif');
  expect(cover(83).url).toBeUndefined();
  act(() => cover(81).onError());
  expect(cover(81).url).toBeUndefined();
});

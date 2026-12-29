import TestRenderer, { act } from 'react-test-renderer';
import { afterEach, expect, it, vi } from 'vitest';
import { API_CONFIG } from '@/config/api';
import { ViewerInputContext } from '@/contexts/viewer-input.context';
import { notifyLibraryFileContentChanged } from '@/features/file-viewer/services/file-content-events';
import { useArchiveCoverThumbnails } from './useArchiveCoverThumbnails';

const { fetchGalleryThumbnail, getFileLink } = vi.hoisted(() => ({
  fetchGalleryThumbnail: vi.fn(),
  getFileLink: vi.fn(),
}));

vi.mock('@/features/file-viewer/services/gallery-thumbnail.api', () => ({ fetchGalleryThumbnail }));
vi.mock('@/features/file-explorer/services/file.api', () => ({ getFileLink }));

let renderer: TestRenderer.ReactTestRenderer | undefined;

afterEach(() => {
  act(() => renderer?.unmount());
  renderer = undefined;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it('moves cover observation to the window hosting the existing grid', () => {
  const card = { dataset: { coverNodeId: '101' } };
  const cards = [{ coverNodeId: 101 }];
  const viewportRef = { current: { querySelectorAll: () => [card] } as unknown as HTMLElement };
  const observe = vi.fn(), disconnect = vi.fn();
  const child = { document: { defaultView: { IntersectionObserver: class {
    observe = observe;
    disconnect = disconnect;
  } } } } as unknown as Window;
  function Grid() {
    useArchiveCoverThumbnails({ viewportRef, cards, libraryId: 3, accountScope: 'fixture', folderNodeId: 12, reloadToken: 0, active: true });
    return null;
  }
  const render = (host: Window | null) => (
    <ViewerInputContext.Provider value={{ window: host, windowId: host ? 'aux' : 'main', focused: true }}>
      <Grid />
    </ViewerInputContext.Provider>
  );
  act(() => { renderer = TestRenderer.create(render(null)); });
  act(() => renderer?.update(render(child)));
  expect(observe).toHaveBeenCalledWith(card);
  act(() => renderer?.update(render(null)));
  expect(disconnect).toHaveBeenCalledOnce();
});

it('can hide offscreen covers, reuse them when scrolling back and ignore old observations', async () => {
  const cards = [101, 101, 202, 303].map(coverNodeId => ({ coverNodeId }));
  const elements = cards.map(({ coverNodeId }) => ({ dataset: { coverNodeId: String(coverNodeId) } }));
  const viewport = { querySelectorAll: () => elements } as unknown as HTMLElement;
  const viewportRef = { current: viewport };
  const observers: Array<{
    emit: (changes: [number, boolean][]) => void;
    disconnect: ReturnType<typeof vi.fn>;
  }> = [];
  vi.stubGlobal('IntersectionObserver', class {
    observe = vi.fn();
    disconnect = vi.fn();

    constructor(callback: IntersectionObserverCallback, options: IntersectionObserverInit) {
      expect(options).toEqual({ root: viewport, rootMargin: '120px 0px' });
      observers.push({
        emit: changes => callback(changes.map(([index, isIntersecting]) => ({
          target: elements[index], isIntersecting,
        })) as unknown as IntersectionObserverEntry[], this as unknown as IntersectionObserver),
        disconnect: this.disconnect,
      });
    }
  });
  fetchGalleryThumbnail.mockResolvedValue(new Blob(['fixture'], { type: 'image/jpeg' }));
  const revoke = vi.spyOn(URL, 'revokeObjectURL');
  let result!: ReturnType<typeof useArchiveCoverThumbnails>;

  function Probe({ reloadToken = 0, active = true }) {
    result = useArchiveCoverThumbnails({
      viewportRef, libraryId: 3, accountScope: 'fixture', folderNodeId: 12, reloadToken, active, cards,
      onlyRenderNearby: true,
    });
    return null;
  }

  await act(async () => { renderer = TestRenderer.create(<Probe />); });
  expect(fetchGalleryThumbnail).not.toHaveBeenCalled();
  await act(async () => observers[0].emit([[0, true], [1, true], [2, false], [3, false]]));
  expect(fetchGalleryThumbnail.mock.calls).toEqual([[3, 101, 'cover']]);
  const firstCover = result.getCover(101)?.url;
  expect(firstCover).toMatch(/^blob:/);

  await act(async () => observers[0].emit([[0, false], [1, false], [2, true]]));
  expect(result.getCover(101)).toBeNull();
  expect(revoke).not.toHaveBeenCalledWith(firstCover);
  await act(async () => observers[0].emit([[0, true], [1, true], [2, false]]));
  expect(result.getCover(101)?.url).toBe(firstCover);
  expect(fetchGalleryThumbnail.mock.calls).toEqual([[3, 101, 'cover'], [3, 202, 'cover']]);
  expect(getFileLink).not.toHaveBeenCalled();

  await act(async () => renderer?.update(<Probe active={false} />));
  expect(result.getCover(101)).toBeNull();
  expect(observers[0].disconnect).toHaveBeenCalledOnce();
  await act(async () => observers[0].emit([[3, true]]));
  expect(fetchGalleryThumbnail).toHaveBeenCalledTimes(2);

  await act(async () => renderer?.update(<Probe reloadToken={1} />));
  expect(revoke).toHaveBeenCalledWith(firstCover);
  expect(result.getCover(101)).toBeNull();
  await act(async () => observers[1].emit([[2, true]]));
  const coverBeforeEdit = result.getCover(202)?.url;
  await act(async () => notifyLibraryFileContentChanged({
    nodeId: 202, libraryId: 3, accountScope: 'fixture', backendScope: API_CONFIG.BASE_URL,
  }));
  expect(revoke).toHaveBeenCalledWith(coverBeforeEdit);
  expect(result.getCover(202)?.url).not.toBe(coverBeforeEdit);
  expect(fetchGalleryThumbnail.mock.calls).toEqual([
    [3, 101, 'cover'], [3, 202, 'cover'], [3, 202, 'cover'], [3, 202, 'cover'],
  ]);
});

it('rereads only the image whose metadata version changed', async () => {
  fetchGalleryThumbnail.mockReset().mockResolvedValue(new Blob(['preview']));
  const elements = [101, 102].map(id => ({ dataset: { coverNodeId: String(id) } }));
  const viewportRef = { current: { querySelectorAll: () => elements } as unknown as HTMLElement };
  let announce!: IntersectionObserverCallback;
  vi.stubGlobal('IntersectionObserver', class {
    observe() {}
    disconnect() {}
    constructor(callback: IntersectionObserverCallback) { announce = callback; }
  });
  function Grid({ version }: { version: string }) {
    const cards = [{ coverNodeId: 101, coverUpdatedAt: 'a' }, { coverNodeId: 102, coverUpdatedAt: version }];
    useArchiveCoverThumbnails({ viewportRef, cards, libraryId: 3, accountScope: 'fixture', folderNodeId: 12, reloadToken: 0, active: true });
    return null;
  }
  await act(async () => { renderer = TestRenderer.create(<Grid version="b" />); });
  await act(async () => announce(elements.map(target => ({ target, isIntersecting: true })) as unknown as IntersectionObserverEntry[], {} as IntersectionObserver));
  await act(async () => renderer?.update(<Grid version="b" />));
  expect(fetchGalleryThumbnail.mock.calls.map(call => call[1])).toEqual([101, 102]);
  await act(async () => renderer?.update(<Grid version="c" />));
  expect(fetchGalleryThumbnail.mock.calls.map(call => call[1])).toEqual([101, 102, 102]);
});

it('retains the last painted label thumbnails across a short switch, then releases them on expiry', async () => {
  fetchGalleryThumbnail.mockReset().mockResolvedValue(new Blob(['preview']));
  const cards = [{ coverNodeId: 101 }];
  const orderedCovers = new Map([[20, [102]]]);
  const elements = [{ dataset: { coverNodeId: '101' } }, { dataset: { artworkNodeId: '20' } }];
  const viewportRef = { current: { querySelectorAll: () => elements } as unknown as HTMLElement };
  const observers: IntersectionObserverCallback[] = [];
  vi.stubGlobal('IntersectionObserver', class {
    observe() {}
    disconnect() {}
    constructor(callback: IntersectionObserverCallback) { observers.push(callback); }
  });
  const announce = (observer: number, visible: boolean) => observers[observer](elements.map(target => ({
    target, isIntersecting: visible,
  })) as unknown as IntersectionObserverEntry[], {} as IntersectionObserver);
  const revoked = vi.spyOn(URL, 'revokeObjectURL');
  let result!: ReturnType<typeof useArchiveCoverThumbnails>;
  function Probe({ active, retainPreviews }: { active: boolean; retainPreviews: boolean }) {
    result = useArchiveCoverThumbnails({
      viewportRef, libraryId: 3, accountScope: 'fixture', folderNodeId: 12, reloadToken: 0, active, retainPreviews,
      cards, orderedCovers, onlyRenderNearby: true, allowOriginalFallback: false,
    });
    return null;
  }
  const show = async (active: boolean, retainPreviews: boolean) => {
    const view = <Probe active={active} retainPreviews={retainPreviews} />;
    await act(async () => { if (renderer) renderer.update(view); else renderer = TestRenderer.create(view); });
  };
  await show(true, true);
  await act(async () => announce(0, true));
  const urls = [result.getCover(101)?.url, result.getCover(102)?.url];
  expect(urls).toEqual([expect.stringMatching(/^blob:/), expect.stringMatching(/^blob:/)]);
  await show(false, true);
  await act(async () => announce(0, false));
  await show(true, true);
  // No new observation has fired yet on the first frame back.
  expect([result.getCover(101)?.url, result.getCover(102)?.url]).toEqual(urls);
  await act(async () => announce(1, true));
  expect(fetchGalleryThumbnail).toHaveBeenCalledTimes(2);
  await show(false, true);
  await show(false, false);
  for (const url of urls) expect(revoked).toHaveBeenCalledWith(url);
  await show(true, true);
  expect(result.getCover(101)).toBeNull();
  await act(async () => announce(2, true));
  expect(fetchGalleryThumbnail).toHaveBeenCalledTimes(4);
});

it('shares the first available thumbnail across folders without fetching unused candidates or originals', async () => {
  fetchGalleryThumbnail.mockReset().mockResolvedValue(new Blob(['view'], { type: 'image/png' }));
  fetchGalleryThumbnail.mockResolvedValueOnce(null);
  getFileLink.mockClear();
  const elements = [
    { dataset: { artworkNodeId: '17' } }, { dataset: { artworkNodeId: '22' } }, { dataset: { coverNodeId: '102' } },
  ];
  const viewport = { querySelectorAll: vi.fn(() => elements) } as unknown as HTMLElement;
  const viewportRef = { current: viewport };
  const orderedCovers = new Map([[17, [101, 102]], [22, [102, 103]]]);
  const cards = [{ coverNodeId: 102 }];
  let observe!: IntersectionObserverCallback;
  vi.stubGlobal('IntersectionObserver', class {
    observe = vi.fn();
    disconnect = vi.fn();
    constructor(callback: IntersectionObserverCallback) { observe = callback; }
  });
  let result!: ReturnType<typeof useArchiveCoverThumbnails>;
  function Probe() {
    result = useArchiveCoverThumbnails({
      viewportRef, libraryId: 3, accountScope: 'test', folderNodeId: 50, reloadToken: 0, active: true,
      orderedCovers, cards, onlyRenderNearby: true, allowOriginalFallback: false,
    });
    return null;
  }

  await act(async () => { renderer = TestRenderer.create(<Probe />); });
  expect(viewport.querySelectorAll).toHaveBeenCalledWith('[data-cover-node-id], [data-artwork-node-id]');
  expect(fetchGalleryThumbnail).not.toHaveBeenCalled();
  async function show(index: number) {
    await act(async () => observe(
      [{ target: elements[index], isIntersecting: true }] as unknown as IntersectionObserverEntry[],
      {} as IntersectionObserver,
    ));
  }
  await show(0);
  expect(fetchGalleryThumbnail.mock.calls).toEqual([[3, 101, 'cover'], [3, 102, 'cover']]);
  expect(result.getCover(101)).toBeNull();
  expect(result.getCover(102)?.url).toMatch(/^blob:/);
  await show(1);
  await show(2);
  expect(fetchGalleryThumbnail.mock.calls).toEqual([[3, 101, 'cover'], [3, 102, 'cover']]);
  expect(getFileLink).not.toHaveBeenCalled();
});

it('requests one candidate per video folder and advances after an HTTP or image decode failure', async () => {
  fetchGalleryThumbnail.mockReset().mockImplementation(async (_libraryId: number, id: number) =>
    id === 11 ? null : new Blob(['fixture'], { type: 'image/jpeg' }));
  const folder = { dataset: { artworkNodeId: '5' } };
  const viewportRef = { current: { querySelectorAll: () => [folder] } as unknown as HTMLElement };
  const orderedCovers = new Map([[5, [11, 12, 13, 14]]]);
  const cards: { coverNodeId: number }[] = [];
  let observe!: IntersectionObserverCallback;
  vi.stubGlobal('IntersectionObserver', class {
    observe() {}
    disconnect() {}
    constructor(callback: IntersectionObserverCallback) { observe = callback; }
  });
  let result!: ReturnType<typeof useArchiveCoverThumbnails>;
  function Probe() {
    result = useArchiveCoverThumbnails({
      viewportRef, libraryId: 3, accountScope: 'fixture', folderNodeId: 12, reloadToken: 0, active: true,
      orderedCovers, cards, onlyRenderNearby: true, allowOriginalFallback: false,
    });
    return null;
  }
  await act(async () => { renderer = TestRenderer.create(<Probe />); });
  await act(async () => observe([{ target: folder, isIntersecting: true }] as unknown as IntersectionObserverEntry[], {} as IntersectionObserver));
  const requests = () => fetchGalleryThumbnail.mock.calls.map(call => call[1]);
  expect(requests()).toEqual([11, 12]);
  for (let attempt = 0; attempt < 2; attempt++) {
    await act(async () => result.thumbnailLoadFailed(12, result.getCover(12)!.url));
  }
  expect(requests()).toEqual([11, 12, 12, 13]);
  expect(result.getCover(13)?.url).toMatch(/^blob:/);
  expect(result.getCover(14)).toBeNull();
});

import TestRenderer, { act } from 'react-test-renderer';
import { afterEach, expect, it, vi } from 'vitest';
import { API_CONFIG } from '@/config/api';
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
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it('loads nearby cover nodes once, reuses them when scrolling back and ignores old observations', async () => {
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
  await act(async () => observers[0].emit([[0, true], [1, true], [2, false]]));
  expect(result.getCover(101)?.url).toBe(firstCover);
  expect(fetchGalleryThumbnail.mock.calls).toEqual([[3, 101, 'cover'], [3, 202, 'cover']]);
  expect(getFileLink).not.toHaveBeenCalled();

  await act(async () => renderer?.update(<Probe active={false} />));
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

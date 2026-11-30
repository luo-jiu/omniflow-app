import TestRenderer, { act } from 'react-test-renderer';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useImageThumbnails } from './use-image-thumbnails';

const { fetchThumbnail, getFileLink } = vi.hoisted(() => ({
  fetchThumbnail: vi.fn(),
  getFileLink: vi.fn(),
}));

vi.mock('@/features/file-explorer/services/file.api', () => ({ getFileLink }));
vi.mock('@/features/file-viewer/services/gallery-thumbnail.api', () => ({
  fetchGalleryThumbnail: fetchThumbnail,
}));

const thumbnail = new Blob(['thumbnail'], { type: 'image/jpeg' });
const createUrl = vi.spyOn(URL, 'createObjectURL');
const revokeUrl = vi.spyOn(URL, 'revokeObjectURL');

let renderer: TestRenderer.ReactTestRenderer | null;
let result: ReturnType<typeof useImageThumbnails>;

function Probe(props: Parameters<typeof useImageThumbnails>[0]) {
  result = useImageThumbnails(props);
  return null;
}

async function show(
  targetIds: readonly number[],
  scopeKey = 'gallery:40:session:1',
  libraryId = 3,
  variant?: Parameters<typeof useImageThumbnails>[0]['variant'],
  allowOriginalFallback?: boolean,
) {
  const view = <Probe scopeKey={scopeKey} libraryId={libraryId} targetIds={targetIds} variant={variant} allowOriginalFallback={allowOriginalFallback} />;
  await act(async () => {
    if (renderer) renderer.update(view);
    else renderer = TestRenderer.create(view);
  });
}

function readyUrl(nodeId: number) {
  const entry = result.thumbnails.get(nodeId);
  if (entry?.status !== 'ready') throw new Error(`Thumbnail ${nodeId} is not ready`);
  return entry.url;
}

function pendingRequests() {
  const resolveByNode = new Map<number, (blob: Blob | null) => void>();
  fetchThumbnail.mockImplementation(async (_libraryId: number, nodeId: number) => new Promise<Blob | null>(resolve => {
    resolveByNode.set(nodeId, resolve);
  }));
  return async (nodeId: number) => {
    const resolve = resolveByNode.get(nodeId);
    if (!resolve) throw new Error(`Thumbnail request ${nodeId} hasn't started`);
    resolveByNode.delete(nodeId);
    await act(async () => { resolve(thumbnail); });
  };
}

beforeEach(() => {
  renderer = null;
  fetchThumbnail.mockReset().mockResolvedValue(thumbnail);
  getFileLink.mockReset();
  let urlCount = 0;
  createUrl.mockClear().mockImplementation(() => `blob:thumbnail-${++urlCount}`);
  revokeUrl.mockClear().mockImplementation(() => undefined);
});

afterEach(() => {
  act(() => { renderer?.unmount(); });
});

describe('useImageThumbnails', () => {
  it('starts four visible-first requests and replaces the old queued range on scroll', async () => {
    const complete = pendingRequests();
    await show([11, 12, 13, 14, 15, 16]);
    expect(fetchThumbnail.mock.calls).toEqual([[3, 11], [3, 12], [3, 13], [3, 14]]);

    await show([21, 20, 11]);
    expect(fetchThumbnail).toHaveBeenCalledTimes(4);
    await complete(12);
    expect(fetchThumbnail).toHaveBeenLastCalledWith(3, 21);
    await complete(13);
    expect(fetchThumbnail).toHaveBeenLastCalledWith(3, 20);
    expect(fetchThumbnail.mock.calls.map(([, nodeId]) => nodeId)).toEqual([11, 12, 13, 14, 21, 20]);
  });

  it('keeps a completed frame while paused and defers queued loads until the view returns', async () => {
    const complete = pendingRequests();
    const props = { scopeKey: 'labels:42', libraryId: 3, targetIds: [11, 12, 13, 14, 15] };
    await act(async () => { renderer = TestRenderer.create(<Probe {...props} />); });
    await act(async () => { renderer!.update(<Probe {...props} paused />); });
    await complete(11);
    const url = readyUrl(11);
    expect(fetchThumbnail).toHaveBeenCalledTimes(4);
    await act(async () => { renderer!.update(<Probe {...props} />); });
    expect(fetchThumbnail).toHaveBeenLastCalledWith(3, 15);
    expect(readyUrl(11)).toBe(url);
  });

  it('keeps successful thumbnails across scroll and a paused range and revokes them when the scope changes', async () => {
    await show([1, 2]);
    const firstUrl = readyUrl(1);
    const secondUrl = readyUrl(2);
    await show([2, 3]);
    await show([]);
    await show([1, 2]);
    expect(readyUrl(1)).toBe(firstUrl);
    expect(fetchThumbnail.mock.calls).toEqual([[3, 1], [3, 2], [3, 3]]);
    expect(revokeUrl).not.toHaveBeenCalled();

    await show([1], 'gallery:40:session:2', 4);
    const nextUrl = readyUrl(1);
    expect(nextUrl).not.toBe(firstUrl);
    expect(revokeUrl).toHaveBeenCalledWith(firstUrl);
    expect(revokeUrl).toHaveBeenCalledWith(secondUrl);
    expect(result.thumbnails.has(2)).toBe(false);
    expect(fetchThumbnail).toHaveBeenLastCalledWith(4, 1);

    act(() => { renderer?.unmount(); renderer = null; });
    expect(revokeUrl).toHaveBeenCalledWith(nextUrl);
  });

  it('drops late results from the previous scope before allocating a URL', async () => {
    const complete = pendingRequests();
    await show([1]);
    await show([2], 'new gallery');
    await complete(2);
    await complete(1);
    expect(readyUrl(2)).toBe('blob:thumbnail-1');
    expect(result.thumbnails.has(1)).toBe(false);
    expect(createUrl).toHaveBeenCalledTimes(1);
  });

  it('retries a network failure once and preserves a server fallback without retrying it', async () => {
    fetchThumbnail.mockImplementation(async (_libraryId: number, nodeId: number) => {
      if (nodeId === 42) return null;
      throw new Error('Unavailable');
    });
    await show([41, 42]);
    expect(fetchThumbnail.mock.calls).toEqual([[3, 41], [3, 42], [3, 41]]);
    expect(result.thumbnails.get(41)?.status).toBe('failed');
    expect(result.thumbnails.get(42)?.status).toBe('fallback');

    fetchThumbnail.mockResolvedValue(thumbnail);
    await act(async () => { result.retryThumbnail(41); });
    expect(readyUrl(41)).toBe('blob:thumbnail-1');
    expect(fetchThumbnail).toHaveBeenLastCalledWith(3, 41);
    expect(fetchThumbnail).toHaveBeenCalledTimes(4);
  });

  it('shares the request budget with original-cover fallbacks and discards fallback links on a scope change', async () => {
    const originalUrl = 'https://fixture.invalid/cover.jpg';
    let completeOriginal!: (url: string) => void;
    const pendingOriginal = new Promise<string>(resolve => { completeOriginal = resolve; });
    fetchThumbnail.mockResolvedValue(null);
    getFileLink.mockReturnValue(pendingOriginal);

    await show([1, 2, 3, 4, 5], 'archive', 3, 'cover');
    expect(fetchThumbnail.mock.calls).toEqual([[3, 1, 'cover'], [3, 2, 'cover'], [3, 3, 'cover'], [3, 4, 'cover']]);
    expect(getFileLink).toHaveBeenCalledTimes(4);
    expect(getFileLink).toHaveBeenCalledWith(1, 3, 120);

    await show([], 'other archive', 3, 'cover');
    await act(async () => { completeOriginal(originalUrl); });
    expect(result.thumbnails.size).toBe(0);
    expect(getFileLink).toHaveBeenCalledTimes(4);

    await show([1], 'other archive', 3, 'cover');
    expect(readyUrl(1)).toBe(originalUrl);
    await show([1], 'other archive', 3, 'grid');
    expect(result.thumbnails.get(1)?.status).toBe('fallback');
    expect(revokeUrl).not.toHaveBeenCalled();
  });

  it('keeps aspect-preserving thumbnails without serving the original when fallback is disabled', async () => {
    fetchThumbnail.mockResolvedValueOnce(null).mockResolvedValueOnce(thumbnail);
    await show([1, 2], 'label results', 3, 'cover', false);

    expect(result.thumbnails.get(1)?.status).toBe('fallback');
    expect(readyUrl(2)).toBe('blob:thumbnail-1');
    expect(fetchThumbnail.mock.calls).toEqual([[3, 1, 'cover'], [3, 2, 'cover']]);
    expect(getFileLink).not.toHaveBeenCalled();
  });

  it('rejects errors from replaced URLs and stops after one automatic decode retry', async () => {
    await show([41, 42]);
    const original = readyUrl(41);
    const neighbor = readyUrl(42);
    await act(async () => { result.thumbnailLoadFailed(41, original); });
    const retry = readyUrl(41);
    expect(retry).not.toBe(original);
    expect(revokeUrl).toHaveBeenCalledWith(original);

    await act(async () => { result.thumbnailLoadFailed(41, original); });
    expect(readyUrl(41)).toBe(retry);
    await act(async () => { result.thumbnailLoadFailed(41, retry); });
    expect(result.thumbnails.get(41)?.status).toBe('failed');
    expect(readyUrl(42)).toBe(neighbor);
    expect(fetchThumbnail.mock.calls).toEqual([[3, 41], [3, 42], [3, 41]]);
  });

  it('waits for an invalidated request to settle and accepts only the replacement', async () => {
    const complete = pendingRequests();
    await show([41]);
    await act(async () => { result.invalidateThumbnail(41); });
    expect(fetchThumbnail).toHaveBeenCalledTimes(1);
    await complete(41);
    expect(fetchThumbnail).toHaveBeenCalledTimes(2);
    expect(createUrl).not.toHaveBeenCalled();
    await complete(41);
    expect(readyUrl(41)).toBe('blob:thumbnail-1');
  });

  it('evicts inactive thumbnails above the byte limit and keeps mounted URLs stable', async () => {
    fetchThumbnail.mockResolvedValue(new Blob([new Uint8Array(1024 * 1024)], { type: 'image/png' }));
    await show(Array.from({ length: 13 }, (_, index) => index + 1));
    const firstUrl = readyUrl(1);
    const lastUrl = readyUrl(13);
    expect(revokeUrl).not.toHaveBeenCalled();

    await show([13]);
    expect(readyUrl(13)).toBe(lastUrl);
    expect(result.thumbnails.has(1)).toBe(false);
    expect(revokeUrl.mock.calls).toEqual([[firstUrl]]);
    expect(fetchThumbnail).toHaveBeenCalledTimes(13);
  });
});

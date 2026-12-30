import type { ComponentProps } from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import OutlineIcon from '@/components/ui/outline-icon';
import { ViewerInputContext } from '@/contexts/viewer-input.context';
import type { AppLocale } from '@/shared/i18n';
import { I18nProvider } from '@/shared/i18n/react';
import GalleryViewer from './index';

const { batchGetFileLinks, fetchGalleryThumbnail, useActivitySummaries } = vi.hoisted(() => ({
  batchGetFileLinks: vi.fn(),
  fetchGalleryThumbnail: vi.fn(),
  useActivitySummaries: vi.fn(() => new Map()),
}));

vi.mock('@/features/personal-activity/hooks', async importOriginal => ({
  ...await importOriginal<typeof import('@/features/personal-activity/hooks')>(),
  useActivitySummaries,
}));
vi.mock('@douyinfe/semi-ui', () => ({
  Button: (props: ComponentProps<'button'>) => <button {...props} />,
  Modal: () => null,
  Tooltip: ({ children }: ComponentProps<'div'>) => children,
}));
vi.mock('@douyinfe/semi-icons', () => ({}));
vi.mock('@/components/ui/context-menu/viewer-context-menu', () => ({
  useViewerContextMenu: () => ({ openMenu: vi.fn(), closeMenu: vi.fn(), fallback: null }),
  ViewerContextMenu: () => null,
}));
vi.mock('@/features/file-explorer/hooks/useNodePropertiesOverlay', () => ({
  useNodePropertiesOverlay: () => ({ showNodeProperties: vi.fn() }),
}));
vi.mock('@/features/file-explorer/services/file.api', () => ({
  batchGetFileLinks,
  getChildrenByNodeId: async () => Array.from({ length: 60 }, (_, index) => ({
    id: 41 + index,
    name: ['封面', '相邻图片'][index] ?? `图片 ${index + 1}`,
    ext: 'png',
    type: 'file',
  })),
}));
vi.mock('@/features/file-viewer/services/gallery-thumbnail.api', () => ({ fetchGalleryThumbnail }));
vi.mock('@/features/file-viewer/session', () => ({ useViewerSession: () => ({ markInteracted: vi.fn(), notifyRetentionChanged: vi.fn() }) }));
vi.mock('@/features/file-viewer/services/floating-video.service', () => ({
  floatingVideoService: { getState: () => ({}), subscribe: () => () => undefined },
}));

const failedNodeId = 41;
const imageName = '封面.png';
const imageUrl = (id: number, attempt = 1) => `https://fixtures.invalid/${id}.png?attempt=${attempt}`;
const grid = Object.assign(new EventTarget(), { clientWidth: 368, clientHeight: 360, scrollHeight: 5200, scrollTop: 0 });
const frames = new Map<number, FrameRequestCallback>();
let frameId = 0;
let viewer: TestRenderer.ReactTestRenderer;

function gallery(reloadToken = 0, locale: AppLocale = 'zh-CN', host: Window = window) {
  return (
    <I18nProvider locale={locale}>
      <ViewerInputContext.Provider value={{ window: host, windowId: host === window ? 'main' : 'child', focused: true }}>
        <GalleryViewer
          accountScope={null}
          contentRevision={null}
          folderNodeId={40}
          libraryId={3}
          reloadToken={reloadToken}
          tabId="gallery-loading-test"
        />
      </ViewerInputContext.Provider>
    </I18nProvider>
  );
}

function advanceFrame() {
  const pending = Array.from(frames.values());
  frames.clear();
  pending.forEach(callback => callback(0));
}

function findThumbnail(name = imageName) {
  return viewer.root.findAllByType('img').find(node => node.props.alt === name);
}

function thumbnail(name = imageName) {
  const image = findThumbnail(name);
  if (!image) throw new Error(`Missing gallery thumbnail ${name}`);
  return image;
}

function isHidden(node: TestRenderer.ReactTestInstance) {
  for (let target: TestRenderer.ReactTestInstance | null = node; target; target = target.parent) {
    if (target.props.hidden) return true;
  }
  return false;
}

function imageEvent(src: string, size = 100) {
  return { currentTarget: { src, currentSrc: src, naturalWidth: size, naturalHeight: size } };
}

function failThumbnail() {
  const image = thumbnail();
  image.props.onError(imageEvent(image.props.src));
}

function retryButton(label = `重试加载 ${imageName}`) {
  const retry = viewer.root.findAllByType('button')
    .find(button => button.props['aria-label'] === label);
  if (!retry) throw new Error('Missing accessible image retry button');
  expect(retry.props.title).toBe(label);
  return retry;
}

async function scrollTo(scrollTop: number) {
  await act(async () => {
    grid.scrollTop = scrollTop;
    viewer.root.findByProps({ className: 'gallery-grid' }).props.onScroll({ currentTarget: grid });
    advanceFrame();
  });
}

beforeEach(async () => {
  grid.scrollTop = 0;
  grid.clientWidth = 368;
  frameId = 0;
  frames.clear();
  batchGetFileLinks.mockReset();
  batchGetFileLinks.mockImplementation(async ({ nodeIds }: { nodeIds: number[] }) => (
    new Map(nodeIds.map(id => [id, imageUrl(id)]))
  ));
  fetchGalleryThumbnail.mockReset().mockResolvedValue(null);
  useActivitySummaries.mockClear();
  vi.stubGlobal('ResizeObserver', class {
    observe = vi.fn();
    disconnect = vi.fn();
  });
  vi.stubGlobal('window', {
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    requestAnimationFrame: (callback: FrameRequestCallback) => {
      frameId += 1;
      frames.set(frameId, callback);
      return frameId;
    },
    cancelAnimationFrame: (id: number) => frames.delete(id),
  });
  await act(async () => {
    viewer = TestRenderer.create(
      gallery(),
      { createNodeMock: ({ props }) => props.className === 'gallery-grid' ? grid : null },
    );
  });
  act(advanceFrame);
  batchGetFileLinks.mockClear();
});

afterEach(() => {
  act(() => viewer?.unmount());
  vi.unstubAllGlobals();
});

it('shows the image without a caption and never requests item summaries while scrolling', async () => {
  const card = viewer.root.findByProps({ className: 'gallery-card', title: imageName });
  expect(card.props['aria-label']).toBe(imageName);
  expect(card.findByType('img').props.alt).toBe(imageName);
  expect(card.findAllByType('span')).toHaveLength(1);
  await scrollTo(2500);
  expect(viewer.root.findAllByProps({ className: 'card-meta' })).toHaveLength(0);
  expect(useActivitySummaries).not.toHaveBeenCalled();
});

it('remeasures the same grid in the detached window, through split resizing and after docking', async () => {
  const columns = () => viewer.root.findByProps({ className: 'gallery-grid-content' }).props.style.gridTemplateColumns;
  const original = columns();
  const disconnect = vi.fn();
  const observe = vi.fn();
  let measure!: () => void;
  const child = {
    ...window,
    document: { defaultView: { ResizeObserver: class {
      constructor(callback: () => void) { measure = callback; }
      observe = observe;
      disconnect = disconnect;
    } } },
  } as unknown as Window;
  grid.clientWidth = 0;
  await act(async () => viewer.update(gallery(0, 'zh-CN', child)));
  expect(observe).toHaveBeenCalledWith(grid);
  expect(columns()).toBe(original);
  grid.clientWidth = 1080;
  await act(async () => measure());
  const wide = columns();
  expect(wide).not.toBe(original);
  grid.clientWidth = 510;
  await act(async () => measure());
  expect(columns()).not.toBe(wide);
  grid.clientWidth = 368;
  await act(async () => viewer.update(gallery()));
  expect(disconnect).toHaveBeenCalledOnce();
  expect(columns()).toBe(original);
});

it('pinches the thumbnail grid independently of the detail image and restores the first visible row', async () => {
  const cardWidth = () => parseFloat(viewer.root.findByProps({ className: 'gallery-grid-content' }).props.style['--gallery-grid-card-width']);
  const wheel = (ctrlKey: boolean) => {
    const event = Object.assign(new Event('wheel', { cancelable: true }), { ctrlKey, deltaMode: 0, deltaX: 0, deltaY: -40 });
    act(() => { grid.dispatchEvent(event); });
    return event;
  };
  expect(viewer.root.findAllByProps({ 'aria-label': '重置视图' })).toHaveLength(0);
  expect(wheel(false).defaultPrevented).toBe(false);
  const originalWidth = cardWidth();
  const originalScroll = 2 * (originalWidth + 12);
  await scrollTo(originalScroll);
  expect(wheel(true).defaultPrevented).toBe(true);
  act(advanceFrame);
  expect(cardWidth()).toBeGreaterThan(originalWidth);
  // Two columns become one. The fifth image stays at the top.
  expect(grid.scrollTop).toBe(4 * (cardWidth() + 12));
  await act(async () => viewer.root.findByProps({ title: '图片 5.png' }).props.onClick());
  expect(viewer.root.findAllByProps({ 'aria-label': '重置视图' })).toHaveLength(0);
  expect(wheel(true).defaultPrevented).toBe(false);
  act(() => viewer.root.findByProps({ 'aria-label': '返回图集' }).props.onClick());
  act(advanceFrame);
  act(() => viewer.root.findByProps({ 'aria-label': '重置视图' }).props.onClick());
  act(advanceFrame);
  expect(viewer.root.findAllByProps({ 'aria-label': '重置视图' })).toHaveLength(0);
  expect(grid.scrollTop).toBe(originalScroll);
  expect(cardWidth()).toBe(originalWidth);
});

it('re-signs only the broken image and ignores repeated events from the old source', async () => {
  const original = thumbnail();
  expect(original.props.src).toBe(imageUrl(failedNodeId));
  expect(thumbnail('相邻图片.png').props.src).toBe(imageUrl(42));
  const handleOldError = original.props.onError;
  const oldEvent = imageEvent(original.props.src);
  batchGetFileLinks.mockResolvedValueOnce(new Map([[failedNodeId, imageUrl(failedNodeId, 2)]]));

  await act(async () => {
    handleOldError(oldEvent);
    handleOldError(oldEvent);
  });

  expect(batchGetFileLinks).toHaveBeenCalledOnce();
  expect(batchGetFileLinks).toHaveBeenLastCalledWith(expect.objectContaining({ libraryId: 3, nodeIds: [failedNodeId] }));
  expect(thumbnail().props.src).toBe(imageUrl(failedNodeId, 2));
  expect(thumbnail('相邻图片.png').props.src).toBe(imageUrl(42));

  act(() => handleOldError(oldEvent));
  expect(batchGetFileLinks).toHaveBeenCalledOnce();
  expect(thumbnail().props.src).toBe(imageUrl(failedNodeId, 2));
});

it('offers an accessible single-image retry when the fresh link also fails', async () => {
  batchGetFileLinks.mockResolvedValueOnce(new Map([[failedNodeId, imageUrl(failedNodeId, 2)]]));
  await act(async () => failThumbnail());
  await act(async () => failThumbnail());

  const retry = retryButton();
  expect(retry.findByType(OutlineIcon).props.name).toBe('refresh');
  expect(batchGetFileLinks).toHaveBeenCalledOnce();
  expect(thumbnail('相邻图片.png').props.src).toBe(imageUrl(42));

  batchGetFileLinks.mockResolvedValueOnce(new Map([[failedNodeId, imageUrl(failedNodeId, 3)]]));
  await act(async () => retry.props.onClick({ stopPropagation: vi.fn() }));

  expect(batchGetFileLinks.mock.calls.map(([request]) => request.nodeIds)).toEqual([[failedNodeId], [failedNodeId]]);
  expect(thumbnail().props.src).toBe(imageUrl(failedNodeId, 3));
  expect(thumbnail('相邻图片.png').props.src).toBe(imageUrl(42));
});

it('localizes a failed server thumbnail and retries the same thumbnail node in English', async () => {
  fetchGalleryThumbnail.mockImplementation(async (_libraryId, id) => {
    if (id === failedNodeId) throw new Error('Fixture thumbnail unavailable');
    return null;
  });
  await act(async () => viewer.update(gallery(1)));
  expect(retryButton().props['data-file-label-node-id']).toBe(failedNodeId);
  fetchGalleryThumbnail.mockClear().mockResolvedValue(new Blob(['small image'], { type: 'image/jpeg' }));

  act(() => viewer.update(gallery(1, 'en-US')));
  const retry = retryButton('Retry loading 封面.png');
  expect(retry.props['data-file-label-node-id']).toBe(failedNodeId);
  expect(fetchGalleryThumbnail).not.toHaveBeenCalled();
  await act(async () => retry.props.onClick());
  expect(fetchGalleryThumbnail.mock.calls).toEqual([[3, failedNodeId]]);
  expect(thumbnail().props.src).toMatch(/^blob:/);

  batchGetFileLinks.mockClear();
  await act(async () => viewer.root.findByProps({ title: imageName }).props.onClick());
  expect(batchGetFileLinks.mock.calls.map(([request]) => request.nodeIds)).toEqual([[failedNodeId]]);
  expect(viewer.root.findByProps({ className: 'gallery-detail-image' }).props.src).toBe(imageUrl(failedNodeId));
});

it('localizes the detail retry in place and re-signs the same original node', async () => {
  await act(async () => viewer.root.findByProps({ title: imageName }).props.onClick());
  const detailImage = () => viewer.root.findByProps({ className: 'gallery-detail-image' });
  batchGetFileLinks.mockResolvedValueOnce(new Map([[failedNodeId, imageUrl(failedNodeId, 2)]]));
  await act(async () => detailImage().props.onError());
  act(() => detailImage().props.onError());
  expect(retryButton().props.className).toBe('gallery-tool-button');

  batchGetFileLinks.mockClear().mockResolvedValueOnce(new Map([[failedNodeId, imageUrl(failedNodeId, 3)]]));
  act(() => viewer.update(gallery(0, 'en-US')));
  const retry = retryButton('Retry loading 封面.png');
  expect(retry.props.className).toBe('gallery-tool-button');
  expect(batchGetFileLinks).not.toHaveBeenCalled();
  await act(async () => retry.props.onClick());
  expect(batchGetFileLinks.mock.calls.map(([request]) => request.nodeIds)).toEqual([[failedNodeId]]);
  expect(detailImage().props.src).toBe(imageUrl(failedNodeId, 3));
  expect(detailImage().props.alt).toBe(imageName);
});

it('can retry an image that the batch link response omitted', async () => {
  batchGetFileLinks.mockImplementationOnce(async ({ nodeIds }: { nodeIds: number[] }) => (
    new Map(nodeIds.filter(id => id !== failedNodeId).map(id => [id, imageUrl(id)]))
  ));
  await act(async () => viewer.update(gallery(1)));
  expect(findThumbnail()).toBeUndefined();
  const neighbor = thumbnail('相邻图片.png');
  expect(neighbor.props.src).toBe(imageUrl(42));
  const retry = retryButton();
  expect(isHidden(retry)).toBe(false);

  batchGetFileLinks.mockClear();
  batchGetFileLinks.mockResolvedValueOnce(new Map([[failedNodeId, imageUrl(failedNodeId, 2)]]));
  await act(async () => retry.props.onClick({ stopPropagation: vi.fn() }));

  expect(batchGetFileLinks.mock.calls.map(([request]) => request.nodeIds)).toEqual([[failedNodeId]]);
  expect(thumbnail().props.src).toBe(imageUrl(failedNodeId, 2));
  expect(thumbnail('相邻图片.png')).toBe(neighbor);
});

it('keeps a loaded thumbnail mounted beyond the grid window within the memory budget', async () => {
  const original = thumbnail();
  const oversized = thumbnail('相邻图片.png');
  act(() => {
    original.props.onLoad(imageEvent(original.props.src));
    oversized.props.onLoad(imageEvent(oversized.props.src, 5000));
  });
  await scrollTo(4350);
  expect(thumbnail()).toBe(original);
  expect(isHidden(original)).toBe(true);
  expect(findThumbnail('相邻图片.png')).toBeUndefined();
  expect(findThumbnail('图片 3.png')).toBeUndefined();
  await scrollTo(0);

  expect(thumbnail()).toBe(original);
  expect(isHidden(original)).toBe(false);
  expect(thumbnail().props.src).toBe(imageUrl(failedNodeId));
  expect(batchGetFileLinks.mock.calls.flatMap(([request]) => request.nodeIds)).not.toContain(failedNodeId);
});

it('does not apply a pending image retry after the gallery reloads', async () => {
  let finishRetry!: (links: Map<number, string>) => void;
  batchGetFileLinks.mockReturnValueOnce(new Promise<Map<number, string>>(resolve => { finishRetry = resolve; }));
  await act(async () => failThumbnail());
  expect(batchGetFileLinks).toHaveBeenCalledOnce();

  batchGetFileLinks.mockImplementation(async ({ nodeIds }: { nodeIds: number[] }) => (
    new Map(nodeIds.map(id => [id, imageUrl(id, 3)]))
  ));
  await act(async () => viewer.update(gallery(1)));
  expect(thumbnail().props.src).toBe(imageUrl(failedNodeId, 3));

  await act(async () => finishRetry(new Map([[failedNodeId, imageUrl(failedNodeId, 2)]])));
  expect(thumbnail().props.src).toBe(imageUrl(failedNodeId, 3));
});

it('reuses the server thumbnail after unmount and requests the original only when opened', async () => {
  fetchGalleryThumbnail.mockClear().mockResolvedValue(new Blob(['small image'], { type: 'image/jpeg' }));
  await act(async () => viewer.update(gallery(1)));
  const firstImage = thumbnail();
  const thumbnailUrl = firstImage.props.src;
  expect(thumbnailUrl).toMatch(/^blob:/);
  expect(batchGetFileLinks).not.toHaveBeenCalled();

  await scrollTo(4350);
  expect(findThumbnail()).toBeUndefined();
  await scrollTo(0);
  expect(thumbnail()).not.toBe(firstImage);
  expect(thumbnail().props.src).toBe(thumbnailUrl);
  expect(fetchGalleryThumbnail.mock.calls.filter(([, id]) => id === failedNodeId)).toHaveLength(1);

  await act(async () => viewer.root.findByProps({ title: imageName }).props.onClick());
  expect(batchGetFileLinks.mock.calls.map(([request]) => request.nodeIds)).toEqual([[failedNodeId]]);
  expect(viewer.root.findByProps({ className: 'gallery-detail-image' }).props.src).toBe(imageUrl(failedNodeId));
});

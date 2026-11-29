import TestRenderer, { act } from 'react-test-renderer';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { ViewerMenuItem } from '@/components/ui/context-menu/viewer-context-menu';
import { LibraryWorkspaceControlsContext, type WorkspaceFileLabelPicker } from '@/contexts/library-workspace-controls.context';
import type { ArchiveCardDTO, ArchiveCardsPageResult } from '@/features/file-explorer/services/file.api';
import { CardFileLabelDots, FileLabelDots } from '@/features/file-labels/components/FileLabelDots';
import { recordLibraryVideoDuration } from '@/features/file-viewer/services/video-duration-observations';
import { runtimeLogger } from '@/utils/runtimeLogger';
import VideoArchiveViewer from './index';

const { batchGetFileLinks, fetchArchiveCardsPage, getFileLink, openMenu } = vi.hoisted(() => ({
  batchGetFileLinks: vi.fn(),
  fetchArchiveCardsPage: vi.fn(),
  getFileLink: vi.fn(),
  openMenu: vi.fn(),
}));
const visibleLabels = vi.hoisted(() => ({
  containerRef: vi.fn(),
  badgesByNode: new Map([[23, [{ id: 9, name: '红色', color: '#ff6566', enabled: 1 }]]]),
}));
vi.mock('@/features/file-labels/hooks/useViewerFileLabelBadges', () => ({ useViewerFileLabelBadges: () => visibleLabels }));

vi.mock('@douyinfe/semi-ui', () => ({
  Input: () => null,
  Modal: () => null,
  Spin: () => null,
  Toast: {},
}));
vi.mock('@douyinfe/semi-icons', () => ({ IconCrossStroked: () => null }));
vi.mock('@/features/file-explorer/services/file.api', () => ({
  batchGetFileLinks,
  fetchArchiveCardsPage,
  getFileLink,
  getChildrenByNodeId: vi.fn(),
  renameNode: vi.fn(),
}));
vi.mock('@/features/file-explorer/services/node-deletion', () => ({ softDeleteNodeSubtree: vi.fn() }));
vi.mock('@/features/file-viewer/session', () => ({ useViewerSession: () => ({ capture: vi.fn() }) }));
vi.mock('@/hooks/useFileViewer', () => ({ useFileViewer: () => ({ closeTabByNodeId: vi.fn(), setFileUrl: vi.fn() }) }));
vi.mock('@/features/file-explorer/hooks/useNodePropertiesOverlay', () => ({
  useNodePropertiesOverlay: () => ({ showNodeProperties: vi.fn() }),
}));
vi.mock('@/components/ui/context-menu/viewer-context-menu', () => ({
  useViewerContextMenu: () => ({ openMenu, closeMenu: vi.fn(), fallback: null }),
  ViewerContextMenu: () => null,
}));

const folderNodeId = 40;
const libraryId = 3;
const coverUrl = 'https://fixtures.invalid/cover.jpg';
const previewUrl = 'https://fixtures.invalid/preview.webm';
const sourceUrl = (nodeId: number) => `https://fixtures.invalid/media/${nodeId}`;

interface PreviewTarget {
  dataset: { collectionPreviewId: string };
}

class FixtureObserver {
  readonly targets: PreviewTarget[] = [];

  constructor(private callback: IntersectionObserverCallback, options?: IntersectionObserverInit) {
    if (options?.rootMargin === '120px 0px') previewObservers.push(this);
  }

  observe(target: PreviewTarget) {
    this.targets.push(target);
  }

  disconnect() {}

  emit(id: number, isIntersecting: boolean) {
    const target = this.targets.find(element => element.dataset.collectionPreviewId === String(id));
    if (!target) throw new Error(`Missing observed collection ${id}`);
    this.callback(
      [{ target, isIntersecting }] as unknown as IntersectionObserverEntry[],
      this as unknown as IntersectionObserver,
    );
  }
}

let viewer: TestRenderer.ReactTestRenderer;
const previewObservers: FixtureObserver[] = [];

function collection(id: number, coverNodeId?: number): ArchiveCardDTO {
  return { id, name: `Collection ${id}`, cardKind: 'collection', coverNodeId };
}

function page(items: ArchiveCardDTO[], offset = 0, hasMore = false): ArchiveCardsPageResult {
  return { items, offset, limit: 80, total: offset + items.length + Number(hasMore), hasMore };
}

function archive(reloadToken = 0) {
  return (
    <VideoArchiveViewer
      accountScope="fixture"
      contentRevision={null}
      fileUrl="video-archive://fixtures/40"
      folderNodeId={folderNodeId}
      libraryId={libraryId}
      reloadToken={reloadToken}
      tabId="video-collection-cover-test"
    />
  );
}

async function renderArchive(fileLabelPicker?: WorkspaceFileLabelPicker) {
  const viewport = Object.assign(new EventTarget(), {
    querySelectorAll: (selector: string) => {
      expect(selector).toBe('[data-collection-preview-id]');
      return viewer.root.findAllByType('article').flatMap(row => {
        const id = row.props['data-collection-preview-id'];
        return id === undefined ? [] : [{ dataset: { collectionPreviewId: String(id) } }];
      });
    },
  });
  await act(async () => {
    viewer = TestRenderer.create(<LibraryWorkspaceControlsContext.Provider value={{ fileLabelPicker }}>
      {archive()}
    </LibraryWorkspaceControlsContext.Provider>, {
      createNodeMock: ({ props }) => props.className === 'table-surface' ? viewport : null,
    });
  });
}

async function emitVisibility(id: number, isIntersecting: boolean) {
  const observer = previewObservers.at(-1);
  if (!observer) throw new Error('Missing collection preview observer');
  await act(async () => observer.emit(id, isIntersecting));
}

function collectionCard(id: number) {
  return viewer.root.findByProps({ 'data-collection-preview-id': id });
}

function expectCollectionPlaceholder(id: number) {
  expect(collectionCard(id).findByProps({ className: 'card-cover-fallback collection' })).toBeDefined();
}

function collageTiles(id: number, count: number) {
  const grid = collectionCard(id).findAllByType('div')
    .find(element => element.props['data-collection-preview-count'] === count);
  if (!grid) throw new Error(`Missing ${count}-tile collection preview ${id}`);
  return grid.findAllByType('div').filter(element => Number.isInteger(element.props['data-collection-preview-tile']));
}

function clip(id: number, sortOrder: number, coverNodeId?: number): ArchiveCardDTO {
  return { id, name: `Clip ${id}`, mediaNodeId: id + 100, sortOrder, coverNodeId };
}

beforeEach(() => {
  vi.stubGlobal('IntersectionObserver', FixtureObserver);
  previewObservers.length = 0;
  batchGetFileLinks.mockReset().mockResolvedValue(new Map([[900, coverUrl]]));
  fetchArchiveCardsPage.mockReset();
  getFileLink.mockReset().mockResolvedValue(previewUrl);
  openMenu.mockReset();
});

it('labels the video archive entry itself when it represents a file or a collection', async () => {
  fetchArchiveCardsPage.mockResolvedValueOnce(page([collection(20), clip(23, 1)]));
  const openPicker = vi.fn();
  await renderArchive({ libraryId, open: openPicker });

  for (const [kind, id, title] of [['collection', 20, 'Collection 20'], ['media', 23, 'Clip 23']] as const) {
    const row = viewer.root.findAllByType('article').find(article => article.props['data-card-kind'] === kind);
    if (!row) throw new Error(`Missing ${kind} archive card`);
    act(() => row.props.onContextMenu({}));
    const menu = openMenu.mock.lastCall?.[1] as ViewerMenuItem[];
    const action = menu.find(item => item.key === 'file-labels');
    if (!action || 'type' in action) throw new Error('Missing file label action');
    await act(async () => { await action.onClick(); });
    expect(openPicker).toHaveBeenLastCalledWith(id, title);
  }

  expect(getFileLink).not.toHaveBeenCalled();
});

it('anchors labels to the whole video card and uses the title column in list rows', async () => {
  fetchArchiveCardsPage.mockResolvedValueOnce(page([{ ...clip(23, 1), durationSeconds: 45 }]));
  await renderArchive();
  for (const layout of ['卡片视图', '紧凑网格', '列表视图']) {
    const button = viewer.root.findAllByType('button').find(item => item.props['aria-label'] === layout);
    act(() => button!.props.onClick());
    const card = viewer.root.findByType('article');
    expect(card.props['data-file-label-node-id']).toBe(23);
    const isList = layout === '列表视图';
    const labels = card.findByType(isList ? FileLabelDots : CardFileLabelDots);
    const labelParent = isList ? card.findByProps({ className: 'card-title-line' }) : card;
    expect(labels.parent).toBe(labelParent);
    expect(labels.props.tags).toEqual(visibleLabels.badgesByNode.get(23));
    expect(card.findByProps({ className: 'card-summary' }).parent?.props.className)
      .toBe(isList ? 'card-meta' : 'card-cover');
  }
});

afterEach(() => {
  act(() => viewer?.unmount());
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it('keeps the supplied cover and uses the first two tiles of a three-video collection in playback order', async () => {
  fetchArchiveCardsPage
    .mockResolvedValueOnce(page([collection(10, 900), collection(20)]))
    .mockResolvedValueOnce(page([collection(21)], 0, true))
    .mockResolvedValueOnce(page([
      clip(23, 1),
      collection(24),
      clip(25, 2),
      clip(22, 1, 901),
    ], 1));
  batchGetFileLinks
    .mockResolvedValueOnce(new Map([[900, coverUrl]]))
    .mockResolvedValueOnce(new Map([[901, sourceUrl(901)], [123, previewUrl], [125, sourceUrl(125)]]));

  await renderArchive();
  expect(viewer.root.findByType('img').props.src).toBe(coverUrl);
  expect(batchGetFileLinks).toHaveBeenCalledWith(expect.objectContaining({ nodeIds: [900] }));
  expect(previewObservers.at(-1)?.targets).toEqual([{ dataset: { collectionPreviewId: '20' } }]);
  expectCollectionPlaceholder(20);
  await emitVisibility(20, false);
  expect(fetchArchiveCardsPage).toHaveBeenCalledTimes(1);
  expect(batchGetFileLinks).toHaveBeenCalledTimes(1);

  await emitVisibility(20, true);
  expect(fetchArchiveCardsPage.mock.calls.slice(1).map(([request]) => [request.nodeId, request.offset]))
    .toEqual([[20, 0], [20, 1]]);
  expect(batchGetFileLinks).toHaveBeenLastCalledWith(expect.objectContaining({ nodeIds: [901, 123, 125] }));
  expect(getFileLink).not.toHaveBeenCalled();
  const tiles = collageTiles(20, 2);
  expect(tiles).toHaveLength(2);
  expect(tiles[0].findByType('img').props.src).toBe(sourceUrl(901));
  const video = tiles[1].findByType('video');
  expect(video.props).toMatchObject({ src: previewUrl, muted: true, preload: 'metadata' });
  const media = { duration: 2, currentTime: 0 };
  video.props.onLoadedMetadata({ currentTarget: media });
  expect(media.currentTime).toBe(0.5);

  await emitVisibility(20, false);
  await emitVisibility(20, true);
  expect(fetchArchiveCardsPage).toHaveBeenCalledTimes(3);
});

it('stops looking up pages and signing video links at the first nine usable entries', async () => {
  const firstPageRows = Array.from({ length: 6 }, (_, index) => clip(100 + index, index));
  const secondPageRows = Array.from({ length: 6 }, (_, index) => clip(106 + index, index + 6));
  const selectedNodeIds = Array.from({ length: 9 }, (_, index) => 200 + index);
  fetchArchiveCardsPage
    .mockResolvedValueOnce(page([collection(20)]))
    .mockResolvedValueOnce(page([collection(21), ...firstPageRows], 0, true))
    .mockResolvedValueOnce(page(secondPageRows, 7, true));
  batchGetFileLinks.mockResolvedValue(new Map(selectedNodeIds.map(id => [id, sourceUrl(id)])));

  await renderArchive();
  await emitVisibility(20, true);

  expect(fetchArchiveCardsPage.mock.calls.slice(1).map(([request]) => [request.nodeId, request.offset]))
    .toEqual([[20, 0], [20, 7]]);
  expect(batchGetFileLinks.mock.calls.map(([request]) => request.nodeIds)).toEqual([selectedNodeIds]);
  expect(collageTiles(20, 9).map(tile => tile.findByType('video').props.src))
    .toEqual(selectedNodeIds.map(sourceUrl));
});

it('uses video if a preferred image link is missing and rebalances when a tile fails', async () => {
  fetchArchiveCardsPage
    .mockResolvedValueOnce(page([collection(20)]))
    .mockResolvedValueOnce(page([clip(21, 1, 901), clip(22, 2), clip(23, 3), clip(24, 4)]));
  batchGetFileLinks
    .mockResolvedValueOnce(new Map([122, 123, 124].map(id => [id, sourceUrl(id)])))
    .mockResolvedValueOnce(new Map([[121, sourceUrl(121)]]));

  await renderArchive();
  await emitVisibility(20, true);
  expect(batchGetFileLinks.mock.calls.map(([request]) => request.nodeIds)).toEqual([[901, 122, 123, 124], [121]]);
  const tiles = collageTiles(20, 4);
  expect(tiles.map(tile => tile.findByType('video').props.src)).toEqual([121, 122, 123, 124].map(sourceUrl));

  await act(async () => tiles[1].findByType('video').props.onError());
  expect(collageTiles(20, 2).map(tile => tile.findByType('video').props.src)).toEqual([121, 123].map(sourceUrl));
});

it('keeps placeholders for empty collections and failed reads or video previews', async () => {
  const warn = vi.spyOn(runtimeLogger, 'warn').mockImplementation(() => undefined);
  const requestError = new Error('fixture offline');
  fetchArchiveCardsPage
    .mockResolvedValueOnce(page([collection(20), collection(30), collection(40)]))
    .mockResolvedValueOnce(page([collection(21)]))
    .mockRejectedValueOnce(requestError)
    .mockResolvedValueOnce(page([{ id: 404, name: 'Broken video' }]));
  batchGetFileLinks.mockResolvedValue(new Map([[404, previewUrl]]));

  await renderArchive();
  await emitVisibility(20, true);
  await emitVisibility(30, true);
  expectCollectionPlaceholder(20);
  expectCollectionPlaceholder(30);
  expect(warn).toHaveBeenCalledWith('加载视频合集封面失败:', requestError);
  expect(batchGetFileLinks).not.toHaveBeenCalled();

  await emitVisibility(40, true);
  const video = collectionCard(40).findByType('video');
  expect(video.props.src).toBe(previewUrl);
  await act(async () => video.props.onError());
  expectCollectionPlaceholder(40);
  expect(viewer.root.findAllByType('video')).toHaveLength(0);
});

it('ignores delayed collage links from the previous reload scope', async () => {
  fetchArchiveCardsPage.mockImplementation(({ nodeId }: { nodeId: number }) =>
    Promise.resolve(nodeId === folderNodeId
      ? page([collection(20)])
      : page([{ id: 22, name: 'First clip', mediaNodeId: 301 }]))
  );
  let finishOldLinks!: (urls: Map<number, string>) => void;
  const oldLinks = new Promise<Map<number, string>>(resolve => { finishOldLinks = resolve; });
  batchGetFileLinks.mockReturnValueOnce(oldLinks).mockResolvedValueOnce(new Map([[301, previewUrl]]));

  await renderArchive();
  await emitVisibility(20, true);
  expect(batchGetFileLinks).toHaveBeenCalledTimes(1);
  await act(async () => viewer.update(archive(1)));
  await emitVisibility(20, true);
  expect(batchGetFileLinks).toHaveBeenCalledTimes(2);
  expect(collectionCard(20).findByType('video').props.src).toBe(previewUrl);

  await act(async () => finishOldLinks(new Map([[301, 'https://fixtures.invalid/stale.webm']])));
  expect(collectionCard(20).findByType('video').props.src).toBe(previewUrl);
});

it('shows the measured playback duration under the video card’s media ID, including after reopening the archive', async () => {
  const card = { id: 31, name: 'Covered video folder', mediaNodeId: 304, coverNodeId: 900, subtitleCount: 2 };
  fetchArchiveCardsPage.mockResolvedValue(page([card]));
  await renderArchive();
  expect(viewer.root.findAllByProps({ className: 'card-summary' })).toHaveLength(0);

  await act(async () => {
    recordLibraryVideoDuration({ accountScope: 'fixture', libraryId, nodeId: card.mediaNodeId, durationSeconds: 242 });
  });
  expect(viewer.root.findByProps({ className: 'card-summary' }).props.children).toBe('4:02');

  act(() => viewer.unmount());
  await renderArchive();
  expect(viewer.root.findByProps({ className: 'card-summary' }).props.children).toBe('4:02');
});

it('shows a duration read from a video frame without adding cover-source labels', async () => {
  const card = { id: 41, name: 'Uncovered video', mediaNodeId: 408 };
  fetchArchiveCardsPage.mockResolvedValue(page([card]));
  batchGetFileLinks.mockResolvedValue(new Map([[card.mediaNodeId, previewUrl]]));
  await renderArchive();
  const video = viewer.root.findByType('video');
  await act(async () => video.props.onLoadedMetadata({ currentTarget: { duration: 45, currentTime: 0 } }));
  expect(viewer.root.findByProps({ className: 'card-summary' }).props.children).toBe('0:45');
  const row = viewer.root.findByType('article');
  const text = row.findAll(node => typeof node.type === 'string')
    .flatMap(node => node.children.filter(child => typeof child === 'string'))
    .join(' ');
  expect(text).toBe('0:45 Uncovered video');
});

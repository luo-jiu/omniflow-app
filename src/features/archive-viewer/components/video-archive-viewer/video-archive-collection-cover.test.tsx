import TestRenderer, { act } from 'react-test-renderer';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { AdjustmentSlider } from '@/components/ui/adjustment-slider';
import type { ViewerMenuItem } from '@/components/ui/context-menu/viewer-context-menu';
import { LibraryWorkspaceControlsContext, type WorkspaceFileLabelPicker } from '@/contexts/library-workspace-controls.context';
import type { ArchiveCardDTO, ArchiveCardsPageResult } from '@/features/file-explorer/services/file.api';
import { FileGridCaption } from '@/features/file-labels/components/FileGridCaption';
import { CardFileLabelDots, FileLabelDots } from '@/features/file-labels/components/FileLabelDots';
import { beginLibraryVideoResumeObservation, recordLibraryVideoDuration } from '@/features/file-viewer/services/video-duration-observations';
import { runtimeLogger } from '@/utils/runtimeLogger';
import VideoArchiveViewer from './index';

const { batchGetFileLinks, fetchArchiveCardsPage, getFileLink, loadSubtitles, openMenu, setFileUrl } = vi.hoisted(() => ({
  batchGetFileLinks: vi.fn(),
  fetchArchiveCardsPage: vi.fn(),
  getFileLink: vi.fn(),
  loadSubtitles: vi.fn(),
  openMenu: vi.fn(),
  setFileUrl: vi.fn(),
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
vi.mock('@/hooks/useFileViewer', () => ({ useFileViewer: () => ({ closeTabByNodeId: vi.fn(), setFileUrl }) }));
vi.mock('@/features/file-viewer/services/video-subtitle-sources', () => ({
  loadVideoPlaylistItemSubtitleSources: loadSubtitles,
}));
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

async function renderArchive(fileLabelPicker?: WorkspaceFileLabelPicker, inlineVideo?: object) {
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
      createNodeMock: ({ props }) => {
        if (props.className === 'table-surface') return viewport;
        if (props.className === 'card-inline-video') return inlineVideo ?? null;
        return null;
      },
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
  loadSubtitles.mockReset().mockResolvedValue([]);
  openMenu.mockReset();
  setFileUrl.mockReset();
});

it('opens a direct video with its same-name subtitle even when its card has no subtitle count', async () => {
  const subtitles = [{ id: 'library:3:32', nodeId: 32, libraryId, fileName: '685477.srt', sourceType: 'library' }];
  fetchArchiveCardsPage.mockResolvedValueOnce(page([{ id: 31, name: '685477', mediaNodeId: 31, coverNodeId: 812 }]));
  loadSubtitles.mockResolvedValue(subtitles);
  await renderArchive();
  expect(loadSubtitles).not.toHaveBeenCalled();
  await act(async () => viewer.root.findByType('article').props.onDoubleClick());
  expect(loadSubtitles).toHaveBeenCalledWith(expect.objectContaining({ nodeId: 31, subtitleCardNodeId: null, libraryId }));
  expect(setFileUrl).toHaveBeenCalledWith(previewUrl, '685477', 'video', 31,
    expect.objectContaining({ videoCoverNodeId: 812, videoSubtitleSources: subtitles, returnTarget: expect.objectContaining({ nodeId: folderNodeId }) }));
});

it('resolves only the first episode at collection open and keeps the next episode’s subtitle folder', async () => {
  const subtitles = [{ id: 'library:3:32', nodeId: 32, libraryId, fileName: '685477.srt', sourceType: 'library' }];
  fetchArchiveCardsPage.mockResolvedValueOnce(page([collection(20, 811)]))
    .mockResolvedValueOnce(page([{ id: 31, name: '685477', sortOrder: 1 }, clip(33, 2, 812)]));
  loadSubtitles.mockResolvedValue(subtitles);
  await renderArchive();
  expect(loadSubtitles).not.toHaveBeenCalled();
  await act(async () => collectionCard(20).props.onDoubleClick());
  expect(loadSubtitles).toHaveBeenCalledTimes(1);
  expect(loadSubtitles).toHaveBeenCalledWith(expect.objectContaining({ nodeId: 31, subtitleCardNodeId: null, libraryId }));
  expect(setFileUrl.mock.lastCall?.[4]).toMatchObject({
    videoCoverNodeId: 811,
    videoSubtitleSources: subtitles,
    videoPlaylist: { coverNodeId: 811, items: [{ nodeId: 31, subtitleSources: subtitles }, { nodeId: 133, coverNodeId: 812, subtitleCardNodeId: 33 }] },
  });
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

it('places labels with the filename in icon mode, on the detailed card and in the list title column', async () => {
  fetchArchiveCardsPage.mockResolvedValueOnce(page([{ ...clip(23, 1), durationSeconds: 45 }]));
  await renderArchive();
  for (const layout of ['卡片视图', '封面图标', '列表视图']) {
    const button = viewer.root.findAllByType('button').find(item => item.props['aria-label'] === layout);
    act(() => button!.props.onClick());
    const card = viewer.root.findByType('article');
    expect(card.props['data-file-label-node-id']).toBe(23);
    if (layout === '封面图标') {
      const caption = card.findByType(FileGridCaption);
      expect(caption.props.title).toBe('Clip 23');
      expect(caption.props.tags).toEqual(visibleLabels.badgesByNode.get(23));
      expect(card.props['aria-description']).toBe('0:45');
      expect(card.findAllByType(CardFileLabelDots)).toHaveLength(0);
      continue;
    }
    const isList = layout === '列表视图';
    const labels = card.findByType(isList ? FileLabelDots : CardFileLabelDots);
    const labelParent = isList ? card.findByProps({ className: 'card-title-line' }) : card;
    expect(labels.parent).toBe(labelParent);
    expect(labels.props.tags).toEqual(visibleLabels.badgesByNode.get(23));
    expect(card.findByProps({ className: 'card-summary' }).parent?.props.className)
      .toBe(isList ? 'card-meta' : 'card-cover');
  }
});

it('shows a single watch status on detailed video cards without adding it to collections or other modes', async () => {
  fetchArchiveCardsPage.mockResolvedValueOnce(page([
    { ...clip(23, 1), durationSeconds: 183, resumePositionSeconds: 83, subtitleCount: 2 },
    { ...clip(25, 2), subtitleCount: 1 },
    { ...clip(26, 3), playbackProgressUpdatedAt: '2026-11-28T10:00:00Z' },
    { ...collection(27), resumePositionSeconds: 83, subtitleCount: 2 },
  ]));
  await renderArchive();
  const cards = viewer.root.findAllByType('article');
  const findCard = (id: number) => cards.find(card => card.props['data-file-label-node-id'] === id)!;
  const details = findCard(23).findByProps({ className: 'card-meta' });
  expect(details.children).toHaveLength(2);
  expect(details.findByProps({ className: 'card-watch-status' }).children).toEqual(['看到 1:23']);
  expect(findCard(25).findByProps({ title: '未观看' }).children).toEqual(['未观看']);
  expect(findCard(26).findByProps({ title: '暂无续播' }).children).toEqual(['暂无续播']);
  expect(findCard(27).findAllByProps({ className: 'card-watch-status' })).toHaveLength(0);
  expect(viewer.root.findAllByType('progress')).toHaveLength(0);

  for (const layout of ['封面图标', '列表视图']) {
    const button = viewer.root.find(node => node.type === 'button' && node.props['aria-label'] === layout);
    act(() => button.props.onClick());
    expect(viewer.root.findAllByProps({ className: 'card-watch-status' })).toHaveLength(0);
  }
});

it('uses newer saved playback positions and removes a cleared position without reloading the page', async () => {
  const card = { ...clip(85, 1), durationSeconds: 183, resumePositionSeconds: 83, playbackProgressUpdatedAt: '2026-11-28T10:00:00Z' };
  fetchArchiveCardsPage.mockResolvedValueOnce(page([card]));
  await renderArchive();
  const saveProgress = (positionSeconds: number | null, timestamp: string) => act(() => {
    beginLibraryVideoResumeObservation({ accountScope: 'fixture', libraryId, nodeId: card.mediaNodeId })?.({
      positionSeconds,
      updatedAt: Date.parse(timestamp),
    });
  });

  saveProgress(10, '2026-11-28T09:00:00Z');
  expect(viewer.root.findByProps({ className: 'card-watch-status' }).children).toEqual(['看到 1:23']);
  saveProgress(123, '2026-11-28T11:00:00Z');
  expect(viewer.root.findByProps({ className: 'card-watch-status' }).children).toEqual(['看到 2:03']);
  saveProgress(null, '2026-11-28T12:00:00Z');
  expect(viewer.root.findAllByType('progress')).toHaveLength(0);
  expect(viewer.root.findByProps({ title: '暂无续播' }).children).toEqual(['暂无续播']);
  expect(fetchArchiveCardsPage).toHaveBeenCalledTimes(1);
});

it('plays one card in place, ignores an older source request and only seeks in detailed view', async () => {
  fetchArchiveCardsPage.mockResolvedValueOnce(page([clip(31, 1, 900), clip(32, 2)]));
  let resolveFirstLink!: (url: string) => void;
  getFileLink.mockReturnValueOnce(new Promise<string>(resolve => { resolveFirstLink = resolve; }));
  const video = { currentTime: 0, duration: 45300, pause: vi.fn(), removeAttribute: vi.fn(), load: vi.fn() };
  await renderArchive(undefined, video);
  vi.stubGlobal('window', new EventTarget());
  vi.stubGlobal('document', Object.assign(new EventTarget(), { hidden: false }));

  const click = async (label: string) => {
    const button = viewer.root.find(node => node.type === 'button' && node.props['aria-label'] === label);
    await act(async () => button.props.onClick({ detail: 1, currentTarget: { focus: vi.fn() } }));
  };
  const inlineMedia = () => viewer.root.findAllByType('video').filter(video => video.props.className === 'card-inline-video');
  const seekControls = () => viewer.root.findAllByType('input').filter(input => input.props['aria-label'] === '预览进度');
  await click('播放预览 Clip 31');
  expect(inlineMedia()).toHaveLength(0);
  await click('播放预览 Clip 32');
  await act(async () => resolveFirstLink(sourceUrl(131)));
  expect(getFileLink.mock.calls.map(([nodeId]) => nodeId)).toEqual([131, 132]);
  expect(inlineMedia()).toHaveLength(1);
  expect(inlineMedia()[0].props).toMatchObject({ src: previewUrl, muted: true, autoPlay: true });
  act(() => {
    inlineMedia()[0].props.onLoadedMetadata({ currentTarget: video });
    inlineMedia()[0].props.onLoadedData({ currentTarget: video });
  });
  expect(seekControls()).toHaveLength(1);
  expect(viewer.root.findAllByType('progress')).toHaveLength(0);
  const previewCover = viewer.root.findAllByProps({ className: 'card-cover' })[1];
  expect(previewCover.findByProps({ className: 'card-summary' }).props.children).toBe('12:35:00');
  expect(previewCover.findByType(AdjustmentSlider).props).toMatchObject({ min: 0, max: video.duration, step: 0.1 });
  act(() => seekControls()[0].props.onChange({ currentTarget: { valueAsNumber: 108.5 } }));
  expect(video.currentTime).toBe(108.5);
  expect(seekControls()[0].props).toMatchObject({ value: 108.5, 'aria-valuetext': '108 秒' });

  await click('封面图标');
  expect(inlineMedia()).toHaveLength(0);
  expect(video.pause).toHaveBeenCalled();
  await click('播放预览 Clip 32');
  act(() => {
    inlineMedia()[0].props.onLoadedMetadata({ currentTarget: video });
    inlineMedia()[0].props.onLoadedData({ currentTarget: video });
  });
  expect(seekControls()).toHaveLength(0);
  act(() => { window.dispatchEvent(new Event('blur')); });
  expect(inlineMedia()).toHaveLength(0);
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
  expect(warn).toHaveBeenCalledWith('加载归档合集封面失败:', requestError);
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

it('layers real ordered images and video frames behind the supplied disc cover only in icon mode', async () => {
  fetchArchiveCardsPage
    .mockResolvedValueOnce(page([collection(10, 900)]))
    .mockResolvedValueOnce(page([clip(31, 1, 900), clip(32, 2), clip(33, 3, 901), clip(34, 4)]));
  batchGetFileLinks
    .mockResolvedValueOnce(new Map([[900, coverUrl]]))
    .mockResolvedValueOnce(new Map([[900, coverUrl + '?second-signature'], [132, previewUrl], [901, sourceUrl(901)], [134, sourceUrl(134)]]));

  await renderArchive();
  const switchMode = (name: string) => act(() => viewer.root.findByProps({ 'aria-label': name }).props.onClick());
  switchMode('封面图标');
  expect(fetchArchiveCardsPage).toHaveBeenCalledTimes(1);
  await emitVisibility(10, true);
  const layers = () => collectionCard(10).findAllByProps({ className: 'video-case' });
  const media = (index: number) => layers().find(layer => layer.props['data-layer'] === index)!
    .find(node => node.type === 'img' || node.type === 'video');
  expect(layers()).toHaveLength(3);
  expect(media(0).props.src).toBe(coverUrl);
  expect(media(1).type).toBe('video');
  expect(media(1).props.src).toBe(previewUrl);
  expect(media(2).props.src).toBe(sourceUrl(901));
  await act(async () => media(1).props.onError());
  expect(media(1).props.src).toBe(sourceUrl(901));
  expect(media(2).props.src).toBe(sourceUrl(134));
  switchMode('卡片视图');
  expect(viewer.root.findAllByProps({ className: 'video-case' })).toHaveLength(0);
  expect(viewer.root.findByType('img').props.src).toBe(coverUrl);
  switchMode('封面图标');
  await emitVisibility(10, true);
  expect(fetchArchiveCardsPage).toHaveBeenCalledTimes(2);
  expect(layers()).toHaveLength(3);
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
  expect(text).toBe('0:45 Uncovered video 未观看');
});

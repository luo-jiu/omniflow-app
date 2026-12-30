import TestRenderer, { act } from 'react-test-renderer';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
const mocks = vi.hoisted(() => ({
  root: vi.fn(), children: vi.fn(), detail: vi.fn(), link: vi.fn(), subtitles: vi.fn(), account: 'user:7',
  write: vi.fn(), softDelete: vi.fn(), hardDelete: vi.fn(),
  resumeComic: vi.fn(),
}));
vi.mock('@/features/archive-viewer/components/comic-archive-viewer/comic-chapter', () => ({ resolveComicChapter: mocks.resumeComic }));
vi.mock('../services/file.api', () => ({
  getChildrenByNodeId: mocks.children, fetchNodeDetailById: mocks.detail, getFileLink: mocks.link, getLibraryRootNodeId: mocks.root,
  updateNodeFileContent: mocks.write, deleteNodeAndChildren: mocks.softDelete, hardDeleteNodeAndChildren: mocks.hardDelete,
}));
vi.mock('@/features/file-viewer/session', () => ({ useViewerAccountScope: () => mocks.account }));
vi.mock('@/features/file-viewer/services/video-subtitle-sources', () => ({ loadSameNameVideoSubtitleSources: mocks.subtitles }));
vi.mock('@/features/workspace-resource-release', () => ({ isDisposingLibraryWorkspace: () => false }));
vi.mock('../utils/file-node-icon', async importOriginal => ({
  ...await importOriginal<typeof import('../utils/file-node-icon')>(),
  getDirectoryBuiltInIcon: () => null,
  getFileNodeIconByParentBuiltInType: () => null,
}));
import { markRepositoryTreeSnapshotDirty, useRepositoryTree } from './useRepositoryTree';
import { clearAllRepositoryTreeSnapshots, saveRepositoryTreeSnapshot } from './use-repository-tree/snapshot-store';
import { captureTreeMenuSelection } from '../components/directory-tree/utils/tree-node';
import { mapChildrenToTreeNodes } from './use-repository-tree/tree-utils';
import { notifyLibraryNodesMutated } from '../services/node-mutation-events';
import { API_CONFIG } from '@/config/api';
import { runtimeLogger } from '@/utils/runtimeLogger';
import { FileViewerContext, type FileViewerContextType, type FileViewerReturnTarget, type FileViewerTab } from '@/contexts/file-viewer.context';
import type { NodeRespDTO } from './use-repository-tree/types';

let renderer: TestRenderer.ReactTestRenderer;
let tree: ReturnType<typeof useRepositoryTree>;
function Probe({ libraryId = 3 }) { tree = useRepositoryTree(libraryId); return null; }
const event = { accountScope: 'user:7', backendScope: API_CONFIG.BASE_URL, libraryId: 3, affectedParentIds: [100] };
beforeEach(() => {
  mocks.root.mockResolvedValue(100);
  vi.stubGlobal('localStorage', { getItem: () => null, setItem: vi.fn() });
});
afterEach(() => { act(() => renderer?.unmount()); clearAllRepositoryTreeSnapshots(); vi.resetAllMocks(); vi.unstubAllGlobals(); mocks.account = 'user:7'; });

describe('directory root bootstrap', () => {
  beforeEach(() => { vi.spyOn(runtimeLogger, 'warn').mockImplementation(() => {}); });
  afterEach(() => { vi.restoreAllMocks(); });

  it('keeps a stable placeholder through both reads, then displays the real empty result', async () => {
    let resolveRoot!: (id: number) => void;
    mocks.root.mockReturnValueOnce(new Promise<number>(resolve => { resolveRoot = resolve; }));
    const pending = pendingChildren();
    mocks.children.mockReturnValueOnce(pending.promise);
    await act(async () => { renderer = TestRenderer.create(<Probe />); });
    const empty = tree.currentTreeData;
    expect(tree.rootLoadState).toBe('loading');
    await act(async () => { resolveRoot(100); });
    expect(tree.rootNodeId).toBe(100);
    expect(tree.rootLoadState).toBe('loading');
    expect(tree.currentTreeData).toBe(empty);
    await act(async () => { pending.resolve([]); });
    expect(tree.rootLoadState).toBe('ready');
    expect(tree.currentTreeData).toEqual([]);
  });

  it('keeps cached rows visible during a failed background refresh', async () => {
    const rows = mapChildrenToTreeNodes([node(9, 100, 'dir')]);
    saveRepositoryTreeSnapshot(3, { selectedRepository: '3', rootNodeId: 100, expandedKeys: [], treesCache: { '3': rows } });
    mocks.children.mockRejectedValueOnce(new Error('offline'));
    act(() => { renderer = TestRenderer.create(<Probe />); });
    expect(tree.rootLoadState).toBe('ready');
    await act(async () => {});
    expect(tree.rootLoadState).toBe('ready');
    expect(tree.currentTreeData).toBe(rows);
  });

  it.each(['root', 'children'] as const)('retries a failed %s read without flashing an empty directory', async part => {
    mocks[part].mockRejectedValueOnce(new Error('offline'));
    await act(async () => { renderer = TestRenderer.create(<Probe />); });
    expect(tree.rootLoadState).toBe('failed');
    const pending = pendingChildren();
    mocks.children.mockReturnValueOnce(pending.promise);
    await act(async () => { tree.retryRootLoad(); });
    expect(tree.rootLoadState).toBe('loading');
    await act(async () => { pending.resolve([node(9, 100, 'dir')]); });
    expect(tree.rootLoadState).toBe('ready');
    expect(tree.currentTreeData[0].id).toBe(9);
  });

  it('ignores a former library root failure while the next library is still loading', async () => {
    let fail!: () => void;
    mocks.root.mockReturnValueOnce(new Promise<number>((_resolve, reject) => { fail = () => reject(new Error('stale')); }));
    const pending = pendingChildren();
    mocks.children.mockReturnValueOnce(pending.promise);
    await act(async () => { renderer = TestRenderer.create(<Probe />); });
    await act(async () => { renderer.update(<Probe libraryId={4} />); });
    await act(async () => { fail(); });
    expect(tree.rootLoadState).toBe('loading');
    expect(runtimeLogger.warn).not.toHaveBeenCalled();
    await act(async () => { pending.resolve([]); });
    expect(tree.rootLoadState).toBe('ready');
  });
});

it('refreshes real parents immediately and ignores events for other owners', async () => {
  mocks.children.mockResolvedValue([]);
  await act(async () => { renderer = TestRenderer.create(<Probe />); });
  mocks.children.mockClear();
  await act(async () => {
    notifyLibraryNodesMutated({ ...event, accountScope: 'user:8' });
    notifyLibraryNodesMutated({ ...event, backendScope: 'https://other.invalid' });
    notifyLibraryNodesMutated({ ...event, libraryId: 4 });
  });
  expect(mocks.children).not.toHaveBeenCalled();
  mocks.children.mockResolvedValue([{ id: 9, parentId: 100, libraryId: 3, name: 'created', type: 'file', ext: 'txt' }]);
  await act(async () => { notifyLibraryNodesMutated({ ...event, affectedParentIds: [100, 100] }); });
  expect(mocks.children).toHaveBeenCalledTimes(1);
  expect(mocks.children).toHaveBeenCalledWith(100, 3);
  expect(tree.currentTreeData[0]).toMatchObject({ id: 9, name: 'created' });
});

it('invalidates a cached inactive library when it next mounts', async () => {
  saveRepositoryTreeSnapshot(3, { selectedRepository: '3', rootNodeId: 100, expandedKeys: [], treesCache: { '3': [] } });
  notifyLibraryNodesMutated(event);
  mocks.children.mockResolvedValue([{ id: 9, parentId: 100, libraryId: 3, name: 'restored', type: 'file', ext: 'txt' }]);
  await act(async () => { renderer = TestRenderer.create(<Probe />); });
  expect(tree.currentTreeData[0]).toMatchObject({ id: 9, name: 'restored' });
});

it('does not apply a pending refresh after account changes', async () => {
  mocks.children.mockResolvedValue([]);
  await act(async () => { renderer = TestRenderer.create(<Probe />); });
  let finish!: (value: unknown[]) => void;
  mocks.children.mockImplementation(() => new Promise(resolve => { finish = resolve; }));
  act(() => notifyLibraryNodesMutated(event));
  mocks.account = 'user:8';
  act(() => renderer.update(<Probe />));
  await act(async () => { finish([{ id: 9, parentId: 100, libraryId: 3, name: 'stale', type: 'file' }]); });
  expect(tree.currentTreeData).toEqual([]);
});

it('does not let an older parent response overwrite a later mutation refresh', async () => {
  mocks.children.mockResolvedValue([]);
  await act(async () => { renderer = TestRenderer.create(<Probe />); });
  let finish!: (value: unknown[]) => void;
  mocks.children.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }))
    .mockResolvedValueOnce([{ id: 9, parentId: 100, libraryId: 3, name: 'latest', type: 'file' }]);
  act(() => notifyLibraryNodesMutated(event));
  await act(async () => { notifyLibraryNodesMutated(event); });
  await act(async () => { finish([{ id: 9, parentId: 100, libraryId: 3, name: 'stale', type: 'file' }]); });
  expect(tree.currentTreeData[0].name).toBe('latest');
});

function node(id: number, parentId: number, type: NodeRespDTO['type']): NodeRespDTO {
  return { id, parentId, type, libraryId: 3, name: `${type}-${id}` };
}

it('copies only renamed paths while still notifying the tree on an unmatched key', async () => {
  const roots = Array.from({ length: 100 }, (_, index) => node(200 + index, 100, 'dir'));
  const rows = mapChildrenToTreeNodes(roots);
  for (const row of rows) {
    row.loaded = true;
    row.children = mapChildrenToTreeNodes([{ ...node(row.id + 300, row.id, 'file'), ext: 'txt' }], row);
  }
  mocks.children.mockResolvedValue(roots);
  saveRepositoryTreeSnapshot(3, { selectedRepository: '3', rootNodeId: 100, expandedKeys: [], treesCache: { '3': rows } });
  await act(async () => { renderer = TestRenderer.create(<Probe />); });
  mocks.children.mockClear();
  const before = tree.currentTreeData;
  act(() => tree.updateNodeName('299:599', { name: 'new', ext: 'png' }));
  const renamed = tree.currentTreeData;
  expect(renamed.slice(0, 99).every((row, i) => row === before[i])).toBe(true);
  expect(renamed[99]).not.toBe(before[99]);
  expect(renamed[99].children).not.toBe(before[99].children);
  expect(renamed[99].children?.[0]).toMatchObject({
    name: 'new', label: 'new.png', ext: 'png', data: { rawName: 'new', rawExt: 'png' },
  });
  expect(before[99].children?.[0].data).toMatchObject({ rawName: 'file-599', rawExt: 'txt' });

  act(() => tree.updateNodeName('missing', { name: 'ignored' }));
  expect(tree.currentTreeData).not.toBe(renamed);
  expect(tree.currentTreeData.every((row, i) => row === renamed[i])).toBe(true);
  expect(mocks.children).not.toHaveBeenCalled();
});

it('rebuilds same-name hits for the current owner and preserves an omitted event extension', async () => {
  mocks.children.mockResolvedValue([{ ...node(200, 100, 'file'), ext: 'txt' }]);
  await act(async () => { renderer = TestRenderer.create(<Probe />); });
  mocks.account = 'user:8';
  act(() => renderer.update(<Probe />));
  const original = tree.currentTreeData[0];
  const rename = { ...event, affectedParentIds: [], nodeId: original.id, name: original.name };
  act(() => notifyLibraryNodesMutated(rename));
  expect(tree.currentTreeData[0]).toBe(original);
  act(() => notifyLibraryNodesMutated({ ...rename, accountScope: mocks.account }));
  expect(tree.currentTreeData[0]).not.toBe(original);
  expect(tree.currentTreeData[0]).toMatchObject({ label: 'file-200.txt', ext: 'txt' });
});

describe('opening an existing file is read-only', () => {
  const file = { ...node(821, 100, 'file'), name: 'notes', ext: 'txt' };
  const open = vi.fn();
  const event = { preventDefault: vi.fn(), stopPropagation: vi.fn() } as unknown as React.MouseEvent;
  const doubleClick = () => tree.handleDoubleClick(event, tree.currentTreeData[0]);
  function FileProbe({ libraryId = 3 }) { tree = useRepositoryTree(libraryId, open); return null; }

  async function mount(ext = 'txt') {
    mocks.children.mockResolvedValue([{ ...file, ext }]);
    mocks.detail.mockImplementation(async id => id === 100 ? node(100, 0, 'dir') : file);
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => key === 'file_link_cache_3_821'
        ? JSON.stringify({ value: 'cached-link', expireAt: Date.now() + 60000 }) : null,
      setItem: vi.fn(),
    });
    await act(async () => { renderer = TestRenderer.create(<FileProbe />); });
  }

  function expectReadOnly(links: number, opens: number) {
    expect({
      links: mocks.link.mock.calls.length, opens: open.mock.calls.length,
      writes: mocks.write.mock.calls.length, deletes: mocks.softDelete.mock.calls.length,
      hardDeletes: mocks.hardDelete.mock.calls.length,
    }).toEqual({ links, opens, writes: 0, deletes: 0, hardDeletes: 0 });
  }

  beforeEach(() => { vi.spyOn(runtimeLogger, 'error').mockImplementation(() => {}); });
  afterEach(() => { vi.restoreAllMocks(); });

  it('requests a fresh text link even with a cached link', async () => {
    await mount();
    mocks.link.mockResolvedValue('fresh-link');
    await doubleClick();
    expectReadOnly(1, 1);
    expect(mocks.link).toHaveBeenCalledWith(file.id, 3, 60);
    expect(open).toHaveBeenCalledWith('fresh-link', 'notes.txt', 'text', file.id, { tabTypeLabel: null });
  });

  it('opens an image from a cache hit without requesting a link', async () => {
    await mount('png');
    await doubleClick();
    expectReadOnly(0, 1);
    expect(open).toHaveBeenCalledWith('cached-link', 'notes.png', 'image', file.id, { tabTypeLabel: null });
  });

  it.each(['timeout', '403 Forbidden', '404 NoSuchKey', '500 Server Error'])('reports %s without retrying or opening a blank tab', async reason => {
    await mount();
    const failure = new Error(reason);
    mocks.link.mockRejectedValueOnce(failure).mockResolvedValue('would-open-after-retry');
    await doubleClick();
    expectReadOnly(1, 0);
    expect(runtimeLogger.error).toHaveBeenCalledWith('获取文件链接失败:', failure);
  });

  it.each(['account', 'library'])('ignores a late success and failure after changing %s', async scope => {
    await mount();
    mocks.link.mockResolvedValueOnce('old-link').mockRejectedValueOnce(new Error('old-error'));
    const pending = [doubleClick(), doubleClick()];
    if (scope === 'account') mocks.account = 'user:8';
    act(() => renderer.update(<FileProbe libraryId={scope === 'library' ? 4 : 3} />));
    await Promise.all(pending);
    expectReadOnly(2, 0);
    expect(runtimeLogger.error).not.toHaveBeenCalled();
  });

  it.each([undefined, 'recent'] as const)('forwards text preview errors and opens only a successful request (source %s)', async source => {
    await mount();
    const failure = new Error('404 NoSuchKey');
    mocks.link.mockRejectedValueOnce(failure).mockResolvedValueOnce('fresh-link');
    await expect(tree.openNodePreviewById(file.id, () => true, open, source)).rejects.toBe(failure);
    expectReadOnly(1, 0);
    await tree.openNodePreviewById(file.id, () => true, open, source);
    expectReadOnly(2, 1);
    expect(open).toHaveBeenCalledWith('fresh-link', 'notes.txt', 'text', file.id, { tabTypeLabel: null });
  });
});

it.each([undefined, 'recent'] as const)('only redirects a nested comic collection, preserving explicit book and image opens (%s)', async source => {
  const archive = { ...node(301, 100, 'dir'), builtInType: 'COMIC', archiveMode: 1 };
  const collection = { ...node(302, 301, 'dir'), builtInType: 'COMIC', archiveMode: 1 };
  const other = { ...node(305, 302, 'dir'), builtInType: 'COMIC', archiveMode: 0 };
  const image = { ...node(306, 305, 'file'), ext: 'png' };
  const records = [archive, collection, other, image];
  mocks.children.mockResolvedValue([]);
  mocks.detail.mockImplementation(async id => records.find(n => n.id === id));
  mocks.link.mockResolvedValue('image-link');
  const target = ['comic://library/3/node/303', 'Last chapter', 'comic', 303, { returnTarget: { nodeId: 302 } }];
  mocks.resumeComic.mockResolvedValueOnce(target);
  await act(async () => { renderer = TestRenderer.create(<Probe />); });
  const open = vi.fn();
  const preview = (id: number) => tree.openNodePreviewById(id, () => true, open, source);
  await preview(301);
  expect(open.mock.lastCall?.slice(2, 4)).toEqual(['comic_archive', 301]);
  await preview(302);
  expect(open.mock.lastCall).toEqual(target);
  await preview(305);
  expect(open.mock.lastCall?.slice(2, 4)).toEqual(['comic', 305]);
  await preview(306);
  expect(open.mock.lastCall?.slice(2, 4)).toEqual(['image', 306]);
  expect(mocks.resumeComic).toHaveBeenCalledOnce();
  expect(mocks.resumeComic).toHaveBeenCalledWith(3, 302, collection.name, expect.any(Function));
  await preview(302);
  expect(open.mock.lastCall?.slice(2, 4)).toEqual(['comic_archive', 302]);
});

it('routes an already open descendant through the requested window after validating the collection', async () => {
  const open = vi.fn();
  const openPreview = vi.fn();
  function ComicProbe() { tree = useRepositoryTree(3, open); return null; }
  const archive = { ...node(801, 100, 'dir'), builtInType: 'COMIC', archiveMode: 1 };
  const collection = { ...node(802, 801, 'dir'), builtInType: 'COMIC', archiveMode: 1 };
  const other = { ...node(804, 802, 'dir'), builtInType: 'COMIC', archiveMode: 0 };
  const [parent] = mapChildrenToTreeNodes([archive]);
  const [entry] = mapChildrenToTreeNodes([collection], parent);
  const returnTarget = [805, 802, 801].reduceRight<FileViewerReturnTarget | null>((ancestor, id) => ({
    fileUrl: 'comic-archive://library/3/node/' + id, fileName: 'Collection', fileType: 'comic_archive',
    nodeId: id, returnTarget: ancestor,
  }), null);
  const chapter: FileViewerTab = {
    id: 'node:803', libraryId: 3, nodeId: 803, fileName: 'Chapter', fileType: 'comic', returnTarget,
    fileUrl: 'comic://library/3/node/803', loading: false, contentRevision: null,
  };
  const value = { tabs: [chapter] } as FileViewerContextType;
  mocks.children.mockResolvedValue([]);
  mocks.detail.mockImplementation(async id => [archive, collection, other].find(n => n.id === id));
  await act(async () => {
    renderer = TestRenderer.create(<FileViewerContext.Provider value={value}><ComicProbe /></FileViewerContext.Provider>);
  });
  const event = { preventDefault() {}, stopPropagation() {} } as unknown as React.MouseEvent;
  await tree.handleDoubleClick(event, entry);
  expect(open).toHaveBeenCalledWith(chapter.fileUrl, chapter.fileName, 'comic', 803, { tabTypeLabel: 'COMIC', returnTarget });
  const preview = (id: number) => tree.openNodePreviewById(id, () => true, openPreview, 'recent');
  mocks.detail.mockResolvedValueOnce({ ...collection, libraryId: 4 });
  await preview(802);
  mocks.detail.mockResolvedValueOnce(collection).mockResolvedValueOnce({ ...archive, libraryId: 4 });
  await preview(802);
  expect(openPreview).not.toHaveBeenCalled();
  await preview(802);
  expect(openPreview.mock.lastCall).toEqual(open.mock.lastCall);
  await preview(801);
  expect(openPreview.mock.lastCall?.slice(2, 4)).toEqual(['comic_archive', 801]);
  await preview(804);
  expect(openPreview.mock.lastCall?.slice(2, 4)).toEqual(['comic', 804]);
  expect(open).toHaveBeenCalledOnce();
  expect(mocks.resumeComic).not.toHaveBeenCalled();
});

it('ignores a late comic collection response after manually opening a different book from the tree', async () => {
  const open = vi.fn();
  function ComicProbe() { tree = useRepositoryTree(3, open); return null; }
  const event = { preventDefault() {}, stopPropagation() {} } as unknown as React.MouseEvent;
  const collection = { ...node(802, 801, 'dir'), builtInType: 'COMIC', archiveMode: 1 };
  const book = { ...node(804, 802, 'dir'), builtInType: 'COMIC', archiveMode: 0 };
  const [parent] = mapChildrenToTreeNodes([{ ...node(801, 100, 'dir'), builtInType: 'COMIC', archiveMode: 1 }]);
  const [entry] = mapChildrenToTreeNodes([collection], parent);
  let finish!: (value: unknown) => void;
  mocks.children.mockResolvedValue([]);
  mocks.resumeComic.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
  await act(async () => { renderer = TestRenderer.create(<ComicProbe />); });
  const pending = tree.handleDoubleClick(event, entry);
  await vi.waitFor(() => expect(mocks.resumeComic).toHaveBeenCalledOnce());
  await tree.handleDoubleClick(event, mapChildrenToTreeNodes([book])[0]);
  finish(['comic://library/3/node/803', 'Last chapter', 'comic', 803, {}]);
  await pending;
  expect(open).toHaveBeenCalledOnce();
  expect(open.mock.lastCall?.slice(2, 4)).toEqual(['comic', 804]);
});

it('opens the primary video of a VIDEO folder with its companion subtitles and keeps the folder tab identity', async () => {
  const folder = { ...node(300, 100, 'dir'), builtInType: 'VIDEO' };
  const media = { ...node(301, 300, 'file'), name: '685477', ext: 'mp4' };
  const subtitle = { ...node(302, 300, 'file'), name: '685477', ext: 'srt' };
  mocks.detail.mockResolvedValue(folder);
  mocks.children.mockImplementation(async id => id === 100 ? [folder] : [media, subtitle]);
  mocks.link.mockResolvedValue('video-link');
  await act(async () => { renderer = TestRenderer.create(<Probe />); });
  const open = vi.fn();
  await tree.openNodePreviewById(folder.id, () => true, open);
  expect(open).toHaveBeenCalledWith('video-link', folder.name, 'video', folder.id, {
    tabTypeLabel: 'VIDEO', videoMediaNodeId: media.id, videoSubtitleSources: [expect.objectContaining({ nodeId: subtitle.id, fileName: '685477.srt' })],
  });
  expect(mocks.subtitles).not.toHaveBeenCalled();
});

it('requests same-name subtitles when opening a video file directly', async () => {
  const media = { ...node(401, 100, 'file'), name: '685477', ext: 'mp4' };
  const sources = [{ id: 'library:3:402', nodeId: 402, sourceType: 'library', fileName: '685477.srt', libraryId: 3 }];
  mocks.detail.mockImplementation(async id => id === 100 ? node(100, 0, 'dir') : media);
  mocks.children.mockResolvedValue([media]);
  mocks.link.mockResolvedValue('video-link');
  mocks.subtitles.mockResolvedValue(sources);
  await act(async () => { renderer = TestRenderer.create(<Probe />); });
  const open = vi.fn();
  await tree.openNodePreviewById(media.id, () => true, open);
  expect(mocks.subtitles).toHaveBeenCalledWith(media.id, 3);
  expect(open).toHaveBeenCalledWith('video-link', '685477.mp4', 'video', media.id, {
    tabTypeLabel: null, videoSubtitleSources: sources,
  });
});

it('opens a workbook with a generic binary MIME as a spreadsheet by its current library node', async () => {
  const file = { ...node(804, 100, 'file'), name: 'Report', ext: 'xlsx', mimeType: 'application/octet-stream' };
  mocks.children.mockResolvedValue([file]);
  mocks.detail.mockImplementation(async id => id === 100 ? node(100, 0, 'dir') : file);
  mocks.link.mockResolvedValue('workbook-link');
  await act(async () => { renderer = TestRenderer.create(<Probe />); });
  const open = vi.fn();
  await tree.openNodePreviewById(file.id, () => true, open);
  expect(open).toHaveBeenCalledWith('workbook-link', 'Report.xlsx', 'spreadsheet', file.id, { tabTypeLabel: null });
});

it('reopens a recent raw file by its current node identity and rejects a node from another library', async () => {
  const file = { ...node(841, 100, 'file'), name: 'raw', ext: 'bin' };
  vi.stubGlobal('localStorage', { getItem: (key: string) => key === 'file_link_cache_3_841'
    ? JSON.stringify({ value: 'previous-server-link', expireAt: Date.now() + 60000 }) : null });
  mocks.children.mockResolvedValue([file]);
  mocks.detail.mockImplementation(async id => id === 100 ? node(100, 0, 'dir') : file);
  mocks.link.mockResolvedValue('fresh-link');
  await act(async () => { renderer = TestRenderer.create(<Probe />); });
  const open = vi.fn();
  await expect(tree.openNodePreviewById(file.id, () => true, open)).rejects.toThrow('暂不支持');
  await tree.openNodePreviewById(file.id, () => true, open, 'recent');
  expect(mocks.link).toHaveBeenCalledWith(file.id, 3, 60);
  expect(open.mock.calls).toEqual([['fresh-link', 'raw.bin', 'other', file.id, { tabTypeLabel: null }]]);
  mocks.detail.mockResolvedValue({ ...file, libraryId: 4 });
  await tree.openNodePreviewById(file.id, () => true, open, 'recent');
  expect(open).toHaveBeenCalledTimes(1);
});

it('does not offer a sort across a hidden lyric while preserving later contiguous tracks', () => {
  const parent = mapChildrenToTreeNodes([{ ...node(9, 100, 'dir'), builtInType: 'AUDIO', archiveMode: 1 }])[0];
  const tracks = mapChildrenToTreeNodes([
    { ...node(11, 9, 'file'), name: 'track', ext: 'mp3' },
    { ...node(12, 9, 'file'), name: 'track', ext: 'lrc' },
    { ...node(13, 9, 'file'), name: 'second', ext: 'mp3' },
    { ...node(14, 9, 'file'), name: 'third', ext: 'mp3' },
  ], parent);
  expect(tracks.map(item => item.id)).toEqual([11, 13, 14]);
  expect(captureTreeMenuSelection(tracks, [11, 13], tracks[0])?.sortRange).toBeUndefined();
  expect(captureTreeMenuSelection(tracks, [14, 13], tracks[1])?.sortRange).toEqual({ parentId: 9, nodeIds: [13, 14] });
});

it('enables only matched subtitle toggles and respects the whole-archive override', async () => {
  const archive = { ...node(9, 100, 'dir'), builtInType: 'AUDIO', archiveMode: 1 };
  const track = { ...node(10, 9, 'file'), name: 'Track', ext: 'mp3' };
  const otherTrack = { ...node(11, 9, 'file'), ext: 'mp3' };
  const lyric = { ...node(12, 9, 'file'), name: 'track', ext: 'lrc' };
  mocks.children.mockImplementation(async (id: number) => id === 100 ? [archive] : [track, otherTrack, lyric]);
  await act(async () => { renderer = TestRenderer.create(<Probe />); });

  let folder = tree.currentTreeData[0];
  expect(folder.loaded).toBe(false);
  await expect(tree.getAudioArchiveSubtitleMenuState(folder)).resolves.toEqual({ visible: false, enabled: true });
  expect(tree.currentTreeData[0].loaded).toBe(false);
  expect(tree.expandedKeys).toEqual([]);
  await act(async () => { void tree.refreshNodeSubtree(folder.id); });
  folder = tree.currentTreeData[0];
  const matchingFile = folder.children!.find(item => item.id === track.id)!;
  const loneFile = folder.children!.find(item => item.id === otherTrack.id)!;
  await expect(tree.getAudioArchiveSubtitleMenuState(matchingFile)).resolves.toEqual({ visible: false, enabled: true });
  await expect(tree.getAudioArchiveSubtitleMenuState(loneFile)).resolves.toEqual({ visible: false, enabled: false });

  await act(async () => { void tree.toggleAudioArchiveSubtitles(folder, true); });
  await expect(tree.getAudioArchiveSubtitleMenuState(matchingFile)).resolves.toEqual({ visible: true, enabled: false });
  await expect(tree.getAudioArchiveSubtitleMenuState(folder)).resolves.toEqual({ visible: true, enabled: true });
  mocks.children.mockResolvedValue([track, otherTrack, { ...lyric, name: 'Different title' }]);
  await expect(tree.getAudioArchiveSubtitleMenuState(folder)).resolves.toEqual({ visible: true, enabled: false });
});

function pendingChildren() {
  let resolve!: (value: NodeRespDTO[]) => void;
  const promise = new Promise<NodeRespDTO[]>(complete => { resolve = complete; });
  return { promise, resolve };
}

it('keeps newly uploaded children when an earlier directory read returns late, then respects a later deletion', async () => {
  const folder = node(9, 100, 'dir');
  const old = node(10, 9, 'file');
  const uploaded = node(11, 9, 'file');
  const other = node(12, 9, 'file');
  const earlier = pendingChildren();
  mocks.children.mockResolvedValueOnce([folder]).mockResolvedValueOnce([old]).mockReturnValueOnce(earlier.promise);
  await act(async () => { renderer = TestRenderer.create(<Probe />); });
  await act(async () => { void tree.refreshNodeSubtree(folder.id); });
  const childIds = () => tree.currentTreeData[0].children?.map(item => item.id);
  let read!: Promise<void>;
  act(() => { read = tree.refreshNodeSubtree(folder.id); });
  act(() => tree.appendNodesUnderParentsByRepository(3, [
    { parentNodeKey: tree.currentTreeData[0].key, newNodeDTO: uploaded },
  ]));
  expect(childIds()).toEqual([old.id, uploaded.id]);
  await act(async () => { earlier.resolve([other]); });
  await read;
  expect(childIds()).toEqual([other.id, uploaded.id]);

  mocks.children.mockResolvedValueOnce([other]);
  await act(async () => { void tree.refreshNodeSubtree(folder.id); });
  expect(childIds()).toEqual([other.id]);
});

it('does not let a snapshot rebuild undo an upload and a completed manual refresh', async () => {
  saveRepositoryTreeSnapshot(3, { selectedRepository: '3', rootNodeId: 100, expandedKeys: [], treesCache: { '3': [] } });
  markRepositoryTreeSnapshotDirty(3);
  const uploaded = node(13, 100, 'file');
  const rebuild = pendingChildren();
  mocks.children.mockResolvedValueOnce([]).mockReturnValueOnce(rebuild.promise).mockResolvedValueOnce([uploaded]);
  await act(async () => { renderer = TestRenderer.create(<Probe />); });
  expect(mocks.children).toHaveBeenCalledTimes(2);
  act(() => tree.appendNodeUnderParent('root', uploaded));
  await act(async () => { void tree.refreshNodeSubtree(100); });
  expect(tree.currentTreeData.map(item => item.id)).toEqual([uploaded.id]);
  await act(async () => { rebuild.resolve([]); });
  expect(tree.currentTreeData.map(item => item.id)).toEqual([uploaded.id]);
});

it('deduplicates delayed and repeated upload receipts after a refresh has already shown the nodes', async () => {
  const folder = node(9, 100, 'dir');
  const uploaded = node(10, 9, 'file');
  const next = node(11, 9, 'file');
  mocks.children.mockResolvedValueOnce([folder]).mockResolvedValueOnce([{ ...uploaded, name: 'renamed' }]);
  await act(async () => { renderer = TestRenderer.create(<Probe />); });
  await act(async () => { void tree.refreshNodeSubtree(folder.id); });
  const parentNodeKey = tree.currentTreeData[0].key;
  act(() => tree.appendNodesUnderParentsByRepository(3, [
    { parentNodeKey: 'root', newNodeDTO: folder },
    { parentNodeKey, newNodeDTO: uploaded },
    { parentNodeKey, newNodeDTO: next },
    { parentNodeKey, newNodeDTO: next },
  ]));
  expect(tree.currentTreeData.map(item => item.id)).toEqual([folder.id]);
  expect(tree.currentTreeData[0].children?.map(item => item.name)).toEqual(['renamed', next.name]);
});

it('joins the bootstrap root read and refreshes only a stale direct parent without expanding it', async () => {
  const rootRead = pendingChildren();
  mocks.children.mockReturnValueOnce(rootRead.promise).mockResolvedValueOnce([node(11, 9, 'file')]);
  await act(async () => { renderer = TestRenderer.create(<Probe />); });

  let locate!: Promise<void>;
  act(() => { locate = tree.ensureTreeChildForLocate(100, 9, () => true); });
  expect(mocks.children).toHaveBeenCalledTimes(1);
  await act(async () => { rootRead.resolve([node(9, 100, 'dir')]); });
  await locate;
  expect(tree.currentTreeData[0].id).toBe(9);

  await act(async () => { locate = tree.ensureTreeChildForLocate(9, 11, () => true); });
  await locate;
  expect(tree.currentTreeData[0].children?.[0].id).toBe(11);
  mocks.children.mockResolvedValueOnce([node(12, 9, 'file')]);
  await act(async () => { locate = tree.ensureTreeChildForLocate(9, 12, () => true); });
  await locate;
  expect(tree.currentTreeData[0].children?.map(child => child.id)).toEqual([12]);
  expect(mocks.children.mock.calls).toEqual([[100, 3], [9, 3], [9, 3]]);
  expect(tree.expandedKeys).toEqual([]);
});

it('joins a directory arrow read already in flight and preserves other expanded branches', async () => {
  vi.stubGlobal('window', {
    requestAnimationFrame: (callback: FrameRequestCallback) => { queueMicrotask(() => callback(0)); return 1; },
    cancelAnimationFrame: () => {},
  });
  const pending = pendingChildren();
  mocks.children.mockResolvedValueOnce([node(9, 100, 'dir')]).mockReturnValueOnce(pending.promise);
  await act(async () => { renderer = TestRenderer.create(<Probe />); });
  const target = tree.currentTreeData[0];
  let load!: Promise<void>;
  let locate!: Promise<void>;
  act(() => {
    load = tree.loadChildren(target);
    locate = tree.ensureTreeChildForLocate(9, 11, () => true);
    tree.expandTreePathForLocate(['another-open-branch']);
  });
  expect(mocks.children.mock.calls).toEqual([[100, 3], [9, 3]]);
  await act(async () => { pending.resolve([node(11, 9, 'file')]); });
  await Promise.all([load, locate]);
  expect(tree.currentTreeData[0].children?.[0].id).toBe(11);
  expect(tree.expandedKeys).toEqual(['another-open-branch', target.key]);
});

it('does not apply a late child read whose locate request was replaced', async () => {
  const pending = pendingChildren();
  mocks.children.mockResolvedValueOnce([node(9, 100, 'dir')]).mockReturnValueOnce(pending.promise);
  await act(async () => { renderer = TestRenderer.create(<Probe />); });

  const original = tree.currentTreeData[0];
  let current = true;
  let locate!: Promise<void>;
  act(() => { locate = tree.ensureTreeChildForLocate(9, 11, () => current); });
  current = false;
  await act(async () => { pending.resolve([node(11, 9, 'file')]); });
  await locate;
  expect(tree.currentTreeData[0]).toBe(original);
  expect(tree.expandedKeys).toEqual([]);
});

function stubTreeAnimationFrames() {
  vi.stubGlobal('window', {
    requestAnimationFrame: (callback: FrameRequestCallback) => { queueMicrotask(() => callback(0)); return 1; },
    cancelAnimationFrame: () => {},
  });
}

async function expandLevel(options: Parameters<typeof tree.expandNextTreeLevel>[0]) {
  let done!: Promise<void>;
  await act(async () => { done = tree.expandNextTreeLevel(options); });
  await done;
}

it('expands only the current visible frontier and clears all descendant keys on collapse', async () => {
  stubTreeAnimationFrames();
  const raw = { ...node(10, 100, 'dir'), builtInType: 'GALLERY' };
  const archive = { ...node(11, 100, 'dir'), builtInType: 'VIDEO', archiveMode: 1 };
  const childrenByParent: Record<number, NodeRespDTO[]> = {
    100: [node(9, 100, 'dir'), raw, archive, node(12, 100, 'file')],
    9: [node(13, 9, 'dir')],
    10: [node(20, 10, 'dir')],
    11: [node(14, 11, 'file')],
    13: [node(15, 13, 'dir')],
    20: [node(21, 20, 'file')],
  };
  mocks.children.mockImplementation(async (parentId: number) => childrenByParent[parentId]);
  await act(async () => { renderer = TestRenderer.create(<Probe />); });
  const directoryKeys = ['100:9', '100:10', '100:11'];

  await expandLevel({ directoryKeys });
  expect(tree.expandedKeys).toEqual(['100:9', '100:11']);
  expect(mocks.children.mock.calls).toEqual([[100, 3], [9, 3], [11, 3]]);

  await expandLevel({ directoryKeys });
  expect(tree.expandedKeys).toEqual(['100:9', '100:11', '9:13']);
  expect(mocks.children.mock.calls.at(-1)).toEqual([13, 3]);

  act(() => tree.collapseTreeLevels());
  expect(tree.expandedKeys).toEqual([]);
  mocks.children.mockClear();
  await expandLevel({ directoryKeys });
  expect(tree.expandedKeys).toEqual(['100:9', '100:11']);
  expect(mocks.children).not.toHaveBeenCalled();

  let rawOpen!: Promise<void>;
  await act(async () => { rawOpen = tree.loadChildren(tree.currentTreeData.find(item => item.id === raw.id)!); });
  await rawOpen;
  expect(tree.expandedKeys).toContain('100:10');
  mocks.children.mockClear();
  await expandLevel({ directoryKeys: ['100:10'], isRawDirectoryOpen: key => key === '100:10' });
  expect(tree.expandedKeys).toContain('10:20');
  expect(mocks.children).toHaveBeenCalledWith(20, 3);
});

it('advances only selected visible directory branches and keeps other siblings closed', async () => {
  stubTreeAnimationFrames();
  const childrenByParent: Record<number, NodeRespDTO[]> = {
    100: [node(9, 100, 'dir'), node(10, 100, 'dir'), node(11, 100, 'dir')],
    9: [node(13, 9, 'dir')],
    10: [node(14, 10, 'file')],
    11: [node(15, 11, 'file')],
    13: [node(16, 13, 'file')],
  };
  mocks.children.mockImplementation(async (parentId: number) => childrenByParent[parentId]);
  await act(async () => { renderer = TestRenderer.create(<Probe />); });

  await expandLevel({ directoryKeys: ['100:9'] });
  expect(tree.expandedKeys).toEqual(['100:9']);
  expect(mocks.children.mock.calls).toEqual([[100, 3], [9, 3]]);

  await expandLevel({ directoryKeys: ['100:9'] });
  expect(tree.expandedKeys).toEqual(['100:9', '9:13']);
  expect(mocks.children.mock.calls).toEqual([[100, 3], [9, 3], [13, 3]]);

  act(() => tree.collapseTreeLevels());
  mocks.children.mockClear();
  await expandLevel({ directoryKeys: ['9:13'] });
  await expandLevel({ directoryKeys: [] });
  expect(tree.expandedKeys).toEqual([]);
  expect(mocks.children).not.toHaveBeenCalled();

  await expandLevel({ directoryKeys: ['100:9', '100:11'] });
  expect(tree.expandedKeys).toEqual(['100:9', '100:11']);
  expect(mocks.children.mock.calls).toEqual([[11, 3]]);

  await expandLevel({ directoryKeys: ['100:9'] });
  act(() => tree.collapseTreeLevels(new Set(['100:9', '9:13'])));
  expect(tree.expandedKeys).toEqual(['100:11']);
  await expandLevel({ directoryKeys: ['100:9'] });
  expect(tree.expandedKeys).toEqual(['100:11', '100:9']);
});

it('bounds level loading and ignores both level and arrow reads after all levels collapse', async () => {
  stubTreeAnimationFrames();
  const folders = [9, 10, 11, 12, 13].map(id => node(id, 100, 'dir'));
  const reads = folders.map(() => pendingChildren());
  mocks.children.mockImplementation((parentId: number) => (
    parentId === 100 ? Promise.resolve(folders) : reads[parentId - 9].promise
  ));
  await act(async () => { renderer = TestRenderer.create(<Probe />); });

  let arrow!: Promise<void>;
  let batch!: Promise<void>;
  act(() => {
    arrow = tree.loadChildren(tree.currentTreeData[0]);
    batch = tree.expandNextTreeLevel({ directoryKeys: folders.map(folder => `100:${folder.id}`) });
  });
  expect(tree.expandingTreeLevel).toBe(true);
  expect(mocks.children.mock.calls).toEqual([[100, 3], [9, 3], [10, 3], [11, 3], [12, 3]]);

  act(() => tree.collapseTreeLevels());
  expect(tree.expandingTreeLevel).toBe(false);
  await act(async () => {
    reads.forEach((read, index) => read.resolve([node(20 + index, index + 9, 'file')]));
  });
  await Promise.all([arrow, batch]);
  expect(tree.expandedKeys).toEqual([]);
  expect(tree.currentTreeData.every(item => !item.loaded)).toBe(true);
  expect(mocks.children).not.toHaveBeenCalledWith(13, 3);
});

it('does not restore old descendant expansion after all levels collapse during a dirty rebuild', async () => {
  const oldRoot = node(9, 100, 'dir');
  saveRepositoryTreeSnapshot(3, {
    selectedRepository: '3', rootNodeId: 100, expandedKeys: ['100:9'], treesCache: { '3': [] },
  });
  markRepositoryTreeSnapshotDirty(3);
  const pending = pendingChildren();
  mocks.children.mockImplementation((parentId: number) => (
    parentId === 100 ? Promise.resolve([oldRoot]) : pending.promise
  ));
  await act(async () => { renderer = TestRenderer.create(<Probe />); });
  expect(mocks.children.mock.calls).toEqual([[100, 3], [100, 3], [9, 3]]);
  act(() => tree.collapseTreeLevels());
  await act(async () => { pending.resolve([node(15, 9, 'file')]); });
  expect(tree.expandedKeys).toEqual([]);
  expect(tree.currentTreeData[0].loaded).toBe(false);
});

it('keeps an explicit folder close when a level open is still loading another branch', async () => {
  stubTreeAnimationFrames();
  const first = pendingChildren();
  const second = pendingChildren();
  mocks.children
    .mockResolvedValueOnce([node(9, 100, 'dir'), node(10, 100, 'dir')])
    .mockReturnValueOnce(first.promise)
    .mockReturnValueOnce(second.promise);
  await act(async () => { renderer = TestRenderer.create(<Probe />); });

  let batch!: Promise<void>;
  let arrow!: Promise<void>;
  act(() => {
    batch = tree.expandNextTreeLevel({ directoryKeys: ['100:9', '100:10'] });
    arrow = tree.loadChildren(tree.currentTreeData[0]);
  });
  await act(async () => { first.resolve([node(20, 9, 'file')]); });
  await arrow;
  expect(tree.expandedKeys).toEqual(['100:9']);
  expect(tree.expandingTreeLevel).toBe(true);

  act(() => tree.handleExpand([]));
  await act(async () => { second.resolve([node(21, 10, 'file')]); });
  await batch;
  expect(tree.expandedKeys).toEqual([]);
  expect(tree.expandingTreeLevel).toBe(false);
});

it('applies readable folders and reports a partial level read failure once', async () => {
  stubTreeAnimationFrames();
  mocks.children
    .mockResolvedValueOnce([node(9, 100, 'dir'), node(10, 100, 'dir')])
    .mockResolvedValueOnce([node(20, 9, 'file')])
    .mockRejectedValueOnce(new Error('读取失败'));
  await act(async () => { renderer = TestRenderer.create(<Probe />); });

  let result!: PromiseLike<void>;
  await act(async () => {
    result = expect(tree.expandNextTreeLevel({ directoryKeys: ['100:9', '100:10'] })).rejects.toThrow('读取失败');
  });
  await result;
  expect(tree.expandedKeys).toEqual(['100:9']);
  expect(tree.expandingTreeLevel).toBe(false);
});

it('cancels reads in collapsed branches while honoring a pending open elsewhere', async () => {
  stubTreeAnimationFrames();
  const first = pendingChildren();
  const second = pendingChildren();
  mocks.children
    .mockResolvedValueOnce([node(9, 100, 'dir'), node(10, 100, 'dir')])
    .mockReturnValueOnce(first.promise)
    .mockReturnValueOnce(second.promise);
  await act(async () => { renderer = TestRenderer.create(<Probe />); });

  let batch!: Promise<void>;
  let arrow!: Promise<void>;
  act(() => {
    batch = tree.expandNextTreeLevel({ directoryKeys: ['100:9'] });
    arrow = tree.loadChildren(tree.currentTreeData[1]);
  });
  act(() => tree.collapseTreeLevels(new Set(['100:9'])));
  expect(tree.expandingTreeLevel).toBe(false);

  await act(async () => {
    first.resolve([node(20, 9, 'file')]);
    second.resolve([node(21, 10, 'file')]);
  });
  await Promise.all([batch, arrow]);
  expect(tree.expandedKeys).toEqual(['100:10']);
  expect(tree.currentTreeData[0].loaded).toBe(false);
});

it('defers the server reconciliation during editing and protects commits made while children were in flight', async () => {
  const original = node(9, 100, 'file');
  mocks.children.mockResolvedValue([original]);
  await act(async () => { renderer = TestRenderer.create(<Probe />); });
  mocks.children.mockClear();
  expect(await tree.refreshVisibleTree(() => false)).toBe(false);
  expect(mocks.children).not.toHaveBeenCalled();

  const pending = pendingChildren();
  mocks.children.mockReturnValueOnce(pending.promise);
  let done!: Promise<boolean>;
  await act(async () => { done = tree.refreshVisibleTree(() => true); });
  expect(mocks.children).toHaveBeenCalledWith(100, 3);
  act(() => { tree.updateNodeName(tree.currentTreeData[0].key, { name: '本地新名称' }); });
  await act(async () => { pending.resolve([original]); });
  expect(await done).toBe(false);
  expect(tree.currentTreeData[0].name).toBe('本地新名称');

  mocks.children.mockResolvedValue([{ ...original, name: '本地新名称' }, node(10, 100, 'dir')]);
  await act(async () => { done = tree.refreshVisibleTree(() => true); });
  expect(await done).toBe(true);
  expect(tree.currentTreeData.map(item => item.id)).toEqual([9, 10]);
});

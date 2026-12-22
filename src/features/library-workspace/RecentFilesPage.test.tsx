import TestRenderer, { act } from 'react-test-renderer';
import { afterEach, expect, it, vi } from 'vitest';
import { LibraryWorkspaceControlsContext } from '@/contexts/library-workspace-controls.context';
import { FileLabelSwatch } from '@/components/ui/file-label-swatch';
import { useArchiveCoverThumbnails } from '@/features/archive-viewer/hooks/useArchiveCoverThumbnails';
import { FileVideoPreview } from '@/features/file-labels/components/FileLabelVideoCard';
import { FileLabelVideoPoster } from '@/features/file-labels/components/FileLabelVideoPoster';
import { useFilePreviewRetention } from '@/features/file-labels/hooks/useFilePreviewRetention';
import { notifyLibraryNodesMutated } from '@/features/file-explorer/services/node-mutation-events';
import { useWorkspaceFileLabelBadges } from '@/features/file-labels/hooks/useWorkspaceFileLabelBadges';
import { loadFileLabelDocumentPreview } from '@/features/file-labels/services/file-label-document-preview';
import { observeFileLabelNodes } from '@/features/file-labels/services/observe-file-label-nodes';
import { readNodeFileLabelBadges } from '@/features/tag-management/services/tag.api';
import { useRecentFiles } from '@/features/file-viewer/hooks/useRecentFiles';
import type { RecentFileEntry } from '@/features/file-viewer/services/recent-files';
import type { AppLocale } from '@/shared/i18n';
import { I18nProvider } from '@/shared/i18n/react';
import RecentFilesPage from './RecentFilesPage';

const openMenu = vi.hoisted(() => vi.fn());
const download = vi.hoisted(() => vi.fn());
vi.mock('@/features/file-explorer/hooks/useLibraryDownload', () => ({ useLibraryDownload: () => download }));
const menuItem = (key: string) => openMenu.mock.lastCall?.[1].find((item: { key: string }) => item.key === key);
const { getCover, coverUnavailable } = vi.hoisted(() => ({
  getCover: vi.fn<(id: number) => { url: string } | null>(() => null),
  coverUnavailable: vi.fn<() => boolean>(() => false),
}));
vi.mock('@douyinfe/semi-icons', () => ({ IconMore: () => null }));
vi.mock('@/components/ui/context-menu/viewer-context-menu', () => ({
  useViewerContextMenu: () => ({ openMenu, closeMenu: vi.fn(), fallback: null }), ViewerContextMenu: () => null,
}));
vi.mock('@/features/file-viewer/hooks/useRecentFiles', () => ({ useRecentFiles: vi.fn() }));
vi.mock('@/features/file-labels/services/observe-file-label-nodes', () => ({ observeFileLabelNodes: vi.fn() }));
vi.mock('@/features/tag-management/services/tag.api', () => ({ readNodeFileLabelBadges: vi.fn() }));
vi.mock('@/features/archive-viewer/hooks/useArchiveCoverThumbnails', () => ({
  useArchiveCoverThumbnails: vi.fn(() => ({ getCover, coverUnavailable, thumbnailLoadFailed: vi.fn() })),
}));
vi.mock('@/features/file-labels/services/file-label-document-preview', async importOriginal => ({
  ...await importOriginal<typeof import('@/features/file-labels/services/file-label-document-preview')>(),
  loadFileLabelDocumentPreview: vi.fn(),
}));

const entry: RecentFileEntry = { libraryId: 3, parentId: 8, id: 12, name: '漫画', path: '/测试/漫画', type: 'dir', builtInType: 'COMIC', openedAt: 1700000000000 };
let view: TestRenderer.ReactTestRenderer;
afterEach(() => { act(() => view?.unmount()); vi.clearAllMocks(); vi.unstubAllGlobals(); vi.useRealTimers(); });

function mockPreferences(mode?: 'list' | 'grid') {
  const storage = new Map<string, string>();
  if (mode) storage.set('recent-files-view:["local","test",3]', mode);
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => { storage.set(key, value); },
  });
  return storage;
}

it('defaults to a grid, clears selection when leaving, and remembers the view separately from labels and other libraries', () => {
  const storage = mockPreferences();
  const labelKey = 'file-label-results-view:["local","test",3]';
  storage.set(labelKey, 'list');
  const onOpen = vi.fn();
  vi.mocked(useRecentFiles).mockReturnValue({ entries: [entry], loading: false, error: null, remove: vi.fn(), refresh: vi.fn() });
  const render = (libraryId: number, active = true) => <RecentFilesPage active={active} libraryId={libraryId}
    backendScope="local" accountScope="test" onOpen={onOpen} renderToolbar={controls => controls} />;
  const control = (title: string) => view.root.find(node => node.type === 'button' && node.props.title === title);
  act(() => { view = TestRenderer.create(render(3)); });
  expect(control('紧凑网格').props['aria-pressed']).toBe(true);
  expect(view.root.findByType('ul').props.style['--file-label-preview-size']).toBe('128px');
  expect(view.root.findAllByProps({ className: 'recent-columns' })).toHaveLength(0);
  expect(view.root.findAllByProps({ className: 'recent-more' })).toHaveLength(0);
  expect(view.root.findByProps({ className: 'file-label-card-title' }).children).toEqual([entry.name]);
  expect(vi.mocked(useArchiveCoverThumbnails).mock.lastCall?.[0].variant).toBe('cover');
  act(() => view.root.findByProps({ className: 'recent-open' }).props.onClick({ detail: 1 }));
  expect(onOpen).not.toHaveBeenCalled();
  expect(view.root.findByType('li').findByType('button').props['aria-pressed']).toBe(true);
  act(() => control('列表').props.onClick());
  expect(view.root.findByType('li').props.className).not.toContain('is-selected');
  act(() => view.root.findByProps({ className: 'recent-open' }).props.onClick({ detail: 1 }));
  expect(view.root.findByType('li').props.className).toContain('is-selected');
  act(() => view.update(render(3, false)));
  act(() => view.update(render(3)));
  expect(view.root.findByType('li').props.className).not.toContain('is-selected');
  expect(view.root.findByProps({ className: 'recent-columns' })).toBeTruthy();
  expect(vi.mocked(useArchiveCoverThumbnails).mock.lastCall?.[0].variant).toBe('grid');
  act(() => view.update(render(4)));
  expect(control('紧凑网格').props['aria-pressed']).toBe(true);
  act(() => view.update(render(3)));
  expect(control('列表').props['aria-pressed']).toBe(true);
  act(() => control('紧凑网格').props.onClick());
  expect(storage.get(labelKey)).toBe('list');
  act(() => view.update(render(3, false)));
  expect(view.root.findAllByProps({ title: '紧凑网格' })).toHaveLength(0);
});

it('shows grid paper for ordinary files and only loads nearby document prints with small covers', async () => {
  mockPreferences('list');
  const entries: RecentFileEntry[] = ['md', 'xlsx', 'zip', 'flac', 'jpg', 'bin', 'xlsx'].map((ext, id) => ({
    ...entry, id: id + 1, type: 'file', builtInType: undefined, name: '样例', ext,
  }));
  vi.mocked(useRecentFiles).mockReturnValue({ entries, loading: false, error: null, remove: vi.fn(), refresh: vi.fn() });
  vi.mocked(observeFileLabelNodes).mockImplementationOnce((_root, report) => {
    report([1, 2, 3, 4, 5, 6]);
    return () => {};
  });
  const read = vi.mocked(loadFileLabelDocumentPreview)
    .mockResolvedValueOnce({ kind: 'text', lines: ['# 目录'] })
    .mockResolvedValueOnce({ kind: 'table', rows: [['日期', '数量']] });
  await act(async () => {
    view = TestRenderer.create(<RecentFilesPage active libraryId={3} backendScope="local" accountScope="test" onOpen={vi.fn()} />,
      { createNodeMock: () => ({}) });
  });
  expect(read.mock.calls.map(([node]) => node.id)).toEqual([1, 2]);
  expect(vi.mocked(useArchiveCoverThumbnails).mock.lastCall?.[0].variant).toBe('grid');
  const [markdown, sheet, zip, audio, missing, binary, distant] = view.root.findAllByType('li');
  expect(markdown.findByProps({ 'data-heading': 1 }).children).toEqual(['目录']);
  expect(sheet.findByProps({ 'data-file-label-document-preview': 'table', 'data-grid': true })
    .findAllByProps({ className: 'document-cell' }).map(cell => cell.children[0])).toEqual(['日期', '数量']);
  expect(zip.findByProps({ className: 'zipper' })).toBeTruthy();
  expect([zip, audio, missing, binary, distant].map(row => row.findByProps({ className: 'format' }).children[0]))
    .toEqual(['ZIP', 'FLAC', 'JPG', 'BIN', 'XLSX']);
});

it('binds grid thumbnails to the right entries and opens a video folder from the keyboard', () => {
  mockPreferences('grid');
  const folder = { ...entry, builtInType: 'VIDEO', previewVideoNodeId: 25, previewCoverNodeIds: [30] };
  const image: RecentFileEntry = { ...entry, id: 13, type: 'file', name: 'Photo', ext: 'png', builtInType: undefined };
  const onOpen = vi.fn();
  vi.mocked(useRecentFiles).mockReturnValue({ entries: [folder, image], loading: false, error: null, remove: vi.fn(), refresh: vi.fn() });
  act(() => { view = TestRenderer.create(<RecentFilesPage active libraryId={3} backendScope="local" accountScope="test" onOpen={onOpen} />); });
  const player = view.root.find(node => node.type === 'div' && node.props['data-file-label-node-id'] === folder.id);
  expect(player.props['data-artwork-node-id']).toBe(folder.id);
  expect(player.findByType(FileVideoPreview).props.nodeId).toBe(25);
  const photo = view.root.find(node => node.type === 'button' && node.props['data-file-label-node-id'] === image.id);
  expect(photo.props['data-cover-node-id']).toBe(image.id);
  act(() => photo.props.onClick({ detail: 1 }));
  expect(onOpen).not.toHaveBeenCalled();
  act(() => player.props.onKeyDown({ key: 'Enter', target: player, currentTarget: player, preventDefault: vi.fn() }));
  expect(onOpen).toHaveBeenCalledWith(folder.id);
});

it.each(['grid', 'list'] as const)('keeps %s covers across the home-to-tab switch and releases them after two minutes', mode => {
  vi.useFakeTimers();
  mockPreferences(mode);
  const video: RecentFileEntry = { ...entry, type: 'file', ext: 'mp4', builtInType: undefined };
  vi.mocked(useRecentFiles).mockReturnValue({ entries: [video], loading: false, error: null, remove: vi.fn(), refresh: vi.fn() });
  function Recent({ active, tab = false }: { active: boolean; tab?: boolean }) {
    const retainPreviews = useFilePreviewRetention(active, tab ? 'tab' : 'home');
    return <RecentFilesPage active={active} retainPreviews={retainPreviews}
      libraryId={3} backendScope="local" accountScope="test" onOpen={vi.fn()} />;
  }
  act(() => { view = TestRenderer.create(<Recent active />); });
  const player = view.root.findByType(FileVideoPreview);
  act(() => view.update(<Recent active={false} />));
  expect(player.props).toMatchObject({ sources: null, retainPreviews: true });
  expect(vi.mocked(useArchiveCoverThumbnails).mock.lastCall?.[0]).toMatchObject({ active: false, retainPreviews: true });
  act(() => { vi.advanceTimersByTime(90_000); });
  act(() => view.update(<Recent active tab />));
  expect(view.root.findByType(FileVideoPreview)).toBe(player);
  expect(player.props.sources).toBeTruthy();
  act(() => view.update(<Recent active={false} tab />));
  act(() => { vi.advanceTimersByTime(119_999); });
  expect(player.props.retainPreviews).toBe(true);
  act(() => { vi.advanceTimersByTime(1); });
  expect(player.props.retainPreviews).toBe(false);
  expect(vi.mocked(useArchiveCoverThumbnails).mock.lastCall?.[0].retainPreviews).toBe(false);
});

it('uses the same player for files and single-video folders while opening the original entry', () => {
  mockPreferences('list');
  const video: RecentFileEntry = { ...entry, type: 'file', id: 25, ext: 'mp4', name: 'Clip', builtInType: undefined };
  const folder = { ...entry, builtInType: 'VIDEO', previewVideoNodeId: video.id, previewCoverNodeIds: [30] };
  const covered = { ...video, id: 29, coverNodeIds: [30] };
  const empty = { ...folder, id: 31, previewVideoNodeId: undefined, previewCoverNodeIds: [] };
  const onOpen = vi.fn();
  getCover.mockImplementation(id => id === 30 ? { url: 'cover.png' } : null);
  vi.mocked(useRecentFiles).mockReturnValue({
    entries: [folder, video, covered, empty], loading: false, error: null, remove: vi.fn(), refresh: vi.fn(),
  });
  act(() => { view = TestRenderer.create(<RecentFilesPage active libraryId={3} backendScope="local" accountScope="test" onOpen={onOpen} />); });
  const [unit, file, withCover, missing] = view.root.findAllByType('li');
  expect(view.root.findAllByProps({ className: 'video-case' })).toHaveLength(0);
  expect([unit, file, withCover].map(row => row.findByType(FileVideoPreview).props.nodeId)).toEqual([25, 25, 29]);
  expect(withCover.findByType('img').props.src).toBe('cover.png');
  expect(missing.findAllByType(FileVideoPreview)).toHaveLength(0);
  expect(missing.findByProps({ className: 'format' }).children).toEqual(['视频']);
  const open = unit.findByProps({ className: 'recent-open' });
  expect(open.findAllByType(FileVideoPreview)).toHaveLength(0);
  act(() => open.props.onDoubleClick());
  expect(onOpen).toHaveBeenCalledWith(folder.id);
  getCover.mockReturnValue(null);
});

it('uses a legacy archive cover only when the server did not resolve the first item', () => {
  const archive = { ...entry, builtInType: 'VIDEO', archiveMode: 1, coverNodeIds: [30, 31] };
  vi.mocked(useRecentFiles).mockReturnValue({
    entries: [archive, { ...archive, id: 13, previewCoverNodeIds: [] }, { ...archive, id: 14, previewVideoNodeId: 25 }],
    loading: false, error: null, remove: vi.fn(), refresh: vi.fn(),
  });
  getCover.mockImplementation(id => id === 30 ? { url: 'legacy.png' } : null);
  act(() => { view = TestRenderer.create(<RecentFilesPage active libraryId={3} backendScope="local" accountScope="test" onOpen={vi.fn()} />); });
  const [legacy, empty, firstVideo] = view.root.findAllByType('li');
  expect(legacy.findByType('img').props.src).toBe('legacy.png');
  expect(empty.findAllByType('img')).toHaveLength(0);
  expect(firstVideo.findByProps({ className: 'video-case' }).findByType(FileLabelVideoPoster).props.nodeId).toBe(25);
  expect(view.root.findAllByType(FileVideoPreview)).toHaveLength(0);
  getCover.mockReturnValue(null);
});

it('opens a selected item on double click or keyboard activation and removes it without an undo bar', async () => {
  const remove = vi.fn(async () => {}), onOpen = vi.fn();
  const snapshot = { entries: [entry], loading: false, error: null, remove, refresh: vi.fn() };
  vi.mocked(useRecentFiles).mockReturnValue(snapshot);
  const render = () => <RecentFilesPage active libraryId={3} backendScope="local" accountScope="test" onOpen={onOpen} />;
  act(() => { view = TestRenderer.create(render()); });
  const row = view.root.findByType('li');
  const button = row.findByProps({ 'aria-label': '打开 漫画' });
  expect(row.findByProps({ 'data-folder-tone': 'comic' })).toBeTruthy();
  act(() => button.props.onClick({ detail: 1 }));
  expect(onOpen).not.toHaveBeenCalled();
  act(() => { button.props.onDoubleClick(); button.props.onClick({ detail: 0 }); });
  expect(onOpen.mock.calls).toEqual([[entry.id], [entry.id]]);
  act(() => row.props.onContextMenu({ clientX: 21, clientY: 30 }));
  expect(menuItem('download')).toMatchObject({ label: '下载', actionIcon: 'download' });
  menuItem('download').onClick();
  expect(download).toHaveBeenCalledWith({ id: entry.id, type: 'dir', name: entry.name });
  const action = menuItem('remove-recent');
  expect(action.label).toBe('从最近打开中移除');
  await act(async () => action.onClick());
  expect(remove).toHaveBeenCalledWith(entry);
  expect(view.root.findAllByProps({ role: 'status' })).toHaveLength(0);
  vi.mocked(useRecentFiles).mockReturnValue({ ...snapshot, entries: [] });
  act(() => view.update(render()));
  expect(view.root.findByType('p').children).toEqual(['暂无最近打开的项目']);
  expect(view.root.findAllByType('button')).toHaveLength(0);
});

it('keeps short extensions together without changing the full grid title', () => {
  const file = { ...entry, type: 'file' as const, builtInType: undefined, name: 'agent-qa-20260908', ext: 'M4A' };
  vi.mocked(useRecentFiles).mockReturnValue({ entries: [file], loading: false, error: null, remove: vi.fn(), refresh: vi.fn() });
  act(() => { view = TestRenderer.create(<RecentFilesPage active libraryId={3} backendScope="local" accountScope="test" onOpen={vi.fn()} />); });
  const title = view.root.findByProps({ className: 'file-label-card-title' });
  expect(title.props.title).toBe('agent-qa-20260908.M4A');
  expect(title.children[0]).toBe(file.name);
  expect(title.findByProps({ className: 'file-label-card-extension' }).children).toEqual(['.M4A']);
});

it('offers the original file through list More and omits whole comic and video collections', () => {
  mockPreferences('list');
  const entries: RecentFileEntry[] = [
    { ...entry, type: 'file', name: '封面', ext: 'png', builtInType: undefined },
    { ...entry, id: 13, archiveMode: 1 },
    { ...entry, id: 14, builtInType: 'VIDEO', archiveMode: 1 },
  ];
  vi.mocked(useRecentFiles).mockReturnValue({ entries, loading: false, error: null, remove: vi.fn(), refresh: vi.fn() });
  act(() => { view = TestRenderer.create(<RecentFilesPage active libraryId={3} backendScope="local" accountScope="test" onOpen={vi.fn()} />); });
  const [image, ...collections] = view.root.findAllByType('li');
  act(() => image.findAllByType('button').at(-1)!.props.onClick({ currentTarget: { getBoundingClientRect: () => ({ left: 1, bottom: 2 }) } }));
  menuItem('download').onClick();
  expect(download).toHaveBeenCalledWith({ id: entry.id, type: 'file', name: '封面.png' });
  for (const row of collections) {
    act(() => row.props.onContextMenu({ clientX: 21, clientY: 30 }));
    expect(menuItem('download')).toBeUndefined();
    expect(menuItem('remove-recent')).toBeDefined();
  }
});

it('keeps loading, empty and retry states distinct', () => {
  const snapshot = { entries: [], loading: true, error: null, remove: vi.fn(), refresh: vi.fn() };
  const render = () => <RecentFilesPage active libraryId={3} backendScope="local" accountScope="test" onOpen={vi.fn()} />;
  vi.mocked(useRecentFiles).mockReturnValue(snapshot);
  act(() => { view = TestRenderer.create(render()); });
  expect(view.root.findByType('p').children).toEqual(['正在读取最近记录…']);
  vi.mocked(useRecentFiles).mockReturnValue({ ...snapshot, loading: false });
  act(() => view.update(render()));
  expect(view.root.findByType('p').children).toEqual(['暂无最近打开的项目']);
  vi.mocked(useRecentFiles).mockReturnValue({ ...snapshot, loading: false, error: '暂时无法读取' });
  act(() => view.update(render()));
  expect(view.root.findAllByType('p')).toHaveLength(0);
  act(() => view.root.findByType('button').props.onClick());
  expect(snapshot.refresh).toHaveBeenCalledOnce();
});

it('switches language without replacing selected rows and clears removal errors on success', async () => {
  mockPreferences('list');
  const snapshot = {
    entries: [entry], loading: false, error: null, remove: vi.fn(async () => {}).mockRejectedValueOnce(new Error('storage')), refresh: vi.fn(),
  };
  const onOpen = vi.fn();
  const render = (locale: AppLocale) => <I18nProvider locale={locale}>
    <RecentFilesPage active libraryId={3} backendScope="local" accountScope="test" onOpen={onOpen} />
  </I18nProvider>;
  vi.mocked(useRecentFiles).mockReturnValue(snapshot);
  act(() => { view = TestRenderer.create(render('zh-CN')); });
  const row = view.root.findByType('li');
  const headings = () => view.root.findByProps({ className: 'recent-columns' }).findAllByType('span').map(cell => cell.children[0]);
  expect(headings()).toEqual(['名称', '类型', '标签', '打开时间']);
  expect(row.findByProps({ className: 'recent-kind' }).children).toEqual(['漫画']);
  act(() => row.props.onContextMenu({ clientX: 21, clientY: 30 }));
  await act(() => menuItem('remove-recent').onClick());
  const alertText = () => view.root.find(node => node.type === 'div' && node.props.role === 'alert').props.children;
  expect(alertText()).toBe('移除最近记录失败，请重试');
  const dateTime = row.findByType('time').props.dateTime;

  act(() => view.update(render('en-US')));
  expect(view.root.findByType('li')).toBe(row);
  expect(row.props.className).toContain('is-selected');
  expect(headings()).toEqual(['Name', 'Type', 'Tags', 'Last opened']);
  expect(row.findByProps({ className: 'recent-kind' }).children).toEqual(['Comic']);
  expect(view.root.findByType('h2').children).toEqual(['Recently opened']);
  expect(view.root.findByProps({ className: 'recent-heading' }).findByType('span').children).toEqual(['1 item']);
  const open = row.findByProps({ 'aria-label': 'Open 漫画' });
  expect(open.props.title).toBe('/测试/漫画');
  expect(row.findByType('time').props.dateTime).toBe(dateTime);
  expect(row.findByProps({ 'aria-label': 'More actions for 漫画' })).toBeTruthy();
  act(() => open.props.onClick({ detail: 0 }));
  expect(onOpen).toHaveBeenCalledWith(entry.id);
  act(() => row.props.onContextMenu({ clientX: 21, clientY: 30 }));
  expect(menuItem('download').label).toBe('Download');
  expect(menuItem('remove-recent')).toMatchObject({ key: 'remove-recent', label: 'Remove from recently opened' });
  expect(alertText()).toBe("Couldn't remove the item. Try again.");
  await act(() => menuItem('remove-recent').onClick());
  expect(view.root.findAllByProps({ role: 'alert' })).toHaveLength(0);
  expect(view.root.findAllByProps({ role: 'status' })).toHaveLength(0);

  vi.mocked(useRecentFiles).mockReturnValue({ ...snapshot, entries: [entry, { ...entry, id: 22, name: '另一个文件' }] });
  act(() => view.update(render('en-US')));
  expect(view.root.findByProps({ className: 'recent-heading' }).findByType('span').children).toEqual(['2 items']);
  vi.mocked(useRecentFiles).mockReturnValue({ ...snapshot, entries: [] });
  act(() => view.update(render('en-US')));
  expect(view.root.findByProps({ className: 'recent-heading' }).findByType('span').children).toEqual(['0 items']);
  expect(view.root.findByType('p').children).toEqual(['No recently opened items']);
});

it('observes nearby recent rows and updates their overlapping labels when the file is retagged', async () => {
  mockPreferences('list');
  const plain = { ...entry, id: 22, name: '未标记' };
  const tags = [
    { id: 4, name: '收藏', color: '#990033' }, { id: 2, name: '绿色', color: '#168349' },
    { id: 5, name: '测试', color: '#645693' }, { id: 1, name: '蓝色', color: '#3282DB' },
  ];
  vi.mocked(useRecentFiles).mockReturnValue({
    entries: [entry, plain], loading: false, error: null, remove: vi.fn(), refresh: vi.fn(),
  });
  const read = vi.mocked(readNodeFileLabelBadges)
    .mockResolvedValueOnce([{ nodeId: entry.id, tags }])
    .mockResolvedValueOnce([{ nodeId: entry.id, tags: [] }]);
  vi.mocked(observeFileLabelNodes).mockImplementation((_root, report) => { report([entry.id, plain.id]); return () => {}; });
  function Workspace({ active }: { active: boolean }) {
    const fileLabelBadges = useWorkspaceFileLabelBadges(3, 'test', 'local');
    return <LibraryWorkspaceControlsContext.Provider value={{ fileLabelBadges }}>
      <RecentFilesPage active={active} libraryId={3} backendScope="local" accountScope="test" onOpen={vi.fn()} />
    </LibraryWorkspaceControlsContext.Provider>;
  }
  act(() => { view = TestRenderer.create(<Workspace active={false} />, { createNodeMock: () => ({}) }); });
  expect(read).not.toHaveBeenCalled();
  await act(async () => view.update(<Workspace active />));
  expect(read).toHaveBeenCalledWith(3, [entry.id, plain.id]);
  const [taggedRow, plainRow] = view.root.findAllByType('li');
  const labels = taggedRow.findByProps({ className: 'recent-labels' });
  expect(labels.findByProps({ role: 'img' }).props).toMatchObject({
    title: '收藏、绿色、测试、蓝色', 'aria-label': '标签：收藏、绿色、测试、蓝色',
  });
  expect(labels.findAll(node => node.children.some(child => typeof child === 'string'))).toHaveLength(0);
  expect(taggedRow.findAllByType(FileLabelSwatch).map(dot => dot.props.color)).toEqual(tags.slice(0, 3).map(tag => tag.color));
  expect(plainRow.findAllByType(FileLabelSwatch)).toHaveLength(0);
  expect(plainRow.findByProps({ className: 'recent-labels' }).findAllByProps({ role: 'img' })).toHaveLength(0);
  await act(async () => notifyLibraryNodesMutated({
    accountScope: 'test', backendScope: 'local', libraryId: 3, affectedParentIds: [], fileLabelsChanged: true, nodeId: entry.id,
  }));
  expect(read).toHaveBeenLastCalledWith(3, [entry.id]);
  expect(taggedRow.findAllByType(FileLabelSwatch)).toHaveLength(0);
  expect(labels.findAllByProps({ role: 'img' })).toHaveLength(0);
});

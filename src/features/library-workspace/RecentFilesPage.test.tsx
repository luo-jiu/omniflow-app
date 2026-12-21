import TestRenderer, { act } from 'react-test-renderer';
import { afterEach, expect, it, vi } from 'vitest';
import { LibraryWorkspaceControlsContext } from '@/contexts/library-workspace-controls.context';
import { FileLabelSwatch } from '@/components/ui/file-label-swatch';
import { FileLabelVideoPoster } from '@/features/file-labels/components/FileLabelVideoPoster';
import { notifyLibraryNodesMutated } from '@/features/file-explorer/services/node-mutation-events';
import { useWorkspaceFileLabelBadges } from '@/features/file-labels/hooks/useWorkspaceFileLabelBadges';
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
vi.mock('@/features/file-explorer/utils/file-node-icon', () => ({ getFileNodeIcon: () => null }));
vi.mock('@/components/ui/context-menu/viewer-context-menu', () => ({
  useViewerContextMenu: () => ({ openMenu, closeMenu: vi.fn(), fallback: null }), ViewerContextMenu: () => null,
}));
vi.mock('@/features/file-viewer/hooks/useRecentFiles', () => ({ useRecentFiles: vi.fn() }));
vi.mock('@/features/file-labels/services/observe-file-label-nodes', () => ({ observeFileLabelNodes: vi.fn() }));
vi.mock('@/features/tag-management/services/tag.api', () => ({ readNodeFileLabelBadges: vi.fn() }));
vi.mock('@/features/file-labels/hooks/useFileListPreviews', () => ({
  isFileListThumbnailSupported: () => false,
  useFileListPreviews: ({ orderedCovers }: { orderedCovers: ReadonlyMap<number, readonly number[]> }) => ({
    documentPreviews: new Map(), getCover, coverUnavailable,
    getArtworkCoverId: (id: number) => orderedCovers.get(id)?.[0],
  }),
}));

const entry: RecentFileEntry = { libraryId: 3, parentId: 8, id: 12, name: '漫画', path: '/测试/漫画', type: 'dir', builtInType: 'COMIC', openedAt: 1700000000000 };
let view: TestRenderer.ReactTestRenderer;
afterEach(() => { act(() => view?.unmount()); vi.clearAllMocks(); });

it('uses a video still inside the disc case and waits for the file’s configured cover before decoding', () => {
  const video = { ...entry, type: 'file' as const, id: 25, ext: 'mp4', name: 'Clip', builtInType: undefined, updatedAt: 'v2' };
  const folder = { ...entry, builtInType: 'VIDEO', previewVideoNodeId: video.id, previewVideoUpdatedAt: video.updatedAt };
  const covered = { ...video, id: 29, coverNodeIds: [30] };
  vi.mocked(useRecentFiles).mockReturnValue({
    entries: [folder, video, covered], loading: false, error: null, remove: vi.fn(), refresh: vi.fn(),
  });
  const page = () => <RecentFilesPage active libraryId={3} backendScope="local" accountScope="test" onOpen={vi.fn()} />;
  act(() => { view = TestRenderer.create(page()); });
  const [folderRow, fileRow, coveredRow] = view.root.findAllByType('li');
  const media = { nodeId: video.id, updatedAt: video.updatedAt };
  expect(folderRow.findByProps({ className: 'video-case' }).findByType(FileLabelVideoPoster).props).toMatchObject(media);
  expect(fileRow.findByType(FileLabelVideoPoster).props).toMatchObject(media);
  expect(coveredRow.findAllByType(FileLabelVideoPoster)).toHaveLength(0);
  expect(coveredRow.props['data-artwork-node-id']).toBe(covered.id);
  getCover.mockImplementation(id => id === 30 ? { url: 'cover.png' } : null);
  act(() => view.update(page()));
  expect(coveredRow.findByType('img').props.src).toBe('cover.png');
  getCover.mockReturnValue(null);
  coverUnavailable.mockReturnValue(true);
  act(() => view.update(page()));
  expect(coveredRow.findByType(FileLabelVideoPoster).props.nodeId).toBe(covered.id);
  coverUnavailable.mockReturnValue(false);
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
  expect(firstVideo.findByType(FileLabelVideoPoster).props.nodeId).toBe(25);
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

it('offers the original file through More and omits whole comic and video collections', () => {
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

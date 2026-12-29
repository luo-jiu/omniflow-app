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
import { queryFileLabelChildren, type FileLabelResult } from '@/features/file-labels/services/file-label-results.api';
import { observeFileLabelNodes } from '@/features/file-labels/services/observe-file-label-nodes';
import { readNodeFileLabelBadges } from '@/features/tag-management/services/tag.api';
import { useRecentFiles } from '@/features/file-viewer/hooks/useRecentFiles';
import type { RecentFileEntry } from '@/features/file-viewer/services/recent-files';
import type { AppLocale } from '@/shared/i18n';
import { I18nProvider } from '@/shared/i18n/react';
import RecentFilesPage from './RecentFilesPage';

const summaries = vi.hoisted(() => new Map());
vi.mock('@/features/personal-activity/use-visible-activity', () => ({ useVisibleActivity: () => summaries }));
const openMenu = vi.hoisted(() => vi.fn());
const download = vi.hoisted(() => vi.fn());
vi.mock('@/features/file-explorer/hooks/useLibraryDownload', () => ({ useLibraryDownload: () => download }));
const menuItem = (key: string) => openMenu.mock.lastCall?.[1].find((item: { key: string }) => item.key === key);
const { getCover, coverUnavailable } = vi.hoisted(() => ({
  getCover: vi.fn<(id: number) => { url: string } | null>(() => null),
  coverUnavailable: vi.fn<() => boolean>(() => false),
}));
vi.mock('@douyinfe/semi-ui', () => ({ Toast: {} }));
vi.mock('@douyinfe/semi-icons', () => ({ IconChevronRightStroked: () => null }));
vi.mock('@/components/ui/context-menu/viewer-context-menu', () => ({
  useViewerContextMenu: () => ({ openMenu, closeMenu: vi.fn(), fallback: null }), ViewerContextMenu: () => null,
}));
vi.mock('@/features/file-viewer/hooks/useRecentFiles', () => ({ useRecentFiles: vi.fn() }));
vi.mock('@/features/file-labels/services/file-label-results.api', async importOriginal => ({
  ...await importOriginal<typeof import('@/features/file-labels/services/file-label-results.api')>(),
  queryFileLabelChildren: vi.fn(),
}));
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
afterEach(() => { summaries.clear(); act(() => view?.unmount()); vi.clearAllMocks(); vi.unstubAllGlobals(); vi.useRealTimers(); });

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
  expect(view.root.findAllByProps({ className: 'result-columns' })).toHaveLength(0);
  expect(view.root.findAllByProps({ className: 'result-more' })).toHaveLength(0);
  expect(view.root.findByProps({ className: 'file-label-card-title' }).children).toEqual([entry.name]);
  expect(vi.mocked(useArchiveCoverThumbnails).mock.lastCall?.[0]).toMatchObject({ variant: 'cover', onlyRenderNearby: false });
  act(() => view.root.findByProps({ className: 'result-open' }).props.onClick({ detail: 1 }));
  expect(onOpen).not.toHaveBeenCalled();
  expect(view.root.findByType('li').findByType('button').props['aria-pressed']).toBe(true);
  act(() => control('列表').props.onClick());
  expect(view.root.findByType('li').props.className).not.toContain('is-selected');
  act(() => view.root.findByProps({ className: 'result-open' }).props.onClick({ detail: 1 }));
  expect(view.root.findByType('li').props.className).toContain('is-selected');
  act(() => view.update(render(3, false)));
  act(() => view.update(render(3)));
  expect(view.root.findByType('li').props.className).not.toContain('is-selected');
  expect(view.root.findByProps({ className: 'result-columns' })).toBeTruthy();
  expect(vi.mocked(useArchiveCoverThumbnails).mock.lastCall?.[0]).toMatchObject({ variant: 'grid', onlyRenderNearby: true });
  act(() => view.update(render(4)));
  expect(control('紧凑网格').props['aria-pressed']).toBe(true);
  act(() => view.update(render(3)));
  expect(control('列表').props['aria-pressed']).toBe(true);
  act(() => control('紧凑网格').props.onClick());
  expect(storage.get(labelKey)).toBe('list');
  act(() => view.update(render(3, false)));
  expect(view.root.findAllByProps({ title: '紧凑网格' })).toHaveLength(0);
  expect(view.root.findAllByProps({ 'data-recent-count': '' })).toHaveLength(0);
});

it('selects recent grid cards in display order without opening them and clears the selection on exit', () => {
  mockPreferences('grid');
  const entries = [12, 7, 31, 2].map(id => ({ ...entry, id }));
  vi.mocked(useRecentFiles).mockReturnValue({ entries, loading: false, error: null, remove: vi.fn(), refresh: vi.fn() });
  const onOpen = vi.fn();
  const render = (active: boolean) => <RecentFilesPage active={active} libraryId={3} backendScope="local" accountScope="test" onOpen={onOpen} />;
  act(() => { view = TestRenderer.create(render(true)); });
  const cards = view.root.findAllByType('li').map(row => row.findByType('button'));
  const selected = () => cards.filter(card => card.props['aria-pressed']).map(card => card.props['data-grid-select-key']);
  const click = (index: number, modifiers = {}) => act(() => cards[index].props.onClick({ detail: 1, ...modifiers }));
  const keyDown = (key: string, ctrlKey = false) => act(() => { cards[0].props.onKeyDown({ key, ctrlKey, preventDefault: vi.fn() }); });

  click(2);
  click(0, { shiftKey: true });
  expect(selected()).toEqual(['12', '7', '31']);
  click(1, { metaKey: true });
  expect(selected()).toEqual(['12', '31']);
  click(3, { ctrlKey: true });
  expect(selected()).toEqual(['12', '31', '2']);
  click(1);
  expect(selected()).toEqual(['7']);
  keyDown('a', true);
  expect(selected()).toEqual(['12', '7', '31', '2']);
  keyDown('Escape');
  expect(selected()).toEqual([]);
  click(3, { shiftKey: true });
  expect(selected()).toEqual(['2']);
  keyDown('a', true);
  act(() => view.update(render(false)));
  act(() => view.update(render(true)));
  expect(selected()).toEqual([]);
  expect(onOpen).not.toHaveBeenCalled();
});

it.each(['grid', 'list'] as const)('keeps the %s selection for context actions and only removes recent visits', async mode => {
  mockPreferences(mode);
  const entries = [12, 8, 5].map(id => ({ ...entry, id, name: 'Item ' + id, path: '/测试/Item ' + id }));
  const remove = vi.fn(async () => {});
  const openPicker = vi.fn();
  vi.mocked(useRecentFiles).mockReturnValue({ entries, loading: false, error: null, remove, refresh: vi.fn() });
  act(() => {
    view = TestRenderer.create(<LibraryWorkspaceControlsContext.Provider value={{ fileLabelPicker: { libraryId: 3, open: openPicker } }}>
      <RecentFilesPage active libraryId={3} backendScope="local" accountScope="test" onOpen={vi.fn()} />
    </LibraryWorkspaceControlsContext.Provider>);
  });
  const items = view.root.findAll(node => typeof node.type === 'string' && node.props['data-grid-select-key'] != null);
  const selected = () => items.map(item => item.props['data-selected'] ?? item.props.className.includes('is-selected'));
  const context = (index: number) => act(() => items[index].props.onContextMenu({ clientX: 12, clientY: 30 }));
  act(() => { items[0].props.onKeyDown({ key: 'a', metaKey: true, preventDefault() {} }); });
  context(1);
  expect(selected()).toEqual([true, true, true]);
  expect(menuItem('open')).toBeUndefined();
  expect(menuItem('locate')).toBeUndefined();
  expect(menuItem('download').label).toBe('下载 3 项');
  menuItem('download').onClick();
  expect(download).toHaveBeenCalledOnce();
  expect(download).toHaveBeenCalledWith(entries.map(({ id, type, name }) => ({ id, type, name })));
  menuItem('file-labels').onClick();
  expect(openPicker).toHaveBeenCalledWith([12, 8, 5], undefined);
  expect(menuItem('remove-recent').label).toBe('从最近打开中移除 3 项');
  await act(() => menuItem('remove-recent').onClick());
  expect(remove).toHaveBeenCalledOnce();
  expect(remove).toHaveBeenCalledWith(entries);
  expect(selected()).toEqual([false, false, false]);

  const button = (index: number) => view.root.findAllByType('li')[index].findByProps({ className: 'result-open' });
  act(() => button(0).props.onClick({ detail: 1 }));
  act(() => button(1).props.onClick({ detail: 1, ctrlKey: true }));
  expect(selected()).toEqual([true, true, false]);
  context(2);
  expect(selected()).toEqual([false, false, true]);
  expect(menuItem('open')).toBeDefined();
  expect(button(2).props.title).toContain(entries[2].path);
  expect(JSON.stringify(view.toJSON(), (key, value) => key === 'props' ? undefined : value)).not.toContain('/测试/');
});

it('retains previews and expanded rows while checking the tree, and reloads previews on manual refresh', async () => {
  mockPreferences('list');
  const folder = { ...entry, builtInType: undefined };
  const child: FileLabelResult = { id: 7, libraryId: 3, parentId: folder.id, type: 'dir', name: '已有目录' };
  const added = { ...child, id: 8, name: '新目录' };
  vi.mocked(useRecentFiles).mockReturnValue({ entries: [folder], loading: false, error: null, remove: vi.fn(), refresh: vi.fn() });
  let finish!: () => void;
  vi.mocked(queryFileLabelChildren)
    .mockResolvedValueOnce({ entries: [child] })
    .mockImplementationOnce(() => new Promise(resolve => { finish = () => resolve({ entries: [child, added] }); }))
    .mockResolvedValueOnce({ entries: [child, added] });
  act(() => { view = TestRenderer.create(<RecentFilesPage active libraryId={3} backendScope="local" accountScope="test" onOpen={vi.fn()} />); });
  const change = vi.mocked(useRecentFiles).mock.lastCall![4]!;
  const revision = () => vi.mocked(useArchiveCoverThumbnails).mock.lastCall![0].reloadToken;
  const row = (key: string) => view.root.find(item => item.type === 'li' && item.props['data-result-key'] === key);
  await act(async () => row('12').findByProps({ className: 'file-label-disclosure' }).props.onClick({ detail: 1 }));
  const original = row('12/7');
  await act(async () => change('reconcile'));
  expect(row('12/7')).toBe(original);
  expect(view.root.findAllByProps({ role: 'status' })).toHaveLength(0);
  await act(async () => finish());
  expect(row('12/7')).toBe(original);
  expect(row('12/8').props['aria-level']).toBe(2);
  expect(revision()).toBe(0);
  await act(async () => change('refresh'));
  expect(revision()).toBe(1);
});

it('expands folders and archives in the recent tree without treating children as visits', async () => {
  mockPreferences('list');
  const folder: RecentFileEntry = { ...entry, id: 9, name: '目录', builtInType: undefined };
  const archive = { ...entry, archiveMode: 1, coverNodeIds: [101] };
  const child: FileLabelResult = { id: 7, libraryId: 3, parentId: 9, type: 'file', name: '样例', ext: 'txt', fileSize: 2048 };
  const archived: FileLabelResult = {
    id: 18, libraryId: 3, parentId: archive.id, type: 'dir', name: '第一册', builtInType: 'COMIC', coverNodeIds: [102],
  };
  const onOpen = vi.fn(), remove = vi.fn();
  vi.mocked(useRecentFiles).mockReturnValue({ entries: [folder, archive], loading: false, error: null, remove, refresh: vi.fn() });
  vi.mocked(queryFileLabelChildren).mockResolvedValueOnce({ entries: [child] }).mockResolvedValueOnce({ entries: [archived] });
  act(() => { view = TestRenderer.create(<RecentFilesPage active libraryId={3} backendScope="local" accountScope="test" onOpen={onOpen} />); });
  const tree = view.root.findByType('ul');
  expect(tree.props).toMatchObject({ role: 'tree', 'aria-multiselectable': true });
  const row = (key: string) => tree.find(item => item.type === 'li' && item.props['data-result-key'] === key);
  const toggle = (key: string, detail = 1) => row(key).findByProps({ className: 'file-label-disclosure' }).props.onClick({ detail });
  const open = (key: string) => row(key).findByProps({ className: 'result-open' }).props.onDoubleClick();
  expect(queryFileLabelChildren).not.toHaveBeenCalled();
  expect(row('9').props).toMatchObject({ role: 'treeitem', 'aria-level': 1, 'aria-expanded': false });
  await act(async () => { open('9'); });
  expect(onOpen).not.toHaveBeenCalled();
  expect(row('9').props['aria-expanded']).toBe(true);
  const nested = row('9/7');
  expect(nested.props).toMatchObject({ role: 'treeitem', 'aria-level': 2 });
  expect(nested.findByProps({ className: 'result-name' }).children).toEqual(['样例.txt']);
  expect(nested.findByProps({ className: 'result-size' }).children).toEqual(['2 KB']);
  expect(nested.findByType('time').children).toEqual(['—']);
  expect(nested.findAllByProps({ className: 'file-label-disclosure' })).toHaveLength(0);
  act(() => nested.props.onContextMenu({ clientX: 12, clientY: 30 }));
  expect(menuItem('remove-recent')).toBeUndefined();
  expect(menuItem('download')).toBeDefined();
  act(() => { open('9'); });
  expect(row('9').props['aria-expanded']).toBe(false);
  await act(async () => { toggle('9'); toggle('12'); });
  expect(queryFileLabelChildren).toHaveBeenCalledTimes(2);
  expect(row('12/18').props['aria-level']).toBe(2);
  expect(row('12').props['aria-expanded']).toBe(true);
  act(() => toggle('12', 2));
  expect(row('12').props['aria-expanded']).toBe(false);
  act(() => toggle('12', 3));
  expect(row('12').props['aria-expanded']).toBe(true);
  expect(onOpen).not.toHaveBeenCalled();
  expect(queryFileLabelChildren).toHaveBeenCalledTimes(2);
  for (const key of ['9', '12', '12/18']) {
    expect(row(key).findByProps({ 'data-folder-tone': 'default' })).toBeTruthy();
    expect(row(key).findByProps({ className: 'file-label-disclosure' })).toBeTruthy();
    expect(row(key).props['data-artwork-node-id']).toBeUndefined();
  }
  expect(row('12').findByProps({ className: 'result-kind' }).children).toEqual(['漫画归档']);
  expect(row('12/18').findByProps({ className: 'result-kind' }).children).toEqual(['漫画']);
  expect(vi.mocked(useArchiveCoverThumbnails).mock.lastCall?.[0].orderedCovers?.size).toBe(0);
  act(() => { open('12'); });
  expect(onOpen.mock.calls).toEqual([[archive.id]]);
  act(() => { row('9').props.onKeyDown({ key: 'a', metaKey: true, preventDefault() {} }); });
  act(() => row('12/18').props.onContextMenu({ clientX: 12, clientY: 30 }));
  expect(menuItem('remove-recent').label).toBe('从最近打开中移除 2 项');
  await act(() => menuItem('remove-recent').onClick());
  expect(remove).toHaveBeenCalledWith([folder, archive]);
});

it('shows empty documents immediately on both layouts and keeps the unsupported file icon', async () => {
  mockPreferences('list');
  const entries = ['go', 'html', 'csv', 'zip'].map((ext, id): RecentFileEntry => ({
    ...entry, id: id + 1, type: 'file', builtInType: undefined, name: '空文件', ext, fileSize: 0,
  }));
  vi.mocked(useRecentFiles).mockReturnValue({ entries, loading: false, error: null, remove: vi.fn(), refresh: vi.fn() });
  await act(async () => {
    view = TestRenderer.create(<RecentFilesPage active libraryId={3} backendScope="local" accountScope="test"
      onOpen={vi.fn()} renderToolbar={controls => controls} />, { createNodeMock: () => ({}) });
  });
  function checkPages() {
    const [go, html, csv, zip] = view.root.findAllByType('li');
    for (const item of [go, html, csv]) {
      const page = item.find(node => node.type === 'span' && node.props['data-file-label-document-preview'] === (item === csv ? 'table' : 'text'));
      expect(page.children).toHaveLength(0);
      expect(item.findAllByProps({ 'data-file-paper': '' })).toHaveLength(0);
    }
    expect(zip.findByProps({ className: 'format' }).children).toEqual(['ZIP']);
  }
  checkPages();
  act(() => view.root.find(node => node.type === 'button' && node.props.title === '紧凑网格').props.onClick());
  checkPages();
  expect(loadFileLabelDocumentPreview).not.toHaveBeenCalled();
});

it('shows list thumbnails for ordinary files and only loads nearby document prints with small covers', async () => {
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
  expect(vi.mocked(useArchiveCoverThumbnails).mock.lastCall?.[0].orderedCovers?.get(folder.id)).toEqual([30]);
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
  const preview = () => mode === 'grid' ? view.root.findByType(FileVideoPreview) : view.root.findByType(FileLabelVideoPoster);
  const original = preview();
  act(() => view.update(<Recent active={false} />));
  if (mode === 'grid') expect(original.props).toMatchObject({ sources: null, retainPreviews: true });
  expect(vi.mocked(useArchiveCoverThumbnails).mock.lastCall?.[0]).toMatchObject({ active: false, retainPreviews: true });
  act(() => { vi.advanceTimersByTime(90_000); });
  act(() => view.update(<Recent active tab />));
  expect(preview()).toBe(original);
  expect(original.props.sources).toBeTruthy();
  act(() => view.update(<Recent active={false} tab />));
  act(() => { vi.advanceTimersByTime(119_999); });
  expect(vi.mocked(useArchiveCoverThumbnails).mock.lastCall?.[0].retainPreviews).toBe(true);
  act(() => { vi.advanceTimersByTime(1); });
  if (mode === 'grid') expect(original.props.retainPreviews).toBe(false);
  else expect(original.props.sources).toBeNull();
  expect(vi.mocked(useArchiveCoverThumbnails).mock.lastCall?.[0].retainPreviews).toBe(false);
});

it('reserves list covers and posters for files and keeps video directories as folders', () => {
  mockPreferences('list');
  const video: RecentFileEntry = { ...entry, type: 'file', id: 25, ext: 'mp4', name: 'Clip', builtInType: undefined };
  const folder = { ...entry, builtInType: 'VIDEO', previewVideoNodeId: 21, previewCoverNodeIds: [22] };
  const covered = { ...video, id: 29, coverNodeIds: [30] };
  const empty = { ...folder, id: 31, previewVideoNodeId: undefined, previewCoverNodeIds: [] };
  const archive = { ...folder, id: 32, archiveMode: 1, previewVideoNodeId: 33, previewCoverNodeIds: [] };
  const image = { ...video, id: 34, name: 'Photo', ext: 'png' };
  const onOpen = vi.fn();
  getCover.mockImplementation(id => id === 30 || id === 34 ? { url: id + '.png' } : null);
  vi.mocked(useRecentFiles).mockReturnValue({
    entries: [folder, video, covered, empty, archive, image], loading: false, error: null, remove: vi.fn(), refresh: vi.fn(),
  });
  act(() => { view = TestRenderer.create(<RecentFilesPage active libraryId={3} backendScope="local" accountScope="test" onOpen={onOpen} />); });
  const [unit, file, withCover, missing, collection, photo] = view.root.findAllByType('li');
  const thumbnails = vi.mocked(useArchiveCoverThumbnails).mock.lastCall?.[0];
  expect(thumbnails?.orderedCovers).toEqual(new Map([[covered.id, [30]]]));
  expect(thumbnails?.cards).toEqual([{ coverNodeId: image.id }]);
  expect(getCover).not.toHaveBeenCalledWith(22);
  for (const row of [unit, missing, collection]) {
    expect(row.findByProps({ 'data-folder-tone': 'default' })).toBeTruthy();
    expect(row.findAllByType(FileLabelVideoPoster)).toHaveLength(0);
    expect(row.props['data-artwork-node-id']).toBeUndefined();
  }
  expect(unit.findByProps({ className: 'result-kind' }).children).toEqual(['视频']);
  expect(collection.findByProps({ className: 'result-kind' }).children).toEqual(['视频归档']);
  expect(view.root.findAllByProps({ className: 'video-case' })).toHaveLength(0);
  expect(view.root.findAllByType(FileVideoPreview)).toHaveLength(0);
  expect([file, withCover].map(row => row.findByType(FileLabelVideoPoster).props.nodeId)).toEqual([25, 29]);
  expect(withCover.findByType('img').props.src).toBe('30.png');
  expect(photo.findByType('img').props.src).toBe('34.png');
  const open = unit.findByProps({ className: 'result-open' });
  act(() => open.props.onDoubleClick());
  expect(onOpen).toHaveBeenCalledWith(folder.id);
  getCover.mockReturnValue(null);
});

it('uses a legacy archive cover in the grid only when the server did not resolve the first item', () => {
  mockPreferences('grid');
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
  expect(firstVideo.findByProps({ className: 'video-case' }).findByType(FileLabelVideoPoster).props)
    .toMatchObject({ nodeId: 25, variant: 'case' });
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
  act(() => button.props.onContextMenu({ clientX: 21, clientY: 30 }));
  expect(menuItem('download')).toMatchObject({ label: '下载', actionIcon: 'download' });
  menuItem('download').onClick();
  expect(download).toHaveBeenCalledWith({ id: entry.id, type: 'dir', name: entry.name });
  const action = menuItem('remove-recent');
  expect(action.label).toBe('从最近打开中移除');
  await act(async () => action.onClick());
  expect(remove).toHaveBeenCalledWith([entry]);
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

it('keeps list actions in the context menu and omits downloads for whole comic and video collections', () => {
  mockPreferences('list');
  const entries: RecentFileEntry[] = [
    { ...entry, type: 'file', name: '封面', ext: 'png', builtInType: undefined },
    { ...entry, id: 13, archiveMode: 1 },
    { ...entry, id: 14, builtInType: 'VIDEO', archiveMode: 1 },
  ];
  vi.mocked(useRecentFiles).mockReturnValue({ entries, loading: false, error: null, remove: vi.fn(), refresh: vi.fn() });
  act(() => { view = TestRenderer.create(<RecentFilesPage active libraryId={3} backendScope="local" accountScope="test" onOpen={vi.fn()} />); });
  const [image, ...collections] = view.root.findAllByType('li');
  expect(image.findByType('button').props.className).toBe('result-open');
  act(() => image.props.onContextMenu({ clientX: 0, clientY: 0, currentTarget: { getBoundingClientRect: () => ({ left: 1, bottom: 2 }) } }));
  expect(openMenu.mock.lastCall?.[2]).toEqual({ x: 1, y: 2 });
  menuItem('download').onClick();
  expect(download).toHaveBeenCalledWith({ id: entry.id, type: 'file', name: '封面.png' });
  for (const row of collections) {
    act(() => row.props.onContextMenu({ clientX: 21, clientY: 30 }));
    expect(menuItem('download')).toBeUndefined();
    expect(menuItem('remove-recent')).toBeDefined();
  }
});

it.each(['grid', 'list'] as const)('shows a %s skeleton only until the first result is available', mode => {
  mockPreferences(mode);
  const snapshot = { entries: [], loading: true, error: null, remove: vi.fn(), refresh: vi.fn() };
  const render = () => <RecentFilesPage active libraryId={3} backendScope="local" accountScope="test" onOpen={vi.fn()} />;
  vi.mocked(useRecentFiles).mockReturnValue(snapshot);
  act(() => { view = TestRenderer.create(render()); });
  const skeletons = () => view.root.findAll(node => node.type === 'div' && node.props['data-recent-skeleton'] === mode);
  expect(skeletons()).toHaveLength(1);
  expect(skeletons()[0].props['aria-hidden']).toBe('true');
  expect(view.root.findByType('p').props.role).toBe('status');
  expect(view.root.findAllByType('li')).toHaveLength(0);
  vi.mocked(useRecentFiles).mockReturnValue({ ...snapshot, entries: [entry] });
  act(() => view.update(render()));
  expect(skeletons()).toHaveLength(0);
  expect(view.root.findAllByType('p')).toHaveLength(0);
  expect(view.root.findAllByType('li')).toHaveLength(1);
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
    <RecentFilesPage active libraryId={3} backendScope="local" accountScope="test" onOpen={onOpen}
      renderToolbar={controls => <header>{controls}</header>} />
  </I18nProvider>;
  vi.mocked(useRecentFiles).mockReturnValue(snapshot);
  act(() => { view = TestRenderer.create(render('zh-CN')); });
  const row = view.root.findByType('li');
  const itemCount = () => view.root.findByType('header').findByProps({ 'data-recent-count': '' }).props.children;
  expect(itemCount()).toBe('1 项');
  expect(view.root.findAllByType('h2')).toHaveLength(0);
  const headings = () => view.root.findByProps({ className: 'result-columns' }).findAllByType('span').map(cell => cell.children[0]);
  expect(headings()).toEqual(['名称', '大小', '类型', '标签', '上次位置', '打开时间']);
  expect(row.findByProps({ className: 'result-kind' }).children).toEqual(['漫画']);
  act(() => row.props.onContextMenu({ clientX: 21, clientY: 30 }));
  await act(() => menuItem('remove-recent').onClick());
  const alertText = () => view.root.find(node => node.type === 'div' && node.props.role === 'alert').props.children;
  expect(alertText()).toBe('移除最近记录失败，请重试');
  const dateTime = row.findByType('time').props.dateTime;

  act(() => view.update(render('en-US')));
  expect(view.root.findByType('li')).toBe(row);
  expect(row.props.className).toContain('is-selected');
  expect(headings()).toEqual(['Name', 'Size', 'Type', 'Tags', 'Last position', 'Last opened']);
  expect(row.findByProps({ className: 'result-kind' }).children).toEqual(['Comic']);
  expect(view.root.findByType('section').props['aria-label']).toBe('Recently opened');
  expect(itemCount()).toBe('1 item');
  const open = row.findByProps({ 'aria-label': 'Open 漫画' });
  expect(open.props.title).toBe('/测试/漫画');
  expect(row.findByType('time').props.dateTime).toBe(dateTime);
  expect(row.findAllByProps({ 'aria-haspopup': 'menu' })).toHaveLength(0);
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
  expect(itemCount()).toBe('2 items');
  vi.mocked(useRecentFiles).mockReturnValue({ ...snapshot, entries: [] });
  act(() => view.update(render('en-US')));
  expect(itemCount()).toBe('0 items');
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
  const labels = taggedRow.findByProps({ className: 'result-labels' });
  expect(labels.findByProps({ role: 'img' }).props).toMatchObject({
    title: '收藏、绿色、测试、蓝色', 'aria-label': '标签：收藏、绿色、测试、蓝色',
  });
  expect(labels.findAll(node => node.children.some(child => typeof child === 'string'))).toHaveLength(0);
  expect(taggedRow.findAllByType(FileLabelSwatch).map(dot => dot.props.color)).toEqual(tags.slice(0, 3).map(tag => tag.color));
  expect(plainRow.findAllByType(FileLabelSwatch)).toHaveLength(0);
  expect(plainRow.findByProps({ className: 'result-labels' }).findAllByProps({ role: 'img' })).toHaveLength(0);
  await act(async () => notifyLibraryNodesMutated({
    accountScope: 'test', backendScope: 'local', libraryId: 3, affectedParentIds: [], fileLabelsChanged: true, nodeId: entry.id,
  }));
  expect(read).toHaveBeenLastCalledWith(3, [entry.id]);
  expect(taggedRow.findAllByType(FileLabelSwatch)).toHaveLength(0);
  expect(labels.findAllByProps({ role: 'img' })).toHaveLength(0);
});

it('keeps one reliable position per recent row and permits single-work corrections without recording an open', () => {
  mockPreferences('list');
  const pdf = { ...entry, name: '笔记', type: 'file' as const, ext: 'pdf' };
  const entries = [pdf, { ...entry, id: 13 }];
  vi.mocked(useRecentFiles).mockReturnValue({ entries, loading: false, error: null, remove: vi.fn(), refresh: vi.fn() });
  summaries.set(12, { workId: 12, anchor: { kind: 'pdf', page: 46, totalPages: 128 } });
  summaries.set(13, { workId: 13, completed: true });
  const onOpen = vi.fn();
  act(() => { view = TestRenderer.create(<RecentFilesPage active libraryId={3}
    backendScope="local" accountScope="test" onOpen={onOpen} />); });
  const [first, second] = view.root.findAllByType('li');
  expect(first.findByProps({ className: 'result-position' }).children).toEqual(['第 46 / 128 页']);
  expect(second.findByProps({ className: 'result-position' }).children).toEqual([]);
  act(() => first.props.onContextMenu({ clientX: 12, clientY: 30 }));
  expect(menuItem('activity-completion')).toBeDefined();
  expect(menuItem('activity-clear')).toBeDefined();
  expect(onOpen).not.toHaveBeenCalled();
});

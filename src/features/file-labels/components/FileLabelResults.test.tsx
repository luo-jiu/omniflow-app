import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';
import { afterEach, expect, it, vi } from 'vitest';
import { WorkspaceVisibilityContext } from '@/components/ui/workspace-visibility';
import { useArchiveCoverThumbnails } from '@/features/archive-viewer/hooks/useArchiveCoverThumbnails';
import { API_CONFIG } from '@/config/api';
import { notifyLibraryNodesMutated, type LibraryNodeMutation } from '@/features/file-explorer/services/node-mutation-events';
import { readNodeFileLabelBadges, type NodeFileLabelBadgesEntry } from '@/features/tag-management/services/tag.api';
import { setFileLabelOpenMode } from '../hooks/useFileLabelOpenMode';
import { DISCLOSURE_MS } from '../hooks/useFileResultTree';
import { queryFileLabelChildren, queryFileLabelResults } from '../services/file-label-results.api';
import { FileLabelTransferSessions } from '../services/file-label-transfer';
import { FileLabelDisplayPreferences, FileLabelResults, type FileLabelResult } from './FileLabelResults';

const { openMenu, thumbnails, download } = vi.hoisted(() => ({
  thumbnails: new Map<number, string>(),
  download: vi.fn(),
  openMenu: vi.fn<(_event: unknown, _items: { key: string; actionIcon?: string; onClick: () => void }[]) => void>(),
}));
vi.mock('@/features/file-explorer/hooks/useLibraryDownload', () => ({
  useLibraryDownload: (visible: boolean, libraryId: number) => (target: unknown) => visible && download(libraryId, target),
}));
vi.mock('@douyinfe/semi-ui', () => ({ Toast: {} }));
vi.mock('@douyinfe/semi-icons', () => ({ IconChevronRightStroked: () => null }));
vi.mock('@/components/ui/context-menu/viewer-context-menu', () => ({
  useViewerContextMenu: () => ({ openMenu, closeMenu: vi.fn() }),
  ViewerContextMenu: () => null,
}));
vi.mock('@/features/archive-viewer/hooks/useArchiveCoverThumbnails', () => ({
  useArchiveCoverThumbnails: vi.fn(() => ({
    getCover: (id: number) => thumbnails.has(id) ? { url: thumbnails.get(id) } : null,
    thumbnailLoadFailed: vi.fn(), coverUnavailable: () => false,
  })),
}));
vi.mock('@/features/file-explorer/utils/file-node-icon', () => ({
  getDirectoryBuiltInIcon: () => null, getFileNodeIcon: () => null,
}));
vi.mock('../services/file-label-results.api', () => ({ queryFileLabelChildren: vi.fn(), queryFileLabelResults: vi.fn() }));
vi.mock('@/features/tag-management/services/tag.api', async importOriginal => ({
  ...await importOriginal<typeof import('@/features/tag-management/services/tag.api')>(),
  readNodeFileLabelBadges: vi.fn(),
}));

let renderer: ReactTestRenderer | undefined;
afterEach(() => {
  act(() => renderer?.unmount());
  renderer = undefined;
  thumbnails.clear();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

function textContent(node: ReactTestInstance | string): string {
  return typeof node === 'string' ? node : node.children.map(textContent).join('');
}

function activeSection(root: ReactTestInstance) {
  const sections = root.findAll(item => item.type === 'section' && !item.props.hidden);
  expect(sections).toHaveLength(1);
  return sections[0];
}

function resultRow(root: ReactTestInstance, id: number) {
  return activeSection(root).find(item => item.type === 'li' && item.props['data-file-label-result'] === id);
}

function breadcrumbNavigation(root: ReactTestInstance) {
  return activeSection(root).findAll(node => node.type === 'nav' && node.props['aria-label'] === '标签浏览路径')[0];
}

function breadcrumbButtons(root: ReactTestInstance) {
  return breadcrumbNavigation(root)?.findAllByType('button') ?? [];
}

function breadcrumbName(button: ReactTestInstance) {
  return button.props['aria-label'] ?? textContent(button);
}

function currentBreadcrumbName(root: ReactTestInstance) {
  const current = breadcrumbButtons(root).filter(item => item.props['aria-current'] === 'location');
  expect(current).toHaveLength(1);
  return breadcrumbName(current[0]);
}

function nameFilterButton(root: ReactTestInstance) {
  return root.findAll(node => node.type === 'button' && node.props['aria-label'] === '筛选名称' && !node.props['aria-hidden'])[0];
}

function searchFields(root: ReactTestInstance) {
  return root.findAll(node => node.type === 'input' && node.props.type === 'search' && !node.props['aria-hidden']);
}

function openNameFilter(root: ReactTestInstance) {
  if (searchFields(root).length === 0) {
    const opener = nameFilterButton(root);
    expect(opener?.props['aria-expanded']).toBe(false);
    act(() => opener.props.onClick());
  }
  return searchFields(root)[0];
}

it.each([
  { name: '漫画', builtInType: 'COMIC', archiveMode: 0 },
  { name: '声音', builtInType: 'ASMR', archiveMode: 0 },
  { name: '音乐', builtInType: 'AUDIO', archiveMode: 0 },
  { name: '图集归档', builtInType: 'GALLERY', archiveMode: 1 },
  { name: '视频归档', builtInType: 'VIDEO', archiveMode: 1 },
])('opens $name in its viewer by default and browses children only on request', async metadata => {
  const dir: FileLabelResult = { ...metadata, id: 12, libraryId: 42, parentId: 1, type: 'dir', path: `/媒体/${metadata.name}`, coverNodeIds: [21] };
  const child: FileLabelResult = { id: 13, libraryId: 42, parentId: 12, type: 'file', name: '内容', ext: 'txt' };
  vi.mocked(queryFileLabelResults).mockResolvedValue({ entries: [dir] });
  vi.mocked(queryFileLabelChildren).mockResolvedValue({ entries: [child] });
  const onOpen = vi.fn();
  await act(async () => {
    renderer = create(<FileLabelResults libraryId={42} accountScope="fixture" label={{ id: 32, name: '红色', color: '#FF6566', usage: 'file_label' as const, libraryId: 42, enabled: 1, sortOrder: 1 }}
      renderToolbar={controls => controls} onOpen={onOpen} onReveal={vi.fn()} onRemove={vi.fn()} />);
  });
  const tree = renderer!.root;
  const button = (label: string) => activeSection(tree).find(item => item.type === 'button' && item.props['aria-label'] === label);
  const row = (id: number) => resultRow(tree, id);
  const expectFolderPath = () => {
    expect(breadcrumbButtons(tree).map(breadcrumbName)).toEqual(['标签：红色', dir.name]);
    expect(currentBreadcrumbName(tree)).toBe(dir.name);
    expect(button('标签：红色').findAll(item => item.type === 'span' && Boolean(item.props.style?.['--file-label-fill'])))
      .toHaveLength(1);
  };
  const click = { detail: 1, stopPropagation() {} };

  expect(breadcrumbNavigation(tree)).toBeUndefined();
  expect(tree.findAllByType('header')).toHaveLength(0);
  expect(row(12).findByProps({ 'data-folder-tone': 'default' })).toBeTruthy();
  expect(row(12).props['data-artwork-node-id']).toBeUndefined();
  expect(vi.mocked(useArchiveCoverThumbnails).mock.lastCall?.[0].orderedCovers?.size).toBe(0);
  expect(row(12).findByProps({ className: 'result-open' }).props.title).toBe(dir.path);
  expect(textContent(row(12))).not.toContain('/媒体/');
  await act(async () => button(`展开 ${dir.name}`).props.onClick(click));
  expect(queryFileLabelChildren).toHaveBeenCalledWith(42, 12, undefined, '');
  expect(row(13).props['aria-level']).toBe(2);
  expect(activeSection(tree).findAll(item => item.type === 'li' && item.props.role === 'treeitem')).toHaveLength(2);
  expect(activeSection(tree).find(item => item.type === 'ul' && item.props.role === 'group').props.id).toBe(row(12).props['aria-owns']);
  expect(onOpen).not.toHaveBeenCalled();
  expect(row(13).props['aria-expanded']).toBeUndefined();
  act(() => row(12).props.onKeyDown({ key: 'ArrowLeft', preventDefault() {} }));
  expect(row(12).props['aria-expanded']).toBe(false);
  act(() => row(12).props.onKeyDown({ key: 'ArrowRight', preventDefault() {} }));
  expect(row(13).props['aria-level']).toBe(2);
  act(() => row(12).findByProps({ className: 'result-open' }).props.onDoubleClick());
  expect(onOpen).toHaveBeenCalledWith(dir);

  act(() => button('紧凑网格').props.onClick());
  const card = () => activeSection(tree).find(item => item.type === 'button' && item.props['data-file-label-result'] === 12);
  const artwork = card().find(item => item.type === 'span' && item.props.className?.includes('file-label-folder-artwork'));
  expect(artwork.props['data-folder-tone']).toBe(metadata.builtInType.toLowerCase());
  expect(vi.mocked(useArchiveCoverThumbnails).mock.lastCall?.[0].orderedCovers?.get(dir.id)).toEqual([21]);
  const caption = card().findByProps({ className: 'file-label-card-caption' });
  expect(caption.findByProps({ 'data-file-label-dots': '' })).toBeTruthy();
  expect(caption.findByProps({ className: 'file-label-card-title' }).props.title).toBe(dir.name);
  expect(card().findAllByProps({ title: '/媒体' })).toHaveLength(0);
  act(() => card().props.onClick(click));
  expect(card().props['aria-pressed']).toBe(true);
  expect(breadcrumbNavigation(tree)).toBeUndefined();
  expect(onOpen).toHaveBeenCalledTimes(1);
  act(() => card().props.onDoubleClick());
  act(() => card().props.onKeyDown({ key: 'Enter', preventDefault() {} }));
  expect(onOpen.mock.calls).toEqual([[dir], [dir], [dir]]);
  expect(breadcrumbNavigation(tree)).toBeUndefined();
  act(() => card().props.onContextMenu({}));
  act(() => openMenu.mock.lastCall![1].find(item => item.key === 'open')!.onClick());
  expect(onOpen).toHaveBeenCalledTimes(4);
  expect(onOpen).toHaveBeenLastCalledWith(dir);
  act(() => card().props.onContextMenu({}));
  const raw = openMenu.mock.lastCall?.[1].find(item => item.key === 'open-raw-folder');
  expect(raw?.actionIcon).toBe('open-raw-folder');
  act(() => raw!.onClick());
  expectFolderPath();
  expect(activeSection(tree).find(item => item.type === 'button' && item.props['data-file-label-result'] === 13)).toBeTruthy();
  expect(queryFileLabelChildren).toHaveBeenCalledTimes(1);
  act(() => button('标签：红色').props.onClick());
  act(() => button('列表').props.onClick());
  expect(breadcrumbNavigation(tree)).toBeUndefined();
  expect(row(12).props['aria-expanded']).toBe(true);
  expect(row(13).props['aria-level']).toBe(2);
});

async function renderAnimatedDirectory() {
  vi.useFakeTimers();
  const dir: FileLabelResult = { id: 12, libraryId: 42, parentId: 1, type: 'dir', name: '目录' };
  vi.mocked(queryFileLabelResults).mockResolvedValue({ entries: [dir] });
  const host = Object.assign(new EventTarget(), { matchMedia: vi.fn(() => ({ matches: true })) });
  const ownerDocument = Object.assign(new EventTarget(), { defaultView: host });
  const viewport = Object.assign(new EventTarget(), { ownerDocument, querySelector: () => null });
  await act(async () => {
    renderer = create(<FileLabelResults libraryId={42} label={{ id: 32, name: '红色', color: '#FF6566', usage: 'file_label' as const, libraryId: 42, enabled: 1, sortOrder: 1 }}
      renderToolbar={controls => controls} onOpen={vi.fn()} onReveal={vi.fn()} onRemove={vi.fn()} />,
    { createNodeMock: element => element.props['data-workspace-scroll'] ? viewport : null });
  });
  const root = renderer!.root;
  const toggle = (detail = 1) => resultRow(root, 12).findByProps({ className: 'file-label-disclosure' }).props.onClick({ detail });
  return { root, toggle, child: { ...dir, id: 13, parentId: dir.id, name: '子目录' } };
}

it('reverses a branch in place and excludes closing rows from selection immediately', async () => {
  const { root, toggle, child } = await renderAnimatedDirectory();
  vi.mocked(queryFileLabelChildren).mockResolvedValue({ entries: [child] });
  await act(async () => toggle());
  const nested = resultRow(root, 13);
  const group = root.find(item => item.type === 'li' && item.props['data-branch-motion'] === 'opening');
  expect(group.findByProps({ role: 'group' }).findByType('li')).toBe(nested);
  act(() => { vi.advanceTimersByTime(40); toggle(2); });
  expect(group.props).toMatchObject({ 'data-branch-motion': 'closing', 'aria-hidden': true, inert: '' });
  expect(resultRow(root, 12).props['aria-owns']).toBeUndefined();
  act(() => resultRow(root, 12).props.onKeyDown({ key: 'a', metaKey: true, preventDefault() {} }));
  expect(nested.props['aria-selected']).toBe(false);
  act(() => { vi.advanceTimersByTime(40); toggle(3); });
  expect(resultRow(root, 12).props['aria-expanded']).toBe(true);
  expect(group.props['data-branch-motion']).toBe('opening');
  act(() => { vi.advanceTimersByTime(300); });
  expect(resultRow(root, 13)).toBe(nested);
  expect(group.props['data-branch-motion']).toBeUndefined();
  expect(group.props.inert).toBeUndefined();
  act(toggle);
  const target = {};
  act(() => group.props.onTransitionEnd({ propertyName: 'grid-template-rows', target: {}, currentTarget: target }));
  expect(resultRow(root, 13)).toBe(nested);
  act(() => group.props.onTransitionEnd({ propertyName: 'grid-template-rows', target, currentTarget: target }));
  expect(root.findAllByProps({ 'data-file-label-result': 13 })).toHaveLength(0);
  expect(queryFileLabelChildren).toHaveBeenCalledTimes(1);
});

it('honors every rapid disclosure click while a directory is loading and keeps the final collapse', async () => {
  const { root, toggle, child } = await renderAnimatedDirectory();
  let resolvePage!: (page: { entries: FileLabelResult[] }) => void;
  vi.mocked(queryFileLabelChildren).mockImplementationOnce(() => new Promise(resolve => { resolvePage = resolve; }));
  for (let detail = 1; detail <= 6; detail++) {
    act(() => { vi.advanceTimersByTime(25); toggle(detail); });
    expect(resultRow(root, 12).props['aria-expanded']).toBe(detail % 2 === 1);
  }
  await act(async () => resolvePage({ entries: [child] }));
  act(() => { vi.advanceTimersByTime(300); });
  expect(root.findAll(item => item.type === 'ul' && item.props.role === 'group')).toHaveLength(0);
  act(() => toggle(7));
  expect(resultRow(root, child.id).props['aria-level']).toBe(2);
  expect(queryFileLabelChildren).toHaveBeenCalledTimes(1);
});

it('keeps the visible loading row until collapse finishes even if children arrive meanwhile', async () => {
  const { root, toggle, child } = await renderAnimatedDirectory();
  let resolvePage!: (page: { entries: FileLabelResult[] }) => void;
  vi.mocked(queryFileLabelChildren).mockImplementationOnce(() => new Promise(resolve => { resolvePage = resolve; }));
  act(toggle);
  const branch = root.find(item => item.type === 'li' && item.props['data-waiting']);
  act(() => { vi.advanceTimersByTime(DISCLOSURE_MS); });
  expect(branch.props['data-waiting']).toBe(false);
  const loading = root.find(item => item.type === 'li' && item.props['data-inline']);
  act(toggle);
  await act(async () => resolvePage({ entries: [child] }));
  expect(root.find(item => item.type === 'li' && item.props['data-inline'])).toBe(loading);
  expect(root.findAllByProps({ 'data-file-label-result': child.id })).toHaveLength(0);
  act(() => { vi.advanceTimersByTime(300); });
  expect(root.findAll(item => item.type === 'li' && item.props['data-inline'])).toHaveLength(0);
  act(toggle);
  expect(resultRow(root, child.id).props['aria-level']).toBe(2);
  expect(queryFileLabelChildren).toHaveBeenCalledTimes(1);
});

it.each(['COMIC', 'VIDEO'])('keeps multi-selection and downloads eligible items below a %s collection', async builtInType => {
  const collection: FileLabelResult = { id: 12, libraryId: 42, parentId: 1, type: 'dir', name: '合集', builtInType, archiveMode: 1 };
  const unit = { ...collection, id: 13, parentId: 12, name: '单项', archiveMode: 0 };
  const file: FileLabelResult = { id: 14, libraryId: 42, parentId: 12, type: 'file', name: '封面', ext: 'png' };
  vi.mocked(queryFileLabelResults).mockResolvedValue({ entries: [collection] });
  vi.mocked(queryFileLabelChildren).mockResolvedValue({ entries: [unit, file] });
  const onOpen = vi.fn();
  await act(async () => {
    renderer = create(<FileLabelResults libraryId={42} label={{ id: 32, name: '红色', color: '#FF6566', usage: 'file_label' as const, libraryId: 42, enabled: 1, sortOrder: 1 }}
      renderToolbar={controls => controls} onOpen={onOpen} onReveal={vi.fn()} onRemove={vi.fn()} />);
  });
  const tree = renderer!.root;
  const button = (name: string) => activeSection(tree).find(item => item.type === 'button' && item.props['aria-label'] === name);
  const card = (id: number) => activeSection(tree).find(item => item.type === 'button' && item.props['data-file-label-result'] === id);
  const downloadItem = (item: ReactTestInstance) => {
    act(() => item.props.onContextMenu({}));
    return openMenu.mock.lastCall![1].find(action => action.key === 'download');
  };
  expect(downloadItem(resultRow(tree, 12))).toBeUndefined();
  await act(async () => button('展开 合集').props.onClick({ detail: 1, stopPropagation() {} }));
  act(() => resultRow(tree, 13).props.onKeyDown({ key: 'a', metaKey: true, preventDefault() {} }));
  const imageAction = downloadItem(resultRow(tree, 14));
  expect(imageAction).toMatchObject({ label: '下载其中 2 项（共 3 项）', actionIcon: 'download' });
  expect([12, 13, 14].map(id => resultRow(tree, id).props['aria-selected'])).toEqual([true, true, true]);
  act(() => imageAction!.onClick());
  act(() => button('紧凑网格').props.onClick());
  expect(downloadItem(card(12))).toBeUndefined();
  act(() => openMenu.mock.lastCall![1].find(action => action.key === 'open-raw-folder')!.onClick());
  const unitAction = downloadItem(card(13));
  act(() => unitAction!.onClick());
  expect(download.mock.calls).toEqual([
    [42, [{ id: 13, type: 'dir', name: '单项' }, { id: 14, type: 'file', name: '封面.png' }]],
    [42, { id: 13, type: 'dir', name: '单项' }],
  ]);
  expect(onOpen).not.toHaveBeenCalled();
});

it('removes a tag once per tagged node and keeps unconfirmed results and untagged children', async () => {
  const folder: FileLabelResult = { id: 12, libraryId: 42, parentId: 1, type: 'dir', name: '图集' };
  const tagged: FileLabelResult = { id: 13, libraryId: 42, parentId: 12, type: 'file', name: '已标记', ext: 'jpg' };
  const child = { ...tagged, id: 14, name: '子项' };
  vi.mocked(queryFileLabelResults).mockResolvedValue({ entries: [folder, tagged] });
  vi.mocked(queryFileLabelChildren).mockResolvedValue({ entries: [tagged, child] });
  const onRemove = vi.fn(async () => [13]);
  await act(async () => {
    renderer = create(<FileLabelResults libraryId={42} label={{ id: 32, name: '红色', color: '#FF6566', usage: 'file_label' as const, libraryId: 42, enabled: 1, sortOrder: 1 }}
      renderToolbar={controls => controls} onOpen={vi.fn()} onReveal={vi.fn()} onRemove={onRemove} />);
  });
  const tree = renderer!.root;
  await act(async () => resultRow(tree, 12).findByProps({ 'aria-label': '展开 图集' }).props.onClick({ detail: 1 }));
  act(() => { resultRow(tree, 14).props.onKeyDown({ key: 'a', metaKey: true, preventDefault() {} }); });
  act(() => resultRow(tree, 14).props.onContextMenu({ clientX: 1, clientY: 1 }));
  const actions = openMenu.mock.lastCall![1];
  expect(actions.some(item => item.key === 'locate' || item.key === 'open')).toBe(false);
  const action = actions.find(item => item.key === 'remove-label')!;
  expect(action).toMatchObject({ label: '从 2 项移除此标签' });
  await act(async () => action.onClick());
  expect(onRemove).toHaveBeenCalledOnce();
  expect(onRemove).toHaveBeenCalledWith([12, 13]);
  expect(resultRow(tree, 12).props['aria-selected']).toBe(true);
  expect(resultRow(tree, 13).props['aria-level']).toBe(2);
  expect(resultRow(tree, 14).props['aria-level']).toBe(2);
});

it('applies the opening preference immediately to list, grid, keyboard and context menu actions', async () => {
  const storage = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => { storage.set(key, value); },
  });
  const dir: FileLabelResult = { id: 12, libraryId: 42, parentId: 1, type: 'dir', name: '视频归档', builtInType: 'VIDEO', archiveMode: 1 };
  const unknown: FileLabelResult = { ...dir, id: 13, name: '其他目录', builtInType: 'UNRECOGNIZED' };
  vi.mocked(queryFileLabelResults).mockResolvedValue({ entries: [dir, unknown] });
  vi.mocked(queryFileLabelChildren).mockResolvedValue({ entries: [] });
  const onOpen = vi.fn();
  await act(async () => {
    renderer = create(<FileLabelResults libraryId={42} label={{ id: 32, name: '红色', color: '#FF6566', usage: 'file_label' as const, libraryId: 42, enabled: 1, sortOrder: 1 }}
      renderToolbar={controls => controls} onOpen={onOpen} onReveal={vi.fn()} onRemove={vi.fn()} />);
  });
  const tree = renderer!.root;
  const button = (label: string) => activeSection(tree).find(item => item.type === 'button' && item.props['aria-label'] === label);
  const card = (id = dir.id) => activeSection(tree).find(item => item.type === 'button' && item.props['data-file-label-result'] === id);
  const menu = (item: ReactTestInstance) => {
    act(() => item.props.onContextMenu({}));
    return openMenu.mock.lastCall![1];
  };
  const expectFolderAndReturn = (name = dir.name) => {
    expect(currentBreadcrumbName(tree)).toBe(name);
    act(() => button('标签：红色').props.onClick());
  };
  const click = { detail: 1, stopPropagation() {} };
  const enter = { key: 'Enter', preventDefault() {} };
  act(() => button('紧凑网格').props.onClick());
  act(() => setFileLabelOpenMode('view-default'));
  await act(async () => card().props.onDoubleClick());
  expectFolderAndReturn();
  act(() => card().props.onKeyDown(enter));
  expectFolderAndReturn();
  act(() => setFileLabelOpenMode('built-in'));
  act(() => card().props.onClick(click));
  expect(onOpen).not.toHaveBeenCalled();
  act(() => card().props.onDoubleClick());
  act(() => card().props.onKeyDown(enter));
  const actions = menu(card());
  act(() => actions.find(item => item.key === 'open')!.onClick());
  expect(onOpen.mock.calls).toEqual([[dir], [dir], [dir]]);
  await act(async () => actions.find(item => item.key === 'open-raw-folder')!.onClick());
  expectFolderAndReturn();

  expect(menu(card(unknown.id)).map(item => item.key)).not.toContain('open-raw-folder');
  await act(async () => card(unknown.id).props.onDoubleClick());
  expectFolderAndReturn(unknown.name);
  act(() => setFileLabelOpenMode('folder'));
  act(() => card().props.onKeyDown(enter));
  expectFolderAndReturn();
  act(() => button('列表').props.onClick());
  const row = () => resultRow(tree, dir.id);
  act(() => row().findByProps({ className: 'result-open' }).props.onDoubleClick());
  expectFolderAndReturn();
  const folderActions = menu(row());
  expect(folderActions.map(item => item.key)).not.toContain('open-raw-folder');
  act(() => folderActions.find(item => item.key === 'open')!.onClick());
  expectFolderAndReturn();
  expect(onOpen).toHaveBeenCalledTimes(3);
  act(() => menu(row()).find(item => item.key === 'open-built-in')!.onClick());
  expect(onOpen).toHaveBeenCalledTimes(4);
  expect(onOpen).toHaveBeenLastCalledWith(dir);
  expect(queryFileLabelResults).toHaveBeenCalledTimes(1);
});

it('keeps forward history within folders and clears it when returning to the tag root', async () => {
  vi.useFakeTimers();
  const node = (id: number, parentId: number, name: string, type: FileLabelResult['type'] = 'dir'): FileLabelResult => (
    { id, parentId, libraryId: 42, name, type }
  );
  const parent = { ...node(12, 91, '音乐目录'), path: '/媒体/隐藏祖先/音乐目录' };
  const olderChild = node(13, 12, '归档甲');
  const newerChild = node(14, 12, '归档乙');
  const group = node(15, 13, '文档分组');
  const leaf = { ...node(16, 15, '说明', 'file'), ext: 'txt' };
  const children = new Map([[12, [olderChild, newerChild]], [13, [group]], [15, [leaf]]]);
  vi.mocked(queryFileLabelResults).mockResolvedValue({ entries: [parent] });
  vi.mocked(queryFileLabelChildren).mockImplementation(async (_libraryId, id) => ({ entries: children.get(id) ?? [] }));
  const onNavigate = vi.fn();
  await act(async () => {
    renderer = create(<FileLabelResults libraryId={42} label={{ id: 32, name: '红色', color: '#FF6566', usage: 'file_label' as const, libraryId: 42, enabled: 1, sortOrder: 1 }}
      renderToolbar={controls => controls} onOpen={vi.fn()} onReveal={vi.fn()} onRemove={vi.fn()} onNavigate={onNavigate} />);
  });
  const tree = renderer!.root;
  const row = (id: number) => resultRow(tree, id);
  const search = () => activeSection(tree).findByType('input');
  const crumbs = () => breadcrumbButtons(tree).map(breadcrumbName);
  const current = () => currentBreadcrumbName(tree);
  const click = { detail: 1, stopPropagation() {} };
  const openFolder = (id: number) => act(async () => row(id).findByProps({ className: 'result-open' }).props.onDoubleClick());
  const expand = (folder: FileLabelResult) => act(async () => {
    row(folder.id).findByProps({ 'aria-label': `展开 ${folder.name}` }).props.onClick(click);
  });
  const goTo = (label: string) => act(async () => breadcrumbButtons(tree).find(item => breadcrumbName(item) === label)!.props.onClick(click));
  const filter = async (value: string) => {
    const input = openNameFilter(tree);
    act(() => input.props.onChange({ target: { value } }));
    await act(async () => { await vi.advanceTimersByTimeAsync(250); });
  };

  await filter('音乐');
  await expand(parent);
  await openFolder(parent.id);
  expect(crumbs()).toEqual(['标签：红色', parent.name]);
  expect(current()).toBe(parent.name);
  expect(searchFields(tree)).toHaveLength(0);
  await filter('归档');
  await openFolder(olderChild.id);
  await filter('文档');
  await expand(group);
  act(() => row(leaf.id).props.onClick({ detail: 1 }));
  expect(row(leaf.id).props['aria-selected']).toBe(true);

  await goTo(parent.name);
  expect(crumbs()).toEqual(['标签：红色', parent.name, olderChild.name]);
  expect(current()).toBe(parent.name);
  expect(breadcrumbButtons(tree).at(-1)?.props['data-forward']).toBe(true);
  expect(search().props.value).toBe('归档');
  expect(row(olderChild.id).props['aria-selected']).toBe(true);

  await goTo(olderChild.name);
  expect(current()).toBe(olderChild.name);
  expect(search().props.value).toBe('文档');
  expect(row(group.id).props['aria-expanded']).toBe(true);
  expect(row(leaf.id).props['aria-selected']).toBe(true);

  await goTo(parent.name);
  await openFolder(newerChild.id);
  expect(crumbs()).toEqual(['标签：红色', parent.name, newerChild.name]);
  expect(current()).toBe(newerChild.name);

  await goTo('标签：红色');
  expect(breadcrumbNavigation(tree)).toBeUndefined();
  expect(search().props.value).toBe('音乐');
  expect(row(parent.id).props['aria-selected']).toBe(true);
  expect(row(parent.id).props['aria-expanded']).toBe(true);
  expect(row(olderChild.id).props['aria-level']).toBe(2);

  await openFolder(parent.id);
  expect(crumbs()).toEqual(['标签：红色', parent.name]);
  expect(current()).toBe(parent.name);
  expect(onNavigate).toHaveBeenCalledTimes(8);
});

it.each([true, false])('confirms the removed entry and only notifies navigation in the foreground (visible: %s)', async visibleOnRemoval => {
  vi.useFakeTimers();
  const label = { id: 32, name: '红色', color: '#FF6566', usage: 'file_label' as const, libraryId: 42, enabled: 1, sortOrder: 1 };
  const otherLabel = { id: 33, name: '蓝色', color: '#4CA0FF' };
  const entry: FileLabelResult = { id: 12, parentId: 4, libraryId: 42, name: '资料入口', type: 'dir' };
  const nested: FileLabelResult = { ...entry, id: 13, parentId: entry.id, name: '入口子目录' };
  const survivor: FileLabelResult = { ...entry, id: 14, name: '资料副本' };
  vi.mocked(queryFileLabelResults).mockResolvedValue({ entries: [entry, survivor] });
  vi.mocked(queryFileLabelChildren).mockImplementation(async (_libraryId, id) => ({ entries: id === entry.id ? [nested] : [] }));
  const readBadges = vi.mocked(readNodeFileLabelBadges);
  readBadges.mockResolvedValue([{ nodeId: entry.id, tags: [label] }]);
  const onNavigate = vi.fn();
  const render = (visible: boolean) => <WorkspaceVisibilityContext.Provider value={visible}>
    <FileLabelResults libraryId={42} accountScope="fixture" label={label}
      renderToolbar={controls => controls} onOpen={vi.fn()} onReveal={vi.fn()} onRemove={vi.fn()} onNavigate={onNavigate} />
  </WorkspaceVisibilityContext.Provider>;
  await act(async () => { renderer = create(render(true)); });
  const tree = renderer!.root;
  const row = (id: number) => resultRow(tree, id);
  const search = () => activeSection(tree).findByType('input');
  const click = { detail: 1, stopPropagation() {} };
  const mutate = (change: Partial<LibraryNodeMutation> = {}) => act(async () => {
    notifyLibraryNodesMutated({
      accountScope: 'fixture', backendScope: API_CONFIG.BASE_URL, libraryId: 42, affectedParentIds: [entry.parentId],
      nodeId: entry.id, fileLabelsChanged: true, ...change,
    });
  });
  const input = openNameFilter(tree);
  act(() => input.props.onChange({ target: { value: '资料' } }));
  await act(async () => { await vi.advanceTimersByTimeAsync(250); });
  await act(async () => row(entry.id).findByProps({ 'aria-label': `展开 ${entry.name}` }).props.onClick(click));
  expect(row(nested.id).props['aria-level']).toBe(2);
  await act(async () => row(nested.id).findByProps({ className: 'result-open' }).props.onDoubleClick());
  expect(currentBreadcrumbName(tree)).toBe(nested.name);
  readBadges.mockClear();

  await mutate({ nodeId: nested.id });
  await mutate({ accountScope: 'different-account' });
  await mutate({ backendScope: 'https://other.example.test' });
  await mutate({ libraryId: 43 });
  expect(readBadges).not.toHaveBeenCalled();

  await mutate();
  expect(readBadges).toHaveBeenLastCalledWith(42, [entry.id]);
  expect(currentBreadcrumbName(tree)).toBe(nested.name);
  expect(onNavigate).toHaveBeenCalledTimes(1);

  let resolveOldResult!: (result: NodeFileLabelBadgesEntry[]) => void;
  readBadges.mockImplementationOnce(() => new Promise(resolve => { resolveOldResult = resolve; }));
  await mutate();
  await mutate();
  await act(async () => { resolveOldResult([]); });
  expect(currentBreadcrumbName(tree)).toBe(nested.name);

  act(() => renderer!.update(render(visibleOnRemoval)));
  readBadges.mockResolvedValueOnce([{ nodeId: entry.id, tags: [otherLabel] }]);
  await mutate({ nodeId: undefined });
  act(() => renderer!.update(render(true)));
  expect(breadcrumbNavigation(tree)).toBeUndefined();
  expect(search().props.value).toBe('资料');
  expect(tree.findAll(item => item.type === 'li' && [entry.id, nested.id].includes(item.props['data-file-label-result']))).toHaveLength(0);
  expect(row(survivor.id).props.tabIndex).toBe(0);
  expect(onNavigate).toHaveBeenCalledTimes(visibleOnRemoval ? 2 : 1);
});

async function openPhotoFolders() {
  const dir: FileLabelResult = { id: 80, parentId: 1, libraryId: 42, name: '父目录', type: 'dir' };
  const nested: FileLabelResult = { ...dir, id: 81, parentId: dir.id, name: '子目录' };
  const deepest = { ...nested, id: 82, parentId: nested.id, name: '第三级目录' };
  const rootImage: FileLabelResult = { ...dir, id: 90, type: 'file', name: '根照片', ext: 'png' };
  const parentImage = { ...rootImage, id: 91, parentId: dir.id, name: '目录照片' };
  const currentImage = { ...rootImage, id: 92, parentId: nested.id, name: '子目录照片' };
  for (const image of [rootImage, parentImage, currentImage]) thumbnails.set(image.id, `blob:photo-${image.id}`);
  vi.mocked(queryFileLabelResults).mockResolvedValue({ entries: [dir, rootImage] });
  vi.mocked(queryFileLabelChildren).mockImplementation(async (_library, id) => ({
    entries: id === dir.id ? [nested, parentImage] : id === nested.id ? [deepest, currentImage] : [],
  }));
  const view = (revision = 0) => <FileLabelResults libraryId={42} accountScope="fixture" revision={revision}
    label={{ id: 32, name: '红色', color: '#FF6566', usage: 'file_label' as const, libraryId: 42, enabled: 1, sortOrder: 1 }}
    renderToolbar={controls => controls} onOpen={vi.fn()} onReveal={vi.fn()} onRemove={vi.fn()} />;
  await act(async () => { renderer = create(view()); });
  const tree = renderer!.root;
  act(() => activeSection(tree).findByProps({ 'aria-label': '紧凑网格' }).props.onClick());
  const card = (id: number) => activeSection(tree).find(item => item.type === 'button' && item.props['data-file-label-result'] === id);
  const enter = (id: number) => act(async () => card(id).props.onDoubleClick());
  const jump = (label: string) => act(async () => {
    breadcrumbButtons(tree).find(item => breadcrumbName(item) === label)!.props.onClick();
  });
  return { tree, view, card, enter, jump, dir, nested, deepest, rootImage, parentImage };
}

it('returns from nested folders to the same parent and root thumbnails with only one visible set of controls', async () => {
  const { tree, card, enter, jump, dir, nested, rootImage, parentImage } = await openPhotoFolders();
  const rootSection = activeSection(tree);
  const rootPhoto = card(rootImage.id).findByType('img');
  await enter(dir.id);
  const parentSection = activeSection(tree);
  const parentPhoto = card(parentImage.id).findByType('img');
  await enter(nested.id);
  expect(rootSection.props.hidden).toBe(true);
  expect(parentSection.props.hidden).toBe(true);
  expect(rootSection.findAllByType('input')).toHaveLength(0);
  expect(parentSection.findAllByType('nav')).toHaveLength(0);
  expect(tree.findAllByType('input')).toHaveLength(1);
  expect(currentBreadcrumbName(tree)).toBe(nested.name);

  await jump(dir.name);
  expect(activeSection(tree)).toBe(parentSection);
  expect(card(parentImage.id).findByType('img')).toBe(parentPhoto);
  await jump('标签：红色');
  expect(activeSection(tree)).toBe(rootSection);
  expect(card(rootImage.id).findByType('img')).toBe(rootPhoto);
  expect(tree.findAllByType('nav')).toHaveLength(0);
  expect(queryFileLabelResults).toHaveBeenCalledOnce();
});

it('unmounts each ancestor two minutes after leaving it and remounts its thumbnail on return', async () => {
  vi.useFakeTimers();
  const { tree, card, enter, jump, dir, nested, parentImage } = await openPhotoFolders();
  const rootSection = activeSection(tree);
  await enter(dir.id);
  act(() => { vi.advanceTimersByTime(60_000); });
  const parentSection = activeSection(tree);
  const oldPhoto = card(parentImage.id).findByType('img');
  await enter(nested.id);
  act(() => { vi.advanceTimersByTime(59_999); });
  expect(tree.findAllByType('section')).toContain(rootSection);
  act(() => { vi.advanceTimersByTime(1); });
  expect(tree.findAllByType('section')).not.toContain(rootSection);
  expect(tree.findAllByType('section')).toContain(parentSection);
  act(() => { vi.advanceTimersByTime(60_000); });
  expect(tree.findAllByType('section')).toHaveLength(1);
  expect(currentBreadcrumbName(tree)).toBe(nested.name);
  await jump(dir.name);
  expect(card(parentImage.id).findByType('img')).not.toBe(oldPhoto);
});

it('invalidates retained rows on refresh before the replacement root result arrives', async () => {
  const { tree, view, card, enter, jump, dir, rootImage } = await openPhotoFolders();
  expect(card(rootImage.id).findByType('img')).toBeDefined();
  await enter(dir.id);
  let finish!: (page: { entries: FileLabelResult[] }) => void;
  vi.mocked(queryFileLabelResults).mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  await act(async () => renderer!.update(view(1)));
  await jump('标签：红色');
  expect(activeSection(tree).findAllByType('img')).toHaveLength(0);
  await act(async () => finish({ entries: [dir] }));
  expect(card(dir.id)).toBeDefined();
  expect(activeSection(tree).findAllByType('img')).toHaveLength(0);
});

it('keeps only the tag root and the immediate parent alongside a deeply nested grid', async () => {
  const { tree, enter, dir, nested, deepest } = await openPhotoFolders();
  const rootSection = activeSection(tree);
  await enter(dir.id);
  const firstLevel = activeSection(tree);
  await enter(nested.id);
  const secondLevel = activeSection(tree);
  await enter(deepest.id);
  const retained = tree.findAllByType('section');
  expect(retained).toHaveLength(3);
  expect(retained).toEqual(expect.arrayContaining([rootSection, secondLevel, activeSection(tree)]));
  expect(retained).not.toContain(firstLevel);
  expect(currentBreadcrumbName(tree)).toBe(deepest.name);
});

it('mounts the compact toolbar only for the active label view and restores a nonempty filter', async () => {
  vi.useFakeTimers();
  vi.mocked(queryFileLabelResults).mockResolvedValue({ entries: [] });
  const render = (visible: boolean) => (
    <WorkspaceVisibilityContext.Provider value={visible}>
      <FileLabelResults libraryId={42} label={{ id: 32, name: '红色', color: '#FF6566', usage: 'file_label' as const, libraryId: 42, enabled: 1, sortOrder: 1 }}
        renderToolbar={controls => controls} onOpen={vi.fn()} onReveal={vi.fn()} onRemove={vi.fn()} />
    </WorkspaceVisibilityContext.Provider>
  );
  await act(async () => { renderer = create(render(false)); });
  const tree = renderer!.root;
  const modeButtons = () => tree.findAll(node => node.type === 'button'
    && ['列表', '紧凑网格'].includes(node.props['aria-label']));
  expect(nameFilterButton(tree)).toBeUndefined();
  expect(modeButtons()).toHaveLength(0);

  await act(async () => { renderer!.update(render(true)); });
  expect(tree.findAllByType('header')).toHaveLength(0);
  expect(modeButtons()).toHaveLength(2);
  expect(tree.find(node => node.type === 'span' && node.props['data-segmented-control'] === 'icon').props.role).toBe('group');
  expect(searchFields(tree)).toHaveLength(0);
  const mountedSearch = tree.findByType('input');
  expect(mountedSearch.props.tabIndex).toBe(-1);
  const initialSearch = openNameFilter(tree);
  expect(initialSearch).toBe(mountedSearch);
  expect(initialSearch.props['aria-label']).toBe('在此标签中搜索');
  expect(nameFilterButton(tree)).toBeUndefined();
  act(() => initialSearch.props.onBlur({ relatedTarget: null }));
  expect(searchFields(tree)).toHaveLength(0);
  expect(tree.findByType('input')).toBe(mountedSearch);
  expect(mountedSearch.props.tabIndex).toBe(-1);

  const filter = openNameFilter(tree);
  act(() => filter.props.onChange({ target: { value: '预览' } }));
  await act(async () => { await vi.advanceTimersByTimeAsync(250); });
  expect(queryFileLabelResults).toHaveBeenLastCalledWith(42, 32, undefined, '预览');
  const preventDefault = vi.fn();
  act(() => filter.props.onKeyDown({
    key: 'Escape', nativeEvent: { isComposing: false }, preventDefault, stopPropagation: vi.fn(),
  }));
  expect(preventDefault).toHaveBeenCalledOnce();
  expect(searchFields(tree)[0]?.props.value).toBe('预览');

  act(() => renderer!.update(render(false)));
  expect(nameFilterButton(tree)).toBeUndefined();
  expect(searchFields(tree)).toHaveLength(0);
  expect(modeButtons()).toHaveLength(0);
  act(() => renderer!.update(render(true)));
  expect(searchFields(tree)[0]?.props.value).toBe('预览');
});

it('starts a fresh two-minute preview retention window on each workspace switch', async () => {
  vi.useFakeTimers();
  vi.mocked(queryFileLabelResults).mockResolvedValue({ entries: [] });
  const render = (active: boolean) => <WorkspaceVisibilityContext.Provider value={active}>
    <FileLabelResults libraryId={42} label={{ id: 32, name: '红色', color: '#FF6566', usage: 'file_label' as const, libraryId: 42, enabled: 1, sortOrder: 1 }}
      renderToolbar={controls => controls} onOpen={vi.fn()} onReveal={vi.fn()} onRemove={vi.fn()} />
  </WorkspaceVisibilityContext.Provider>;
  const retained = () => vi.mocked(useArchiveCoverThumbnails).mock.lastCall?.[0].retainPreviews;
  await act(async () => { renderer = create(render(true)); });
  act(() => renderer!.update(render(false)));
  act(() => { vi.advanceTimersByTime(90_000); });
  expect(retained()).toBe(true);
  act(() => renderer!.update(render(true)));
  act(() => renderer!.update(render(false)));
  act(() => { vi.advanceTimersByTime(119_999); });
  expect(retained()).toBe(true);
  act(() => { vi.advanceTimersByTime(1); });
  expect(retained()).toBe(false);
  act(() => renderer!.update(render(true)));
  expect(retained()).toBe(true);
});

it('opens videos from the list, menu or grid double-click and keeps other previews clickable', async () => {
  const video: FileLabelResult = { id: 12, libraryId: 42, parentId: 1, type: 'file', name: '片段', ext: 'mp4' };
  const image: FileLabelResult = { ...video, id: 13, name: '照片', ext: 'png' };
  const pdf: FileLabelResult = { ...video, id: 14, name: '版式文件', ext: 'pdf' };
  const text: FileLabelResult = { ...video, id: 15, name: '记录', ext: 'txt' };
  const audio: FileLabelResult = { ...video, id: 16, name: '音乐', ext: 'mp3' };
  const otherVideo: FileLabelResult = { ...video, id: 17, name: '完整视频', ext: 'mkv' };
  const onOpen = vi.fn();
  vi.mocked(queryFileLabelResults).mockResolvedValue({ entries: [video, image, pdf, text, audio, otherVideo] });
  await act(async () => {
    renderer = create(<FileLabelResults libraryId={42} label={{ id: 32, name: '红色', color: '#FF6566', usage: 'file_label' as const, libraryId: 42, enabled: 1, sortOrder: 1 }}
      renderToolbar={controls => controls} onOpen={onOpen} onReveal={vi.fn()} onRemove={vi.fn()} />);
  });
  const tree = renderer!.root;
  const click = { detail: 1, currentTarget: { focus: vi.fn() }, stopPropagation() {} };
  act(() => tree.findAllByProps({ className: 'result-open' })[0].props.onDoubleClick());
  expect(onOpen).toHaveBeenCalledWith(video);
  act(() => tree.find(item => item.type === 'button' && item.props['aria-label'] === '紧凑网格').props.onClick());
  const card = (id: number) => tree.find(item => (item.type === 'div' || item.type === 'button') && item.props['data-file-label-result'] === id);
  expect(card(video.id).findAllByType('button')).toHaveLength(0);
  act(() => card(video.id).props.onClick(click));
  expect(card(video.id).props['data-selected']).toBe(true);
  act(() => card(otherVideo.id).props.onClick(click));
  expect(onOpen.mock.calls).toEqual([[video]]);

  act(() => card(video.id).props.onDoubleClick());
  act(() => card(otherVideo.id).props.onDoubleClick());
  act(() => card(video.id).props.onContextMenu({}));
  const open = openMenu.mock.lastCall?.[1].find(item => item.key === 'open');
  act(() => open!.onClick());
  for (const file of [image, pdf, text, audio]) {
    act(() => card(file.id).props.onClick(click));
    expect(card(file.id).props['aria-pressed']).toBe(true);
    act(() => card(file.id).props.onDoubleClick());
  }
  expect(onOpen.mock.calls).toEqual([[video], [video], [otherVideo], [video], [image], [pdf], [text], [audio]]);
});

it('plays a single video from its file ID but keeps the folder identity and the archive case', async () => {
  const unit: FileLabelResult = { id: 21, libraryId: 42, parentId: 1, type: 'dir', name: '片段', builtInType: 'VIDEO',
    archiveMode: 0, previewVideoNodeId: 41, previewCoverNodeIds: [50] };
  const archive = { ...unit, id: 22, name: '归档', archiveMode: 1 };
  const empty = { ...unit, id: 23, name: '未就绪.zip', previewVideoNodeId: undefined, previewCoverNodeIds: [] };
  vi.mocked(queryFileLabelResults).mockResolvedValue({ entries: [unit, archive, empty] });
  const onOpen = vi.fn();
  await act(async () => {
    renderer = create(<FileLabelResults libraryId={42} label={{ id: 32, name: '红色', color: '#FF6566', usage: 'file_label' as const, libraryId: 42, enabled: 1, sortOrder: 1 }}
      renderToolbar={controls => controls} onOpen={onOpen} onReveal={vi.fn()} onRemove={vi.fn()} />);
  });
  const tree = renderer!.root;
  for (const folder of [unit, archive, empty]) {
    expect(resultRow(tree, folder.id).findByProps({ 'data-folder-tone': 'default' })).toBeTruthy();
  }
  expect(tree.findAllByProps({ className: 'file-label-video-poster' })).toHaveLength(0);
  expect(vi.mocked(useArchiveCoverThumbnails).mock.lastCall?.[0].orderedCovers?.size).toBe(0);
  act(() => tree.find(item => item.type === 'button' && item.props['aria-label'] === '紧凑网格').props.onClick());
  const card = (id: number) => tree.find(item => (item.type === 'div' || item.type === 'button') && item.props['data-file-label-result'] === id);
  expect(card(unit.id).findByProps({ 'data-video-preview': 41 })).toBeDefined();
  expect(card(unit.id).findAllByProps({ className: 'video-case' })).toHaveLength(0);
  expect(card(archive.id).findAllByProps({ 'data-video-preview': 41 })).toHaveLength(0);
  expect(card(archive.id).findByProps({ className: 'video-case' })).toBeDefined();
  expect(card(empty.id).findByProps({ className: 'format' }).children).toEqual(['视频']);
  act(() => card(unit.id).props.onContextMenu({}));
  act(() => openMenu.mock.lastCall?.[1].find(item => item.key === 'open')!.onClick());
  expect(onOpen).toHaveBeenCalledWith(unit);
});

it('shares layout and bounded desktop zoom across retained tabs and restores them when reopened', async () => {
  type ZoomListener = Parameters<Window['electronAPI']['onViewerZoomShortcut']>[0];
  let listener: ZoomListener | undefined;
  const storage = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => { storage.set(key, value); },
  });
  vi.stubGlobal('window', { electronAPI: { onViewerZoomShortcut: (next: ZoomListener) => {
    listener = next;
    return () => { listener = undefined; };
  } } });
  vi.mocked(queryFileLabelResults).mockResolvedValue({ entries: [] });
  const render = (tag: number, visible = true) => (
    <FileLabelDisplayPreferences libraryId={42}>
      {[32, 33, 34].map(id => <WorkspaceVisibilityContext.Provider key={id} value={id === tag && visible}>
        <FileLabelResults libraryId={42} label={{ id, name: '测试标签', color: '#FF6566', usage: 'file_label' as const, libraryId: 42, enabled: 1, sortOrder: 1 }}
          renderToolbar={controls => controls} onOpen={vi.fn()} onReveal={vi.fn()} onRemove={vi.fn()} />
      </WorkspaceVisibilityContext.Provider>)}
    </FileLabelDisplayPreferences>
  );
  const button = (label: string) => renderer!.root.find(item => item.type === 'button' && item.props['aria-label'] === label);
  const size = () => {
    const grids = renderer!.root.findAll(item => item.type === 'ul' && item.props.className?.includes('file-label-results-grid'));
    expect(grids).toHaveLength(3);
    const sizes = new Set(grids.map(grid => grid.props.style['--file-label-preview-size']));
    expect(sizes.size).toBe(1);
    return [...sizes][0];
  };
  const zoom = (action: Parameters<ZoomListener>[0]['action'], count = 1) => {
    act(() => { for (let step = 0; step < count; step += 1) listener?.({ action }); });
  };

  await act(async () => { renderer = create(render(32)); });
  expect(listener).toBeUndefined();
  act(() => button('紧凑网格').props.onClick());
  expect(size()).toBe('60px');
  zoom('zoom-out', 5);
  expect(size()).toBe('60px');
  zoom('zoom-in');
  await act(async () => renderer!.update(render(33)));
  expect(size()).toBe('76px');
  for (const expected of ['96px', '128px', '176px', '240px']) {
    zoom('zoom-in');
    expect(size()).toBe(expected);
  }
  zoom('zoom-in', 3);
  expect(size()).toBe('240px');
  act(() => renderer!.update(render(33, false)));
  expect(listener).toBeUndefined();
  act(() => renderer!.unmount());
  await act(async () => { renderer = create(render(34)); });
  expect(size()).toBe('240px');
  zoom('reset');
  expect(size()).toBe('60px');
  act(() => button('列表').props.onClick());
  expect(listener).toBeUndefined();
});

it('keeps the typed filter while the provisional preset resolves to its real ID', async () => {
  vi.useFakeTimers();
  vi.mocked(queryFileLabelResults).mockResolvedValue({ entries: [] });
  const render = (id: number) => <FileLabelResults libraryId={42}
    label={{ id, presetKey: 'red', name: '红色', color: '#FF6566', usage: 'file_label' as const, libraryId: 42, enabled: 1, sortOrder: 1 }}
    renderToolbar={controls => controls} onOpen={vi.fn()} onReveal={vi.fn()} onRemove={vi.fn()} />;
  await act(async () => { renderer = create(render(-1)); });
  const field = openNameFilter(renderer!.root);
  act(() => field.props.onChange({ target: { value: '漫画' } }));
  await act(async () => { await vi.advanceTimersByTimeAsync(250); });
  expect(queryFileLabelResults).not.toHaveBeenCalled();
  await act(async () => { renderer!.update(render(33)); });
  expect(searchFields(renderer!.root)[0].props.value).toBe('漫画');
  expect(queryFileLabelResults).toHaveBeenCalledWith(42, 33, undefined, '漫画');
});

it('restores the current label folder, filter and expanded rows when another window adopts the tab', async () => {
  const scope = 'scope';
  const source = new FileLabelTransferSessions(scope);
  const destination = new FileLabelTransferSessions(scope);
  const dir: FileLabelResult = { id: 12, libraryId: 42, parentId: 1, type: 'dir', name: '音乐' };
  const nested: FileLabelResult = { id: 13, libraryId: 42, parentId: 12, type: 'dir', name: '曲目' };
  vi.mocked(queryFileLabelResults).mockResolvedValue({ entries: [dir] });
  vi.mocked(queryFileLabelChildren).mockResolvedValue({ entries: [nested] });
  const props = { libraryId: 42, accountScope: 'fixture', label: { id: 5, name: '红色', color: '#f00', usage: 'file_label' as const, libraryId: 42, sortOrder: 0, enabled: 1 },
    onOpen: vi.fn(), onReveal: vi.fn(), onRemove: vi.fn(), renderToolbar: (controls: React.ReactNode) => controls };
  await act(async () => { renderer = create(<FileLabelResults {...props} transfers={source} />); });
  act(() => activeSection(renderer!.root).findByProps({ 'aria-label': '紧凑网格' }).props.onClick());
  await act(async () => { activeSection(renderer!.root).findByProps({ 'data-file-label-result': 12 }).props.onDoubleClick(); });
  act(() => activeSection(renderer!.root).findByProps({ 'aria-label': '列表' }).props.onClick());
  await act(async () => { resultRow(renderer!.root, 13).props.onKeyDown({ key: 'ArrowRight', preventDefault() {} }); });
  const field = openNameFilter(renderer!.root);
  act(() => field.props.onChange({ target: { value: '雨' } }));
  const state = source.capture(5)!;
  expect(state.locations[state.index]).toMatchObject({ filter: '雨', expanded: ['/13'], folder: { id: 12 } });
  destination.prepare(5, structuredClone(state));
  await act(async () => { renderer!.unmount(); renderer = create(<FileLabelResults {...props} transfers={destination} />); });
  expect(currentBreadcrumbName(renderer!.root)).toBe('音乐');
  expect(destination.capture(5)?.locations[1]).toMatchObject({ filter: '雨', expanded: ['/13'] });
});

it('transfers a multi-selection but clears it when the workspace loses focus', async () => {
  const files: FileLabelResult[] = [12, 13, 14].map(id => ({
    id, libraryId: 42, parentId: 1, type: 'file', name: `文件${id}`, ext: 'txt',
  }));
  vi.mocked(queryFileLabelResults).mockResolvedValue({ entries: files });
  const source = new FileLabelTransferSessions('scope');
  const props = {
    libraryId: 42, label: { id: 5, name: '红色', color: '#f00', usage: 'file_label' as const, libraryId: 42, enabled: 1, sortOrder: 0 },
    onOpen: vi.fn(), onReveal: vi.fn(), onRemove: vi.fn(), renderToolbar: (controls: React.ReactNode) => controls,
  };
  await act(async () => { renderer = create(<FileLabelResults {...props} transfers={source} />); });
  const section = () => activeSection(renderer!.root);
  const switchTo = (name: string) => act(() => section().findByProps({ 'aria-label': name }).props.onClick());
  act(() => resultRow(renderer!.root, 12).props.onClick({ detail: 1 }));
  act(() => resultRow(renderer!.root, 14).props.onClick({ shiftKey: true }));
  switchTo('紧凑网格');
  const card = (id: number) => section().find(item => item.type === 'button' && item.props['data-file-label-result'] === id);
  for (const file of files) expect(card(file.id).props['aria-pressed']).toBe(true);
  act(() => card(13).props.onFocus());
  act(() => card(13).props.onClick({ detail: 1, metaKey: true }));
  expect(props.onOpen).not.toHaveBeenCalled();
  expect(card(13).props['aria-pressed']).toBe(false);
  const state = source.capture(5)!;
  const destination = new FileLabelTransferSessions('scope');
  destination.prepare(5, structuredClone(state));
  const render = (visible: boolean) => <WorkspaceVisibilityContext.Provider value={visible}>
    <FileLabelResults {...props} transfers={destination} />
  </WorkspaceVisibilityContext.Provider>;
  await act(async () => { renderer!.unmount(); renderer = create(render(true)); });
  switchTo('列表');
  const selected = () => files.map(file => resultRow(renderer!.root, file.id).props['aria-selected']);
  expect(selected()).toEqual([true, false, true]);
  act(() => renderer!.update(render(false)));
  act(() => renderer!.update(render(true)));
  expect(selected()).toEqual([false, false, false]);
});

it('asks for a new file label before rendering an obsolete restored filter', async () => {
  await act(async () => {
    renderer = create(<FileLabelResults libraryId={42} label={{ id: 32, usage: 'content' as never, libraryId: 42,
      name: '旧分类', color: '#ff6566', enabled: 1, sortOrder: 1 }}
      renderToolbar={controls => controls} onOpen={vi.fn()} onReveal={vi.fn()} onRemove={vi.fn()} />);
  });
  expect(textContent(renderer!.root.findByProps({ role: 'alert' }))).toContain('重新选择');
  expect(queryFileLabelResults).not.toHaveBeenCalled();
  expect(queryFileLabelChildren).not.toHaveBeenCalled();
});

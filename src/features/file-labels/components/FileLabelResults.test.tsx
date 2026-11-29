import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';
import { afterEach, expect, it, vi } from 'vitest';
import { WorkspaceVisibilityContext } from '@/components/ui/workspace-visibility';
import { API_CONFIG } from '@/config/api';
import { notifyLibraryNodesMutated, type LibraryNodeMutation } from '@/features/file-explorer/services/node-mutation-events';
import { readNodeFileLabelBadges, type NodeFileLabelBadgesEntry } from '@/features/tag-management/services/tag.api';
import { queryFileLabelChildren, queryFileLabelResults } from '../services/file-label-results.api';
import { FileLabelResults, type FileLabelResult } from './FileLabelResults';

const { openMenu } = vi.hoisted(() => ({
  openMenu: vi.fn<(_event: unknown, _items: { key: string; actionIcon?: string; onClick: () => void }[]) => void>(),
}));
vi.mock('@douyinfe/semi-icons', () => ({ IconChevronRightStroked: () => null }));
vi.mock('@/components/ui/context-menu/viewer-context-menu', () => ({
  useViewerContextMenu: () => ({ openMenu, closeMenu: vi.fn() }),
  ViewerContextMenu: () => null,
}));
vi.mock('@/features/archive-viewer/hooks/useArchiveCoverThumbnails', () => ({
  useArchiveCoverThumbnails: () => ({ getCover: () => null, thumbnailLoadFailed: vi.fn() }),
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
  vi.clearAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

function textContent(node: ReactTestInstance | string): string {
  return typeof node === 'string' ? node : node.children.map(textContent).join('');
}

function breadcrumbNavigation(root: ReactTestInstance) {
  return root.findAll(node => node.type === 'nav' && node.props['aria-label'] === '标签浏览路径')[0];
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

it.each([
  { name: '音乐', builtInType: 'AUDIO', archiveMode: 0 },
  { name: '图集归档', builtInType: 'GALLERY', archiveMode: 1 },
])('browses the real children of $name independently of its preview', async metadata => {
  const dir: FileLabelResult = { ...metadata, id: 12, libraryId: 42, parentId: 1, type: 'dir', path: `/媒体/${metadata.name}` };
  const child: FileLabelResult = { id: 13, libraryId: 42, parentId: 12, type: 'file', name: '内容', ext: 'txt' };
  vi.mocked(queryFileLabelResults).mockResolvedValue({ entries: [dir] });
  vi.mocked(queryFileLabelChildren).mockResolvedValue({ entries: [child] });
  const onOpen = vi.fn();
  await act(async () => {
    renderer = create(<FileLabelResults libraryId={42} accountScope="fixture" label={{ id: 32, name: '红色', color: '#FF6566', enabled: 1, sortOrder: 1 }}
      onOpen={onOpen} onReveal={vi.fn()} onRemove={vi.fn()} />);
  });
  const tree = renderer!.root;
  const button = (label: string) => tree.find(item => item.type === 'button' && item.props['aria-label'] === label);
  const row = (id: number) => tree.find(item => item.type === 'div' && item.props['data-file-label-result'] === id);
  const expectFolderPath = () => {
    expect(breadcrumbButtons(tree).map(breadcrumbName)).toEqual(['标签：红色', dir.name]);
    expect(currentBreadcrumbName(tree)).toBe(dir.name);
    expect(button('标签：红色').findAll(item => item.type === 'span' && Boolean(item.props.style?.['--file-label-fill'])))
      .toHaveLength(1);
  };
  const click = { detail: 1, stopPropagation() {} };

  expect(breadcrumbNavigation(tree)).toBeUndefined();
  await act(async () => button(`展开 ${dir.name}`).props.onClick(click));
  expect(queryFileLabelChildren).toHaveBeenCalledWith(42, 12, undefined, '');
  expect(row(13).props['aria-level']).toBe(2);
  expect(onOpen).not.toHaveBeenCalled();
  expect(row(13).props['aria-expanded']).toBeUndefined();
  act(() => row(12).props.onKeyDown({ key: 'ArrowLeft', preventDefault() {} }));
  expect(row(12).props['aria-expanded']).toBe(false);
  act(() => row(12).props.onKeyDown({ key: 'ArrowRight', preventDefault() {} }));
  expect(row(13).props['aria-level']).toBe(2);
  act(() => row(12).findByProps({ className: 'file-label-node' }).props.onClick(click));
  expect(onOpen).toHaveBeenCalledWith(dir);

  act(() => button('紧凑网格').props.onClick());
  const card = () => tree.find(item => item.type === 'button' && item.props['data-file-label-result'] === 12);
  const caption = card().findByProps({ className: 'file-label-card-caption' });
  expect(caption.findByProps({ 'data-file-label-dots': '' })).toBeTruthy();
  expect(caption.findByProps({ className: 'file-label-card-title' }).props.title).toBe(dir.name);
  expect(card().findAllByProps({ title: '/媒体' })).toHaveLength(0);
  act(() => card().props.onClick(click));
  expect(card().props['aria-pressed']).toBe(true);
  expect(breadcrumbNavigation(tree)).toBeUndefined();
  expect(onOpen).toHaveBeenCalledTimes(1);
  act(() => card().props.onDoubleClick());
  expectFolderPath();
  act(() => button('标签：红色').props.onClick());
  expect(breadcrumbNavigation(tree)).toBeUndefined();
  act(() => card().props.onContextMenu({}));
  const raw = openMenu.mock.lastCall?.[1].find(item => item.key === 'open-raw-folder');
  expect(raw?.actionIcon).toBe('open-raw-folder');
  act(() => raw!.onClick());
  expectFolderPath();
  expect(tree.find(item => item.type === 'button' && item.props['data-file-label-result'] === 13)).toBeTruthy();
  expect(queryFileLabelChildren).toHaveBeenCalledTimes(1);
  act(() => button('标签：红色').props.onClick());
  act(() => button('列表').props.onClick());
  expect(breadcrumbNavigation(tree)).toBeUndefined();
  expect(row(12).props['aria-expanded']).toBe(true);
  expect(row(13).props['aria-level']).toBe(2);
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
    renderer = create(<FileLabelResults libraryId={42} label={{ id: 32, name: '红色', color: '#FF6566', enabled: 1, sortOrder: 1 }}
      onOpen={vi.fn()} onReveal={vi.fn()} onRemove={vi.fn()} onNavigate={onNavigate} />);
  });
  const tree = renderer!.root;
  const row = (id: number) => tree.find(item => item.type === 'div' && item.props['data-file-label-result'] === id);
  const search = () => tree.findByType('input');
  const crumbs = () => breadcrumbButtons(tree).map(breadcrumbName);
  const current = () => currentBreadcrumbName(tree);
  const click = { detail: 1, stopPropagation() {} };
  const openFolder = (id: number) => act(async () => row(id).findByProps({ className: 'file-label-node' }).props.onClick(click));
  const expand = (folder: FileLabelResult) => act(async () => {
    row(folder.id).findByProps({ 'aria-label': `展开 ${folder.name}` }).props.onClick(click);
  });
  const goTo = (label: string) => act(async () => breadcrumbButtons(tree).find(item => breadcrumbName(item) === label)!.props.onClick(click));
  const filter = async (value: string) => {
    act(() => search().props.onChange({ target: { value } }));
    await act(async () => { await vi.advanceTimersByTimeAsync(250); });
  };

  await filter('音乐');
  await expand(parent);
  await openFolder(parent.id);
  expect(crumbs()).toEqual(['标签：红色', parent.name]);
  expect(current()).toBe(parent.name);
  await filter('归档');
  await openFolder(olderChild.id);
  await filter('文档');
  await expand(group);
  act(() => row(leaf.id).props.onClick());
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

it('returns to the searched tag root only after confirming the opened branch lost the active tag', async () => {
  vi.useFakeTimers();
  const label = { id: 32, name: '红色', color: '#FF6566', enabled: 1, sortOrder: 1 };
  const otherLabel = { id: 33, name: '蓝色', color: '#4CA0FF' };
  const entry: FileLabelResult = { id: 12, parentId: 4, libraryId: 42, name: '资料入口', type: 'dir' };
  const nested: FileLabelResult = { ...entry, id: 13, parentId: entry.id, name: '入口子目录' };
  const survivor: FileLabelResult = { ...entry, id: 14, name: '资料副本' };
  vi.mocked(queryFileLabelResults).mockResolvedValue({ entries: [entry, survivor] });
  vi.mocked(queryFileLabelChildren).mockImplementation(async (_libraryId, id) => ({ entries: id === entry.id ? [nested] : [] }));
  const readBadges = vi.mocked(readNodeFileLabelBadges);
  readBadges.mockResolvedValue([{ nodeId: entry.id, tags: [label] }]);
  const onNavigate = vi.fn();
  await act(async () => {
    renderer = create(<FileLabelResults libraryId={42} accountScope="fixture" label={label}
      onOpen={vi.fn()} onReveal={vi.fn()} onRemove={vi.fn()} onNavigate={onNavigate} />);
  });
  const tree = renderer!.root;
  const row = (id: number) => tree.find(item => item.type === 'div' && item.props['data-file-label-result'] === id);
  const search = () => tree.findByType('input');
  const click = { detail: 1, stopPropagation() {} };
  const mutate = (change: Partial<LibraryNodeMutation> = {}) => act(async () => {
    notifyLibraryNodesMutated({
      accountScope: 'fixture', backendScope: API_CONFIG.BASE_URL, libraryId: 42, affectedParentIds: [entry.parentId],
      nodeId: entry.id, fileLabelsChanged: true, ...change,
    });
  });
  act(() => search().props.onChange({ target: { value: '资料' } }));
  await act(async () => { await vi.advanceTimersByTimeAsync(250); });
  await act(async () => row(entry.id).findByProps({ 'aria-label': `展开 ${entry.name}` }).props.onClick(click));
  expect(row(nested.id).props['aria-level']).toBe(2);
  await act(async () => row(nested.id).findByProps({ className: 'file-label-node' }).props.onClick(click));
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

  readBadges.mockResolvedValueOnce([{ nodeId: entry.id, tags: [otherLabel] }]);
  await mutate();
  expect(breadcrumbNavigation(tree)).toBeUndefined();
  expect(search().props.value).toBe('资料');
  expect(tree.findAll(item => item.type === 'div' && item.props['data-file-label-result'] === entry.id)).toHaveLength(0);
  expect(row(survivor.id).props.tabIndex).toBe(0);
  expect(onNavigate).toHaveBeenCalledTimes(2);
});

it('keeps the full video viewer available from the list and the grid card menu', async () => {
  const video: FileLabelResult = { id: 12, libraryId: 42, parentId: 1, type: 'file', name: '片段', ext: 'mp4' };
  const image: FileLabelResult = { ...video, id: 13, name: '照片', ext: 'png' };
  const onOpen = vi.fn();
  vi.mocked(queryFileLabelResults).mockResolvedValue({ entries: [video, image] });
  await act(async () => {
    renderer = create(<FileLabelResults libraryId={42} label={{ id: 32, name: '红色', color: '#FF6566', enabled: 1, sortOrder: 1 }}
      onOpen={onOpen} onReveal={vi.fn()} onRemove={vi.fn()} />);
  });
  const tree = renderer!.root;
  const click = { detail: 1, stopPropagation() {} };
  act(() => tree.findAllByProps({ className: 'file-label-node' })[0].props.onClick(click));
  expect(onOpen).toHaveBeenCalledWith(video);
  act(() => tree.find(item => item.type === 'button' && item.props['aria-label'] === '紧凑网格').props.onClick());
  const card = (id: number) => tree.find(item => item.type === 'button' && item.props['data-file-label-result'] === id);
  act(() => card(video.id).props.onContextMenu({}));
  const open = openMenu.mock.lastCall?.[1].find(item => item.key === 'open');
  act(() => open!.onClick());
  act(() => card(image.id).props.onClick(click));
  expect(onOpen.mock.calls).toEqual([[video], [video], [image]]);
});

it('shares the bounded desktop grid size across tags and restores it when reopened', async () => {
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
    <WorkspaceVisibilityContext.Provider value={visible}>
      <FileLabelResults libraryId={42} label={{ id: tag, name: '测试标签', color: '#FF6566', enabled: 1, sortOrder: 1 }}
        onOpen={vi.fn()} onReveal={vi.fn()} onRemove={vi.fn()} />
    </WorkspaceVisibilityContext.Provider>
  );
  const button = (label: string) => renderer!.root.find(item => item.type === 'button' && item.props['aria-label'] === label);
  const size = () => renderer!.root.find(item => item.type === 'div' && item.props.className?.includes('file-label-results-grid'))
    .props.style['--file-label-preview-size'];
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

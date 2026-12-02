import TestRenderer, { act } from 'react-test-renderer';
import { afterEach, expect, it, vi } from 'vitest';
import { LibraryWorkspaceControlsContext } from '@/contexts/library-workspace-controls.context';
import { FileLabelSwatch } from '@/components/ui/file-label-swatch';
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
  useFileListPreviews: () => ({ documentPreviews: new Map(), getCover: () => null, getCoverUrls: () => [] }),
}));

const entry: RecentFileEntry = { libraryId: 3, parentId: 8, id: 12, name: '漫画', path: '/测试/漫画', type: 'dir', builtInType: 'COMIC', openedAt: 1700000000000 };
let view: TestRenderer.ReactTestRenderer;
afterEach(() => { act(() => view?.unmount()); vi.clearAllMocks(); });

it('opens a selected item on double click or keyboard activation and undoes removal in the same scope', async () => {
  const remove = vi.fn(async () => {}), restore = vi.fn(async () => {}), onOpen = vi.fn();
  const snapshot = { entries: [entry], loading: false, error: null, remove, restore, refresh: vi.fn() };
  vi.mocked(useRecentFiles).mockReturnValue(snapshot);
  const render = (libraryId = 3) => <RecentFilesPage active libraryId={libraryId} backendScope="local" accountScope="test" onOpen={onOpen} />;
  act(() => { view = TestRenderer.create(render()); });
  const row = view.root.findByType('li');
  const button = row.findByProps({ 'aria-label': '打开 漫画' });
  expect(row.findByProps({ 'data-folder-tone': 'comic' })).toBeTruthy();
  act(() => button.props.onClick({ detail: 1 }));
  expect(onOpen).not.toHaveBeenCalled();
  act(() => { button.props.onDoubleClick(); button.props.onClick({ detail: 0 }); });
  expect(onOpen.mock.calls).toEqual([[entry.id], [entry.id]]);
  act(() => row.props.onContextMenu({ clientX: 21, clientY: 30 }));
  const action = openMenu.mock.lastCall?.[1][0];
  expect(action.label).toBe('从最近打开中移除');
  await act(async () => action.onClick());
  expect(remove).toHaveBeenCalledWith(entry);
  const undo = view.root.findAllByType('button').find(node => node.children.includes('撤销'));
  await act(async () => undo?.props.onClick());
  expect(restore).toHaveBeenCalledWith(entry);
  await act(async () => action.onClick());
  act(() => { view.update(render(4)); });
  expect(view.root.findAllByType('button').some(node => node.children.includes('撤销'))).toBe(false);
});

it('keeps loading, empty and retry states distinct', () => {
  const snapshot = { entries: [], loading: true, error: null, remove: vi.fn(), restore: vi.fn(), refresh: vi.fn() };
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

it('switches visible recent items, counts and accessible names without replacing selected rows or losing undo', async () => {
  const snapshot = {
    entries: [entry], loading: false, error: null, remove: vi.fn(async () => {}), restore: vi.fn(async () => {}), refresh: vi.fn(),
  };
  const onOpen = vi.fn();
  const render = (locale: AppLocale) => <I18nProvider locale={locale}>
    <RecentFilesPage active libraryId={3} backendScope="local" accountScope="test" onOpen={onOpen} />
  </I18nProvider>;
  vi.mocked(useRecentFiles).mockReturnValue(snapshot);
  act(() => { view = TestRenderer.create(render('zh-CN')); });
  const row = view.root.findByType('li');
  act(() => row.props.onContextMenu({ clientX: 21, clientY: 30 }));
  await act(() => openMenu.mock.lastCall?.[1][0].onClick());
  const dateTime = row.findByType('time').props.dateTime;

  act(() => view.update(render('en-US')));
  expect(view.root.findByType('li')).toBe(row);
  expect(row.props.className).toContain('is-selected');
  expect(view.root.findByType('h2').children).toEqual(['Recently opened']);
  expect(view.root.findByProps({ className: 'recent-heading' }).findByType('span').children).toEqual(['1 item']);
  const open = row.findByProps({ 'aria-label': 'Open 漫画' });
  expect(open.props.title).toBe('/测试/漫画');
  expect(row.findByType('time').props.dateTime).toBe(dateTime);
  expect(row.findByProps({ 'aria-label': 'More actions for 漫画' })).toBeTruthy();
  act(() => open.props.onClick({ detail: 0 }));
  expect(onOpen).toHaveBeenCalledWith(entry.id);
  act(() => row.props.onContextMenu({ clientX: 21, clientY: 30 }));
  expect(openMenu.mock.lastCall?.[1][0]).toMatchObject({ key: 'remove-recent', label: 'Remove from recently opened' });
  const undo = view.root.findAllByType('button').find(node => node.children.includes('Undo'));
  await act(() => undo?.props.onClick());
  expect(snapshot.restore).toHaveBeenCalledWith(entry);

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
    entries: [entry, plain], loading: false, error: null, remove: vi.fn(), restore: vi.fn(), refresh: vi.fn(),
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
  expect(taggedRow.findByProps({ role: 'img' }).props.title).toBe('收藏、绿色、测试、蓝色');
  expect(taggedRow.findAllByType(FileLabelSwatch).map(dot => dot.props.color)).toEqual(tags.slice(0, 3).map(tag => tag.color));
  expect(plainRow.findAllByType(FileLabelSwatch)).toHaveLength(0);
  await act(async () => notifyLibraryNodesMutated({
    accountScope: 'test', backendScope: 'local', libraryId: 3, affectedParentIds: [], fileLabelsChanged: true, nodeId: entry.id,
  }));
  expect(read).toHaveBeenLastCalledWith(3, [entry.id]);
  expect(taggedRow.findAllByType(FileLabelSwatch)).toHaveLength(0);
});

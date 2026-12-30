import type { ComponentProps, ReactNode } from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AppLocale } from '@/shared/i18n';
import { I18nProvider } from '@/shared/i18n/react';
import type { NativeDirectoryMenuRequest, NativeDirectoryMenuResult } from '@/shared/directory-menu';
import { ApiResponseError } from '@/service/request/api-error';
import AsmrArchiveViewer from './asmr-archive-viewer';
import ComicArchiveViewer from './comic-archive-viewer';
import GalleryArchiveViewer from './gallery-archive-viewer';
import VideoArchiveViewer from './video-archive-viewer';

const fixtures = vi.hoisted(() => ({
  activity: new Map(),
  metadata: vi.fn(),
  update: vi.fn(),
  destroy: vi.fn(),
  confirm: vi.fn(),
  rename: vi.fn(),
  remove: vi.fn(),
  download: vi.fn(),
  showProperties: vi.fn(),
  locate: vi.fn(),
  setFileUrl: vi.fn(),
  getFileLink: vi.fn(),
  closeTab: vi.fn(),
  warn: vi.fn(),
  success: vi.fn(),
  toastError: vi.fn(),
  rawName: '打开归档（用户原名）',
  session: { capture: vi.fn(), waitForInitialRestore: vi.fn(async () => 'none') },
}));
const { rawName } = fixtures;
const archiveTitle = 'COMIC 归档 · 用户按原样命名';
const draftName = '合集 · 自定义名字（保存后原样）';
const cards = [
  { id: 71, name: rawName, cardKind: 'media', mediaNodeId: 171 },
  { id: 72, name: rawName, cardKind: 'collection' },
];

vi.mock('@/features/personal-activity/use-visible-activity', () => ({ useVisibleActivity: () => fixtures.activity }));
vi.mock('@/features/personal-activity/services/activity-cache', async original => ({
  ...await original<typeof import('@/features/personal-activity/services/activity-cache')>(),
  loadActivitySummary: async (_: number, id: number) => fixtures.activity.get(id),
}));
vi.mock('@/features/file-labels/services/file-label-results.api', () => ({
  queryLibraryNodeMetadata: fixtures.metadata, queryFolderArtworkCoverIds: async () => [],
}));
vi.mock('@/components/ui/compact-confirm', () => ({ openCompactConfirm: fixtures.confirm }));
vi.mock('@/features/file-explorer/services/node-deletion', () => ({ softDeleteNodeSubtree: fixtures.remove }));
vi.mock('@/features/file-explorer/services/tree-locate', () => ({ locateNodeInDirectoryTree: fixtures.locate }));
vi.mock('@/features/file-explorer/hooks/useLibraryDownload', () => ({
  useLibraryDownload: (active: boolean, libraryId: number) =>
    (target: unknown) => active && fixtures.download(libraryId, target),
}));
vi.mock('@/features/file-explorer/hooks/useNodePropertiesOverlay', () => ({
  useNodePropertiesOverlay: () => ({ showNodeProperties: fixtures.showProperties }),
}));
vi.mock('@/hooks/useFileViewer', () => ({
  useFileViewer: () => ({ closeTabByNodeId: fixtures.closeTab, setFileUrl: fixtures.setFileUrl }),
}));
vi.mock('@/features/file-explorer/services/file.api', () => ({
  fetchNodeDetailById: async () => ({}),
  fetchArchiveCardsPage: async ({ nodeId, builtInType }: { nodeId: number; builtInType: string }) => {
    let items = cards;
    if (nodeId === 72) items = [{ id: 73, name: '第一集原名', cardKind: 'media', mediaNodeId: 173 }];
    else if (builtInType === 'ASMR') items = cards.map(card => ({ ...card, cardKind: 'media' }));
    else if (builtInType === 'VIDEO') items = [...cards, { id: 74, name: '直属文件.mp4', cardKind: 'media' }];
    return { items, offset: 0, total: items.length, hasMore: false };
  },
  getChildrenByNodeId: async (nodeId: number) => nodeId === 70 ? cards.map(card => ({
    id: card.id, name: card.name, type: 'dir', builtInType: 'GALLERY', archiveMode: card.cardKind === 'collection' ? 1 : 0,
  })) : [],
  getFileLink: fixtures.getFileLink,
  batchGetFileLinks: async () => ({}),
  renameNode: fixtures.rename,
}));
vi.mock('@/features/file-viewer/session', async () => ({
  ...await import('@/features/file-viewer/session/latest-pending-value'),
  useViewerSession: () => fixtures.session,
}));
vi.mock('@/utils/runtimeLogger', () => ({ runtimeLogger: { warn: vi.fn(), error: vi.fn() } }));
vi.mock('@douyinfe/semi-icons', () => ({ IconCrossStroked: () => null }));
vi.mock('@douyinfe/semi-ui', () => ({
  Modal: ({ visible, ...props }: { visible: boolean; children: ReactNode }) =>
    visible && <section data-test-rename {...props} />,
  Input: (props: ComponentProps<'input'>) => <input {...props} />,
  Popover: ({ visible, content, children }: { visible: boolean; content: ReactNode; children: ReactNode }) =>
    <>{visible && content}{children}</>,
  Divider: () => null,
  Spin: () => null,
  Toast: { error: fixtures.toastError, success: fixtures.success, warning: fixtures.warn },
}));

const openMenu = vi.fn<(request: NativeDirectoryMenuRequest) => Promise<NativeDirectoryMenuResult>>();
let viewer: TestRenderer.ReactTestRenderer | undefined;

type Viewer = typeof AsmrArchiveViewer | typeof ComicArchiveViewer | typeof GalleryArchiveViewer | typeof VideoArchiveViewer;
function tree(ViewerComponent: Viewer, locale: AppLocale) {
  return <I18nProvider locale={locale}>
    <ViewerComponent accountScope="fixture" contentRevision={null} folderNodeId={70}
      libraryId={3} fileUrl="fixture:archive" fileName={archiveTitle} tabId="archive-test" />
  </I18nProvider>;
}
function card(id: number) {
  return viewer!.root.findAll(node => (node.type === 'article' || node.type === 'button')
    && node.props['data-file-label-node-id'] === id && node.props.onContextMenu)[0];
}
const mouseEvent = () => ({ clientX: 10, clientY: 20, preventDefault: vi.fn(), stopPropagation: vi.fn() });
async function openAction(id: number, key: string) {
  openMenu.mockResolvedValueOnce({ type: 'action', key });
  await act(async () => card(id).props.onContextMenu(mouseEvent()));
  return openMenu.mock.lastCall![0].items.find(item => item.key === key);
}
function shownRename() {
  return viewer!.root.findByProps({ 'data-test-rename': true });
}

beforeEach(() => {
  fixtures.activity.clear();
  vi.clearAllMocks();
  openMenu.mockReset();
  fixtures.confirm.mockReturnValue({ update: fixtures.update, destroy: fixtures.destroy });
  fixtures.rename.mockResolvedValue(undefined);
  fixtures.remove.mockResolvedValue({ deletedNodeIds: [72] });
  fixtures.getFileLink.mockImplementation(async (nodeId: number) => `fixture:media/${nodeId}`);
  vi.stubGlobal('window', Object.assign(new EventTarget(), {
    electronDirectoryMenu: { open: openMenu, cancel: vi.fn().mockResolvedValue(true) },
    setTimeout: vi.fn(),
    clearTimeout: vi.fn(),
  }));
});
afterEach(() => {
  act(() => viewer?.unmount());
  viewer = undefined;
  vi.unstubAllGlobals();
});

describe('localized archive card actions', () => {
  it.each([
    ['ASMR', AsmrArchiveViewer, { id: 71, type: 'dir' }], ['Comic', ComicArchiveViewer, { id: 71, type: 'dir' }],
    ['Video', VideoArchiveViewer, { id: 171, type: 'file' }], ['Gallery', GalleryArchiveViewer, { id: 71, type: 'dir' }],
  ] as const)('%s downloads the selected unit and excludes collections in every layout', async (_label, Archive, target) => {
    await act(async () => { viewer = TestRenderer.create(tree(Archive, 'zh-CN')); });
    expect(await openAction(71, 'download')).toMatchObject({ label: '下载', actionIcon: 'download' });
    expect(openMenu.mock.lastCall![0].items).toMatchObject([
      Archive === GalleryArchiveViewer ? { key: 'open', actionIcon: 'open' } : { key: 'rename', actionIcon: 'rename' },
      ...(Archive === GalleryArchiveViewer ? [{ type: 'divider' }] : []),
      { key: 'props', actionIcon: 'props' },
      { key: 'locate-in-tree', actionIcon: 'locate-in-tree' },
      { key: 'download', actionIcon: 'download' },
      { type: 'divider' },
      { key: 'delete', actionIcon: 'delete' },
    ]);
    expect(fixtures.download.mock.calls).toEqual([[3, target]]);
    if (Archive !== AsmrArchiveViewer) {
      expect(await openAction(72, 'download')).toBeUndefined();
      expect(fixtures.download).toHaveBeenCalledTimes(1);
    }

    act(() => viewer!.update(tree(Archive, 'en-US')));
    if (Archive !== GalleryArchiveViewer) {
      act(() => viewer!.root.findByProps({ title: 'Cover icons' }).props.onClick());
      expect(await openAction(71, 'download')).toMatchObject({ label: 'Download', actionIcon: 'download' });
      expect(fixtures.download).toHaveBeenLastCalledWith(3, target);
      act(() => viewer!.root.findByProps({ title: 'List view' }).props.onClick());
    }
    openMenu.mockRejectedValueOnce(new Error('native test failure'));
    await act(async () => card(71).props.onContextMenu(mouseEvent()));
    const download = viewer!.root.find(node => node.type === 'div' && node.props.role === 'menuitem'
      && node.findAllByProps({ className: 'menu-item-label' }).some(label => label.children.includes('Download')));
    expect(download.findAllByProps({ className: 'directory-menu-action-icon' })).toHaveLength(1);
    expect(viewer!.root.findAll(node => node.props.role === 'menu' && node.type === 'div'
      && String(node.props.className).includes('directory-context-menu'))).toHaveLength(1);
    await act(async () => download.props.onClick(mouseEvent()));
    expect(fixtures.download).toHaveBeenCalledTimes(Archive === GalleryArchiveViewer ? 2 : 3);
    expect(fixtures.download).toHaveBeenLastCalledWith(3, target);
    expect(fixtures.setFileUrl).not.toHaveBeenCalled();
  });

  it('downloads a legacy direct video by its file ID when the media ID is absent', async () => {
    await act(async () => { viewer = TestRenderer.create(tree(VideoArchiveViewer, 'en-US')); });
    await openAction(74, 'download');
    expect(fixtures.download.mock.calls).toEqual([[3, { id: 74, type: 'file' }]]);
  });

  it.each([
    ['ASMR', AsmrArchiveViewer], ['Comic', ComicArchiveViewer], ['Video', VideoArchiveViewer],
  ] as const)('%s skips blank and unchanged names and keeps the exact draft on failure', async (_label, Archive) => {
    await act(async () => { viewer = TestRenderer.create(tree(Archive, 'en-US')); });
    await openAction(72, 'rename');
    const enter = (value: string) => act(() => { shownRename().findByType('input').props.onChange(value); });
    enter('   ');
    await act(async () => shownRename().props.onOk());
    expect(fixtures.warn).toHaveBeenCalledWith('Enter a name.');
    enter(` ${rawName} `);
    await act(async () => shownRename().props.onOk());
    expect(viewer!.root.findAllByProps({ 'data-test-rename': true })).toHaveLength(0);
    expect(fixtures.rename).not.toHaveBeenCalled();

    await openAction(72, 'rename');
    enter('  draft.v2.txt  ');
    fixtures.rename.mockRejectedValueOnce(new ApiResponseError('fixture', 503, undefined, { requestId: 'r1' }));
    await act(async () => shownRename().props.onOk());
    expect(fixtures.rename.mock.calls).toEqual([[{ libraryId: 3, id: 72, name: 'draft.v2.txt' }]]);
    expect(fixtures.toastError).toHaveBeenCalledWith("Couldn't rename the item. Request ID: r1");
    expect(shownRename().props.confirmLoading).toBe(false);
    expect(shownRename().findByType('input').props.value).toBe('  draft.v2.txt  ');
  });

  it.each([
    ['ASMR', AsmrArchiveViewer, 'Rename', 'asmr', 72],
    ['Comic', ComicArchiveViewer, 'Rename comic collection', 'comic_archive', 72],
    ['Video', VideoArchiveViewer, 'Rename video', 'video', 173],
  ] as const)('%s preserves the raw title and stable IDs after reopening menus and changing the rename dialog language',
    async (_label, Archive, englishRename, contentType, contentNodeId) => {
      await act(async () => { viewer = TestRenderer.create(tree(Archive, 'zh-CN')); });
      expect((await openAction(72, 'rename'))).toMatchObject({ key: 'rename', label: '重命名' });
      expect(shownRename().findByType('input').props.value).toBe(rawName);
      act(() => shownRename().findByType('input').props.onChange(draftName));
      act(() => viewer!.update(tree(Archive, 'en-US')));
      expect(shownRename().props.title).toBe(englishRename);
      expect(shownRename().props.okText).toBe('Save');
      expect(shownRename().findByType('input').props.value).toBe(draftName);
      await act(async () => shownRename().props.onOk());
      expect(fixtures.rename.mock.calls).toEqual([[{ libraryId: 3, id: 72, name: draftName }]]);
      expect(fixtures.success).toHaveBeenCalledWith('Item renamed.');

      expect((await openAction(72, 'props'))).toMatchObject({ key: 'props', label: 'Properties' });
      expect(fixtures.showProperties.mock.calls).toEqual([[{ id: 72, label: draftName }]]);
      expect((await openAction(71, 'locate-in-tree'))).toMatchObject({ key: 'locate-in-tree', label: 'Show in file tree' });
      expect(fixtures.locate.mock.calls).toEqual([[{ libraryId: 3, nodeId: 71 }]]);

      await act(async () => card(72).props.onDoubleClick());
      const [, name, type, id, options] = fixtures.setFileUrl.mock.lastCall!;
      expect([type, id]).toEqual([contentType, contentNodeId]);
      expect(name).toBe(Archive === VideoArchiveViewer ? '第一集原名' : draftName);
      expect(options.returnTarget).toMatchObject({ fileName: archiveTitle, nodeId: 70 });
      if (Archive === VideoArchiveViewer) expect(options.videoPlaylist.title).toBe(draftName);

      expect((await openAction(72, 'delete'))).toMatchObject({ key: 'delete', label: 'Delete' });
      const request = fixtures.confirm.mock.lastCall![0];
      expect(request.content).toBe(`Move “${draftName}” to Trash?`);
      act(() => viewer!.update(tree(Archive, 'zh-CN')));
      expect(fixtures.update).toHaveBeenCalledWith(expect.objectContaining({
        content: `确认将「${draftName}」移入回收站吗？`, okText: '删除', cancelText: '取消',
      }));
      await act(async () => request.onOk());
      expect(fixtures.remove.mock.calls).toEqual([[{ accountScope: 'fixture', ancestorId: 72, libraryId: 3 }]]);
      expect(fixtures.closeTab.mock.calls.map(([id]) => id)).toEqual([72]);
      expect(card(71)).toBeDefined();
      expect(card(72)).toBeUndefined();
    },
  );

  it('uses the same gallery collection ID when a rejected native request opens the fallback menu', async () => {
    await act(async () => { viewer = TestRenderer.create(tree(GalleryArchiveViewer, 'zh-CN')); });
    expect(await openAction(71, 'open')).toMatchObject({ key: 'open', label: '打开图集' });
    expect(fixtures.setFileUrl).toHaveBeenLastCalledWith('gallery://library/3/node/71', rawName, 'gallery', 71, expect.any(Object));

    act(() => viewer!.update(tree(GalleryArchiveViewer, 'en-US')));
    openMenu.mockRejectedValueOnce(new Error('native test failure'));
    await act(async () => card(72).props.onContextMenu(mouseEvent()));
    expect(openMenu.mock.lastCall![0].items.find(item => item.key === 'open')).toMatchObject({ key: 'open', label: 'Open archive' });
    expect(viewer!.root.findByProps({ role: 'menu', 'aria-label': 'Archive item actions' })).toBeDefined();
    const menuItems = viewer!.root.findAll(node => node.type === 'div' && node.props.role === 'menuitem');
    const open = menuItems.find(item => item.findAllByProps({ className: 'menu-item-label' })
      .some(label => label.children.includes('Open archive')));
    await act(async () => open!.props.onClick(mouseEvent()));
    expect(fixtures.setFileUrl).toHaveBeenLastCalledWith('gallery-archive://library/3/node/72', rawName, 'gallery_archive', 72,
      expect.objectContaining({ returnTarget: expect.objectContaining({ fileName: archiveTitle, nodeId: 70 }) }));
    expect((await openAction(72, 'props'))).toMatchObject({ key: 'props', label: 'Properties' });
    expect(fixtures.showProperties).toHaveBeenLastCalledWith({ id: 72, label: rawName });
    expect((await openAction(72, 'delete'))).toMatchObject({ key: 'delete', label: 'Delete' });
    const confirmation = fixtures.confirm.mock.lastCall![0];
    expect(confirmation.content).toBe(`Move “${rawName}” to Trash?`);
    await act(async () => confirmation.onOk());
    expect(fixtures.remove.mock.calls).toEqual([[{ accountScope: 'fixture', ancestorId: 72, libraryId: 3 }]]);
  });

  it('localizes video open failures while preserving the server request reference', async () => {
    await act(async () => { viewer = TestRenderer.create(tree(VideoArchiveViewer, 'en-US')); });
    fixtures.getFileLink.mockRejectedValueOnce(new ApiResponseError('原始后端诊断', 503, undefined, { requestId: 'video-fixture' }));
    await act(async () => card(71).props.onDoubleClick());
    expect(fixtures.getFileLink.mock.lastCall?.[0]).toBe(171);
    expect(fixtures.setFileUrl).not.toHaveBeenCalled();
    expect(fixtures.toastError).toHaveBeenLastCalledWith('Couldn’t open the video. Request ID: video-fixture');
  });
});

it('resumes the actual chapter through a collection menu only while it is a readable child', async () => {
  fixtures.activity.set(72, { chapterId: 80, itemId: 87, anchor: { kind: 'comic', index: 4, page: 7 } });
  const chapter = { id: 80, name: '夜行', type: 'dir', builtInType: 'COMIC', parentId: 72 };
  fixtures.metadata.mockResolvedValueOnce(chapter).mockResolvedValueOnce({ ...chapter, parentId: 83 });
  await act(async () => { viewer = TestRenderer.create(tree(ComicArchiveViewer, 'zh-CN')); });
  await openAction(72, 'resume-chapter');
  expect(fixtures.metadata).toHaveBeenCalledWith(3, 80);
  expect(fixtures.setFileUrl).toHaveBeenCalledWith('comic://library/3/node/80', '夜行', 'comic', 80, expect.anything());
  await openAction(72, 'resume-chapter');
  expect(fixtures.toastError).toHaveBeenCalledOnce();
  expect(fixtures.setFileUrl).toHaveBeenCalledOnce();
  act(() => card(72).props.onDoubleClick());
  expect(fixtures.setFileUrl).toHaveBeenLastCalledWith('comic-archive://library/3/node/72', rawName, 'comic_archive', 72, expect.anything());
});

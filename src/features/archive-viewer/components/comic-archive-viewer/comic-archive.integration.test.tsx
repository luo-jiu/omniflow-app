import TestRenderer, { act } from 'react-test-renderer';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { getTranslator, type AppLocale } from '@/shared/i18n';
import { I18nProvider } from '@/shared/i18n/react';
import type { FileViewerReturnTarget, FileViewerTab } from '@/contexts/file-viewer.context';
import { createActivityMark, reportActivity, type ActivitySummary } from '@/features/personal-activity';
import { comicCardDetails, mapComicArchiveCards } from './comic-archive-card-mapper';
import { resumableChapter } from './comic-chapter';
import ComicArchiveViewer from './index';

const mock = vi.hoisted(() => ({
  user: 0,
  request: vi.fn(),
  open: vi.fn(),
  tabs: [] as FileViewerTab[],
  activate: vi.fn(),
  menu: vi.fn(),
  confirm: vi.fn(),
  metadata: vi.fn(),
  error: vi.fn(),
  session: { capture: vi.fn(), waitForInitialRestore: vi.fn(async () => 'none') },
}));
vi.mock('@/utils/auth', () => ({ auth: { getUserInfo: () => ({ id: mock.user }), getToken: () => 'fixture' } }));
vi.mock('@/service/request/ipcRequest', () => ({ ipcRequest: mock.request }));
vi.mock('@/components/ui/compact-confirm', () => ({ openCompactConfirm: mock.confirm }));
vi.mock('@/features/file-viewer/session', () => ({ useViewerSession: () => mock.session }));
vi.mock('@/hooks/useFileViewer', () => ({
  useFileViewer: () => ({ closeTabByNodeId: vi.fn(), setFileUrl: mock.open, tabs: mock.tabs, activateTab: mock.activate }),
}));
vi.mock('@/features/file-explorer/services/node-deletion', () => ({ softDeleteNodeSubtree: vi.fn() }));
vi.mock('@/features/file-labels/services/file-label-results.api', () => ({
  queryLibraryNodeMetadata: mock.metadata, queryFolderArtworkCoverIds: async () => [],
}));
vi.mock('../../hooks/useArchiveCoverThumbnails', () => ({
  useArchiveCoverThumbnails: () => ({
    getCover: (id?: number) => id ? { url: 'thumb:' + id } : null,
    thumbnailLoadFailed: vi.fn(), coverUnavailable: (id: number) => id === 912,
  }),
}));
vi.mock('@/features/file-explorer/services/file.api', () => ({
  fetchNodeDetailById: async () => ({}),
  fetchArchiveCardsPage: async ({ nodeId }: { nodeId: number }) => {
    const items = nodeId === 70 ? [
      { id: 71, name: '雨夜 · 第 3 卷（日文版）', cardKind: 'media', pageCount: 208 },
      { id: 72, name: '雨夜', cardKind: 'collection', chapterCount: 127, coverNodeId: 912, previewCoverNodeIds: [912, 913, 914] },
      { id: 73, name: '未读单本', pageCount: 1 },
      { id: 74, name: '空合集', cardKind: 'collection', previewCoverNodeIds: [] },
      { id: 75, name: '漫画 · Comic', cardKind: 'media' },
    ] : [{ id: 80, name: '雨夜 · 夜行', cardKind: 'media', pageCount: 38, chapterIndex: 126, sortOrder: 305 }];
    return { items, total: items.length, offset: 0, hasMore: false };
  },
}));
vi.mock('@/features/file-labels/hooks/useViewerFileLabelBadges', () => ({
  useViewerFileLabelBadges: () => ({
    containerRef: () => undefined,
    badgesByNode: new Map([71, 72, 80].map(id => [id, [{ id: 1, name: '标签' + id, color: '#FF6566' }]])),
  }),
}));
vi.mock('@douyinfe/semi-icons', () => ({ IconCrossStroked: () => null }));
vi.mock('@douyinfe/semi-ui', () => ({
  Modal: () => null, Popover: () => null, Input: () => null, Spin: () => null, Toast: { error: mock.error, success: vi.fn() },
}));

const rows = new Map<number, Partial<ActivitySummary>>();
let viewer: TestRenderer.ReactTestRenderer;
function openChapter(id: number, ancestors: number[], libraryId = 42): FileViewerTab {
  const returnTarget = ancestors.reduceRight<FileViewerReturnTarget | null>((parent, nodeId) => ({
    fileUrl: 'comic-archive://library/' + libraryId + '/node/' + nodeId, fileType: 'comic_archive',
    fileName: '合集' + nodeId, nodeId, returnTarget: parent,
  }), null);
  return {
    id: 'tab:' + id, nodeId: id, libraryId, fileType: 'comic', fileName: '章节' + id,
    fileUrl: 'comic://library/' + libraryId + '/node/' + id, loading: false, contentRevision: null, returnTarget,
  };
}
function tree(nodeId = 70, active = true, locale: AppLocale = 'zh-CN') {
  return <I18nProvider locale={locale}>
    <ComicArchiveViewer accountScope="fixture" contentRevision={null} folderNodeId={nodeId} libraryId={42}
      fileUrl={'comic-archive://library/42/node/' + nodeId} fileName="归档" active={active} tabId="comic" />
  </I18nProvider>;
}
function card(id: number) {
  return viewer.root.findByProps({ 'data-file-label-node-id': id });
}
function changeLayout(title: string) {
  act(() => viewer.root.findByProps({ title }).props.onClick());
}
async function menu(id: number, key: string) {
  mock.menu.mockResolvedValueOnce({ type: 'action', key });
  await act(async () => card(id).props.onContextMenu({ clientX: 10, clientY: 20, preventDefault() {}, stopPropagation() {} }));
}
const queries = () => mock.request.mock.calls.filter(([url]) => url === '/v1/activity/query').map(([, opts]) => JSON.parse(opts.body).workIds);

beforeEach(() => {
  vi.clearAllMocks();
  mock.tabs = [];
  mock.user++;
  vi.stubGlobal('localStorage', { getItem: () => null, setItem: vi.fn() });
  vi.stubGlobal('window', Object.assign(new EventTarget(), {
    electronDirectoryMenu: { open: mock.menu, cancel: vi.fn().mockResolvedValue(true) },
    setTimeout: vi.fn(), clearTimeout: vi.fn(),
  }));
  rows.clear();
  mock.metadata.mockResolvedValue({ id: 80, parentId: 72, type: 'dir', name: '雨夜 · 夜行', builtInType: 'COMIC' });
  rows.set(71, { itemId: 711, anchor: { kind: 'comic', page: 123, totalPages: 208 } });
  rows.set(72, { chapterId: 80, sourceWorkId: 80, sourceWorkName: '雨夜 · 夜行', itemId: 800,
    anchor: { kind: 'comic', index: 126, page: 17, totalPages: 38 } });
  rows.set(80, { itemId: 800, anchor: { kind: 'comic', page: 17, totalPages: 38 } });
  mock.request.mockImplementation(async (path, { body }) => {
    const data = JSON.parse(body);
    const state = { enabled: true, generation: 1 };
    if (path === '/v1/activity/query') {
      const summaries = data.workIds.map((workId: number) => ({ workId, version: 'v' + workId, clearVersion: 0, ...rows.get(workId) }));
      return { data: { ...state, summaries } };
    }
    if (path === '/v1/activity/mark') return { data: { mark: { ...data, id: 1, revision: 1 } } };
    if (path === '/v1/activity/event') {
      rows.set(80, { itemId: data.itemId, anchor: data.anchor });
      rows.set(72, { chapterId: 80, itemId: data.itemId, anchor: { ...data.anchor, index: 126 } });
      return { data: { summary: { workId: data.workId }, parentWorkId: 72 } };
    }
    if (path === '/v1/activity/control') {
      rows.set(data.workId, { completed: data.action === 'complete' });
      return { data: state };
    }
    throw new Error('Unexpected operation');
  });
});

afterEach(() => {
  act(() => viewer?.unmount());
  vi.unstubAllGlobals();
});

it('retains the original title, position, facts and folder labels across three layouts and collection entry', async () => {
  await act(async () => { viewer = TestRenderer.create(tree()); });
  for (const mode of ['卡片视图', '封面图标', '列表视图']) {
    changeLayout(mode);
    expect(card(71).props['aria-label']).toBe('雨夜 · 第 3 卷（日文版）');
    expect(card(71).props['aria-description']).toBe((mode === '列表视图' ? '' : '读到') + '第 123 页 · 共 208 页');
    expect(card(72).props['aria-description']).toContain(mode === '卡片视图'
      ? '第 126 话 · 第 17 / 38 页 · 共 127 话' : '第 126 话 · 第 17 页 · 共 127 话');
    expect(card(72).props['aria-description']).not.toContain('雨夜 · 夜行');
    expect(card(72).findByProps({ className: 'card-facts' }).children).toEqual(['共 127 话']);
    expect(card(72).props['data-collection-preview-id']).toBeUndefined();
    expect(card(72).findByType('img').props.src).toBe('thumb:913');
    expect(card(74).props['data-collection-preview-id']).toBeUndefined();
    expect(card(74).findAllByType('img')).toHaveLength(0);
    expect(card(74).props['aria-description']).toBeUndefined();
    expect(card(73).props['aria-description']).toBe('共 1 页');
    expect(card(73).findByProps({ className: 'card-activity' }).props['data-status']).toBe('none');
    for (const id of [71, 72]) {
      expect(card(id).findAllByType('span').filter(n => n.props['data-file-label-dots'] === '').map(n => n.props.title)).toEqual(['标签' + id]);
    }
  }
  expect(queries()).toEqual([[71, 72, 73, 74, 75]]);
  expect(mock.metadata).not.toHaveBeenCalled();
  const target = {};
  await act(async () => card(72).props.onKeyDown({ key: 'Enter', currentTarget: target, target, preventDefault() {} }));
  expect(mock.open).toHaveBeenCalledWith('comic://library/42/node/80', '雨夜 · 夜行', 'comic', 80,
    expect.objectContaining({ returnTarget: expect.objectContaining({
      nodeId: 72, fileName: '雨夜', returnTarget: expect.objectContaining({ nodeId: 70 }),
    }) }));
  await menu(72, 'browse-chapters');
  expect(mock.metadata).toHaveBeenCalledOnce();
  expect(mock.open).toHaveBeenCalledWith('comic-archive://library/42/node/72', '雨夜', 'comic_archive', 72,
    expect.objectContaining({ returnTarget: expect.objectContaining({ nodeId: 70 }) }));
  await act(async () => viewer.update(tree(72, true, 'en-US')));
  for (const mode of ['Card view', 'Cover icons', 'List view']) {
    changeLayout(mode);
    const chapter = card(80);
    expect(chapter.props['aria-label']).toBe('雨夜 · 夜行');
    expect(chapter.props['aria-description']).toContain('Chapter 126');
    expect(chapter.props['aria-description']).toContain('Page 17 · 38 pages');
    expect(chapter.findByProps({ className: 'card-facts' }).children).toEqual(['38 pages']);
    expect(chapter.findByProps({ className: 'card-tag-pill' }).children).toEqual(['Chapter 126']);
  }
  act(() => card(80).props.onDoubleClick());
  expect(mock.open).toHaveBeenLastCalledWith('comic://library/42/node/80', '雨夜 · 夜行', 'comic', 80,
    expect.objectContaining({ returnTarget: expect.objectContaining({ nodeId: 72 }) }));
});

it('activates the only open descendant, preserving explicit browsing, chapter selection and resume targets', async () => {
  mock.tabs = [openChapter(81, [76, 72, 70]), openChapter(82, [74, 70]), openChapter(83, [72], 43)];
  await act(async () => { viewer = TestRenderer.create(tree()); });
  await act(async () => card(72).props.onDoubleClick());
  expect(mock.activate).toHaveBeenCalledWith('tab:81');
  expect(mock.open).not.toHaveBeenCalled();
  expect(mock.metadata).not.toHaveBeenCalled();
  expect(queries()).toHaveLength(1);
  await menu(72, 'resume-chapter');
  expect(mock.open.mock.lastCall?.slice(2, 4)).toEqual(['comic', 80]);
  await menu(72, 'browse-chapters');
  expect(mock.open.mock.lastCall?.slice(2, 4)).toEqual(['comic_archive', 72]);
  await act(async () => viewer.update(tree(72)));
  await act(async () => card(80).props.onDoubleClick());
  expect(mock.open.mock.lastCall?.slice(2, 4)).toEqual(['comic', 80]);
  expect(mock.activate).toHaveBeenCalledOnce();
});

it('resolves multiple open chapters by the verified position and otherwise shows the list', async () => {
  mock.tabs = [openChapter(81, [76, 72, 70]), openChapter(80, [72, 70])];
  await act(async () => { viewer = TestRenderer.create(tree()); });
  const target = {};
  await act(async () => card(72).props.onKeyDown({ key: 'Enter', currentTarget: target, target, preventDefault() {} }));
  expect(queries().at(-1)).toEqual([72]);
  expect(mock.metadata).toHaveBeenCalledWith(42, 80);
  expect(mock.activate).toHaveBeenCalledWith('tab:80');
  expect(mock.open).not.toHaveBeenCalled();
  rows.set(72, { completed: true });
  await act(async () => card(72).props.onDoubleClick());
  expect(mock.activate).toHaveBeenCalledOnce();
  expect(mock.open.mock.lastCall?.slice(2, 4)).toEqual(['comic_archive', 72]);
});

it.each(['completed', 'cleared', 'moved', 'offline', 'missing-item'])('falls back to browsing on a %s resume', async reason => {
  await act(async () => { viewer = TestRenderer.create(tree()); });
  if (reason === 'completed') rows.set(72, { completed: true });
  if (reason === 'cleared') rows.set(72, { clearVersion: 2 });
  if (reason === 'moved') mock.metadata.mockResolvedValueOnce({ id: 80, parentId: 1234, type: 'dir', builtInType: 'COMIC' });
  if (reason === 'offline') mock.request.mockRejectedValueOnce(new Error('offline'));
  if (reason === 'missing-item') rows.set(72, { ...rows.get(72), itemId: undefined });
  await act(async () => card(72).props.onDoubleClick());
  expect(mock.open).toHaveBeenCalledWith('comic-archive://library/42/node/72', '雨夜', 'comic_archive', 72, expect.anything());
  expect(mock.error).not.toHaveBeenCalled();
});

it('automatically resumes a nested chapter unless the user opens another book during the check', async () => {
  rows.set(72, { sourceWorkId: 80, sourceWorkName: '卷 / 夜行', chapterId: 80, itemId: 800, anchor: { kind: 'comic', page: 17 } });
  const target = { id: 80, parentId: 76, name: '夜行', type: 'dir', builtInType: 'COMIC' };
  mock.metadata.mockResolvedValueOnce(target);
  await act(async () => { viewer = TestRenderer.create(tree()); });
  await act(async () => card(72).props.onDoubleClick());
  expect(mock.open).toHaveBeenCalledWith('comic://library/42/node/80', '夜行', 'comic', 80, expect.anything());
  let finish!: (value: unknown) => void;
  mock.metadata.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  await act(async () => card(72).props.onDoubleClick());
  act(() => card(71).props.onDoubleClick());
  await act(async () => finish(target));
  expect(mock.open).toHaveBeenCalledTimes(2);
  expect(mock.open).toHaveBeenLastCalledWith('comic://library/42/node/71', expect.any(String), 'comic', 71, expect.anything());
});

it.each(['zh-CN', 'en-US'] as const)('omits the book type element without editing the title or collection label in %s', async locale => {
  await act(async () => { viewer = TestRenderer.create(tree(70, true, locale)); });
  const layouts = locale === 'zh-CN' ? ['卡片视图', '封面图标', '列表视图'] : ['Card view', 'Cover icons', 'List view'];
  for (const layout of layouts) {
    changeLayout(layout);
    for (const id of [71, 73, 75]) expect(card(id).findAllByProps({ className: 'card-tag-pill' })).toHaveLength(0);
    expect(card(75).props['aria-label']).toBe('漫画 · Comic');
    expect(card(75).findByProps({ className: 'card-detail' }).children).toEqual([]);
    expect(card(73).findByProps({ className: 'card-facts' }).children).toEqual([locale === 'zh-CN' ? '共 1 页' : '1 page']);
    expect(card(72).findByProps({ className: 'card-tag-pill collection' }).children)
      .toEqual([locale === 'zh-CN' ? '合集' : 'Collection']);
  }
});

it('keeps a bookmark separate from progress, refreshes the collection on return and corrects only the targeted card', async () => {
  await act(async () => { viewer = TestRenderer.create(tree()); });
  const target = { workId: 80, itemId: 821, libraryId: 42 };
  const anchor = { kind: 'comic', page: 21, totalPages: 38 } as const;
  await createActivityMark(target, anchor, 'v821');
  expect(card(72).props['aria-description']).toContain('第 17 / 38 页');
  expect(queries()).toEqual([[71, 72, 73, 74, 75]]);
  await act(async () => viewer.update(tree(70, false)));
  await reportActivity({ ...target, anchor, sessionId: 'fixture-reading' });
  await act(async () => viewer.update(tree()));
  expect(queries().at(-1)).toEqual([72]);
  expect(card(72).props['aria-description']).toContain('第 126 话 · 第 21 / 38 页');
  await menu(72, 'activity-completion');
  expect(card(72).props['aria-description']).toBe('已完成 · 共 127 话');
  expect(card(71).props['aria-description']).toContain('第 123 页');
  await menu(72, 'activity-completion');
  expect(card(72).props['aria-description']).toBe('共 127 话');
  expect(mock.menu.mock.lastCall![0].items).toEqual(expect.arrayContaining([expect.objectContaining({ key: 'activity-clear' })]));
});

it('explains the collection clear scope before applying it and keeps book, cover and label data intact', async () => {
  await act(async () => { viewer = TestRenderer.create(tree()); });
  await menu(72, 'activity-clear');
  await vi.waitFor(() => expect(mock.confirm).toHaveBeenCalledOnce());
  const dialog = mock.confirm.mock.lastCall![0];
  expect(dialog.content).toBe(getTranslator('zh-CN')('activity.confirmComicCollection'));
  expect(card(72).props['aria-description']).toContain('第 17 / 38 页');
  await act(async () => dialog.onOk());
  expect(card(72).props['aria-description']).toBe('共 127 话');
  expect(card(72).findByType('img').props.src).toBe('thumb:913');
  expect(card(72).findAllByType('span').some(n => n.props.title === '标签72')).toBe(true);
  expect(card(71).props['aria-description']).toContain('第 123 页');
  await act(async () => viewer.update(tree(70, true, 'en-US')));
  await menu(71, 'activity-clear');
  await vi.waitFor(() => expect(mock.confirm).toHaveBeenCalledTimes(2));
  expect(mock.confirm.mock.lastCall![0].content).toBe(getTranslator('en-US')('activity.confirmOne'));
});

it('does not reopen a chapter after leaving the archive while its metadata is loading', async () => {
  let finish!: (data: unknown) => void;
  mock.metadata.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  await act(async () => { viewer = TestRenderer.create(tree()); });
  await menu(72, 'resume-chapter');
  expect(mock.metadata).toHaveBeenCalledWith(42, 80);
  await act(async () => viewer.update(tree(70, false)));
  await act(async () => viewer.update(tree()));
  await act(async () => finish({ id: 80, parentId: 72, type: 'dir', name: '夜行', builtInType: 'COMIC' }));
  expect(mock.open).not.toHaveBeenCalled();
  expect(mock.error).not.toHaveBeenCalled();
});

it('rechecks nested chapter membership and image identity when continuing through a collection menu', async () => {
  rows.set(72, { sourceWorkId: 80, sourceWorkName: '第二部 / 夜行', chapterId: 80, itemId: 800, anchor: { kind: 'comic', page: 17 } });
  mock.metadata.mockResolvedValue({ id: 80, parentId: 76, type: 'dir', name: '夜行', builtInType: 'COMIC' });
  await act(async () => { viewer = TestRenderer.create(tree()); });
  expect(card(72).props['aria-description']).toContain('第二部 / 夜行');
  expect(queries()).toHaveLength(1);
  await menu(72, 'resume-chapter');
  expect(queries().at(-1)).toEqual([72]);
  expect(mock.open).toHaveBeenCalledWith('comic://library/42/node/80', '夜行', 'comic', 80, expect.anything());
  rows.set(72, { ...rows.get(72), itemId: 801 });
  await menu(72, 'resume-chapter');
  expect(mock.open).toHaveBeenCalledTimes(1);
  expect(mock.error).toHaveBeenCalledOnce();
});

it('omits invalid counts and never infers chapter ordinals from sort order, titles, or a partial page', () => {
  const [book, collection] = mapComicArchiveCards([
    { id: 1, name: '第 2 话', sortOrder: 127, chapterCount: 2, chapterIndex: -3, pageCount: 0 },
    { id: 2, name: '卷', cardKind: 'collection', pageCount: 13, chapterCount: 1.5, chapterIndex: 1 },
  ]);
  const summary: ActivitySummary = { workId: 1, clearVersion: 0, version: 'v1', chapterId: 80,
    sourceWorkId: 82, anchor: { kind: 'comic', page: 1, totalPages: 1 } };
  const t = getTranslator('en-US');
  expect(comicCardDetails(book, t)).toEqual({ type: undefined, facts: '' });
  expect(comicCardDetails({ ...book, pageCount: 1 }, t).facts).toBe('1 page');
  expect(comicCardDetails(collection, t)).toEqual({ type: 'Collection', facts: '' });
  expect(resumableChapter(summary)).toBeUndefined();
});

import { act, create } from 'react-test-renderer';
import { expect, it, vi } from 'vitest';
import { I18nProvider } from '@/shared/i18n/react';
import { ApiResponseError } from '@/service/request/api-error';
import { Toast } from '@douyinfe/semi-ui';
import { subscribeLibraryNodesMutated } from '@/features/file-explorer/services/node-mutation-events';
import { readFileLabelPresets } from '@/features/file-labels/services/file-label-presets';
import { FILE_LABEL_PRESETS } from '@/shared/file-label-presets';
import { deleteLibraryTag, queryLibraryTags, readNodeTags, updateLibraryTag, updateNodeTags, type LibraryTagPage, type TagItem } from '@/features/tag-management/services/tag.api';
import { useLibraryFileLabels } from './useLibraryFileLabels';

vi.mock('@douyinfe/semi-ui', () => ({ Toast: { warning: vi.fn(), success: vi.fn(), error: vi.fn() } }));
vi.mock('@/features/file-viewer/session/useViewerAccountScope', () => ({ useViewerAccountScope: () => 'user:12' }));
vi.mock('@/features/file-labels/services/file-label-presets', () => ({
  readFileLabelPresets: vi.fn(async () => []),
  resolveFileLabelPresets: () => [],
}));
vi.mock('@/features/tag-management/services/tag.api', () => ({
  queryLibraryTags: vi.fn(),
  updateLibraryTag: vi.fn(),
  deleteLibraryTag: vi.fn(),
  updateNodeTags: vi.fn(),
  readNodeTags: vi.fn(),
}));

function label(libraryId: number, id: number): TagItem {
  return { id, libraryId, name: String(id), color: '#aa4455', usage: 'file_label', enabled: 1, sortOrder: 0 };
}

it('appends pages in the current library and ignores a stale page after switching libraries', async () => {
  const read = vi.mocked(queryLibraryTags);
  let resolvePreviousPage!: (page: LibraryTagPage) => void;
  read.mockResolvedValueOnce({ entries: [label(42, 1)], hasMore: true, nextCursor: 'old-page' });
  read.mockImplementationOnce(() => new Promise(resolve => { resolvePreviousPage = resolve; }));
  read.mockResolvedValueOnce({ entries: [label(43, 2)], hasMore: true, nextCursor: 'new-page' });
  read.mockResolvedValueOnce({ entries: [label(43, 2), label(43, 3)], hasMore: false });
  let sidebar!: ReturnType<typeof useLibraryFileLabels>;
  function Probe({ libraryId }: { libraryId: number }) {
    sidebar = useLibraryFileLabels(libraryId);
    return null;
  }

  let view!: ReturnType<typeof create>;
  await act(async () => { view = create(<Probe libraryId={42} />); });
  try {
    act(() => { void sidebar.loadMore(); });
    expect(read.mock.calls.at(-1)?.[0]).toMatchObject({ libraryId: 42, cursor: 'old-page' });

    await act(async () => { view.update(<Probe libraryId={43} />); });
    await act(async () => { resolvePreviousPage({ entries: [label(42, 99)], hasMore: false }); });
    expect(sidebar.labels.map(tag => tag.id)).toEqual([2]);
    expect(sidebar.hasMore).toBe(true);

    await act(async () => { await sidebar.loadMore(); });
    expect(read.mock.calls.at(-1)?.[0]).toMatchObject({ libraryId: 43, cursor: 'new-page' });
    expect(sidebar.labels.map(tag => tag.id)).toEqual([2, 3]);
    expect(sidebar.hasMore).toBe(false);
  } finally {
    act(() => view.unmount());
  }
});

it('keeps loaded labels and stops paging after a failed page', async () => {
  const read = vi.mocked(queryLibraryTags);
  read.mockReset();
  read.mockResolvedValueOnce({ entries: [label(42, 1)], hasMore: true, nextCursor: 'page-2' });
  read.mockRejectedValueOnce(new Error('request failed'));
  let sidebar!: ReturnType<typeof useLibraryFileLabels>;
  function Probe() {
    sidebar = useLibraryFileLabels(42);
    return null;
  }

  let view!: ReturnType<typeof create>;
  await act(async () => { view = create(<Probe />); });
  try {
    await act(async () => { await sidebar.loadMore(); });
    expect(sidebar.labels.map(tag => tag.id)).toEqual([1]);
    expect(sidebar.hasMore).toBe(false);

    await act(async () => { await sidebar.loadMore(); });
    expect(read).toHaveBeenCalledTimes(2);
  } finally {
    act(() => view.unmount());
  }
});

it('retains loaded labels and committed edits when a pending page returns stale definitions', async () => {
  const custom = label(42, 1);
  const other = label(42, 2);
  const created = label(42, 5);
  const renamed = { ...custom, name: '改名后' };
  let resolvePage!: (page: LibraryTagPage) => void;
  vi.mocked(queryLibraryTags).mockReset()
    .mockResolvedValueOnce({ entries: [custom, other], hasMore: true, nextCursor: 'older' })
    .mockImplementationOnce(() => new Promise(resolve => { resolvePage = resolve; }));
  vi.mocked(updateLibraryTag).mockResolvedValueOnce(renamed);
  vi.mocked(deleteLibraryTag).mockResolvedValueOnce(undefined);
  let sidebar!: ReturnType<typeof useLibraryFileLabels>;
  function Probe() {
    sidebar = useLibraryFileLabels(42);
    return null;
  }

  let view!: ReturnType<typeof create>;
  await act(async () => { view = create(<Probe />); });
  try {
    act(() => {
      sidebar.rememberLabel(custom);
      void sidebar.loadMore();
    });
    await act(async () => {
      await sidebar.renameLabel(custom, renamed.name);
      await sidebar.deleteLabel(other);
      sidebar.onCreated(created);
    });
    expect(sidebar.labels).toEqual([renamed, created]);

    const paged = label(42, 3);
    await act(async () => { resolvePage({ entries: [custom, other, paged], hasMore: false }); });
    expect(sidebar.labels).toEqual([renamed, paged, created]);
    expect(updateLibraryTag).toHaveBeenCalledWith(42, 1, { name: renamed.name });
    expect(deleteLibraryTag).toHaveBeenCalledWith(42, 2);
  } finally {
    act(() => view.unmount());
  }
});

it('promotes a custom label into the same seven shortcuts after reopening and leaves another library in its own order', async () => {
  const storage = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
  });
  const custom = label(42, 88);
  const first = label(42, 12);
  const read = vi.mocked(queryLibraryTags).mockReset();
  read.mockImplementation(async ({ libraryId, ids, cursor }) => ({
    entries: libraryId !== 42 ? [] : ids || cursor ? [custom] : [first],
    hasMore: libraryId === 42 && !ids && !cursor,
    ...(libraryId === 42 && !ids && !cursor && { nextCursor: 'older' }),
  }));
  vi.mocked(readFileLabelPresets).mockImplementation(async (libraryId) => FILE_LABEL_PRESETS.map((preset, index) => ({
    ...label(libraryId, -(index + 1)), ...preset,
  })));
  let sidebar!: ReturnType<typeof useLibraryFileLabels>;
  function Probe({ libraryId }: { libraryId: number }) {
    sidebar = useLibraryFileLabels(libraryId);
    return null;
  }

  let view: ReturnType<typeof create> | undefined;
  const keys = (tags: readonly TagItem[]) => tags.map(tag => tag.presetKey ?? tag.id);
  try {
    await act(async () => { view = create(<Probe libraryId={42} />); });
    await act(async () => { await sidebar.loadMore(); });
    act(() => sidebar.reorderLabel(custom.id, 'red'));
    const expected = [88, 'red', 'orange', 'yellow', 'green', 'blue', 'indigo'];
    expect(keys(sidebar.quickLabels)).toEqual(expected);
    expect(keys(sidebar.labels).slice(7)).toEqual(['violet', 12]);
    act(() => sidebar.onCreated({ ...sidebar.labels[1], id: 101 }));
    expect(keys(sidebar.quickLabels)).toEqual(expected);
    act(() => view!.unmount());
    view = undefined;

    await act(async () => { view = create(<Probe libraryId={42} />); });
    expect(read).toHaveBeenCalledWith(expect.objectContaining({ libraryId: 42, ids: expect.arrayContaining([88]) }));
    expect(keys(sidebar.quickLabels)).toEqual(expected);
    expect(sidebar.hasMore).toBe(true);
    await act(async () => { await sidebar.loadMore(); });
    expect(sidebar.labels.filter(tag => tag.id === custom.id)).toHaveLength(1);

    await act(async () => view!.update(<Probe libraryId={43} />));
    expect(keys(sidebar.quickLabels)).toEqual(FILE_LABEL_PRESETS.map(tag => tag.presetKey));
  } finally {
    act(() => view?.unmount());
    vi.mocked(readFileLabelPresets).mockReset();
    vi.unstubAllGlobals();
  }
});

it('reconciles a CLI rename and deletion while preserving pages already loaded in the sidebar', async () => {
  const read = vi.mocked(queryLibraryTags).mockReset();
  vi.mocked(readFileLabelPresets).mockResolvedValue([]);
  const first = label(42, 6), second = label(42, 7);
  const renamed = { ...second, name: '改名后' };
  let pageTwo = [second];
  read.mockImplementation(async ({ cursor, ids }) => cursor || ids
    ? { entries: pageTwo, hasMore: false }
    : { entries: [first], hasMore: true, nextCursor: 'p2' });
  let sidebar!: ReturnType<typeof useLibraryFileLabels>;
  function Probe() {
    sidebar = useLibraryFileLabels(42, [first.id, second.id]);
    return null;
  }
  let view!: ReturnType<typeof create>;
  await act(async () => { view = create(<Probe />); });
  try {
    await act(async () => { await sidebar.loadMore(); });
    pageTwo = [renamed];
    await act(async () => { expect(await sidebar.refreshFromServer()).toEqual([]); });
    expect(sidebar.labels).toEqual([first, renamed]);
    pageTwo = [];
    await act(async () => {
      expect(await sidebar.refreshFromServer()).toEqual([second.id]);
    });
    expect(sidebar.labels).toEqual([first]);
    expect(sidebar.hasMore).toBe(false);
  } finally {
    act(() => view.unmount());
  }
});

it('checks every open off-page custom label in bounded batches and reports only verified missing tabs', async () => {
  const ids = Array.from({ length: 105 }, (_, index) => index + 1);
  const missing = new Set([18, 104]);
  const read = vi.mocked(queryLibraryTags).mockReset();
  read.mockImplementation(async ({ ids: batch = [] }) => ({
    entries: batch.filter(id => !missing.has(id)).map(id => label(42, id)),
    hasMore: false,
  }));
  let sidebar!: ReturnType<typeof useLibraryFileLabels>;
  function Probe() {
    sidebar = useLibraryFileLabels(42, ['red', ...ids]);
    return null;
  }
  let view!: ReturnType<typeof create>;
  await act(async () => { view = create(<Probe />); });
  try {
    read.mockClear();
    await act(async () => { expect(await sidebar.refreshFromServer()).toEqual([18, 104]); });
    const lookups = read.mock.calls.flatMap(([input]) => input.ids ? [input.ids] : []);
    expect(lookups.map(batch => batch.length)).toEqual([100, 5]);
    expect(lookups.flat()).toEqual(ids);
    expect(sidebar.labels.map(tag => tag.id)).toEqual(ids.filter(id => !missing.has(id)));
  } finally {
    act(() => view.unmount());
  }
});

it('removes the current label once per node, returning only confirmed removals', async () => {
  vi.mocked(queryLibraryTags).mockReset().mockResolvedValue({ entries: [label(42, 103)], hasMore: false });
  const receipt = (nodeId: number, tagIds: number[]) => ({
    nodeId, tagIds, libraryId: 42, parentId: 4, affectedParentIds: [4], dryRun: false,
  });
  const write = vi.mocked(updateNodeTags).mockReset()
    .mockResolvedValueOnce(receipt(87, [100]))
    .mockRejectedValue(new Error('connection interrupted'));
  vi.mocked(readNodeTags).mockResolvedValueOnce(receipt(88, [])).mockResolvedValueOnce(receipt(89, [103]));
  let sidebar!: ReturnType<typeof useLibraryFileLabels>;
  function Probe() {
    sidebar = useLibraryFileLabels(42);
    return null;
  }
  let view!: ReturnType<typeof create>;
  await act(async () => { view = create(<Probe />); });
  const events = vi.fn();
  const stop = subscribeLibraryNodesMutated(events);
  try {
    await expect(sidebar.removeLabel([87, 88, 87, 89], 103)).resolves.toEqual([87, 88]);
    expect(write.mock.calls).toEqual([87, 88, 89].map(id => [id, { libraryId: 42, addTagIds: [], removeTagIds: [103] }]));
    expect(readNodeTags).toHaveBeenCalledTimes(2);
    expect(events.mock.calls.map(([event]) => event.nodeId)).toEqual([87, 88, 89]);
    expect(Toast.warning).toHaveBeenCalledOnce();
  } finally {
    stop();
    act(() => view.unmount());
  }
});

it('keeps a newly opened picker result during a refresh and ignores a missing tab closed while it ran', async () => {
  const first = label(42, 7), second = label(42, 8), newTag = label(42, 9);
  const read = vi.mocked(queryLibraryTags).mockReset();
  read.mockImplementation(async ({ ids }) => ({ entries: ids ? [first, second] : [], hasMore: false }));
  let sidebar!: ReturnType<typeof useLibraryFileLabels>;
  function Probe({ open }: { open: number[] }) {
    sidebar = useLibraryFileLabels(42, open);
    return null;
  }
  let view!: ReturnType<typeof create>;
  await act(async () => { view = create(<Probe open={[7, 8]} />); });
  try {
    let resolveIds!: (value: LibraryTagPage) => void;
    read.mockImplementation(({ ids }) => ids ? new Promise(resolve => { resolveIds = resolve; })
      : Promise.resolve({ entries: [], hasMore: false }));
    let pending!: ReturnType<typeof sidebar.refreshFromServer>;
    act(() => { pending = sidebar.refreshFromServer(); });
    act(() => {
      sidebar.rememberLabel(newTag);
      view.update(<Probe open={[8, 9]} />);
    });
    expect(sidebar.labels).toContainEqual(newTag);
    await act(async () => {
      resolveIds({ entries: [], hasMore: false });
      expect(await pending).toEqual([second.id]);
    });
    expect(sidebar.labels).toEqual([newTag]);
  } finally {
    act(() => view.unmount());
  }
});

it('updates shortcut order after the other window reorders the same library', async () => {
  vi.stubGlobal('window', new EventTarget());
  const values = new Map<string, string>();
  vi.stubGlobal('localStorage', { getItem: (key: string) => values.get(key) ?? null });
  vi.mocked(queryLibraryTags).mockResolvedValue({ entries: [label(42, 1), label(42, 2)], hasMore: false });
  let sidebar!: ReturnType<typeof useLibraryFileLabels>;
  function Probe() { sidebar = useLibraryFileLabels(42); return null; }
  let view!: ReturnType<typeof create>;
  try {
    await act(async () => { view = create(<Probe />); });
    const key = 'omniflow:file-label-order:v1:' + sidebar.scopeKey;
    values.set(key, JSON.stringify([2, 1]));
    act(() => { window.dispatchEvent(Object.assign(new Event('storage'), { key: key + '.other' })); });
    expect(sidebar.labels.map(tag => tag.id)).toEqual([1, 2]);
    act(() => { window.dispatchEvent(Object.assign(new Event('storage'), { key })); });
    expect(sidebar.labels.map(tag => tag.id)).toEqual([2, 1]);
  } finally { act(() => view?.unmount()); vi.unstubAllGlobals(); }
});

it('keeps presets, the first page and other restored labels after a retired ID invalidates a batch', async () => {
  vi.mocked(readFileLabelPresets).mockResolvedValueOnce([{ ...label(42, 1), presetKey: 'red' }]);
  const read = vi.mocked(queryLibraryTags).mockReset();
  read.mockImplementation(async ({ ids }) => {
    if (ids?.includes(77)) throw new ApiResponseError('retired', 400, 'A000001', { reason: 'INVALID_FILE_LABEL' });
    return { entries: (ids ?? [8]).map(id => label(42, id)), hasMore: false };
  });
  vi.mocked(Toast.warning).mockClear();
  let sidebar!: ReturnType<typeof useLibraryFileLabels>;
  function Probe() {
    sidebar = useLibraryFileLabels(42, [77, 99]);
    return null;
  }
  let view!: ReturnType<typeof create>;
  await act(async () => { view = create(<Probe />); });
  try {
    expect(sidebar.labels.map(tag => tag.id)).toEqual([1, 8, 99]);
    expect(Toast.warning).toHaveBeenCalledOnce();
    const custom = label(42, 99);
    vi.mocked(updateLibraryTag).mockResolvedValueOnce({ ...custom, color: '#457AAA' });
    await act(async () => { await sidebar.renameLabel(custom, custom.name, '#457AAA'); });
    expect(updateLibraryTag).toHaveBeenLastCalledWith(42, 99, { color: '#457AAA' });
    expect(sidebar.labels.find(tag => tag.id === 99)?.color).toBe('#457AAA');
  } finally {
    act(() => view.unmount());
    read.mockReset();
  }
});

it('localizes virtual preset names without changing persisted names or custom tags', async () => {
  vi.mocked(queryLibraryTags).mockResolvedValueOnce({ entries: [{ ...label(42, 15), name: '作者' }], hasMore: false });
  vi.mocked(readFileLabelPresets).mockResolvedValueOnce([
    { ...label(42, -1), presetKey: 'red', name: '红色' },
    { ...label(42, 12), presetKey: 'blue', name: '用户的蓝色' },
  ]);
  let sidebar!: ReturnType<typeof useLibraryFileLabels>;
  function Probe() {
    sidebar = useLibraryFileLabels(42);
    return null;
  }
  let view!: ReturnType<typeof create>;
  await act(async () => { view = create(<I18nProvider locale="en-US"><Probe /></I18nProvider>); });
  try {
    expect(sidebar.labels.map(tag => tag.name)).toEqual(['Red', '用户的蓝色', '作者']);
  } finally {
    act(() => view.unmount());
  }
});

it('restores disabled presets and paged custom file labels without replacing definitions or bindings', async () => {
  const preset = { ...label(42, 21), enabled: 0, presetKey: 'red' as const };
  const custom = { ...label(42, 88), enabled: 0, name: '待整理' };
  const active = label(42, 22);
  vi.mocked(readFileLabelPresets).mockResolvedValue([preset]);
  const read = vi.mocked(queryLibraryTags).mockReset().mockImplementation(async ({ cursor }) => cursor
    ? { entries: [custom], hasMore: false }
    : { entries: [preset, active], hasMore: true, nextCursor: 'more' });
  const update = vi.mocked(updateLibraryTag).mockReset()
    .mockResolvedValueOnce({ ...preset, enabled: 1 })
    .mockResolvedValueOnce({ ...custom, enabled: 1 });
  vi.mocked(updateNodeTags).mockClear();
  let sidebar!: ReturnType<typeof useLibraryFileLabels>;
  function Probe() { sidebar = useLibraryFileLabels(42); return null; }
  let view!: ReturnType<typeof create>;
  await act(async () => { view = create(<I18nProvider locale="en-US"><Probe /></I18nProvider>); });
  try {
    expect(read.mock.calls[0][0]).toMatchObject({ libraryId: 42, usage: 'file_label' });
    expect(read.mock.calls[0][0].enabled).toBeUndefined();
    expect(sidebar.labels).toEqual([active]);
    expect(sidebar.disabledLabels).toEqual([preset]);
    await act(async () => { await sidebar.loadMore(); });
    expect(read.mock.calls[1][0].enabled).toBeUndefined();
    expect(sidebar.disabledLabels).toEqual([preset, custom]);
    expect(sidebar.quickLabels).toEqual([active]);
    await act(async () => { await sidebar.enableLabel(preset); });
    expect(sidebar.quickLabels.map(tag => tag.id)).toEqual([21, 22]);
    expect(sidebar.disabledLabels).toEqual([custom]);
    await act(async () => { await sidebar.enableLabel(custom); });
    expect(update.mock.calls).toEqual([[42, 21, { enabled: 1 }], [42, 88, { enabled: 1 }]]);
    expect(sidebar.labels).toEqual([{ ...preset, enabled: 1 }, active, { ...custom, enabled: 1 }]);
    expect(sidebar.disabledLabels).toEqual([]);
    expect(sidebar.revision).toBe(2);
    expect(updateNodeTags).not.toHaveBeenCalled();
    expect(Toast.success).toHaveBeenLastCalledWith('Enabled “待整理”');
  } finally {
    act(() => view.unmount());
  }
});

it('keeps failed re-enables retryable and ignores receipts after a library switch', async () => {
  const tag = { ...label(42, 12), enabled: 0, name: '待整理' };
  const restored = { ...tag, enabled: 1 };
  let resolve!: (value: TagItem) => void;
  vi.mocked(readFileLabelPresets).mockResolvedValue([]);
  vi.mocked(queryLibraryTags).mockReset().mockImplementation(async ({ libraryId }) => ({
    entries: libraryId === 42 ? [tag, { ...tag, id: 13, deleted: true }] : [label(43, 5)], hasMore: false,
  }));
  const update = vi.mocked(updateLibraryTag).mockReset()
    .mockRejectedValueOnce(new ApiResponseError('permission denied', 403))
    .mockResolvedValueOnce({ ...restored, presetKey: 'red' })
    .mockImplementationOnce(() => new Promise(done => { resolve = done; }));
  vi.mocked(Toast.error).mockClear();
  vi.mocked(Toast.success).mockClear();
  let sidebar!: ReturnType<typeof useLibraryFileLabels>;
  function Probe({ id }: { id: number }) { sidebar = useLibraryFileLabels(id); return null; }
  let view!: ReturnType<typeof create>;
  await act(async () => { view = create(<Probe id={42} />); });
  try {
    expect(sidebar.disabledLabels).toEqual([tag]);
    for (const invalid of [restored, { ...tag, deleted: true }, { ...tag, legacy: true },
      { ...tag, libraryId: 43 }, { ...tag, usage: 'content' } as never]) {
      await sidebar.enableLabel(invalid);
    }
    expect(update).not.toHaveBeenCalled();
    await act(async () => { await sidebar.enableLabel(tag); await sidebar.enableLabel(tag); });
    expect(Toast.error).toHaveBeenCalledTimes(2);
    expect(Toast.error).toHaveBeenLastCalledWith('无法启用「待整理」');
    expect(sidebar.disabledLabels).toEqual([tag]);
    expect(sidebar.labels).toEqual([]);
    let pending!: Promise<void>;
    act(() => { pending = sidebar.enableLabel(tag); });
    await act(async () => { view.update(<Probe id={43} />); });
    await act(async () => { resolve(restored); await pending; });
    expect(Toast.success).not.toHaveBeenCalled();
    expect(sidebar.labels).toEqual([label(43, 5)]);
    expect(sidebar.disabledLabels).toEqual([]);
    expect(sidebar.revision).toBe(0);
  } finally {
    act(() => view.unmount());
  }
});

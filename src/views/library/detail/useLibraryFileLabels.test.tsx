import { act, create } from 'react-test-renderer';
import { expect, it, vi } from 'vitest';
import { deleteLibraryTag, queryLibraryTags, updateLibraryTag, type LibraryTagPage, type TagItem } from '@/features/tag-management/services/tag.api';
import { useLibraryFileLabels } from './useLibraryFileLabels';

vi.mock('@/features/file-viewer/session/useViewerAccountScope', () => ({ useViewerAccountScope: () => 'user:12' }));
vi.mock('@/features/file-labels/services/file-label-presets', () => ({
  readFileLabelPresets: async () => [],
  resolveFileLabelPresets: () => [],
}));
vi.mock('@/features/tag-management/services/tag.api', () => ({
  queryLibraryTags: vi.fn(),
  updateLibraryTag: vi.fn(),
  deleteLibraryTag: vi.fn(),
  updateNodeTags: vi.fn(),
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
      sidebar.selectLabel(custom);
      void sidebar.loadMore();
    });
    await act(async () => {
      await sidebar.renameLabel(custom, renamed.name);
      await sidebar.deleteLabel(other);
      sidebar.onCreated(created);
    });
    expect(sidebar.activeLabel).toEqual(renamed);
    expect(sidebar.labels).toEqual([renamed, created]);

    const paged = label(42, 3);
    await act(async () => { resolvePage({ entries: [custom, other, paged], hasMore: false }); });
    expect(sidebar.labels).toEqual([renamed, created, paged]);
    expect(updateLibraryTag).toHaveBeenCalledWith(42, 1, { name: renamed.name });
    expect(deleteLibraryTag).toHaveBeenCalledWith(42, 2);
  } finally {
    act(() => view.unmount());
  }
});

import { ApiResponseError } from '@/service/request/api-error';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createLabelPages, labelPageKey } from './file-label-pages';
import { queryFileLabelChildren, queryFileLabelResults, type FileLabelResult } from './file-label-results.api';

vi.mock('./file-label-results.api', () => ({ queryFileLabelChildren: vi.fn(), queryFileLabelResults: vi.fn() }));
const folder: FileLabelResult = { id: 91, libraryId: 42, parentId: 53, name: '目录', type: 'dir' };
const child: FileLabelResult = { id: 92, libraryId: 42, parentId: 91, name: '文件', type: 'file', ext: 'txt' };

describe('file label browse pages', () => {
  beforeEach(() => vi.resetAllMocks());

  it('rechecks expanded children from the start without losing the loaded range or accepting stale replies', async () => {
    const pages = createLabelPages(42, 0);
    const read = () => pages.snapshot().get(labelPageKey(folder.id, ''))!;
    const second = { ...child, id: 93 };
    const added = { ...child, id: 94 };
    let finish!: () => void;
    vi.mocked(queryFileLabelChildren)
      .mockResolvedValueOnce({ entries: [child, second], nextCursor: 'old' })
      .mockImplementationOnce(() => new Promise(resolve => { finish = () => resolve({ entries: [] }); }))
      .mockResolvedValueOnce({ entries: [added], nextCursor: 'new' })
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce({ entries: [added], nextCursor: 'new' })
      .mockResolvedValueOnce({ entries: [child], nextCursor: 'later' });

    await pages.load(folder.id, '');
    const rows = read().entries;
    const old = pages.load(folder.id, '', true);
    pages.invalidateChildren();
    expect(queryFileLabelChildren).toHaveBeenCalledTimes(2);
    const checking = pages.load(folder.id, '');
    expect(read().entries).toBe(rows);
    expect(read().loading).toBe(false);
    await checking;
    expect(read().error).toBe('offline');
    expect(read().entries).toBe(rows);
    await pages.load(folder.id, '');
    finish();
    await old;
    expect(vi.mocked(queryFileLabelChildren).mock.calls.map(call => call[2]))
      .toEqual([undefined, 'old', undefined, 'new', undefined, 'new']);
    expect(read()).toMatchObject({ entries: [added, child], cursor: 'later', loading: false });
  });

  it('keeps directory children when a direct tag is removed during pagination', async () => {
    const pages = createLabelPages(42, 8);
    vi.mocked(queryFileLabelResults).mockResolvedValueOnce({ entries: [folder, child], nextCursor: 'next' });
    vi.mocked(queryFileLabelChildren).mockResolvedValueOnce({ entries: [child] });
    await pages.load(null, '');
    await pages.load(folder.id, '');
    let complete!: (value: { entries: FileLabelResult[] }) => void;
    vi.mocked(queryFileLabelResults).mockReturnValueOnce(new Promise(resolve => { complete = resolve; }));
    const next = pages.load(null, '', true);
    pages.removeLabel(child.id);
    expect(pages.snapshot().get(labelPageKey(null, ''))?.entries).toEqual([folder]);
    complete({ entries: [child] });
    await next;
    expect(pages.snapshot().get(labelPageKey(null, ''))?.entries).toEqual([folder]);
    expect(pages.snapshot().get(labelPageKey(folder.id, ''))?.entries).toEqual([child]);
  });

  it('removes a batch from all root searches with a single notification', async () => {
    const pages = createLabelPages(42, 8);
    const other = { ...folder, id: 93 };
    vi.mocked(queryFileLabelResults)
      .mockResolvedValueOnce({ entries: [folder, child, other] })
      .mockResolvedValueOnce({ entries: [child, other] });
    await pages.load(null, '');
    await pages.load(null, 'search');
    const changed = vi.fn();
    pages.subscribe(changed);
    pages.removeLabel([]);
    pages.removeLabel([child.id, folder.id]);
    expect(changed).toHaveBeenCalledOnce();
    for (const page of pages.snapshot().values()) expect(page.entries).toEqual([other]);
  });

  it('ignores a replaced search response and retries a failed page using its own cursor', async () => {
    const pages = createLabelPages(42, 8);
    let complete!: (value: { entries: FileLabelResult[] }) => void;
    vi.mocked(queryFileLabelChildren)
      .mockReturnValueOnce(new Promise(resolve => { complete = resolve; }))
      .mockResolvedValueOnce({ entries: [child], nextCursor: 'more' })
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce({ entries: [] });
    const old = pages.load(folder.id, 'a');
    await pages.load(folder.id, 'ab');
    complete({ entries: [] });
    await old;
    expect(pages.snapshot().has(labelPageKey(folder.id, 'a'))).toBe(false);
    await pages.load(folder.id, 'ab', true);
    expect(pages.snapshot().get(labelPageKey(folder.id, 'ab'))?.error).toBe('offline');
    await pages.load(folder.id, 'ab');
    expect(queryFileLabelChildren).toHaveBeenLastCalledWith(42, folder.id, 'more', 'ab');
    expect(pages.snapshot().get(labelPageKey(folder.id, 'ab'))?.entries).toEqual([child]);
  });

  it('discards a stale label and cursor without broadening a rejected filter', async () => {
    const pages = createLabelPages(42, 8);
    vi.mocked(queryFileLabelResults)
      .mockResolvedValueOnce({ entries: [folder], nextCursor: 'next' })
      .mockRejectedValueOnce(new ApiResponseError('invalid', 400, 'A000001', { reason: 'INVALID_FILE_LABEL' }));
    await pages.load(null, 'search');
    await pages.load(null, 'search', true);
    const page = pages.snapshot().get(labelPageKey(null, 'search'));
    expect(page).toMatchObject({ entries: [], invalidFilter: true, loading: false });
    expect(page?.cursor).toBeUndefined();
    expect(queryFileLabelResults).toHaveBeenLastCalledWith(42, 8, 'next', 'search');
    expect(queryFileLabelChildren).not.toHaveBeenCalled();
  });

  it('leaves an uncreated preset empty without querying for a synthetic label ID', async () => {
    const pages = createLabelPages(42, -3);
    await pages.load(null, '');
    expect(queryFileLabelResults).not.toHaveBeenCalled();
    expect(pages.snapshot().get(labelPageKey(null, ''))?.entries).toEqual([]);
  });
});

it('re-reads the number of rows visited before a transfer and leaves other branches lazy', async () => {
  const restored = new Map([[labelPageKey(null, ''), 2], [labelPageKey(36, ''), 20]]);
  const pages = createLabelPages(42, 8, 0, restored);
  vi.mocked(queryFileLabelResults)
    .mockResolvedValueOnce({ entries: [folder], nextCursor: 'next' })
    .mockResolvedValueOnce({ entries: [{ ...folder, id: folder.id + 1 }], nextCursor: 'later' });
  await pages.load(null, '');
  expect(pages.snapshot().get(labelPageKey(null, ''))?.entries).toHaveLength(2);
  expect(pages.snapshot().get(labelPageKey(36, ''))).toBeUndefined();
});

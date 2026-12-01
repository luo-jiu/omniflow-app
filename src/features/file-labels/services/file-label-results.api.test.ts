import { beforeEach, describe, expect, it, vi } from 'vitest';

const { request } = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock('@/service/request/ipcRequest', () => ({ ipcRequest: request }));

import { queryFileLabelChildren, queryFileLabelResults, queryFolderArtworkCoverIds } from './file-label-results.api';

const entry = { id: 25, libraryId: 3, parentId: 7, name: 'Notes', type: 'file', path: '/Work/Notes.txt', ext: 'txt' };

describe('file label results', () => {
  beforeEach(() => { request.mockReset(); });

  it('queries one library, one label and the literal name filter with the provided cursor', async () => {
    request.mockResolvedValue({ data: { entries: [entry], hasMore: true, nextCursor: 'next' } });
    const page = await queryFileLabelResults(3, 18, 'current', ' Notes% ');
    expect(page.entries[0]).toMatchObject(entry);
    expect(page.nextCursor).toBe('next');
    expect(request.mock.calls[0][0]).toBe('/v1/nodes/metadata/query');
    expect(JSON.parse(request.mock.calls[0][1].body)).toEqual({
      libraryId: 3, mode: 'search', tagIds: [18], keyword: 'Notes%', cursor: 'current', limit: 60, includeCovers: true,
    });
  });

  it('queries a direct directory without imposing a tag, and validates returned parents', async () => {
    request.mockResolvedValueOnce({ data: { entries: [entry], hasMore: false } });
    expect((await queryFileLabelChildren(3, 7, 'continue', 'Notes')).entries).toEqual([entry]);
    expect(JSON.parse(request.mock.calls[0][1].body)).toEqual({
      libraryId: 3, mode: 'children', parentId: 7, keyword: 'Notes', cursor: 'continue', limit: 60, includeCovers: true,
    });
    request.mockResolvedValueOnce({ data: { entries: [{ ...entry, parentId: 8 }], hasMore: false } });
    await expect(queryFileLabelChildren(3, 7)).rejects.toThrow('其他目录');
  });

  it('accepts only three distinct positive cover IDs on directories', async () => {
    const coverNodeIds = [4, 0, 4, 6, '9', 8, 12];
    request.mockResolvedValue({ data: {
      entries: [{ ...entry, type: 'dir', coverNodeIds }, { ...entry, id: 26, coverNodeIds }], hasMore: false,
    } });
    const { entries } = await queryFileLabelResults(3, 18);
    expect(entries[0].coverNodeIds).toEqual([4, 6, 8]);
    expect(entries[1].coverNodeIds).toBeUndefined();
  });

  it('resolves one directory’s artwork by its own ID and checks the returned scope', async () => {
    const directory = { ...entry, type: 'dir', coverNodeIds: [5, 6, 7, 8] };
    request.mockResolvedValueOnce({ data: { entries: [directory], hasMore: false } });
    expect(await queryFolderArtworkCoverIds(3, 25)).toEqual([5, 6, 7]);
    expect(JSON.parse(request.mock.calls[0][1].body)).toEqual({
      libraryId: 3, mode: 'node', nodeId: 25, includeCovers: true, limit: 1,
    });
    request.mockResolvedValueOnce({ data: { entries: [{ ...directory, id: 7 }], hasMore: false } });
    await expect(queryFolderArtworkCoverIds(3, 25)).rejects.toThrow('目录不匹配');
  });

  it('rejects another library and never loops on an unchanged page cursor', async () => {
    request.mockResolvedValueOnce({ data: { entries: [{ ...entry, libraryId: 4 }], hasMore: false } });
    await expect(queryFileLabelResults(3, 18)).rejects.toThrow('资料库');
    request.mockResolvedValueOnce({ data: { entries: [entry], hasMore: true, nextCursor: 'same' } });
    await expect(queryFileLabelResults(3, 18, 'same')).rejects.toThrow('分页');
  });
});

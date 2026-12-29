import { beforeEach, describe, expect, it, vi } from 'vitest';
const mocks = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock('@/service/request/ipcRequest', () => ({ ipcRequest: mocks.request }));
import { createLibraryTag, deleteLibraryTag, queryLibraryTags, readNodeFileLabelBadges, readNodeTags, updateLibraryTag, updateNodeTags } from './tag.api';

describe('library tag API', () => {
  beforeEach(() => { mocks.request.mockReset(); });
  it('queries a single server page with literal keyword, library and opaque cursor', async () => {
    mocks.request.mockResolvedValue({ data: { entries: [{ id: 8, libraryId: 3, name: '日语', usage: 'file_label' }], hasMore: true, nextCursor: 'later' } });
    const page = await queryLibraryTags({ libraryId: 3, keyword: ' 日语% ', usage: 'file_label', enabled: false, cursor: 'page+/=', limit: 20 });
    expect(page.nextCursor).toBe('later');
    expect(mocks.request).toHaveBeenCalledTimes(1);
    const query = new URL(mocks.request.mock.calls[0][0], 'https://example.test').searchParams;
    expect(Object.fromEntries(query)).toEqual({ libraryId: '3', keyword: '日语%', usage: 'file_label', enabled: '0', cursor: 'page+/=', limit: '20' });
  });
  it('resolves only explicit selected ids without the enabled filter and never fetches an empty ids selection', async () => {
    mocks.request.mockResolvedValue({ data: { entries: [], hasMore: false } });
    await queryLibraryTags({ libraryId: 3, usage: 'file_label', ids: [8, 10], limit: 100 });
    expect(mocks.request.mock.calls[0][0]).toContain('ids=8%2C10');
    expect(mocks.request.mock.calls[0][0]).not.toContain('enabled=');
    expect(await queryLibraryTags({ libraryId: 3, usage: 'file_label', ids: [] })).toEqual({ entries: [], hasMore: false });
    expect(mocks.request).toHaveBeenCalledTimes(1);
  });
  it('rejects cross-library results and broken continuation without silently accepting a legacy full catalog', async () => {
    mocks.request.mockResolvedValueOnce({ data: [{ id: 8 }] });
    await expect(queryLibraryTags({ libraryId: 3, usage: 'file_label' })).rejects.toThrow('分页');
    mocks.request.mockResolvedValueOnce({ data: { entries: [], hasMore: true } });
    await expect(queryLibraryTags({ libraryId: 3, usage: 'file_label' })).rejects.toThrow('分页');
    mocks.request.mockResolvedValueOnce({ data: { entries: [{ id: 8, libraryId: 4 }], hasMore: false } });
    await expect(queryLibraryTags({ libraryId: 3, usage: 'file_label' })).rejects.toThrow('资料库');
  });
  it('does not use a different ID to resolve a restored label', async () => {
    mocks.request.mockResolvedValueOnce({ data: { entries: [{ id: 7, libraryId: 3, usage: 'file_label' }], hasMore: false } });
    await expect(queryLibraryTags({ libraryId: 3, usage: 'file_label', ids: [8] })).rejects.toThrow('ID');
  });
  it('rejects retired filters and unclassified creates before dispatch', async () => {
    await expect(queryLibraryTags({ libraryId: 3, usage: 'content' } as never)).rejects.toThrow('用途');
    await expect(queryLibraryTags({ libraryId: 3, usage: 'file_label', dimension: 'language' } as never)).rejects.toThrow('筛选');
    await expect(queryLibraryTags({ libraryId: 3, usage: 'file_label', tagIds: [3] } as never)).rejects.toThrow('筛选');
    await expect(createLibraryTag(3, { name: '作者', color: '#112233' } as never)).rejects.toThrow('用途');
    await expect(readNodeTags(9, 3, 'content' as never)).rejects.toThrow('用途');
    expect(mocks.request).not.toHaveBeenCalled();
  });
  it('scopes definitions to the library and does not resubmit stale fields on enabled changes', async () => {
    mocks.request.mockResolvedValue({ data: { id: 8, libraryId: 3, usage: 'file_label' } });
    await createLibraryTag(3, { name: ' 日语 ', color: '#112233', usage: 'file_label' });
    expect(JSON.parse(mocks.request.mock.calls[0][1].body)).toEqual({ libraryId: 3, name: '日语', color: '#112233', usage: 'file_label' });
    await updateLibraryTag(3, 8, { enabled: 0 });
    expect(JSON.parse(mocks.request.mock.calls[1][1].body)).toEqual({ libraryId: 3, usage: 'file_label', enabled: 0 });
    await deleteLibraryTag(3, 8);
    expect(mocks.request.mock.calls[2]).toEqual(['/v1/tags/8?libraryId=3&usage=file_label', { method: 'DELETE' }]);
    await updateLibraryTag(3, 8, { description: null, textColor: null });
    expect(JSON.parse(mocks.request.mock.calls[3][1].body)).toEqual({ libraryId: 3, usage: 'file_label', description: '', textColor: '' });
  });
  it('shares authoritative node tag delta receipts and rejects dry-run/cross-library responses', async () => {
    const state = { nodeId: 9, libraryId: 3, parentId: 5, tagIds: [8], affectedParentIds: [5], dryRun: false };
    mocks.request.mockResolvedValueOnce({ data: state });
    expect(await readNodeTags(9, 3, 'file_label')).toEqual(state);
    mocks.request.mockResolvedValueOnce({ data: state });
    expect(await updateNodeTags(9, { libraryId: 3, addTagIds: [8], removeTagIds: [7] })).toEqual(state);
    expect(JSON.parse(mocks.request.mock.calls[1][1].body)).toEqual({ libraryId: 3, usage: 'file_label', addTagIds: [8], removeTagIds: [7] });
    mocks.request.mockResolvedValueOnce({ data: { ...state, dryRun: true } });
    await expect(updateNodeTags(9, { libraryId: 3, addTagIds: [8], removeTagIds: [] })).rejects.toThrow('预演');
    mocks.request.mockResolvedValueOnce({ data: { ...state, libraryId: 4 } });
    await expect(readNodeTags(9, 3, 'file_label')).rejects.toThrow('回执');
  });
  it('sends preview through the query flag and unwraps its rollback receipt', async () => {
    const state = { nodeId: 9, libraryId: 3, parentId: 5, tagIds: [8], affectedParentIds: [5], dryRun: true };
    mocks.request.mockResolvedValue({ data: { dryRun: true, result: state } });
    expect(await updateNodeTags(9, { libraryId: 3, addTagIds: [8], removeTagIds: [], dryRun: true })).toEqual(state);
    expect(mocks.request.mock.calls[0][0]).toBe('/v1/nodes/9/tags?dryRun=true');
    expect(JSON.parse(mocks.request.mock.calls[0][1].body)).toEqual({ libraryId: 3, usage: 'file_label', addTagIds: [8], removeTagIds: [] });
  });
  it('scopes preset definitions and rejects a content tag in a file-label page', async () => {
    const entries = [{ id: 8, libraryId: 3, name: '红色', usage: 'file_label', presetKey: 'red' }];
    mocks.request.mockResolvedValueOnce({ data: { entries, hasMore: false } });
    await expect(queryLibraryTags({ libraryId: 3, usage: 'file_label', presetsOnly: true, limit: 7 })).resolves.toMatchObject({ entries });
    expect(mocks.request.mock.calls[0][0]).toBe('/v1/tags?libraryId=3&limit=7&usage=file_label&presetsOnly=1');
    mocks.request.mockResolvedValueOnce({ data: { entries: [{ ...entries[0], usage: 'content' }], hasMore: false } });
    await expect(queryLibraryTags({ libraryId: 3, usage: 'file_label' })).rejects.toThrow('用途');
    mocks.request.mockResolvedValueOnce({ data: entries[0] });
    await createLibraryTag(3, { name: '红色', usage: 'file_label', presetKey: 'red', color: '#e34d59' });
    expect(JSON.parse(mocks.request.mock.calls[2][1].body)).toMatchObject({ libraryId: 3, usage: 'file_label', presetKey: 'red' });
  });
  it('queries badges only for specified nodes and rejects an unrelated node in the response', async () => {
    const entries = [{ nodeId: 12, tags: [{ id: 8, name: '红色', color: '#e34d59', presetKey: 'red' }] }];
    mocks.request.mockResolvedValueOnce({ data: { entries } });
    await expect(readNodeFileLabelBadges(3, [12, 13, 12])).resolves.toEqual(entries);
    expect(mocks.request.mock.calls[0][0]).toBe('/v1/nodes/file-labels?libraryId=3&nodeIds=12%2C13&usage=file_label');
    await expect(readNodeFileLabelBadges(3, [])).resolves.toEqual([]);
    mocks.request.mockResolvedValueOnce({ data: { entries } });
    await expect(readNodeFileLabelBadges(3, [13])).rejects.toThrow('有效的文件标签');
  });
  it('requires file label usage without changing the tag receipt', async () => {
    const state = { nodeId: 9, libraryId: 3, parentId: 5, tagIds: [8], affectedParentIds: [5], dryRun: false };
    mocks.request.mockResolvedValueOnce({ data: state });
    await expect(readNodeTags(9, 3, 'file_label')).resolves.toEqual(state);
    expect(mocks.request.mock.calls[0][0]).toBe('/v1/nodes/9/tags?libraryId=3&usage=file_label');
  });
});

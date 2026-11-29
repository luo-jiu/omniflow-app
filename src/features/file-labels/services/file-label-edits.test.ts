import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readNodeTags, updateNodeTags, type NodeTagState } from '@/features/tag-management/services/tag.api';
import { applyFileLabelChanges } from './file-label-edits';

vi.mock('@/features/tag-management/services/tag.api', () => ({
  readNodeTags: vi.fn(),
  updateNodeTags: vi.fn(),
}));

const reply = (nodeId: number, tagIds: number[]): NodeTagState => ({
  nodeId,
  tagIds,
  libraryId: 3,
  parentId: 2,
  affectedParentIds: [2],
  dryRun: false,
});
const now = () => true;

describe('file label changes', () => {
  beforeEach(() => { vi.resetAllMocks(); });

  it('sends only the selected file-label deltas to each node', async () => {
    const existing = { id: 5, name: '红色', color: '#e34d59' };
    const membership = [{ nodeId: 10, tags: [existing] }];
    vi.mocked(updateNodeTags).mockResolvedValueOnce(reply(10, [777]));
    vi.mocked(updateNodeTags).mockResolvedValueOnce(reply(11, [777, 6]));
    vi.mocked(readNodeTags).mockResolvedValueOnce(reply(10, []));
    await expect(applyFileLabelChanges(3, [10, 11], new Map([[5, false], [6, true]]), membership, now))
      .resolves.toEqual({ updated: [11], unresolved: [10] });
    expect(updateNodeTags).toHaveBeenCalledWith(10, { libraryId: 3, addTagIds: [6], removeTagIds: [5] });
    expect(updateNodeTags).toHaveBeenCalledWith(11, { libraryId: 3, addTagIds: [6], removeTagIds: [] });
    expect(readNodeTags).toHaveBeenCalledWith(10, 3, 'file_label');
  });

  it('uses authoritative reads to reconcile a failed PATCH without replaying it', async () => {
    vi.mocked(updateNodeTags).mockRejectedValue(new Error('connection interrupted'));
    vi.mocked(readNodeTags).mockResolvedValueOnce(reply(10, [5]));
    vi.mocked(readNodeTags).mockResolvedValueOnce(reply(11, []));
    await expect(applyFileLabelChanges(3, [10, 11], new Map([[5, true]]), [], now))
      .resolves.toEqual({ updated: [10], unresolved: [11] });
    expect(updateNodeTags).toHaveBeenCalledTimes(2);
  });

  it('stops starting writes when the account or library scope is gone', async () => {
    let current = true;
    vi.mocked(updateNodeTags).mockImplementation(async id => {
      current = false;
      return reply(id, [5]);
    });
    await applyFileLabelChanges(3, [10, 11, 12, 13, 14, 15], new Map([[5, true]]), [], () => current);
    expect(updateNodeTags).toHaveBeenCalledTimes(1);
    expect(readNodeTags).not.toHaveBeenCalled();
  });
});

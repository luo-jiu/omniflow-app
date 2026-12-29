import { describe, expect, it, vi } from 'vitest';
import { IpcRequestError } from '@/service/request/ipcRequest';
import { saveAsmrMetadata, type AsmrMetadataDraft } from './asmr-metadata-editor';
import { describeAsmrMetadataSave } from './asmr-metadata-feedback';

const published = vi.hoisted(() => vi.fn());
vi.mock('@/service/library-window-changes', () => ({
  captureLibraryWindowScope: (id: number) => 'library-' + id,
  publishLibraryWindowChange: published,
}));

const baseline: AsmrMetadataDraft = { name: '作品', sn: 'old', coverNodeId: 20 };
function dependencies(meta: Partial<AsmrMetadataDraft> = {}) {
  return {
    readNode: vi.fn(async () => ({ id: 9, libraryId: 3, parentId: 8, type: 'dir' as const, name: '作品',
      updatedAt: '2026-10-02T00:00:00.123456Z', viewMeta: JSON.stringify({
        sn: baseline.sn, coverNodeId: baseline.coverNodeId, ...meta, extra: 'fresh', tagIds: [1, 2, 4], tag: 'legacy',
      }) })),
    updateConfig: vi.fn(async () => undefined), rename: vi.fn(async () => undefined),
  };
}

describe('ASMR metadata save', () => {
  it('does not dispatch unchanged values', async () => {
    const deps = dependencies();
    expect((await saveAsmrMetadata(3, 9, baseline, baseline, deps)).status).toBe('saved');
    expect(deps.rename).not.toHaveBeenCalled();
    expect(deps.updateConfig).not.toHaveBeenCalled();
  });
  it('preserves unrelated fields with a compare-and-set without resubmitting retired projections', async () => {
    const deps = dependencies({ coverNodeId: 21 });
    expect((await saveAsmrMetadata(3, 9, baseline, { ...baseline, sn: 'new' }, deps)).status).toBe('saved');
    expect(deps.updateConfig).toHaveBeenCalledWith({ id: 9, libraryId: 3,
      expectedUpdatedAt: '2026-10-02T00:00:00.123456Z', viewMeta: JSON.stringify({ sn: 'new', coverNodeId: 21, extra: 'fresh' }) });
    expect(deps.rename).not.toHaveBeenCalled();
  });
  it('preserves numeric source text even for large nested plugin values', async () => {
    const deps = dependencies();
    const viewMeta = '{"plugin":{"id":9007199254740993,"weights":[1.00000000000001,0.01]},"tag":"retired"}';
    deps.readNode.mockResolvedValue({ ...await deps.readNode(), viewMeta });
    await saveAsmrMetadata(3, 9, { ...baseline, sn: '' }, { ...baseline, sn: 'S1' }, deps);
    expect(deps.updateConfig).toHaveBeenCalledWith(expect.objectContaining({
      viewMeta: '{"plugin":{"id":9007199254740993,"weights":[1.00000000000001,0.01]},"sn":"S1"}',
    }));
  });
  it('saves name and cover independently and confirms each operation in English', async () => {
    const name = dependencies();
    const nameResult = await saveAsmrMetadata(3, 9, baseline, { ...baseline, name: '中文作品' }, name);
    expect(nameResult).toMatchObject({ status: 'saved', savedFields: ['name'], baseline: { name: '中文作品' } });
    expect(name.rename).toHaveBeenCalledWith({ id: 9, libraryId: 3, name: '中文作品' });
    expect(name.updateConfig).not.toHaveBeenCalled();
    expect(describeAsmrMetadataSave(nameResult, 'en-US')).toBe('ASMR collection updated.');

    const cover = dependencies();
    const coverResult = await saveAsmrMetadata(3, 9, baseline, { ...baseline, coverNodeId: 22 }, cover);
    expect(coverResult).toMatchObject({ status: 'saved', savedFields: ['cover'], baseline: { coverNodeId: 22 } });
    expect(cover.updateConfig).toHaveBeenCalledWith(expect.objectContaining({ id: 9, viewMeta: expect.stringContaining('"coverNodeId":22') }));
    expect(cover.rename).not.toHaveBeenCalled();
    expect(describeAsmrMetadataSave(coverResult, 'en-US')).toBe('ASMR collection updated.');
  });
  it('keeps committed stages when a later stage is rejected and retries only the remaining delta', async () => {
    const deps = dependencies();
    deps.updateConfig.mockResolvedValueOnce(undefined).mockRejectedValueOnce(new IpcRequestError('封面已变化', 409));
    const desired = { ...baseline, sn: 'new', coverNodeId: 24 };
    published.mockClear();
    const partial = await saveAsmrMetadata(3, 9, baseline, desired, deps);
    expect(published).toHaveBeenCalledWith('library-3', { kind: 'metadata', nodeId: 9 });
    expect(partial).toMatchObject({ status: 'partial', savedFields: ['serialNumber'], baseline: { sn: 'new' } });
    expect(describeAsmrMetadataSave(partial, 'zh-CN')).toContain('SN');
    deps.readNode.mockResolvedValueOnce({ ...await deps.readNode(), viewMeta: JSON.stringify({ sn: 'new', coverNodeId: 20, extra: 'newer' }) });
    expect(await saveAsmrMetadata(3, 9, partial.baseline, desired, deps)).toMatchObject({
      status: 'saved', savedFields: ['cover'], baseline: desired,
    });
    expect(deps.updateConfig).toHaveBeenCalledTimes(3);
    expect(deps.updateConfig).toHaveBeenLastCalledWith(expect.objectContaining({
      viewMeta: JSON.stringify({ sn: 'new', coverNodeId: 24, extra: 'newer' }),
    }));
  });
  it('protects a peer edit through repeated saves and keeps other edits pending', async () => {
    const deps = dependencies({ sn: 'FIRST' });
    const desired = { sn: 'SECOND', name: '改名', coverNodeId: 22 };
    published.mockClear();
    const first = await saveAsmrMetadata(3, 9, baseline, desired, deps);
    expect(first).toMatchObject({ status: 'failed', baseline, savedFields: [], conflict: { field: 'serialNumber', latest: 'FIRST' } });
    expect(describeAsmrMetadataSave(first, 'zh-CN')).toContain('SN已更改为“FIRST”');
    expect(describeAsmrMetadataSave(first, 'en-US')).toContain('Serial number changed to “FIRST”');
    expect(await saveAsmrMetadata(3, 9, first.baseline, desired, deps)).toEqual(first);
    expect(deps.updateConfig).not.toHaveBeenCalled();
    expect(deps.rename).not.toHaveBeenCalled();
    expect(published).not.toHaveBeenCalled();
  });
  it('does not clear a new cover, including after saving a serial number', async () => {
    const deps = dependencies({ coverNodeId: 21 });
    const desired = { ...baseline, sn: 'new', coverNodeId: null };
    const partial = await saveAsmrMetadata(3, 9, baseline, desired, deps);
    expect(partial).toMatchObject({
      status: 'partial', baseline: { ...baseline, sn: 'new' },
      savedFields: ['serialNumber'], conflict: { field: 'cover', latest: 21 },
    });
    expect(describeAsmrMetadataSave(partial, 'zh-CN')).toContain('已保存 SN。封面已更改为“21”');
    expect(describeAsmrMetadataSave(partial, 'en-US')).toContain('Serial number saved. Cover changed to “21”');
    expect((await saveAsmrMetadata(3, 9, partial.baseline, desired, deps)).conflict).toEqual(partial.conflict);
    expect(deps.updateConfig).toHaveBeenCalledOnce();
  });
  it('distinguishes a cleared value from an identical concurrent edit', async () => {
    const deps = dependencies({ sn: '', coverNodeId: null });
    const result = await saveAsmrMetadata(3, 9, baseline, { ...baseline, coverNodeId: 22 }, deps);
    expect(result.conflict).toEqual({ field: 'cover', latest: null });
    expect(describeAsmrMetadataSave(result, 'zh-CN')).toContain('封面已被清除');
    expect(describeAsmrMetadataSave(result, 'en-US')).toContain('Cover was cleared');
    const cleared = { ...baseline, sn: '', coverNodeId: null };
    expect(await saveAsmrMetadata(3, 9, baseline, cleared, deps)).toMatchObject({
      status: 'saved', baseline: cleared, savedFields: [],
    });
    expect(deps.updateConfig).not.toHaveBeenCalled();
  });
  it('keeps a confirmed cover on rename failure and preserves the peer serial number', async () => {
    const deps = dependencies({ sn: 'peer' });
    deps.rename.mockRejectedValueOnce(new IpcRequestError('Duplicate name', 409));
    const desired = { ...baseline, coverNodeId: 22, name: 'Taken' };
    const partial = await saveAsmrMetadata(3, 9, baseline, desired, deps);
    expect(partial).toMatchObject({ status: 'partial', savedFields: ['cover'], baseline: { ...baseline, coverNodeId: 22 } });
    expect(deps.updateConfig).toHaveBeenCalledWith(expect.objectContaining({
      viewMeta: JSON.stringify({ sn: 'peer', coverNodeId: 22, extra: 'fresh' }),
    }));
    expect(await saveAsmrMetadata(3, 9, partial.baseline, { ...desired, name: 'Free' }, deps))
      .toMatchObject({ status: 'saved', savedFields: ['name'] });
    expect(deps.updateConfig).toHaveBeenCalledOnce();
  });
  it('reports uncertain writes without proceeding to later stages', async () => {
    const deps = dependencies();
    deps.updateConfig.mockRejectedValue(new Error('connection lost'));
    const result = await saveAsmrMetadata(3, 9, baseline, { ...baseline, sn: 'new', name: '新作品' }, deps);
    expect(result.status).toBe('unknown');
    expect(describeAsmrMetadataSave(result, 'en-US')).toContain('Reopen the collection to check before retrying.');
    expect(deps.rename).not.toHaveBeenCalled();
  });
  it('stops on stale revisions', async () => {
    const deps = dependencies();
    deps.updateConfig.mockRejectedValue(new IpcRequestError('配置已变化', 409));
    const result = await saveAsmrMetadata(3, 9, baseline, { ...baseline, sn: 'new', name: '新作品' }, deps);
    expect(result.status).toBe('failed');
    expect(describeAsmrMetadataSave(result, 'zh-CN')).toContain('发生冲突');
    expect(describeAsmrMetadataSave(result, 'en-US')).toContain('conflicted');
    expect(deps.rename).not.toHaveBeenCalled();
  });
  it('does not continue writing after the editor target is invalidated', async () => {
    const deps = dependencies();
    const assertCurrent = vi.fn().mockImplementationOnce(() => undefined).mockImplementationOnce(() => undefined)
      .mockImplementation(() => { throw new Error('target changed'); });
    const result = await saveAsmrMetadata(3, 9, baseline, { ...baseline, sn: 'new', name: '新作品' }, { ...deps, assertCurrent });
    expect(result.status).toBe('partial');
    expect(deps.updateConfig).toHaveBeenCalledOnce();
    expect(deps.rename).not.toHaveBeenCalled();
  });
});

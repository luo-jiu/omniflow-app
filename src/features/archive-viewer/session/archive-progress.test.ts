import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ApiResponseError } from '@/service/request/api-error';
import { openArchiveProgress } from './archive-progress';

const fixture = vi.hoisted(() => ({ read: vi.fn(), write: vi.fn(), user: 42, current: true }));
vi.mock('@/features/file-explorer/services/file.api', () => ({
  fetchNodeDetailById: fixture.read, updateNodeConfig: fixture.write,
}));
vi.mock('@/utils/auth', () => ({ auth: { getUserInfo: () => ({ id: fixture.user }) } }));

const version = (v: number) => '2026-12-26T02:15:00.00000' + v + 'Z';
function node(v: number, viewMeta = '{}') {
  return { id: 88, libraryId: 5, type: 'dir', archiveMode: 1, updatedAt: version(v), viewMeta };
}
const scroll = { anchorCardId: 91, anchorOffsetRatio: 0.2, scrollTop: 214, scrollRatio: 0.34, updatedAt: version(4) };
const open = (kind: 'ASMR' | 'COMIC') => openArchiveProgress(kind, 5, 88, 'user:42', () => fixture.current);
afterEach(() => vi.unstubAllGlobals());
beforeEach(() => {
  vi.stubGlobal('localStorage', {});
  fixture.read.mockReset();
  fixture.write.mockReset().mockResolvedValue(undefined);
  fixture.current = true;
  fixture.user = 42;
});

it.each([
  ['ASMR', 'asmrArchiveReader', 'asmr_archive_reader'],
  ['COMIC', 'comicArchiveReader', 'comic_archive_reader'],
] as const)('%s shares the opening read, retries a conflict once, and preserves fresh cover and exact plugin numbers', async (kind, key, legacy) => {
  const raw = `{"plugin":{"id":9007199254740993,"weights":[1.000000000000001,1.3e+15]},"coverNodeId":92,"sn":"new",
    "tagIds":[4],"tag":"old","__omniflow_viewer_state_v1":{"${legacy}":{"oldField":42,"scrollTop":52},"other":1},
    "__omniflowViewerStateV1":{"plugin":{"nested":9999999999999999999}}}`;
  fixture.read.mockResolvedValueOnce(node(1, `{"coverNodeId":75,"__omniflow_viewer_state_v1":{"${legacy}":{"scrollTop":12}}}`))
    .mockResolvedValueOnce(node(2, raw))
    .mockResolvedValueOnce(node(3, '{"coverNodeId":100}'));
  fixture.write.mockRejectedValueOnce(new ApiResponseError('conflict', 409));
  const archive = open(kind);
  const restoring = archive.restore();
  const saving = archive.save(scroll);
  expect(fixture.read).toHaveBeenCalledTimes(1);
  expect(await restoring).toMatchObject({ scrollTop: 12 });
  expect(await saving).toBe(true);
  expect(fixture.read).toHaveBeenCalledTimes(2);
  expect(fixture.write.mock.calls[0][0]).toMatchObject({ libraryId: 5, id: 88, expectedUpdatedAt: version(1) });
  const updated = fixture.write.mock.calls[1][0];
  expect(updated).toMatchObject({ libraryId: 5, id: 88, expectedUpdatedAt: version(2) });
  expect(updated.viewMeta).toContain('"id":9007199254740993,"weights":[1.000000000000001,1.3e+15]');
  expect(updated.viewMeta).toContain('"nested":9999999999999999999');
  expect(updated.viewMeta).not.toContain('"tag');
  expect(JSON.parse(updated.viewMeta)).toMatchObject({
    coverNodeId: 92, sn: 'new', __omniflowViewerStateV1: { [key]: { oldField: 42, ...scroll }, other: 1 },
  });

  await archive.save({ ...scroll, scrollTop: 305 });
  expect(fixture.read).toHaveBeenCalledTimes(3);
  expect(fixture.write.mock.calls[2][0]).toMatchObject({
    expectedUpdatedAt: version(3), viewMeta: expect.stringContaining('"coverNodeId":100'),
  });
});

it.each([
  { id: 2 }, { type: 'file' }, { libraryId: 7 }, { archiveMode: 0 }, { archiveMode: undefined }, { builtInType: 'VIDEO' },
  { updatedAt: '' }, { viewMeta: '[1,2]' }, { viewMeta: '{"plugin":' },
  { viewMeta: '{"__omniflowViewerStateV1":42}' },
])('refuses to overwrite metadata if identity, version or payload is unsafe %o', async (patch) => {
  fixture.read.mockResolvedValueOnce({ ...node(1), ...patch });
  await expect(open('COMIC').save(scroll)).rejects.toThrow();
  expect(fixture.write).not.toHaveBeenCalled();
});

it('ignores a late response after account or folder change', async () => {
  fixture.read.mockResolvedValue(node(1));
  const pending = open('ASMR').save(scroll);
  fixture.user = 19;
  expect(await pending).toBe(false);
  fixture.user = 42;
  const late = open('COMIC').save(scroll);
  fixture.current = false;
  expect(await late).toBe(false);
  expect(fixture.write).not.toHaveBeenCalled();
});

it.each([[409, 2], [403, 1], [500, 1]])('bounds retries for HTTP %i', async (code, calls) => {
  fixture.read.mockResolvedValue(node(1));
  fixture.write.mockRejectedValue(new ApiResponseError('failed', code));
  await expect(open('ASMR').save(scroll)).rejects.toThrow('failed');
  expect(fixture.read).toHaveBeenCalledTimes(calls);
  expect(fixture.write).toHaveBeenCalledTimes(calls);
});

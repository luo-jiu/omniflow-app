import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { destinationFolderCreator } from './destination-folder';
import { subscribeLibraryNodesMutated } from './node-mutation-events';
import { fetchArchiveCardsPage, updateNodeFileContent } from './file.api';

const mocks = vi.hoisted(() => ({ fetch: vi.fn(), capture: vi.fn(), publish: vi.fn(), clear: vi.fn(), dispatch: vi.fn() }));
vi.mock('@/config/api', () => ({ API_CONFIG: { BASE_URL: 'https://fixture.invalid/api' } }));
vi.mock('@/utils/auth', () => ({ auth: { getToken: () => null, getUsername: () => null } }));
vi.mock('@/utils/runtimeLogger', () => ({ runtimeLogger: { debug: vi.fn(), error: vi.fn() } }));
vi.mock('@/service/auth-session-release', () => ({ clearAuthSessionAndDisposeWorkspaces: mocks.clear }));
vi.mock('@/service/library-window-changes', () => ({
  captureLibraryWindowScope: mocks.capture, publishLibraryWindowChange: mocks.publish,
}));

const input = {
  nodeId: 9, libraryId: 3, content: '文🍃', expectedStorageKey: 'old', contentType: 'text/plain', verifyTextSave: true,
};
const saved = {
  id: 9, libraryId: 3, name: 'file', type: 'file', parentId: 20, mimeType: 'text/plain', fileSize: 7,
  storageKey: 'new', storageProvider: 'store', storageBucket: 'bucket',
};
const ok = { code: '0', data: saved };

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal('window', { electronAPI: { fetch: mocks.fetch }, dispatchEvent: mocks.dispatch });
  mocks.capture.mockReturnValue('original');
});
afterEach(() => vi.unstubAllGlobals());

it.each([
  { content: input.content, fileSize: 7 },
  { content: '', fileSize: 0 },
  { content: '', fileSize: undefined },
])('publishes once after a matching UTF-8 save ($fileSize bytes)', async ({ content, fileSize }) => {
  mocks.fetch.mockResolvedValue({ status: 200, body: { code: '0', data: { ...saved, fileSize } } });
  await expect(updateNodeFileContent({ ...input, content })).resolves.toMatchObject({ id: 9, storageKey: 'new' });
  expect(mocks.fetch).toHaveBeenCalledOnce();
  const [url, options] = mocks.fetch.mock.calls[0];
  expect(url).toBe('https://fixture.invalid/api/v1/nodes/9/content/conditional');
  expect(options).toMatchObject({ method: 'PUT', redirect: 'error' });
  expect(JSON.parse(options.body)).toEqual({ libraryId: 3, content, contentType: 'text/plain', expectedStorageKey: 'old' });
  expect(mocks.publish.mock.calls).toEqual([['original', { kind: 'content', nodeId: 9 }]]);
});

it.each([
  null, {}, [], { ...saved, id: 400 }, { ...saved, id: '9' }, { ...saved, libraryId: 4 },
  { ...saved, name: undefined }, { ...saved, parentId: undefined }, { ...saved, parentId: 0 },
  { ...saved, type: 'dir' }, { ...saved, type: undefined }, { ...saved, storageKey: ' ' },
  { ...saved, storageKey: 'old' }, { ...saved, storageProvider: undefined }, { ...saved, storageBucket: '' },
  { ...saved, storageBucketInferred: true }, { ...saved, mimeType: undefined }, { ...saved, fileSize: 3 },
  { ...saved, fileSize: '7' }, { ...saved, fileSize: undefined }, { dryRun: true, result: saved },
])('rejects an unverified receipt before coercion or notification %#', async data => {
  mocks.fetch.mockResolvedValue({ status: 200, body: { code: '0', data } });
  await expect(updateNodeFileContent(input)).rejects.toThrow();
  expect(mocks.fetch).toHaveBeenCalledOnce();
  expect(mocks.publish).not.toHaveBeenCalled();
});

it.each([
  { status: 200, body: { data: saved } }, { status: 200, body: { ...ok, code: '1', success: true } },
  { status: 200, body: { ...ok, success: false } }, { status: 500, body: ok }, { status: 302, body: ok },
  { status: 200, body: { ...ok, dryRun: true } },
  { status: 200, body: ok, headers: { 'X-Omniflow-Dry-Run': ['true'] } },
])('requires an actual committed response even with a valid-looking node %#', async response => {
  mocks.fetch.mockResolvedValue(response);
  await expect(updateNodeFileContent(input)).rejects.toThrow();
  expect(mocks.fetch).toHaveBeenCalledOnce();
  expect(mocks.publish).not.toHaveBeenCalled();
});

it.each([401, 409, 423, 500])('keeps existing HTTP %i handling', async status => {
  const code = status === 500 ? 'B000001' : status === 423 ? 'LIBRARY_LOCKED' : 'A000001';
  mocks.fetch.mockResolvedValue({ status, body: { code, data: null } });
  await expect(updateNodeFileContent(input)).rejects.toMatchObject({ status });
  expect(mocks.fetch).toHaveBeenCalledOnce();
  expect(mocks.clear).toHaveBeenCalledTimes(status === 401 ? 1 : 0);
  expect(mocks.dispatch).toHaveBeenCalledTimes(status === 423 ? 1 : 0);
  expect(mocks.publish).not.toHaveBeenCalled();
});

it('does not fall back to an unconditional write if an editor loses its version condition', async () => {
  await expect(updateNodeFileContent({ ...input, expectedStorageKey: undefined })).rejects.toThrow();
  expect(mocks.fetch).not.toHaveBeenCalled();
});

it.each(['old', undefined])('leaves other content writes unchanged with condition %s', async expectedStorageKey => {
  mocks.fetch.mockResolvedValue({ status: 200, body: { data: { id: 9 } } });
  await expect(updateNodeFileContent({ ...input, verifyTextSave: undefined, expectedStorageKey })).resolves.toMatchObject({ id: 9 });
  const [url, options] = mocks.fetch.mock.calls[0];
  expect(url).toBe('https://fixture.invalid/api/v1/nodes/9/content' + (expectedStorageKey ? '/conditional' : ''));
  expect(options).not.toHaveProperty('redirect');
  expect(mocks.publish).toHaveBeenCalledOnce();
});

it('creates a destination directory strictly under the selected parent and publishes it immediately', async () => {
  expect(destinationFolderCreator(null, 'fixture')).toBeUndefined();
  const changed = vi.fn();
  const unsubscribe = subscribeLibraryNodesMutated(changed);
  const create = destinationFolderCreator('user', 'fixture')!;
  const receipt = { id: 81, parentId: 80, libraryId: 8, name: 'Archive', type: 0 };
  try {
    mocks.fetch.mockResolvedValueOnce({ status: 200, body: { code: '0', data: receipt } });
    await expect(create(8, 80, 'Archive')).resolves.toBe(81);
    const [url, options] = mocks.fetch.mock.calls[0];
    expect(url).toBe('https://fixture.invalid/api/v1/nodes');
    expect(options.method).toBe('POST');
    expect(JSON.parse(options.body)).toEqual({
      libraryId: 8, parentId: 80, name: 'Archive', type: 0, strictParent: true, conflictPolicy: 'error',
    });
    expect(mocks.capture).toHaveBeenCalledWith(8);
    expect(mocks.publish.mock.calls).toEqual([['original', { kind: 'tree' }]]);
    expect(changed).toHaveBeenCalledWith({
      accountScope: 'user', backendScope: 'fixture', libraryId: 8, nodeId: 81, parentId: 80, affectedParentIds: [80],
    });
    for (const invalid of [{ parentId: 1 }, { libraryId: 9 }, { type: 1 }, { id: 0 }, { id: 80 }]) {
      mocks.fetch.mockResolvedValueOnce({ status: 200, body: { code: '0', data: { ...receipt, ...invalid } } });
      await expect(create(8, 80, 'Archive')).rejects.toThrow();
    }
    expect(changed).toHaveBeenCalledOnce();
  } finally {
    unsubscribe();
  }
});

it('gets independent ASMR facts in the archive page without probing individual units', async () => {
  mocks.fetch.mockResolvedValue({ status: 200, body: { code: '0', data: { items: [
    { id: 31, name: '海岸', trackCount: 6, durationSeconds: 3240 },
    { id: 32, name: '夜风', track_count: 2 },
    { id: 33, name: '落雨' },
  ], total: 3 } } });
  const page = await fetchArchiveCardsPage({ nodeId: 9, libraryId: 3, builtInType: 'ASMR' });
  expect(page.items.map(item => [item.trackCount, item.durationSeconds])).toEqual([
    [6, 3240], [2, undefined], [undefined, undefined],
  ]);
  expect(mocks.fetch).toHaveBeenCalledOnce();
});

it.each([
  ['COMIC', { cardKind: 'collection', chapterCount: 124, previewCoverNodeIds: [501, 502] }],
  ['COMIC', { cardKind: 'media', pageCount: 163, chapterIndex: 122 }],
  ['GALLERY', { cardKind: 'collection', albumCount: 2, coverNodeId: 90, coverNode: {
    id: 90, type: 'file', ext: 'heic', mimeType: 'image/heic', name: 'Fog', fileSize: 200,
  } }],
  ['GALLERY', { cardKind: 'media', imageCount: 7, videoCount: 1 }],
  ['GALLERY', { cardKind: 'media', imageCount: 0, videoCount: 0 }],
  ['VIDEO', { cardKind: 'collection', episodeCount: 123, previewItems: [{ mediaNodeId: 91, coverNodeId: 92 }] }],
  ['VIDEO', { cardKind: 'collection', previewItems: [] }],
  ['VIDEO', { cardKind: 'media', mediaNodeId: 91, durationSeconds: 320.75 }],
  ['AUDIO', { cardKind: 'media', mediaNodeId: 92, mediaFileName: 'Rain - Green.flac', durationSeconds: 123 }],
] as const)('keeps %s facts and cover candidates on the requested page %#', async (builtInType, facts) => {
  const item = { id: 10, name: 'Sample', ...facts };
  const data = { items: [item], total: 31, offset: 24, limit: 1, hasMore: true };
  mocks.fetch.mockResolvedValue({ status: 200, body: { code: '0', data } });
  const page = await fetchArchiveCardsPage({ nodeId: 9, libraryId: 3, builtInType, offset: 24, limit: 1 });
  expect(page).toMatchObject(data);
  expect(mocks.fetch).toHaveBeenCalledOnce();
  expect(mocks.fetch.mock.calls[0][0]).toContain('/nodes/9/archive/cards?libraryId=3&builtInType=' + builtInType + '&offset=24&limit=1');
});

it('does not reinterpret missing or malformed archive counts as zero or accept another cover', async () => {
  mocks.fetch.mockResolvedValue({ status: 200, body: { code: '0', data: { items: [
    { id: 10, name: 'Group', albumCount: -1, imageCount: false, videoCount: '', coverNodeId: 3,
      coverNode: { id: 4, type: 'file', name: 'Different' } },
    { id: 11, name: 'Other', chapterCount: 1.5, chapterIndex: 0, pageCount: null },
  ] } } });
  const { items } = await fetchArchiveCardsPage({ nodeId: 9, libraryId: 3, builtInType: 'GALLERY' });
  expect(items[0]).toMatchObject({ albumCount: undefined, imageCount: undefined, videoCount: undefined, coverNode: undefined });
  expect(items[1]).toMatchObject({ chapterCount: undefined, chapterIndex: undefined, pageCount: undefined });
});

import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ApiResponseError } from '@/service/request/api-error';
import { listCollectorFolders, listCollectorLibraries, locateCollectedImage, resolveCollectorLocation } from './catalog';
import { createCollection } from './collection';

const mocks = vi.hoisted(() => ({
  request: vi.fn(), status: vi.fn(), edits: vi.fn(), locate: vi.fn(), navigate: vi.fn(),
  token: 'fixture', user: 9, config: { BASE_URL: 'https://fixture.invalid' },
}));
vi.mock('./upload', () => ({}));
vi.mock('@/config/api', () => ({ API_CONFIG: mocks.config }));
vi.mock('@/utils/auth', () => ({
  auth: { getToken: () => mocks.token, getUsername: () => 'fixture', getUserInfo: () => ({ id: mocks.user }) },
}));
vi.mock('@/service/request/ipcRequest', () => ({ ipcRequest: mocks.request }));
vi.mock('@/service/library-access.api', () => ({ libraryAccessApi: { status: mocks.status } }));
vi.mock('@/service/library-window-changes', () => ({}));
vi.mock('@/modules/upload-center/services/upload-direct', () => ({}));
vi.mock('@/features/file-explorer/services/tree-locate', () => ({ locateNodeInDirectoryTree: mocks.locate }));
vi.mock('@/features/file-viewer/services/local-text-edits', () => ({ confirmLocalEdits: mocks.edits }));

const library = { id: 12, name: 'Sample', accessLocked: false, userId: 9 };
const target = { libraryId: 12, parentId: 27 };
const root = { libraryId: 12, id: 10, parentId: 0, name: 'Root', type: 'dir', archiveMode: 0, path: '/' };
const parent = { ...root, id: 20, parentId: 10, name: 'Art', path: '/Art' };
const folder = { ...parent, id: 27, parentId: 20, name: 'Blue', path: '/Art/Blue' };
const file = { ...folder, id: 30, parentId: 27, type: 'file', name: 'A', ext: 'png', path: '/Art/Blue/A.png' };
const here = { ...target, libraryName: 'Sample', path: '/Art/Blue' };

function serve(nodes = [root, parent, folder, file], summary = library) {
  mocks.request.mockImplementation(async (path, options) => {
    if (path === '/v1/libraries/12' && options.method === 'GET') return { data: summary };
    if (path !== '/v1/nodes/metadata/query' || options.method !== 'POST') throw new Error('Unexpected request');
    const query = JSON.parse(options.body);
    const entries = query.mode === 'node' ? nodes.filter(item => item.id === query.nodeId)
      : nodes.filter(item => item.parentId === (query.parentId ?? root.id) && (!query.nodeType || item.type === query.nodeType));
    return { data: { root, entries, hasMore: false } };
  });
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal('localStorage', { getItem: () => null });
  vi.stubGlobal('window', { location: { hash: '#/libraries/12?source=test' } });
  mocks.user = 9;
  mocks.token = 'fixture';
  mocks.config.BASE_URL = 'https://fixture.invalid';
  mocks.edits.mockResolvedValue(true);
  mocks.status.mockResolvedValue({ accessLocked: false, unlocked: true });
  serve();
});

afterEach(() => vi.unstubAllGlobals());

it('lists only owned, unprotected libraries and advances past hidden rows', async () => {
  const items = Array.from({ length: 50 }, (_, index) => ({ ...library, id: index + 11, accessLocked: index !== 1 }));
  mocks.request.mockResolvedValueOnce({ data: { items } });
  expect(await listCollectorLibraries(10)).toEqual({ libraries: [{ id: 12, name: 'Sample' }], next: 12 });
  mocks.request.mockResolvedValueOnce({ data: { items: [
    { ...library, id: 61, userId: 8 }, { ...library, id: 62, accessLocked: undefined }, { ...library, id: 63, delFlag: 1 },
  ] } });
  expect(await listCollectorLibraries(60)).toEqual({ libraries: [] });
  expect(mocks.request).toHaveBeenCalledWith('/v1/libraries/scroll?lastId=60&size=50', { method: 'GET' });
  expect(mocks.status).not.toHaveBeenCalled();
});

it('paginates across fully protected pages without exposing their IDs or missing the next available library', async () => {
  const items = Array.from({ length: 403 }, (_, i) => ({
    ...library, id: 10 + i, starred: i % 2 === 0, accessLocked: i >= 1 && i <= 400,
  }));
  mocks.request.mockImplementation(async (path: string) => {
    const params = new URLSearchParams(path.split('?')[1]);
    const lastId = Number(params.get('lastId'));
    const size = Number(params.get('size'));
    const rows = items.filter(item => item.id > lastId).slice(0, size);
    return { data: { items: rows, hasMore: rows.length === size } };
  });
  const first = await listCollectorLibraries();
  expect(first).toEqual({ libraries: [{ id: 10, name: 'Sample' }], next: 10 });
  const next = await listCollectorLibraries(first.next);
  expect(next).toEqual({ libraries: [{ id: 411, name: 'Sample' }, { id: 412, name: 'Sample' }] });
  expect(mocks.request).toHaveBeenCalledTimes(10);
});

it('stops a non-advancing library page instead of following a stale cursor', async () => {
  mocks.request.mockResolvedValueOnce({ data: { items: [library] } });
  await expect(listCollectorLibraries(library.id)).rejects.toMatchObject({ code: 'catalogUnavailable' });
  expect(mocks.request).toHaveBeenCalledTimes(1);
});

it('checks the root ID as an existing node without opening or repairing a workspace', async () => {
  const expected = { libraryId: 12, libraryName: 'Sample', parentId: 10, path: '/' };
  const dtRoot = { ...root, builtInType: 'DEF', fileSize: 0 };
  mocks.request.mockResolvedValueOnce({ data: library })
    .mockResolvedValueOnce({ data: { root: dtRoot, entries: [dtRoot], hasMore: false } });
  expect(await resolveCollectorLocation({ libraryId: 12, parentId: 10 })).toEqual(expected);
  expect(mocks.request.mock.calls.map(([path]) => path)).toEqual(['/v1/libraries/12', '/v1/nodes/metadata/query']);
  expect(JSON.parse(mocks.request.mock.calls[1][1].body)).toEqual({ mode: 'node', libraryId: 12, nodeId: 10, limit: 1 });
});

it('reads the selected path, its ancestors and one child page, without walking unrelated subtrees', async () => {
  const page = await listCollectorFolders(12, 27, 'a1');
  expect(page).toEqual({ location: here, folders: [] });
  expect(mocks.request.mock.calls.slice(1).map(([, options]) => JSON.parse(options.body))).toEqual([
    { libraryId: 12, mode: 'node', nodeId: 27, limit: 1 },
    { libraryId: 12, mode: 'node', nodeId: 20, limit: 1 },
    { libraryId: 12, mode: 'children', parentId: 27, nodeType: 'dir', cursor: 'a1', limit: 50 },
  ]);
});

it('uses a single read-only root page and projects only IDs and names of valid drop targets', async () => {
  const entries = [
    { ...parent, storageKey: 'private', viewMeta: 'not exported' },
    { ...parent, id: 21, archiveMode: 1 }, { ...parent, id: 22, archiveMode: undefined },
    { ...parent, id: 23, path: undefined }, { ...parent, id: 24, type: 'file' },
  ];
  mocks.request.mockResolvedValueOnce({ data: library })
    .mockResolvedValueOnce({ data: { root, entries, hasMore: true, nextCursor: 'second' } });
  expect(await listCollectorFolders(12, undefined, 'first')).toEqual({
    location: { libraryId: 12, libraryName: 'Sample', parentId: 10, path: '/' },
    folders: [{ id: 20, name: 'Art' }], next: 'second',
  });
  expect(mocks.request).toHaveBeenCalledTimes(2);
  expect(mocks.request.mock.calls[1][0]).toBe('/v1/nodes/metadata/query');
  expect(JSON.parse(mocks.request.mock.calls[1][1].body)).toEqual({
    mode: 'children', libraryId: 12, nodeType: 'dir', cursor: 'first', limit: 50,
  });
  expect(mocks.status).toHaveBeenCalledWith(12, 'picker-target');
});

it('returns a single mixed page through the collection in ID order with only public row fields', async () => {
  const bridge = { bind: vi.fn(), onRequest: vi.fn(), reply: vi.fn(), stageDroppedImage: vi.fn(), cancelRead: vi.fn() };
  const collection = createCollection(bridge, () => true, () => mocks.navigate);
  const entries = [
    { ...file, id: 11, parentId: 10, name: 'Sketch.PNG', path: '/Sketch.PNG', storageKey: 'private', fileSize: 10 },
    { ...parent, builtInType: 'COMIC', viewMeta: 'private' },
    { ...file, id: 21, parentId: 10, name: 'Notes', ext: 'txt', path: '/Notes.txt', mimeType: 'text/plain' },
    { ...file, id: 22, parentId: 10, name: 'Cover', ext: '', path: '/Cover', mimeType: 'image/png' },
  ];
  mocks.request.mockResolvedValueOnce({ data: library })
    .mockResolvedValueOnce({ data: { root, entries, hasMore: true, nextCursor: 'page_2' } });
  const page = await collection.handle('fixture', { action: 'folders', libraryId: 12, cursor: 'page_1', includeFiles: true });
  expect(page).toStrictEqual({
    ok: true, location: { libraryId: 12, libraryName: 'Sample', parentId: 10, path: '/' }, next: 'page_2',
    entries: [
      { type: 'file', name: 'Sketch.PNG', icon: 'image' },
      { type: 'dir', id: 20, name: 'Art', icon: 'folder-comic' },
      { type: 'file', name: 'Notes.txt', icon: 'file-text' },
      { type: 'file', name: 'Cover', icon: 'image' },
    ],
  });
  expect(mocks.request).toHaveBeenCalledTimes(2);
  expect(JSON.parse(mocks.request.mock.calls[1][1].body)).toEqual({
    mode: 'children', libraryId: 12, cursor: 'page_1', limit: 50,
  });
  expect(mocks.status).toHaveBeenCalledWith(12, 'picker-target');
  expect(await collection.handle('fixture', { action: 'folders', libraryId: 12, parentId: 27 }))
    .toStrictEqual({ ok: true, location: here, folders: [] });
  expect(bridge.stageDroppedImage).not.toHaveBeenCalled();
  collection.dispose();
});

it('uses the verified parent for icons, hides suffixes only for display and never treats files as targets', async () => {
  vi.stubGlobal('localStorage', { getItem: () => 'false' });
  const comic = { ...folder, builtInType: 'COMIC' };
  const note = { ...file, name: 'Notes', ext: 'txt', path: '/Art/Blue/Notes.txt', parentBuiltInType: 'DEF' };
  serve([root, parent, comic, note, { ...note, id: 31, path: '/Art/Blue/Notes' }]);
  expect(await listCollectorFolders(12, 27, undefined, true)).toEqual({
    location: here, entries: [{ type: 'file', name: 'Notes', icon: 'warning' }],
  });
  expect(mocks.request).toHaveBeenCalledTimes(4);
  await expect(resolveCollectorLocation({ ...target, parentId: note.id })).rejects.toMatchObject({ code: 'targetInvalid' });
  serve([root, { ...parent, archiveMode: 1 }, comic, note]);
  await expect(listCollectorFolders(12, 27, undefined, true)).rejects.toMatchObject({ code: 'targetInvalid' });
});

it('continues after an entirely filtered page including invalid file names, paths and archive flags', async () => {
  const row = { ...file, parentId: 10, path: '/A.png' };
  const entries = [
    { ...parent, archiveMode: 1 }, { ...parent, id: 21, name: 'A\u202e', path: '/A\u202e' },
    { ...row, id: 30, path: undefined }, { ...row, id: 31, path: '/Other/A.png' },
    { ...row, id: 32, archiveMode: undefined }, { ...row, id: 33, archiveMode: 1 },
    { ...row, id: 34, name: 'A/B', path: '/A/B.png' }, { ...row, id: 35, path: '/A.jpg' },
    { ...row, id: 36, ext: 'a\u2028', path: '/A.a\u2028' }, { ...row, id: 37, name: '..', path: '/...png' },
  ];
  mocks.request.mockResolvedValueOnce({ data: library })
    .mockResolvedValueOnce({ data: { root, entries, hasMore: true, nextCursor: 'resume' } });
  expect(await listCollectorFolders(12, undefined, undefined, true)).toEqual({
    location: { libraryId: 12, libraryName: 'Sample', parentId: 10, path: '/' }, entries: [], next: 'resume',
  });
});

it.each([
  [{ parentId: 27 }, 'targetInvalid'], [{ libraryId: 13 }, 'catalogUnavailable'],
  [{ type: 'unknown' }, 'catalogUnavailable'], [{ id: parent.id }, 'targetInvalid'],
] as const)('rejects a mixed page containing a foreign, malformed or repeated row %o', async (overrides, code) => {
  const entries = [parent, { ...file, parentId: 10, path: '/A.png', ...overrides }];
  mocks.request.mockResolvedValueOnce({ data: library }).mockResolvedValueOnce({ data: { root, entries, hasMore: false } });
  await expect(listCollectorFolders(12, undefined, undefined, true)).rejects.toMatchObject({ code });
});

it('rejects oversized mixed pages and stalled pagination before exposing any entries', async () => {
  const entries = Array.from({ length: 51 }, (_, i) => ({
    ...file, id: 100 + i, parentId: 10, name: String(i), path: '/' + i + '.png',
  }));
  mocks.request.mockResolvedValueOnce({ data: library })
    .mockResolvedValueOnce({ data: { root, entries, hasMore: false } });
  await expect(listCollectorFolders(12, undefined, undefined, true)).rejects.toMatchObject({ code: 'catalogUnavailable' });
  mocks.request.mockResolvedValueOnce({ data: library })
    .mockResolvedValueOnce({ data: { root, entries: entries.slice(0, 50), hasMore: true, nextCursor: 'same' } });
  await expect(listCollectorFolders(12, undefined, 'same', true)).rejects.toMatchObject({ code: 'catalogUnavailable' });
});

it('discards mixed results when the library locks or the account changes before returning', async () => {
  mocks.status.mockResolvedValueOnce({ accessLocked: true, unlocked: true });
  await expect(listCollectorFolders(12, 27, undefined, true)).rejects.toMatchObject({ code: 'accessDenied' });
  mocks.status.mockImplementationOnce(async () => { mocks.user++; return { accessLocked: false, unlocked: true }; });
  await expect(listCollectorFolders(12, 27, undefined, true)).rejects.toMatchObject({ code: 'sessionChanged' });
});

it('re-resolves the selected directory by ID after a rename and never falls back to root', async () => {
  expect(await resolveCollectorLocation(target)).toEqual(here);
  expect(mocks.request).toHaveBeenCalledTimes(3);
  serve([root, parent, { ...folder, name: 'New', path: '/Art/New' }]);
  expect(await resolveCollectorLocation(target)).toEqual({ ...here, path: '/Art/New' });
  serve([root, parent]);
  await expect(resolveCollectorLocation(target)).rejects.toMatchObject({ code: 'targetInvalid' });
  await expect(resolveCollectorLocation({ ...target, parentId: 0 })).rejects.toMatchObject({ code: 'targetInvalid' });
});

it('rejects a locked library even when the desktop grant remains unlocked', async () => {
  serve([], { ...library, accessLocked: true });
  await expect(listCollectorFolders(12)).rejects.toMatchObject({ code: 'accessDenied' });
  expect(mocks.request).toHaveBeenCalledTimes(1);
  serve();
  mocks.status.mockResolvedValueOnce({ accessLocked: true, unlocked: true });
  await expect(resolveCollectorLocation(target)).rejects.toMatchObject({ code: 'accessDenied' });
});

it.each([
  { archiveMode: 1 }, { type: 'file' }, { path: '/Elsewhere' }, { parentId: 27 }, { parentId: 404 },
])('rejects invalid parents in the selected chain %o', async overrides => {
  serve([root, { ...parent, ...overrides }, folder]);
  await expect(listCollectorFolders(12, 27)).rejects.toMatchObject({ code: 'targetInvalid' });
});

it('drops a late page or rejection after an account, backend or credential change', async () => {
  mocks.request.mockImplementationOnce(async () => { mocks.user = 10; return { data: { items: [library] } }; });
  await expect(listCollectorLibraries()).rejects.toMatchObject({ code: 'sessionChanged' });
  mocks.user = 9;
  mocks.request.mockImplementationOnce(async () => { mocks.token = 'changed'; throw new Error('private transport'); });
  await expect(resolveCollectorLocation(target)).rejects.toMatchObject({ code: 'sessionChanged' });
  mocks.status.mockImplementationOnce(async () => { mocks.config.BASE_URL = 'https://changed.invalid'; return { unlocked: true }; });
  await expect(resolveCollectorLocation(target)).rejects.toMatchObject({ code: 'sessionChanged' });
});

it('rejects stalled cursors, overlong pages and HTTP lock errors without forwarding backend details', async () => {
  mocks.request.mockResolvedValueOnce({ data: library })
    .mockResolvedValueOnce({ data: { root, entries: [parent], hasMore: true, nextCursor: 'same' } });
  await expect(listCollectorFolders(12, undefined, 'same')).rejects.toMatchObject({ code: 'catalogUnavailable' });
  mocks.request.mockResolvedValueOnce({ data: { items: Array(51).fill(library) } });
  await expect(listCollectorLibraries()).rejects.toMatchObject({ code: 'catalogUnavailable' });
  mocks.request.mockRejectedValueOnce(new ApiResponseError('sensitive', 423, 'LIBRARY_LOCKED'));
  await expect(listCollectorFolders(12)).rejects.toMatchObject({ code: 'accessDenied', message: 'accessDenied' });
});

it('locates the verified file in place or hands it to the gated route after the edit decision', async () => {
  const detail = { libraryId: 12, nodeId: 30 };
  await locateCollectedImage(target, 30, mocks.navigate);
  expect(mocks.locate).toHaveBeenCalledWith(detail);
  expect(mocks.edits).not.toHaveBeenCalled();
  window.location.hash = '#/libraries/99';
  mocks.edits.mockResolvedValueOnce(false);
  await expect(locateCollectedImage(target, 30, mocks.navigate)).rejects.toMatchObject({ code: 'cancelled' });
  expect(mocks.navigate).not.toHaveBeenCalled();
  await locateCollectedImage(target, 30, mocks.navigate);
  expect(mocks.navigate).toHaveBeenCalledWith('/libraries/12', { state: { revealBrowserDownload: detail } });
  expect(mocks.locate).toHaveBeenCalledTimes(1);
});

it('never navigates for a moved receipt or an edit decision from another login', async () => {
  await expect(locateCollectedImage({ libraryId: 12, parentId: 20 }, 30, mocks.navigate))
    .rejects.toMatchObject({ code: 'targetInvalid' });
  window.location.hash = '#/libraries';
  mocks.edits.mockImplementationOnce(async () => { mocks.user++; return true; });
  await expect(locateCollectedImage(target, 30, mocks.navigate)).rejects.toMatchObject({ code: 'sessionChanged' });
  expect(mocks.navigate).not.toHaveBeenCalled();
  expect(mocks.locate).not.toHaveBeenCalled();
});

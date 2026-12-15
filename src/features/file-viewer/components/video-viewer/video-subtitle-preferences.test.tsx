import TestRenderer, { act } from 'react-test-renderer';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { FileViewerSubtitleSource } from '@/contexts/file-viewer.context';
import type { NodeDetailDTO } from '@/features/file-explorer/services/file.api';
import { IpcRequestError } from '@/service/request/ipcRequest';
import { changeVideoNode, readSubtitlePreferences, readVideoPlayerState, videoNodeOwner } from './video-node-preferences';
import { useVideoSubtitles } from './use-video-subtitles';

const api = vi.hoisted(() => ({ read: vi.fn(), update: vi.fn(), link: vi.fn() }));
vi.mock('@/features/file-explorer/services/file.api', () => ({
  fetchNodeDetailById: api.read, updateNodeConfig: api.update, getFileLink: api.link,
}));
vi.mock('@/utils/auth', () => ({ auth: { getUserInfo: () => ({ id: 7 }) } }));
const owner = videoNodeOwner('user:7', 3, 10)!;
const nextOwner = videoNodeOwner('user:7', 3, 20)!;
const node = (id: number, name: string, ext: string, extra: Partial<NodeDetailDTO> = {}): NodeDetailDTO => ({
  id, libraryId: 3, parentId: 5, type: 'file', name, ext, updatedAt: String(id), ...extra,
});
const tr = (id: number): FileViewerSubtitleSource => ({
  id: 'library:3:' + id, libraryId: 3, nodeId: id, fileName: id + '.srt', sourceType: 'library',
});
const sources = [tr(11), tr(12)];
const noSources: FileViewerSubtitleSource[] = [];
const nodes = new Map<number, NodeDetailDTO>();
let hook: ReturnType<typeof useVideoSubtitles>;
let renderer: TestRenderer.ReactTestRenderer;
const fetch = vi.fn();

function Probe({ second }: { second?: boolean }) {
  hook = useVideoSubtitles({ owner: second ? nextOwner : owner, url: second ? 'b' : 'a',
    subtitleSources: second ? noSources : sources, currentTime: 1.5 });
  return null;
}
async function open() { await act(async () => { renderer = TestRenderer.create(<Probe />); }); }
function setPref(pref: Record<string, unknown> = {}) {
  nodes.get(10)!.viewMeta = JSON.stringify({ unrelated: 1, __omniflowViewerStateV1: {
    image: { zoom: 2 }, videoPlayer: { duration: 20, subtitles: pref },
  } });
}
beforeEach(() => {
  api.read.mockImplementation(async id => {
    const n = nodes.get(id);
    if (!n) throw new IpcRequestError('Missing', 404);
    return { ...n };
  });
  api.update.mockImplementation(async ({ id, expectedUpdatedAt, viewMeta }) => {
    const n = nodes.get(id)!;
    if (n.updatedAt !== expectedUpdatedAt) throw new IpcRequestError('Changed', 409);
    n.viewMeta = viewMeta;
    n.updatedAt = String(Number(n.updatedAt) + 1);
  });
  api.link.mockImplementation(async id => 'https://test.invalid/' + id);
  fetch.mockResolvedValue({ status: 200, body: '1\n00:00:01,000 --> 00:00:02,000\nHello' });
  vi.stubGlobal('window', { electronAPI: { fetch } });
  [node(10, 'video', 'mp4'), node(11, '11', 'srt'), node(12, '12', 'srt'), node(20, 'next', 'mp4')].forEach(n => nodes.set(n.id, n));
});
afterEach(async () => {
  await act(async () => { renderer?.unmount(); });
  nodes.clear(); vi.resetAllMocks(); vi.unstubAllGlobals();
});

it('loads only the preferred track with its current name and restores appearance without writing', async () => {
  setPref({ sourceNodeId: 12, fontSize: 38, bottomOffset: 94 });
  nodes.get(12)!.name = 'renamed';
  await open();
  expect(fetch.mock.calls.map(call => call[0])).toEqual(['https://test.invalid/12']);
  expect(hook.subtitleFileName).toBe('renamed.srt');
  expect(hook.librarySubtitleSources.map(item => item.fileName)).toEqual(['11.srt', 'renamed.srt']);
  expect([hook.subtitleFontSize, hook.subtitleBottomOffset]).toEqual([38, 94]);
  expect(api.update).not.toHaveBeenCalled();
});

it('stores explicit selections, coalesces a slider gesture, flushes when switching, and isolates episode settings', async () => {
  setPref();
  await open();
  await act(async () => { await hook.loadLibrarySubtitle(sources[1]); });
  expect(readSubtitlePreferences(nodes.get(10)!.viewMeta)).toEqual({ sourceNodeId: 12 });
  act(() => { hook.setSubtitleFontSize(35); hook.setSubtitleFontSize(36); hook.setSubtitleBottomOffset(52); });
  expect(api.update).toHaveBeenCalledTimes(1);
  await act(async () => { renderer.update(<Probe second />); });
  expect(api.update).toHaveBeenCalledTimes(2);
  expect(readSubtitlePreferences(nodes.get(10)!.viewMeta)).toEqual({ sourceNodeId: 12, fontSize: 36, bottomOffset: 52 });
  expect([hook.subtitleFontSize, hook.subtitleBottomOffset, hook.subtitleFileName]).toEqual([44, 72, '']);
  expect(nodes.get(20)!.viewMeta).toBeUndefined();
});

it.each(['moved', 'deleted', 'object deleted'])('removes only an unavailable source (%s) and automatically loads the next track', async mode => {
  setPref({ sourceNodeId: 12, fontSize: 52, bottomOffset: 76 });
  if (mode === 'moved') nodes.get(12)!.parentId = 99;
  if (mode === 'deleted') nodes.delete(12);
  if (mode === 'object deleted') fetch.mockImplementation(async url =>
    url.endsWith('/12') ? { status: 404 } : { status: 200, body: '1\n00:00:01,000 --> 00:00:02,000\nHello' });
  await open();
  expect(hook.loadedSubtitleSourceId).toBe(sources[0].id);
  expect(hook.librarySubtitleSources).toEqual([sources[0]]);
  expect(readVideoPlayerState(nodes.get(10)!.viewMeta)).toEqual({ duration: 20, subtitles: { fontSize: 52, bottomOffset: 76 } });
});

it('treats a local import as temporary and only forgets the library choice on explicit clear', async () => {
  setPref({ sourceNodeId: 12, fontSize: 38 });
  await open();
  const file = { name: 'local.srt', text: async () => '1\n00:00:01,000 --> 00:00:02,000\nLocal' };
  await act(async () => { await hook.handleSubtitleFileChange({ target: { files: [file], value: 'pick' } } as never); });
  expect(hook.subtitleFileName).toBe('local.srt');
  expect(hook.hasLocalSubtitle).toBe(true);
  expect(api.update).not.toHaveBeenCalled();
  await act(async () => { hook.clearSubtitle(); });
  expect(hook.hasLocalSubtitle).toBe(false);
  expect(hook.subtitleFileName).toBe('');
  expect(readSubtitlePreferences(nodes.get(10)!.viewMeta)).toEqual({ fontSize: 38 });
});

it('releases the local subtitle when a library track takes over', async () => {
  await open();
  const file = { name: 'local.srt', text: async () => '1\n00:00:01,000 --> 00:00:02,000\nLocal' };
  await act(async () => { await hook.handleSubtitleFileChange({ target: { files: [file] } } as never); });
  expect(hook.hasLocalSubtitle).toBe(true);
  await act(async () => { await hook.loadLibrarySubtitle(sources[1]); });
  expect(hook.loadedSubtitleSourceId).toBe(sources[1].id);
  expect(hook.hasLocalSubtitle).toBe(false);
});

it('keeps the stored source after a temporary server failure', async () => {
  setPref({ sourceNodeId: 12 });
  fetch.mockResolvedValue({ status: 503 });
  await open();
  expect(hook.subtitleError).toBeTruthy();
  expect(api.update).not.toHaveBeenCalled();
});

it('merges progress with other settings using the latest node version after a concurrent write', async () => {
  setPref({ sourceNodeId: 12 });
  api.update.mockImplementationOnce(async () => {
    setPref({ sourceNodeId: 12, bottomOffset: 88 });
    nodes.get(10)!.updatedAt = '11';
    throw new IpcRequestError('Changed', 409);
  });
  await changeVideoNode(owner, { progress: { currentTime: 16, duration: 21, updatedAt: 'now' } });
  await changeVideoNode(owner, { subtitles: { sourceNodeId: null }, removeSourceIf: 11 });
  expect(api.update).toHaveBeenCalledTimes(2);
  expect(JSON.parse(nodes.get(10)!.viewMeta!)).toMatchObject({ unrelated: 1, __omniflowViewerStateV1: {
    image: { zoom: 2 }, videoPlayer: { currentTime: 16, duration: 21, subtitles: { sourceNodeId: 12, bottomOffset: 88 } },
  } });
});

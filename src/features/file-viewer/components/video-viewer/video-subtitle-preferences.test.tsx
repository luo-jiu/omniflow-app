import TestRenderer, { act } from 'react-test-renderer';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { FileViewerSubtitleSource } from '@/contexts/file-viewer.context';
import type { NodeDetailDTO } from '@/features/file-explorer/services/file.api';
import { IpcRequestError } from '@/service/request/ipcRequest';
import type { EmbeddedSubtitleTrack } from '@/shared/video-tracks';
import { changeVideoNode, readSubtitlePreferences, readVideoPlayerState, videoNodeOwner } from './video-node-preferences';
import { useVideoSubtitles } from './use-video-subtitles';

const api = vi.hoisted(() => ({ read: vi.fn(), update: vi.fn(), link: vi.fn(), readTrack: vi.fn() }));
vi.mock('./use-subtitle-windows', () => ({
  useSubtitleWindows: () => ({ readTrack: api.readTrack, cues: null, error: false }),
}));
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
const track = (index: number, language: string, title: string): EmbeddedSubtitleTrack => ({
  index, language, title, supported: true, isDefault: false, forced: false, codec: 'subrip',
});
const tracks = [
  track(2, 'eng', 'English'), track(37, 'zho', '简体中文'), track(42, 'zho', '繁體中文'), track(43, 'zho', '繁體中文'),
  { ...track(44, 'zho', '简体中文'), supported: false, codec: 'hdmv_pgs_subtitle' },
];
const embeddedText = '1\n00:00:01,000 --> 00:00:02,000\nEmbedded';
const nodes = new Map<number, NodeDetailDTO>();
let hook: ReturnType<typeof useVideoSubtitles>;
let renderer: TestRenderer.ReactTestRenderer;
const fetch = vi.fn();

interface ProbeProps {
  second?: boolean;
  local?: boolean;
  embedded?: 'pending' | 'ready';
}
function Probe({ second, local, embedded }: ProbeProps) {
  hook = useVideoSubtitles({ owner: local ? null : second ? nextOwner : owner, url: second ? 'b' : 'a',
    subtitleSources: second || local ? noSources : sources, currentTime: 1.5,
    embeddedTracks: embedded === 'ready' ? tracks : undefined, embeddedLoading: embedded === 'pending' });
  return null;
}
async function open(props: ProbeProps = {}) { await act(async () => { renderer = TestRenderer.create(<Probe {...props} />); }); }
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
  api.readTrack.mockResolvedValue(embeddedText);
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

it('saves a bottom offset of zero and restores it after reopening the video', async () => {
  await open();
  act(() => hook.setSubtitleBottomOffset(0));
  await act(async () => { hook.commitSubtitleAppearance(); });
  expect(readSubtitlePreferences(nodes.get(10)!.viewMeta).bottomOffset).toBe(0);
  act(() => renderer.unmount());
  await open();
  expect(hook.subtitleBottomOffset).toBe(0);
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

it('uses a temporary library subtitle without replacing or clearing the preferred track', async () => {
  setPref({ embeddedTrackIndex: 2, enabled: false });
  await open({ embedded: 'ready' });
  await act(async () => { await hook.loadTemporarySubtitle(tr(99)); });
  expect(hook.subtitleFileName).toBe('99.srt');
  expect(hook.activeSubtitleCue?.lines).toEqual(['Hello']);
  expect(hook.loadedSubtitleSourceId).toBeNull();
  expect(hook.hasLocalSubtitle).toBe(true);
  act(() => hook.embeddedPanel.setVisible(false));
  act(() => hook.clearSubtitle());
  expect(hook.hasLocalSubtitle).toBe(false);
  expect(api.update).not.toHaveBeenCalled();
  act(() => renderer.unmount());
  await open({ embedded: 'ready' });
  expect(hook.loadedSubtitleSourceId).toBe('embedded:2');
  expect(hook.subtitleEnabled).toBe(false);
});

it('ignores an unfinished temporary read after changing video, including from a local file', async () => {
  await open({ local: true });
  let resolve!: (response: unknown) => void;
  fetch.mockImplementationOnce(() => new Promise(done => { resolve = done; }));
  await act(async () => { void hook.loadTemporarySubtitle(tr(99)); });
  expect(hook.hasLocalSubtitle).toBe(true);
  await act(async () => { renderer.update(<Probe second />); });
  await act(async () => resolve({ status: 200, body: embeddedText }));
  expect(hook.hasLocalSubtitle).toBe(false);
  expect(hook.subtitleFileName).toBe('');
  expect(api.update).not.toHaveBeenCalled();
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

it('waits for the saved embedded track, preserves visibility and distinguishes duplicate language labels', async () => {
  setPref({ embeddedTrackIndex: 43, enabled: false });
  await open({ embedded: 'pending' });
  expect(fetch).not.toHaveBeenCalled();
  await act(async () => { renderer.update(<Probe embedded="ready" />); });
  expect(api.readTrack).toHaveBeenCalledWith(43, expect.any(AbortSignal));
  expect(hook.loadedSubtitleSourceId).toBe('embedded:43');
  expect(hook.subtitleEnabled).toBe(false);
  expect(hook.hasLocalSubtitle).toBe(false);
  expect(hook.activeSubtitleCue).toBeNull();
  const { options } = hook.embeddedPanel;
  expect(options[2].label).not.toBe(options[3].label);
  expect(options[4].disabled).toBe(true);
  expect(api.update).not.toHaveBeenCalled();
  await act(async () => { hook.embeddedPanel.setVisible(true); });
  expect(hook.activeSubtitleCue?.lines).toEqual(['Embedded']);
  expect(readSubtitlePreferences(nodes.get(10)!.viewMeta)).toEqual({ embeddedTrackIndex: 43, enabled: true });
});

it('keeps automatic external selection, switches channels and saves only the selected source on the video', async () => {
  await open({ embedded: 'ready' });
  expect(hook.loadedSubtitleSourceId).toBe('library:3:11');
  expect(api.readTrack).not.toHaveBeenCalled();
  await act(async () => { await hook.embeddedPanel.selectEmbedded(); });
  expect(hook.loadedSubtitleSourceId).toBe('embedded:37');
  expect(readSubtitlePreferences(nodes.get(10)!.viewMeta)).toEqual({ embeddedTrackIndex: 37 });
  await act(async () => { await hook.embeddedPanel.selectEmbedded('embedded:42'); });
  await act(async () => { hook.embeddedPanel.selectExternal(); });
  expect(readSubtitlePreferences(nodes.get(10)!.viewMeta)).toEqual({ sourceNodeId: 11 });
  await act(async () => { await hook.embeddedPanel.selectEmbedded(); });
  expect(readSubtitlePreferences(nodes.get(10)!.viewMeta)).toEqual({ embeddedTrackIndex: 42 });
  await act(async () => { hook.clearSubtitle(); });
  expect(readSubtitlePreferences(nodes.get(10)!.viewMeta)).toEqual({});
  expect(hook.loadedSubtitleSourceId).toBeNull();
});

it('starts a fresh local session each time, accepting segments before the first caption', async () => {
  api.readTrack.mockResolvedValueOnce('');
  await open({ local: true, embedded: 'ready' });
  expect(hook.loadedSubtitleSourceId).toBe('embedded:37');
  expect(hook.subtitleError).toBeNull();
  expect(hook.subtitleCues).toEqual([]);
  await act(async () => { await hook.embeddedPanel.selectEmbedded('embedded:2'); });
  expect(hook.loadedSubtitleSourceId).toBe('embedded:2');
  await act(async () => { hook.embeddedPanel.setVisible(false); renderer.unmount(); });
  await open({ local: true, embedded: 'ready' });
  expect(hook.loadedSubtitleSourceId).toBe('embedded:37');
  expect(hook.subtitleEnabled).toBe(true);
  expect(api.read).not.toHaveBeenCalled();
  expect(api.update).not.toHaveBeenCalled();
});

it('does not replace an imported file with an automatic track from a late probe', async () => {
  await open({ local: true, embedded: 'pending' });
  const file = { name: 'local.srt', text: async () => '1\n00:00:01,000 --> 00:00:02,000\nLocal' };
  await act(async () => { await hook.handleSubtitleFileChange({ target: { files: [file] } } as never); });
  await act(async () => { renderer.update(<Probe local embedded="ready" />); });
  expect(hook.hasLocalSubtitle).toBe(true);
  expect(hook.activeSubtitleCue?.lines).toEqual(['Local']);
  expect(api.readTrack).not.toHaveBeenCalled();
});

it.each(['switch', 'clear', 'episode', 'external'])('aborts and ignores late embedded extraction on %s', async action => {
  await open({ embedded: 'ready' });
  let complete!: (srt: string) => void;
  api.readTrack.mockImplementationOnce(() => new Promise<string>(resolve => { complete = resolve; }));
  act(() => { void hook.embeddedPanel.selectEmbedded('embedded:37'); });
  const signal = api.readTrack.mock.calls[0][1] as AbortSignal;
  expect(hook.embeddedPanel.pending).toBe('embedded:37');
  await act(async () => {
    if (action === 'switch') await hook.embeddedPanel.selectEmbedded('embedded:2');
    if (action === 'clear') hook.clearSubtitle();
    if (action === 'episode') renderer.update(<Probe second />);
    if (action === 'external') await hook.loadLibrarySubtitle(sources[1]);
  });
  expect(signal.aborted).toBe(true);
  await act(async () => { complete(embeddedText); });
  expect(hook.loadedSubtitleSourceId).toBe(action === 'switch' ? 'embedded:2' : action === 'external' ? 'library:3:12' : null);
  expect(readSubtitlePreferences(nodes.get(10)!.viewMeta).embeddedTrackIndex).toBe(action === 'switch' ? 2 : undefined);
});

it('reports extraction failures without overwriting the previous choice', async () => {
  setPref({ sourceNodeId: 12 });
  await open({ embedded: 'ready' });
  api.readTrack.mockRejectedValueOnce(new Error('unavailable'));
  await act(async () => { await hook.embeddedPanel.selectEmbedded('embedded:2'); });
  expect(hook.subtitleError).toBeTruthy();
  expect(hook.hasLocalSubtitle).toBe(false);
  expect(api.update).not.toHaveBeenCalled();
  await act(async () => { await hook.embeddedPanel.selectEmbedded('embedded:44'); });
  expect(api.readTrack).toHaveBeenCalledTimes(1);
});

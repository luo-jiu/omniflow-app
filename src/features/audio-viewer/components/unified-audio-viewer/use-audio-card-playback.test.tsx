import TestRenderer, { act } from 'react-test-renderer';
import { afterEach, expect, it, vi } from 'vitest';
import { useAudioCardPlayback } from './use-audio-card-playback';
import { loadMediaResume } from '@/features/file-viewer/services/media-resume';
import type { AudioArchiveCard } from './audio-viewer-content';

vi.mock('@douyinfe/semi-ui', () => ({ Toast: { error: vi.fn() } }));
vi.mock('@/features/file-viewer/services/media-resume', () => ({ loadMediaResume: vi.fn() }));
vi.mock('@/features/file-explorer/services/file.api', () => ({ getFileLink: vi.fn(async () => 'audio-url') }));
let renderer: TestRenderer.ReactTestRenderer;
afterEach(() => { act(() => renderer?.unmount()); vi.clearAllMocks(); });
function mount(started = true, current = true) {
  const options = {
    audioOwnerKey: 'owner', bareAudioMode: false, beginPlaybackRequest: vi.fn(() => 1), cancelPlaybackRequest: vi.fn(() => true),
    ensureSource: vi.fn(() => true), fileUrl: '', getEndedSerial: () => 1, libraryId: 3,
    isPlaybackRequestCurrent: vi.fn(() => current),
    onPendingChange: vi.fn(),
    onStarted: vi.fn(), restorePosition: vi.fn<() => Promise<'located' | 'invalid' | 'stale'>>(async () => 'located'),
    play: vi.fn(async () => started), seekTo: vi.fn(),
  };
  let api!: ReturnType<typeof useAudioCardPlayback>;
  function Probe() { api = useAudioCardPlayback(options); return null; }
  act(() => { renderer = TestRenderer.create(<Probe />); });
  return { api, options };
}
const card = { id: 12, title: 'song' } as AudioArchiveCard;

it('marks successful automatic replay and seeks to zero before playing', async () => {
  const { api, options } = mount();
  await api.playCard(card, { automatic: true, restart: true });
  expect(options.onPendingChange.mock.calls).toEqual([[true], [false]]);
  expect(options.ensureSource).toHaveBeenCalledWith('audio-url', 'song', null, 12, 1, expect.objectContaining({ cardNodeId: 12 }));
  expect(options.seekTo).toHaveBeenCalledWith(0);
  expect(loadMediaResume).not.toHaveBeenCalled();
  expect(options.seekTo.mock.invocationCallOrder[0]).toBeLessThan(options.play.mock.invocationCallOrder[0]);
  expect(options.onStarted).toHaveBeenCalledWith(expect.objectContaining({ automatic: true, url: 'audio-url' }));
});
it('does not mark manual playback as automatic', async () => {
  const { api, options } = mount();
  await api.playCard(card);
  expect(options.onStarted).toHaveBeenCalledWith(expect.objectContaining({ automatic: false }));
});
it.each([[false, true], [true, false]])('does not emit a transition for failure or stale requests (%s/%s)', async (started, current) => {
  const { api, options } = mount(started, current);
  expect(await api.playCard(card, { automatic: true })).toBe(false);
  expect(options.onPendingChange.mock.calls).toEqual([[true], [false]]);
  expect(options.onStarted).not.toHaveBeenCalled();
});

it('locates a mark without starting playback or changing the saved position', async () => {
  const { api, options } = mount();
  const locate = { seconds: 588.125, endSeconds: 590.75 };
  await api.playCard(card, { locate });
  expect(options.restorePosition).toHaveBeenCalledWith(1, locate, true);
  expect(loadMediaResume).not.toHaveBeenCalled();
  expect(options.play).not.toHaveBeenCalled();
  vi.mocked(loadMediaResume).mockResolvedValueOnce({ kind: 'audio', seconds: 756 });
  await api.playCard({ ...card, mediaNodeId: 23 });
  expect(loadMediaResume).toHaveBeenCalledWith(expect.objectContaining({ libraryId: 3, workId: 12, itemId: 23 }), 'work', expect.any(AbortController));
  expect(vi.mocked(loadMediaResume).mock.lastCall?.[2]?.signal.aborted).toBe(true);
  expect(options.restorePosition).toHaveBeenLastCalledWith(1, { kind: 'audio', seconds: 756 }, false);
  expect(options.play).toHaveBeenCalledOnce();
});

it('does not accept an out-of-range mark or start an obsolete track after a delayed read', async () => {
  const { api, options } = mount();
  options.restorePosition.mockResolvedValueOnce('invalid');
  expect(await api.playCard(card, { locate: { seconds: 588, endSeconds: 995 } })).toBe(false);
  vi.mocked(loadMediaResume).mockResolvedValueOnce({ kind: 'audio', seconds: 90 });
  const pending = api.playCard(card);
  options.isPlaybackRequestCurrent.mockReturnValue(false);
  expect(await pending).toBe(false);
  expect(options.ensureSource).toHaveBeenCalledOnce();
  expect(options.onStarted).not.toHaveBeenCalled();
  expect(options.play).not.toHaveBeenCalled();
});

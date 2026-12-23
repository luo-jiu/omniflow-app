import TestRenderer, { act } from 'react-test-renderer';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { getFileLink } from '@/features/file-explorer/services/file.api';
import { observeFileLabelNodes } from '@/features/file-labels/services/observe-file-label-nodes';
import { createAudioLyricsReader } from '@/features/file-viewer/services/audio-lyrics';
import { readAudioMetadata, type AudioMetadata } from '../../services/audio-metadata';
import { buildBareAudioCard } from './audio-viewer-content';
import { useAudioTrackInfo } from './use-audio-track-info';

vi.mock('@/features/file-explorer/services/file.api', () => ({ getFileLink: vi.fn() }));
vi.mock('@/features/file-labels/services/observe-file-label-nodes', () => ({ observeFileLabelNodes: vi.fn() }));
vi.mock('../../services/audio-metadata', () => ({ readAudioMetadata: vi.fn() }));

type Options = Parameters<typeof useAudioTrackInfo>[0];
let renderer: TestRenderer.ReactTestRenderer | undefined;
let visible: (ids: number[]) => void;
let rows: ReturnType<typeof useAudioTrackInfo>;
function Probe(props: Options) {
  rows = useAudioTrackInfo(props);
  return null;
}
async function render(props: Options) {
  await act(async () => {
    if (renderer) renderer.update(<Probe {...props} />);
    else renderer = TestRenderer.create(<Probe {...props} />);
  });
}
function setup(): Options {
  vi.mocked(observeFileLabelNodes).mockImplementation((_root, publish) => { visible = publish; return () => {}; });
  vi.mocked(getFileLink).mockImplementation(async id => 'song:' + id);
  const cards = Array.from({ length: 10 }, (_, i) => ({ ...buildBareAudioCard(i + 1, 'Track ' + i)!, durationSeconds: 10 }));
  return {
    cards, current: cards[0], active: true, showList: true, libraryId: 3, scope: 'a',
    viewport: { current: { ownerDocument: {} } as HTMLElement },
  };
}
afterEach(() => {
  act(() => renderer?.unmount());
  renderer = undefined;
  vi.resetAllMocks();
});

describe('song information near the viewport', () => {
  it('bounds reads, cancels off-screen requests, keeps resolved tags on scroll and forgets them on reload', async () => {
    const props = setup();
    vi.mocked(readAudioMetadata).mockImplementation(async url => url === 'song:1' ? { artist: 'First' } : new Promise(() => {}));
    await render(props);
    expect(readAudioMetadata).toHaveBeenCalledTimes(1);
    await act(async () => visible([2, 3, 4, 5, 6, 7]));
    expect(readAudioMetadata).toHaveBeenCalledTimes(5);
    await act(async () => visible([7]));
    const calls = vi.mocked(readAudioMetadata).mock.calls;
    expect(calls.slice(1, 5).every(([, signal]) => signal.aborted)).toBe(true);
    expect(calls[5][0]).toBe('song:7');
    await act(async () => visible([1]));
    expect(readAudioMetadata).toHaveBeenCalledTimes(6);
    expect(rows[0].artist).toBe('First');
    vi.mocked(readAudioMetadata).mockResolvedValue({});
    await render({ ...props, scope: 'b' });
    expect(rows[0].artist).toBeUndefined();
  });

  it('completes missing credits on a visible former selection after a rapid change of song', async () => {
    const props = setup();
    props.cards[0].mediaNodeId = 11;
    props.lyricsReader = createAudioLyricsReader({ libraryId: 3, resourceKey: 'a', archive: true });
    const subscribe = vi.spyOn(props.lyricsReader, 'subscribe').mockImplementation((id, _media, receive) => {
      queueMicrotask(() => receive({ cues: [], metadata: { artist: 'Artist ' + id } }));
      return () => {};
    });
    let finish!: (tags: AudioMetadata) => void;
    vi.mocked(readAudioMetadata).mockResolvedValue({ artist: 'Current' })
      .mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    await render(props);
    await act(async () => visible([1, 2]));
    await render({ ...props, current: props.cards[1] });
    await act(async () => finish({ artist: 'Unknown Artist' }));
    expect(subscribe).toHaveBeenCalledTimes(1);
    expect(rows[0].artist).toBe('Artist 1');
    expect(rows[1].artist).toBe('Current');
  });
});

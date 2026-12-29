import TestRenderer, { act } from 'react-test-renderer';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { getFileLink } from '@/features/file-explorer/services/file.api';
import { readAudioMetadata, type AudioMetadata } from '../../services/audio-metadata';
import { buildBareAudioCard } from './audio-viewer-content';
import { useAudioTrackInfo } from './use-audio-track-info';

vi.mock('@/features/file-explorer/services/file.api', () => ({ getFileLink: vi.fn() }));
vi.mock('../../services/audio-metadata', () => ({ readAudioMetadata: vi.fn() }));

type Options = Parameters<typeof useAudioTrackInfo>[0];
let renderer: TestRenderer.ReactTestRenderer | undefined;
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
  vi.mocked(getFileLink).mockImplementation(async id => 'song:' + id);
  const cards = Array.from({ length: 10 }, (_, i) => ({ ...buildBareAudioCard(i + 1, 'Track ' + i)!, durationSeconds: 10 }));
  return { cards, active: true, libraryId: 3, scope: 'a' };
}
afterEach(() => {
  act(() => renderer?.unmount());
  renderer = undefined;
  vi.resetAllMocks();
});

describe('audio archive song information', () => {
  it('uses only page data until a song is opened, then shares its metadata with the list', async () => {
    const props = setup();
    const track = props.cards[0];
    track.mediaNodeId = 11;
    track.mediaFileName = 'Summer - Track 0.wav';
    track.durationSeconds = null;
    await render(props);
    expect(getFileLink).not.toHaveBeenCalled();
    expect(readAudioMetadata).not.toHaveBeenCalled();
    expect(rows[0]).toMatchObject({ title: 'Track 0', artist: 'Summer' });
    expect(rows[0].durationSeconds).toBeUndefined();

    vi.mocked(readAudioMetadata).mockResolvedValue({ artist: 'First' });
    await render({ ...props, current: track, lyricMetadata: { artist: 'Second', album: 'Songs' } });
    expect(getFileLink).toHaveBeenCalledTimes(1);
    expect(getFileLink).toHaveBeenCalledWith(11, 3, 120);
    expect(readAudioMetadata).toHaveBeenCalledTimes(1);
    expect(rows[0]).toMatchObject({ artist: 'First', album: 'Songs' });
    await render(props);
    expect(rows[0]).toMatchObject({ artist: 'First', album: 'Songs' });
    await render({ ...props, scope: 'b' });
    expect(rows[0].artist).toBe('Summer');
    expect(rows[0].album).toBeUndefined();
  });

  it('reuses a playing URL and ignores late tags after a change of media within the same work', async () => {
    const props = setup();
    let finish!: (tags: AudioMetadata) => void;
    vi.mocked(readAudioMetadata).mockResolvedValue({ artist: 'Current' })
      .mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    await render({ ...props, current: props.cards[0], directUrl: 'first' });
    const replacement = { ...props.cards[0], mediaNodeId: 13 };
    await render({ ...props, cards: [replacement], current: replacement, directUrl: 'second' });
    const calls = vi.mocked(readAudioMetadata).mock.calls;
    expect(calls.map(([url]) => url)).toEqual(['first', 'second']);
    expect(calls[0][1].aborted).toBe(true);
    expect(getFileLink).not.toHaveBeenCalled();
    await act(async () => finish({ artist: 'Obsolete' }));
    expect(rows[0].artist).toBe('Current');
  });
});

import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { beforeEach, expect, it, vi } from 'vitest';
import { loadEmbeddedSubtitle } from '../../services/video-tracks';
import { useSubtitleWindows } from './use-subtitle-windows';

vi.mock('../../services/video-tracks', () => ({ loadEmbeddedSubtitle: vi.fn() }));
const read = vi.mocked(loadEmbeddedSubtitle);
const sample = '1\n00:00:45,000 --> 00:00:48,000\nSample\n';
let result: ReturnType<typeof useSubtitleWindows>;

function Viewer({ time, enabled = true, url = 'test', source = 'embedded:37', pending = null }: {
  time: number; enabled?: boolean; url?: string; source?: string; pending?: string | null;
}) {
  result = useSubtitleWindows({ url, currentTime: time, libraryId: 5, enabled, sourceId: source, pending });
  return null;
}

beforeEach(() => { read.mockReset().mockResolvedValue(sample); });

it('reuses the first selection, overlaps reads near the boundary and suspends while hidden', async () => {
  let view!: ReactTestRenderer;
  await act(async () => { view = create(<Viewer time={0} pending="embedded:37" />); });
  await act(async () => { await result.readTrack(37, new AbortController().signal); });
  await act(async () => view.update(<Viewer time={44.99} />));
  expect(read).toHaveBeenCalledOnce();
  expect(read).toHaveBeenCalledWith('test', 37, expect.any(AbortSignal), 5, { start: 0, duration: 57 });
  await act(async () => view.update(<Viewer time={45} />));
  expect(read).toHaveBeenLastCalledWith('test', 37, expect.any(AbortSignal), 5, { start: 30, duration: 72 });
  expect(result.cues?.[0].lines).toEqual(['Sample']);
  await act(async () => view.update(<Viewer time={600} enabled={false} />));
  expect(read).toHaveBeenCalledTimes(2);
  await act(async () => view.update(<Viewer time={600} />));
  expect(read).toHaveBeenLastCalledWith('test', 37, expect.any(AbortSignal), 5, { start: 570, duration: 72 });
  await act(async () => view.update(<Viewer time={720} source="library:5:7" />));
  expect(result.cues).toBeNull();
  expect(read).toHaveBeenCalledTimes(3);
  act(() => view.unmount());
});

it('aborts stale seeks, discards late cues, and limits errors to the active source', async () => {
  let late!: (value: string) => void;
  read.mockReturnValueOnce(new Promise(resolve => { late = resolve; })).mockResolvedValueOnce('');
  let view!: ReactTestRenderer;
  await act(async () => { view = create(<Viewer time={0} />); });
  const first = read.mock.calls[0][2];
  await act(async () => view.update(<Viewer time={185} />));
  expect(first.aborted).toBe(true);
  await act(async () => late(sample));
  expect(result.cues).toEqual([]);
  expect(result.error).toBe(false);
  read.mockRejectedValueOnce(new Error('unavailable'));
  await act(async () => view.update(<Viewer time={320} />));
  expect(result.error).toBe(true);
  await act(async () => view.update(<Viewer time={320} url="other" />));
  expect(result.error).toBe(false);
  expect(result.cues?.[0].lines).toEqual(['Sample']);
  act(() => view.unmount());
});

import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { afterEach, expect, it, vi } from 'vitest';
import { useVideoTracks } from './use-video-tracks';
import type { VideoTrackInfo, VideoTrackRequest } from '@/shared/video-tracks';

const demo: VideoTrackInfo = {
  video: { codec: 'hevc', frameRate: 23.976 }, audio: { codec: 'eac3', index: 1, channels: 6 }, subtitles: [],
};
let result: ReturnType<typeof useVideoTracks>;
function Viewer({ url, local = false }: { url: string; local?: boolean }) {
  result = useVideoTracks(url, local ? 'demo.mkv' : 'Episode', local ? null : 7);
  return null;
}
afterEach(() => vi.unstubAllGlobals());

it('discovers tracks behind an opaque folder link, cancels obsolete scans, and binds audio only to the current file', async () => {
  let complete!: (list: VideoTrackInfo) => void;
  const readVideoTrack = vi.fn<(request: VideoTrackRequest) => Promise<VideoTrackInfo | string>>()
    .mockImplementationOnce(() => new Promise(resolve => { complete = resolve; }))
    .mockResolvedValueOnce(demo).mockResolvedValueOnce('audio');
  const cancelVideoTrack = vi.fn();
  vi.stubGlobal('window', { electronAPI: { readVideoTrack, cancelVideoTrack } });
  const remote = 'https://app.test/v1/directory/content?token=fixture';
  const local = 'omniflow-local-file://preview/demo.mkv';
  let view!: ReactTestRenderer;
  await act(async () => { view = create(<Viewer url={remote} />); });
  expect(result.embeddedLoading).toBe(true);
  expect(readVideoTrack.mock.calls[0][0]).toMatchObject({ url: remote, libraryId: 7, kind: 'probe' });
  await act(async () => view.update(<Viewer url={local} local />));
  expect(cancelVideoTrack).toHaveBeenCalledWith(readVideoTrack.mock.calls[0][0].id);
  await act(async () => complete({ audio: null, subtitles: [] }));
  expect(result).toMatchObject({ videoCodec: 'hevc', frameRate: 23.976, audioCodec: 'eac3', audioChannels: 6 });
  const controller = new AbortController();
  await expect(result.openStream(remote, 2, controller.signal, 'session')).rejects.toThrow();
  expect(await result.openStream(local, 4, controller.signal, 'session')).toBe('audio');
  expect(readVideoTrack.mock.calls[2][0]).toMatchObject({ kind: 'audio', url: local, libraryId: null, index: 1, start: 4 });
  controller.abort();
  expect(cancelVideoTrack).toHaveBeenLastCalledWith(readVideoTrack.mock.calls[2][0].id);
  act(() => view.unmount());
});

it('drops previous metadata on source change and accepts probes without video or channel details', async () => {
  let complete!: (list: VideoTrackInfo) => void;
  const readVideoTrack = vi.fn().mockResolvedValueOnce(demo)
    .mockImplementationOnce(() => new Promise(resolve => { complete = resolve; }));
  vi.stubGlobal('window', { electronAPI: { readVideoTrack, cancelVideoTrack: vi.fn() } });
  let view!: ReactTestRenderer;
  await act(async () => { view = create(<Viewer url="https://app.test/one" />); });
  expect(result.videoCodec).toBe('hevc');
  await act(async () => view.update(<Viewer url="https://app.test/two" />));
  expect(result).toMatchObject({ videoCodec: undefined, frameRate: undefined, audioChannels: undefined, embeddedLoading: true });
  await act(async () => complete({ audio: { codec: 'aac', index: 1, channels: 0 }, subtitles: [] }));
  expect(result).toMatchObject({ videoCodec: undefined, frameRate: undefined, audioCodec: 'aac', audioChannels: undefined });
  expect(readVideoTrack).toHaveBeenCalledTimes(2);
  act(() => view.unmount());
});

import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { batchGetFileLinks } from '@/features/file-explorer/services/file.api';
import { useFileLabelVideoSources } from '../hooks/useFileLabelVideoSources';
import type { VideoPosterVariant } from '../services/capture-video-poster';
import { FileLabelVideoPoster } from './FileLabelVideoPoster';

vi.mock('@/features/file-explorer/services/file.api', () => ({ batchGetFileLinks: vi.fn() }));

let framePixels: Uint8ClampedArray;
function makeVideo() {
  return {
    src: '', currentTime: 0, duration: 8, videoWidth: 1920, videoHeight: 1080, seeking: false,
    crossOrigin: null as string | null, readyState: 0,
    onloadedmetadata: null as (() => void) | null, onloadeddata: null as (() => void) | null,
    onseeked: null as (() => void) | null, onerror: null as (() => void) | null,
    removeAttribute: vi.fn(function (this: { crossOrigin: string | null }, attribute: string) {
      if (attribute === 'crossorigin') this.crossOrigin = null;
    }), load: vi.fn(),
  };
}
function makeCanvas() {
  const context = { drawImage: vi.fn(), getImageData: vi.fn(() => ({ data: framePixels })) };
  return { width: 0, height: 0, getContext: () => context };
}

const videos: ReturnType<typeof makeVideo>[] = [];
const stills: ReturnType<typeof makeCanvas>[] = [];
const observed = new Set<HTMLElement>();
let notify: (visible: boolean, targets?: HTMLElement[]) => void;
let renderer: ReactTestRenderer;
function List({ ids, updatedAt, revision = 0, visible = true, retainPreviews = visible, variant }: {
  ids: number[]; updatedAt?: string; revision?: number; visible?: boolean; retainPreviews?: boolean;
  variant?: VideoPosterVariant;
}) {
  const sources = useFileLabelVideoSources(8, visible, revision, retainPreviews);
  return <>{ids.map((id, index) => <FileLabelVideoPoster key={`${index}:${id}`} nodeId={id} updatedAt={updatedAt} sources={sources}
    variant={variant} fallback={<i>video icon</i>} />)}</>;
}
function render(ids: number[], updatedAt?: string) {
  act(() => {
    renderer = create(<List ids={ids} updatedAt={updatedAt} />, {
      createNodeMock: ({ type }) => type === 'canvas' ? makeCanvas() : {},
    });
  });
}
beforeEach(() => {
  framePixels = new Uint8ClampedArray([100, 75, 150, 255]);
  vi.stubGlobal('document', { createElement(tag: string) {
    if (tag === 'canvas') {
      const canvas = makeCanvas();
      stills.push(canvas);
      return canvas;
    }
    if (tag !== 'video') throw new Error(`Unexpected element: ${tag}`);
    const video = makeVideo();
    videos.push(video);
    return video;
  } });
  vi.stubGlobal('IntersectionObserver', class {
    constructor(report: (entries: { target: HTMLElement; isIntersecting: boolean }[]) => void) {
      notify = (visible, targets = [...observed]) => report(targets.map(target => ({ target, isIntersecting: visible })));
    }
    observe(target: HTMLElement) { observed.add(target); }
    unobserve(target: HTMLElement) { observed.delete(target); }
    disconnect() {}
  });
  vi.mocked(batchGetFileLinks).mockImplementation(async ({ nodeIds }) => new Map(nodeIds.map(id => [id, `fixture://${id}`])));
});
afterEach(() => {
  act(() => renderer?.unmount());
  observed.clear();
  videos.length = 0;
  stills.length = 0;
  vi.unstubAllGlobals();
  vi.resetAllMocks();
  vi.useRealTimers();
});

it('captures a small still after seeking, releases the decoder and reuses the still until the file changes', async () => {
  render([1], 'v1');
  expect(batchGetFileLinks).not.toHaveBeenCalled();
  await act(async () => notify(true));
  expect(videos).toHaveLength(1);
  const [video] = videos;
  act(() => video.onloadedmetadata?.());
  expect(video.currentTime).toBe(0.5);
  video.seeking = true;
  act(() => video.onloadeddata?.());
  expect(renderer.root.findAllByType('canvas')).toHaveLength(0);
  video.seeking = false;
  act(() => {
    video.onseeked?.();
    video.onloadeddata?.();
  });
  expect(stills).toHaveLength(1);
  expect(stills[0].getContext().drawImage).toHaveBeenCalledWith(video, 0, 0, 40, 23);
  expect(renderer.root.findByType('canvas').props).toMatchObject({ width: 40, height: 23 });
  expect(video.removeAttribute).toHaveBeenCalledWith('src');
  expect(video.load).toHaveBeenCalledOnce();
  expect(video.onseeked).toBeNull();

  const canvas = renderer.root.findByType('canvas');
  act(() => notify(false));
  expect(renderer.root.findByType('canvas')).toBe(canvas);
  act(() => notify(true));
  expect(renderer.root.findByType('canvas')).toBe(canvas);
  expect(videos).toHaveLength(1);
  expect(batchGetFileLinks).toHaveBeenCalledOnce();

  act(() => renderer.update(<List ids={[1]} updatedAt="v2" />));
  expect(renderer.root.findAllByType('canvas')).toHaveLength(0);
  await act(async () => notify(true));
  expect(videos).toHaveLength(2);
});

it.each([
  { width: 1920, height: 1080, x: 420, y: 0, side: 1080, edge: 256 },
  { width: 1080, height: 1920, x: 0, y: 420, side: 1080, edge: 256 },
  { width: 200, height: 120, x: 40, y: 0, side: 120, edge: 120 },
])('captures a centered case cover from the original $width × $height frame independently of the list', async ({
  width, height, x, y, side, edge,
}) => {
  render([1], 'v1');
  await act(async () => notify(true));
  act(() => videos[0].onloadeddata?.());
  expect(renderer.root.findByType('canvas').props.width).toBe(40);

  act(() => renderer.update(<List ids={[1]} updatedAt="v1" variant="case" />));
  expect(renderer.root.findAllByType('canvas')).toHaveLength(0);
  await act(async () => notify(true));
  const video = Object.assign(videos[1], { videoWidth: width, videoHeight: height });
  act(() => video.onloadeddata?.());
  expect(stills[1].getContext().drawImage).toHaveBeenCalledWith(video, x, y, side, side, 0, 0, edge, edge);
  const cover = renderer.root.findByType('canvas');
  expect(cover.props).toMatchObject({ width: edge, height: edge });
  act(() => notify(false));
  act(() => notify(true));
  expect(renderer.root.findByType('canvas')).toBe(cover);

  act(() => renderer.update(<List ids={[1]} updatedAt="v1" />));
  await act(async () => notify(true));
  expect(renderer.root.findByType('canvas').props).toMatchObject({ width: 40, height: 23 });
  expect(videos).toHaveLength(2);
});

it('skips a transparent frame and a dark opening before publishing the first visible frame', async () => {
  render([1]);
  await act(async () => notify(true));
  const [video] = videos;
  act(() => video.onloadedmetadata?.());
  framePixels = new Uint8ClampedArray([0, 0, 0, 0]);
  act(() => video.onseeked?.());
  expect(video.currentTime).toBe(2);
  framePixels = new Uint8ClampedArray([0, 0, 0, 255]);
  act(() => video.onseeked?.());
  expect(video.currentTime).toBe(4);
  expect(renderer.root.findAllByType('canvas')).toHaveLength(0);
  framePixels = new Uint8ClampedArray([165, 10, 70, 255]);
  act(() => video.onseeked?.());
  expect(renderer.root.findAllByType('canvas')).toHaveLength(1);
  expect(video.load).toHaveBeenCalledOnce();
});

it('finishes short dark clips without seeking the same frame twice', async () => {
  render([1]);
  await act(async () => notify(true));
  const [video] = videos;
  video.duration = 0.6;
  framePixels = new Uint8ClampedArray([3, 0, 0, 255]);
  act(() => video.onloadedmetadata?.());
  expect(video.currentTime).toBe(0.3);
  act(() => video.onseeked?.());
  expect(renderer.root.findAllByType('canvas')).toHaveLength(1);
  expect(video.load).toHaveBeenCalledOnce();
});

it('displays a frame from a bucket that allows playback but refuses CORS pixel access', async () => {
  vi.mocked(batchGetFileLinks).mockResolvedValueOnce(new Map([[1, 'https://bucket.example/video.mp4']]));
  render([1]);
  await act(async () => notify(true));
  const [video] = videos;
  expect(video.crossOrigin).toBe('anonymous');
  act(() => video.onerror?.());
  expect(video.crossOrigin).toBeNull();
  act(() => video.onloadedmetadata?.());
  expect(video.currentTime).toBe(2);
  act(() => video.onseeked?.());
  expect(stills[0].getContext().getImageData).not.toHaveBeenCalled();
  expect(renderer.root.findAllByType('canvas')).toHaveLength(1);
  expect(video.load).toHaveBeenCalledOnce();
});

it('captures active previews even when the page discards its cache as soon as it is hidden', async () => {
  render([]);
  act(() => renderer.update(<List ids={[1]} retainPreviews={false} />));
  await act(async () => notify(true));
  act(() => videos[0].onloadeddata?.());
  expect(renderer.root.findAllByType('canvas')).toHaveLength(1);
  act(() => renderer.update(<List ids={[1]} visible={false} retainPreviews={false} />));
  expect(observed.size).toBe(0);
  expect(renderer.root.findAllByType('canvas')).toHaveLength(0);
  act(() => renderer.update(<List ids={[1]} retainPreviews={false} />));
  expect(renderer.root.findAllByType('canvas')).toHaveLength(0);
  await act(async () => notify(true));
  expect(videos).toHaveLength(2);
});

it('limits decoders and frees slots on errors, departure from the viewport and timeout', async () => {
  vi.useFakeTimers();
  render([1, 2, 3, 4, 5, 6]);
  await act(async () => notify(true));
  expect(videos.map(video => video.src)).toEqual(['fixture://1', 'fixture://2', 'fixture://3']);
  expect(batchGetFileLinks).toHaveBeenCalledWith({ libraryId: 8, nodeIds: [1, 2, 3, 4, 5, 6], expiry: 60 });
  act(() => videos[0].onerror?.());
  expect(videos[0].load).toHaveBeenCalledOnce();
  expect(videos[3].src).toBe('fixture://4');
  const [, secondRow] = observed;
  act(() => notify(false, [secondRow]));
  expect(videos[1].load).toHaveBeenCalledOnce();
  expect(videos[4].src).toBe('fixture://5');
  act(() => { vi.advanceTimersByTime(20_000); });
  expect(videos[5].src).toBe('fixture://6');
  expect(renderer.root.findAllByType('i')).toHaveLength(6);
  act(() => renderer.update(<List ids={[]} />));
  expect(videos[5].load).toHaveBeenCalledOnce();
  expect(vi.getTimerCount()).toBe(0);
});

it('ignores a late link for an unmounted row and keeps missing media on its type icon', async () => {
  let finish!: (links: Map<number, string>) => void;
  vi.mocked(batchGetFileLinks).mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  render([1]);
  act(() => notify(true));
  act(() => renderer.update(<List ids={[2]} />));
  vi.mocked(batchGetFileLinks).mockResolvedValueOnce(new Map());
  await act(async () => notify(true));
  await act(async () => finish(new Map([[1, 'fixture://stale']])));
  expect(videos).toHaveLength(0);
  expect(renderer.root.findByType('i').children).toEqual(['video icon']);
});

it('shares a single decoder for duplicate rows and hands the work to the other row when its owner scrolls away', async () => {
  render([1, 1, 2]);
  await act(async () => notify(true));
  expect(batchGetFileLinks).toHaveBeenCalledWith({ libraryId: 8, nodeIds: [1, 2], expiry: 60 });
  expect(videos.map(video => video.src)).toEqual(['fixture://1', 'fixture://2']);
  const [firstRow] = observed;
  act(() => notify(false, [firstRow]));
  expect(videos[0].load).toHaveBeenCalledOnce();
  expect(videos.map(video => video.src)).toEqual(['fixture://1', 'fixture://2', 'fixture://1']);
  act(() => notify(true, [firstRow]));
  act(() => videos[2].onloadeddata?.());
  expect(renderer.root.findAllByType('canvas')).toHaveLength(2);
  expect(stills).toHaveLength(1);
  expect(videos).toHaveLength(3);
});

it('discards a decoder during refresh without starting another one for its old URL', async () => {
  render([1]);
  await act(async () => notify(true));
  const lateCapture = videos[0].onloadeddata;
  act(() => renderer.update(<List ids={[1]} revision={1} />));
  act(() => lateCapture?.());
  expect(videos[0].load).toHaveBeenCalledOnce();
  expect(videos).toHaveLength(1);
  expect(stills).toHaveLength(0);
  vi.mocked(batchGetFileLinks).mockResolvedValueOnce(new Map([[1, 'fixture://replacement']]));
  await act(async () => notify(true));
  expect(videos[1].src).toBe('fixture://replacement');
});

it('keeps a painted still on a short tab switch, cancels any decoder and resumes visible rows without a flash', async () => {
  render([1, 2, 3, 4]);
  await act(async () => notify(true));
  act(() => videos[0].onloadeddata?.());
  const canvas = renderer.root.findByType('canvas');
  const lateFrame = videos[1].onloadeddata;
  act(() => renderer.update(<List ids={[1, 2, 3, 4]} visible={false} retainPreviews />));
  expect(renderer.root.findByType('canvas')).toBe(canvas);
  expect(observed.size).toBe(0);
  expect(videos.every(video => video.load.mock.calls.length === 1)).toBe(true);
  act(() => lateFrame?.());
  expect(stills).toHaveLength(1);
  expect(batchGetFileLinks).toHaveBeenCalledOnce();

  act(() => renderer.update(<List ids={[1, 2, 3, 4]} />));
  expect(renderer.root.findByType('canvas')).toBe(canvas);
  expect(batchGetFileLinks).toHaveBeenCalledOnce();
  await act(async () => notify(true));
  expect(vi.mocked(batchGetFileLinks).mock.lastCall?.[0].nodeIds).toEqual([2, 3, 4]);
});

it('drops retained stills on expiry and ignores links delivered while the tab is hidden', async () => {
  let finish!: (links: Map<number, string>) => void;
  render([1, 2]);
  const [first, second] = observed;
  await act(async () => notify(true, [first]));
  act(() => videos[0].onloadeddata?.());
  vi.mocked(batchGetFileLinks).mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  act(() => notify(true, [second]));
  act(() => renderer.update(<List ids={[1, 2]} visible={false} retainPreviews />));
  await act(async () => finish(new Map([[2, 'fixture://late']])));
  expect(videos).toHaveLength(1);
  act(() => renderer.update(<List ids={[1, 2]} visible={false} retainPreviews={false} />));
  expect(renderer.root.findAllByType('canvas')).toHaveLength(0);
  act(() => renderer.update(<List ids={[1, 2]} />));
  expect(renderer.root.findAllByType('canvas')).toHaveLength(0);
  await act(async () => notify(true));
  expect(vi.mocked(batchGetFileLinks).mock.lastCall?.[0].nodeIds).toEqual([1, 2]);
});

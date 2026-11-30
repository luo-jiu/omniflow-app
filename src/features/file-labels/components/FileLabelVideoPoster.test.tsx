import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { batchGetFileLinks } from '@/features/file-explorer/services/file.api';
import { useFileLabelVideoSources } from '../hooks/useFileLabelVideoSources';
import { FileLabelVideoPoster } from './FileLabelVideoPoster';

vi.mock('@/features/file-explorer/services/file.api', () => ({ batchGetFileLinks: vi.fn() }));

function makeVideo() {
  return {
    src: '', currentTime: 0, duration: 8, videoWidth: 1920, videoHeight: 1080, seeking: false,
    onloadedmetadata: null as (() => void) | null, onloadeddata: null as (() => void) | null,
    onseeked: null as (() => void) | null, onerror: null as (() => void) | null,
    removeAttribute: vi.fn(), load: vi.fn(),
  };
}
function makeCanvas() {
  const context = { drawImage: vi.fn() };
  return { width: 0, height: 0, getContext: () => context };
}

const videos: ReturnType<typeof makeVideo>[] = [];
const stills: ReturnType<typeof makeCanvas>[] = [];
const observed = new Set<HTMLElement>();
let notify: (visible: boolean, targets?: HTMLElement[]) => void;
let renderer: ReactTestRenderer;
function List({ ids, updatedAt, revision = 0, visible = true, retainPreviews = visible }: {
  ids: number[]; updatedAt?: string; revision?: number; visible?: boolean; retainPreviews?: boolean;
}) {
  const sources = useFileLabelVideoSources(8, visible, revision, retainPreviews);
  return <>{ids.map((id, index) => <FileLabelVideoPoster key={`${index}:${id}`} nodeId={id} updatedAt={updatedAt} sources={sources}
    fallback={<i>video icon</i>} />)}</>;
}
function render(ids: number[], updatedAt?: string) {
  act(() => {
    renderer = create(<List ids={ids} updatedAt={updatedAt} />, {
      createNodeMock: ({ type }) => type === 'canvas' ? makeCanvas() : {},
    });
  });
}
beforeEach(() => {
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
  expect(video.currentTime).toBe(0.2);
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

  act(() => notify(false));
  expect(renderer.root.findAllByType('canvas')).toHaveLength(0);
  act(() => notify(true));
  expect(renderer.root.findAllByType('canvas')).toHaveLength(1);
  expect(videos).toHaveLength(1);
  expect(batchGetFileLinks).toHaveBeenCalledOnce();

  act(() => renderer.update(<List ids={[1]} updatedAt="v2" />));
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

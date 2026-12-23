import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { batchGetFileLinks } from '@/features/file-explorer/services/file.api';
import { isFileLabelVideoPreviewSupported, useFileLabelVideoSources } from '../hooks/useFileLabelVideoSources';
import { FileLabelVideoCard } from './FileLabelVideoCard';

vi.mock('@/features/file-explorer/services/file.api', () => ({ batchGetFileLinks: vi.fn() }));

const allIds = Array.from({ length: 66 }, (_, i) => 11 + i);
const ids = allIds.slice(0, 6);
const targets = new Map(allIds.map(id => [id, Object.assign(new EventTarget(), { id, focus: vi.fn(), contains: () => false })]));
const selectCard = vi.fn();
const openCard = vi.fn();
let renderer: ReactTestRenderer;
let deliver: (ids: readonly number[], visible: boolean) => void;
let media: ReturnType<typeof createMedia>;
const drawPoster = vi.fn();
function createMedia() {
  return { videoWidth: 1920, videoHeight: 1080, clientWidth: 240, clientHeight: 135, seeking: false, currentTime: 0.7, ended: false, play: vi.fn(async () => {}), pause: vi.fn(),
    removeAttribute: vi.fn(), load: vi.fn() };
}
function Grid({ active = true, retainPreviews = active, items = ids }: { active?: boolean; retainPreviews?: boolean; items?: number[] }) {
  const sources = useFileLabelVideoSources(42, active, 0, retainPreviews);
  return <>{items.map(id => <FileLabelVideoCard key={id} data-node={id} nodeId={id}
    sources={active ? sources : null} retainPreviews={retainPreviews}
    selected={false} name={`Clip ${id}`} caption={`Clip ${id}`} fallback={<i />}
    onSelect={() => selectCard(id)} onOpen={() => openCard(id)} />)}</>;
}
function render(items = ids) {
  act(() => {
    renderer = create(<Grid items={items} />, { createNodeMock: ({ type, props }) => {
      if (props['data-video-preview']) return targets.get(props['data-video-preview']);
      if (type === 'video') return media;
      if (type === 'canvas') return { width: 0, height: 0, getContext: () => ({ drawImage: drawPoster }) };
      return null;
    } });
  });
}
const card = (id: number) => renderer.root.findAllByType('div').find(card => card.props['data-node'] === id)!;
const button = (id: number) => card(id).findByType('button');
const click = (id: number) => act(() => button(id).props.onClick({ detail: 1, currentTarget: targets.get(id), stopPropagation() {} }));
const frame = (id: number) => card(id).findByType('video').props;

beforeEach(() => {
  vi.stubGlobal('window', new EventTarget());
  vi.stubGlobal('document', Object.assign(new EventTarget(), { hidden: false, defaultView: window }));
  for (const target of targets.values()) Object.assign(target, { ownerDocument: document });
  media = Object.assign(createMedia(), { ownerDocument: document });
  vi.stubGlobal('IntersectionObserver', class {
    constructor(report: (entries: unknown[]) => void) {
      deliver = (ids, visible) => report(ids.map(id => ({ target: targets.get(id), isIntersecting: visible })));
    }
    observe() {}
    unobserve() {}
    disconnect() {}
  });
  vi.mocked(batchGetFileLinks).mockImplementation(async ({ nodeIds }) => new Map(nodeIds.map(id => [id, `fixture://${id}`])));
});
afterEach(() => {
  act(() => renderer?.unmount());
  vi.unstubAllGlobals();
  vi.resetAllMocks();
  vi.useRealTimers();
});

it('batches visible links, limits concurrent first frames and shows play only after a frame loads', async () => {
  render();
  expect(batchGetFileLinks).not.toHaveBeenCalled();
  await act(async () => deliver(ids, true));
  expect(vi.mocked(batchGetFileLinks).mock.calls).toEqual([[{ libraryId: 42, nodeIds: ids, expiry: 60 }]]);
  expect(renderer.root.findAllByType('video').map(item => item.props.src)).toEqual(['fixture://11', 'fixture://12', 'fixture://13']);
  act(() => card(16).props.onClick({ detail: 1, currentTarget: targets.get(16) }));
  expect(selectCard).toHaveBeenCalledWith(16);
  expect(media.play).not.toHaveBeenCalled();
  act(() => card(16).props.onDoubleClick());
  expect(openCard).toHaveBeenCalledWith(16);
  expect(card(16).findAllByType('button')).toHaveLength(0);
  expect(card(11).findAllByType('button')).toHaveLength(0);
  act(() => frame(11).onLoadedData({ currentTarget: media }));
  click(11);
  expect(media.play).toHaveBeenCalledOnce();
  expect(frame(14).src).toBe('fixture://14');
  expect(card(15).findAllByType('video')).toHaveLength(0);
  act(() => deliver([12], false));
  expect(card(12).findAllByType('video')).toHaveLength(0);
  expect(frame(15).src).toBe('fixture://15');
  expect(media.removeAttribute).toHaveBeenCalledWith('src');
});

it('returns to the sampled cover on blur, outside press or hide, even from a manual pause', async () => {
  render();
  await act(async () => deliver([11], true));
  Object.assign(media, { duration: 15, paused: true });
  act(() => frame(11).onLoadedMetadata({ currentTarget: media }));
  expect(media.currentTime).toBe(0.5);
  act(() => frame(11).onLoadedData({ currentTarget: media }));
  const canvas = card(11).findByType('canvas');
  for (const leave of [
    () => targets.get(11)!.dispatchEvent(new Event('focusout')),
    () => document.dispatchEvent(new Event('pointerdown', { cancelable: true })),
    () => window.dispatchEvent(new Event('blur')),
    () => {
      Object.assign(document, { hidden: true });
      document.dispatchEvent(new Event('visibilitychange'));
    },
  ]) {
    click(11);
    expect(media.currentTime).toBe(0);
    media.currentTime = 3;
    click(11);
    expect(button(11).props['aria-pressed']).toBe(false);
    expect(canvas.props.style.visibility).toBe('hidden');
    click(11);
    expect(media.currentTime).toBe(3);
    click(11);
    act(leave);
    expect(media.currentTime).toBe(0);
    act(() => frame(11).onPause({ currentTarget: media }));
    act(() => frame(11).onSeeked({ currentTarget: media }));
    expect(canvas.props.style.visibility).toBe('visible');
    expect(drawPoster).toHaveBeenCalledOnce();
    expect(button(11).props['aria-pressed']).toBe(false);
  }
});

it('stops active playback on focus loss, scrolling and workspace changes', async () => {
  render();
  await act(async () => deliver([11], true));
  act(() => frame(11).onLoadedData({ currentTarget: media }));
  click(11);
  media.currentTime = 4;
  act(() => { window.dispatchEvent(new Event('blur')); });
  expect(button(11).props['aria-pressed']).toBe(false);
  expect(media.currentTime).toBe(0);
  click(11);
  media.currentTime = 5;
  const canvas = card(11).findByType('canvas');
  act(() => deliver([11], false));
  expect(card(11).findAllByType('video')).toHaveLength(0);
  expect(canvas.props.style.visibility).toBe('visible');
  const plays = media.play.mock.calls.length;
  act(() => deliver([11], true));
  expect(card(11).findByType('canvas')).toBe(canvas);
  expect(card(11).findAllByType('video')).toHaveLength(0);
  expect(card(11).findAllByType('i')).toHaveLength(0);
  expect(button(11).props['aria-pressed']).toBe(false);
  expect(media.play).toHaveBeenCalledTimes(plays);
  Object.assign(media, { duration: 15, currentTime: 0 });
  click(11);
  expect(media.play).toHaveBeenCalledTimes(plays + 1);
  expect(canvas.props.style.visibility).toBe('visible');
  act(() => frame(11).onLoadedMetadata({ currentTarget: media }));
  expect(media.currentTime).toBe(0);
  act(() => frame(11).onLoadedData({ currentTarget: media }));
  expect(canvas.props.style.visibility).toBe('hidden');
  expect(batchGetFileLinks).toHaveBeenCalledOnce();
  act(() => renderer.update(<Grid active={false} />));
  expect(renderer.root.findAllByType('video')).toHaveLength(0);
  expect(card(11).findAllByType('button')).toHaveLength(0);
});

it('ignores a late source for an invisible card and retries a failed or timed-out decoder on demand', async () => {
  vi.useFakeTimers();
  let resolve!: (value: Map<number, string>) => void;
  vi.mocked(batchGetFileLinks).mockImplementationOnce(() => new Promise(done => { resolve = done; }));
  render();
  act(() => deliver([11], true));
  expect(card(11).findAllByType('button')).toHaveLength(0);
  act(() => deliver([11], false));
  await act(async () => resolve(new Map([[11, 'fixture://expired']])));
  expect(renderer.root.findAllByType('video')).toHaveLength(0);
  expect(media.play).not.toHaveBeenCalled();
  act(() => deliver([11], true));
  act(() => { vi.advanceTimersByTime(20_000); });
  expect(button(11).props.title).toContain('视频预览暂不可用');
  await act(async () => { click(11); });
  expect(frame(11).src).toBe('fixture://11');
  act(() => frame(11).onError({ currentTarget: media }));
  expect(button(11).props.title).toContain('点击重试');
  expect(media.play).not.toHaveBeenCalled();
  expect(card(11).findAllByType('video')).toHaveLength(0);
  expect(card(11).findByType('i')).toBeDefined();
  await act(async () => { window.dispatchEvent(new Event('online')); });
  act(() => frame(11).onLoadedData({ currentTarget: media }));
  expect(button(11).props.title).toBe('播放预览 Clip 11');
  expect(media.play).not.toHaveBeenCalled();
  expect(isFileLabelVideoPreviewSupported({ id: 11, libraryId: 42, parentId: 1, type: 'file', name: 'clip.avi' })).toBe(false);
});

it('uses a captured still in the photo frame when idle, including without tab retention', async () => {
  render();
  act(() => renderer.update(<Grid retainPreviews={false} />));
  await act(async () => deliver([11], true));
  Object.assign(media, { videoWidth: 720, videoHeight: 1280, paused: true });
  act(() => frame(11).onLoadedData({ currentTarget: media }));
  const canvas = card(11).findByType('canvas');
  const print = () => card(11).find(node => node.type === 'span' && node.props['data-has-frame'] === true);
  expect(print().props.className).toContain('file-label-thumbnail');
  expect(print().props.style.aspectRatio).toBe(9 / 16);
  expect(drawPoster).toHaveBeenCalledWith(media, 0, 0, 135, 240);
  expect(canvas.props.style.visibility).toBe('visible');
  expect(frame(11).style.opacity).toBe(0);
  click(11);
  expect(canvas.props.style.visibility).toBe('hidden');
  expect(frame(11).style.opacity).toBe(1);
  act(() => frame(11).onPause({ currentTarget: media }));
  expect(drawPoster).toHaveBeenCalledOnce();
  expect(canvas.props.style.visibility).toBe('hidden');
  expect(frame(11).style.opacity).toBe(1);
  act(() => frame(11).onEnded());
  expect(canvas.props.style.visibility).toBe('visible');
  expect(print().props.style.aspectRatio).toBe(9 / 16);
  act(() => deliver([11], false));
  expect(card(11).findAllByType('canvas')).toHaveLength(0);
});

it('enlarges the same portrait cover before and after a rewind without fetching another video', async () => {
  let resize!: () => void;
  const disconnect = vi.fn();
  vi.stubGlobal('ResizeObserver', class {
    constructor(report: () => void) { resize = report; }
    observe() {}
    disconnect = disconnect;
  });
  Object.assign(window, { devicePixelRatio: 2 });
  Object.assign(media, { videoWidth: 720, videoHeight: 1280, clientWidth: 22, clientHeight: 38 });
  render();
  await act(async () => deliver([11], true));
  act(() => frame(11).onLoadedData({ currentTarget: media }));
  expect(drawPoster).toHaveBeenLastCalledWith(media, 0, 0, 43, 76);
  Object.assign(media, { clientWidth: 87, clientHeight: 154 });
  act(() => resize());
  expect(drawPoster).toHaveBeenLastCalledWith(media, 0, 0, 173, 308);
  Object.assign(media, { clientWidth: 46, clientHeight: 82 });
  act(() => resize());
  expect(drawPoster).toHaveBeenCalledTimes(2);
  expect(batchGetFileLinks).toHaveBeenCalledOnce();
  click(11);
  expect(disconnect).toHaveBeenCalledOnce();
  act(() => { window.dispatchEvent(new Event('blur')); });
  expect(media.currentTime).toBe(0);
  Object.assign(media, { clientWidth: 108, clientHeight: 192 });
  act(() => resize());
  expect(media.currentTime).toBe(0.7);
  expect(drawPoster).toHaveBeenCalledTimes(2);
  act(() => frame(11).onSeeked({ currentTarget: media }));
  expect(drawPoster).toHaveBeenLastCalledWith(media, 0, 0, 216, 384);
  expect(batchGetFileLinks).toHaveBeenCalledOnce();
  click(11);
  expect(media.currentTime).toBe(0);
});

it('only reopens a scrolled-back video for a larger cover, using the original sample time', async () => {
  let resize!: () => void;
  let observed!: HTMLElement;
  vi.stubGlobal('ResizeObserver', class {
    constructor(report: () => void) { resize = report; }
    observe(element: HTMLElement) { observed = element; }
    disconnect() {}
  });
  render();
  await act(async () => deliver([11], true));
  Object.assign(media, { clientWidth: 80, clientHeight: 45, duration: 12 });
  act(() => frame(11).onLoadedData({ currentTarget: media }));
  act(() => deliver([11], false));
  act(() => deliver([11], true));
  Object.assign(observed, { clientWidth: 80, clientHeight: 45 });
  act(() => resize());
  expect(card(11).findAllByType('video')).toHaveLength(0);
  Object.assign(observed, { clientWidth: 160, clientHeight: 90 });
  act(() => resize());
  expect(card(11).findByType('canvas').props.style.visibility).toBe('visible');
  Object.assign(media, { clientWidth: 160, clientHeight: 90, currentTime: 0 });
  act(() => frame(11).onLoadedMetadata({ currentTarget: media }));
  expect(media.currentTime).toBe(0.7);
  act(() => frame(11).onSeeked({ currentTarget: media }));
  expect(drawPoster).toHaveBeenLastCalledWith(media, 0, 0, 160, 90);
  expect(media.play).not.toHaveBeenCalled();
});

it('offers play on a retained cover after a short tab switch and keeps the cover if the new stream fails', async () => {
  render();
  await act(async () => deliver([11], true));
  media.seeking = true;
  act(() => frame(11).onLoadedData({ currentTarget: media }));
  expect(drawPoster).not.toHaveBeenCalled();
  expect(card(11).findAllByType('button')).toHaveLength(0);
  media.seeking = false;
  act(() => frame(11).onSeeked({ currentTarget: media }));
  act(() => frame(11).onSeeked({ currentTarget: media }));
  expect(drawPoster).toHaveBeenCalledOnce();
  expect(drawPoster).toHaveBeenCalledWith(media, 0, 0, 240, 135);
  click(11);
  const canvas = card(11).findByType('canvas');
  const plays = media.play.mock.calls.length;
  act(() => renderer.update(<Grid active={false} retainPreviews />));
  expect(card(11).findAllByType('video')).toHaveLength(0);
  expect(media.removeAttribute).toHaveBeenCalledWith('src');
  expect(media.pause).toHaveBeenCalled();
  expect(card(11).findByType('canvas')).toBe(canvas);
  expect(canvas.props.style.visibility).toBe('visible');
  expect(card(11).findAllByType('i')).toHaveLength(0);
  expect(card(11).findAllByType('button')).toHaveLength(0);

  act(() => renderer.update(<Grid />));
  expect(card(11).findByType('canvas')).toBe(canvas);
  await act(async () => deliver([11], true));
  expect(canvas.props.style.visibility).toBe('visible');
  expect(card(11).findAllByType('video')).toHaveLength(0);
  expect(batchGetFileLinks).toHaveBeenCalledOnce();
  expect(button(11).props['aria-pressed']).toBe(false);
  expect(media.play).toHaveBeenCalledTimes(plays);
  expect(drawPoster).toHaveBeenCalledOnce();
  await act(async () => { click(11); });
  expect(batchGetFileLinks).toHaveBeenCalledTimes(2);
  act(() => frame(11).onError({ currentTarget: media }));
  expect(card(11).findByType('canvas')).toBe(canvas);
  expect(button(11).props.title).toContain('点击重试');
  expect(card(11).findAllByType('i')).toHaveLength(0);
});

it('keeps offscreen stills until hidden preview retention expires', async () => {
  render();
  await act(async () => deliver([11, 12], true));
  Object.assign(media, { clientWidth: 60, clientHeight: 34 });
  act(() => frame(11).onLoadedData({ currentTarget: media }));
  act(() => frame(12).onLoadedData({ currentTarget: media }));
  expect(drawPoster).toHaveBeenCalledWith(media, 0, 0, 60, 34);
  act(() => deliver([12], false));
  expect(card(12).findByType('canvas').props.style.visibility).toBe('visible');
  act(() => renderer.update(<Grid active={false} retainPreviews />));
  expect(card(11).findByType('canvas').props.style.visibility).toBe('visible');
  act(() => renderer.update(<Grid active={false} retainPreviews={false} />));
  expect(renderer.root.findAllByType('canvas')).toHaveLength(0);
  act(() => renderer.update(<Grid />));
  expect(card(11).findByType('i')).toBeDefined();
});

it.each([
  { edge: 60, retained: 64 },
  { edge: 384, retained: 28 },
])('bounds offscreen $edge px covers without evicting visible ones', async ({ edge, retained }) => {
  Object.assign(media, { videoWidth: 480, videoHeight: 480, clientWidth: edge, clientHeight: edge });
  const items = allIds.slice(0, retained + 2);
  render(items);
  await act(async () => deliver(items, true));
  for (const id of items) act(() => frame(id).onLoadedData({ currentTarget: media }));
  act(() => deliver(items.slice(1), false));
  expect(card(11).findByType('canvas')).toBeDefined();
  expect(card(12).findAllByType('canvas')).toHaveLength(0);
  expect(renderer.root.findAllByType('canvas')).toHaveLength(retained + 1);
  act(() => deliver([12, 13], true));
  expect(frame(12).src).toBe('fixture://12');
  expect(card(13).findAllByType('video')).toHaveLength(0);
});

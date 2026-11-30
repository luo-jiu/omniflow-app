import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { batchGetFileLinks } from '@/features/file-explorer/services/file.api';
import { isFileLabelVideoPreviewSupported, useFileLabelVideoSources } from '../hooks/useFileLabelVideoSources';
import { FileLabelVideoCard } from './FileLabelVideoCard';

vi.mock('@/features/file-explorer/services/file.api', () => ({ batchGetFileLinks: vi.fn() }));

const ids = [11, 12, 13, 14, 15, 16];
const targets = new Map(ids.map(id => [id, { id, focus: vi.fn(), contains: (target: unknown) => Boolean(target) }]));
const selectCard = vi.fn();
const openCard = vi.fn();
let renderer: ReactTestRenderer;
let deliver: (ids: readonly number[], visible: boolean) => void;
let media: ReturnType<typeof createMedia>;
const drawPoster = vi.fn();
function createMedia() {
  return { videoWidth: 1920, videoHeight: 1080, clientWidth: 240, seeking: false, currentTime: 0.7, ended: false, play: vi.fn(async () => {}), pause: vi.fn(),
    removeAttribute: vi.fn(), load: vi.fn() };
}
function Grid({ active = true, retainPreviews = active }: { active?: boolean; retainPreviews?: boolean }) {
  const sources = useFileLabelVideoSources(42, active, 0, retainPreviews);
  return <>{ids.map(id => <FileLabelVideoCard key={id} data-node={id} nodeId={id}
    sources={active ? sources : null} retainPreviews={retainPreviews}
    selected={false} name={`Clip ${id}`} caption={`Clip ${id}`} fallback={<i />}
    onSelect={() => selectCard(id)} onOpen={() => openCard(id)} />)}</>;
}
function render() {
  act(() => {
    renderer = create(<Grid />, { createNodeMock: ({ type, props }) => {
      if (type === 'div') return targets.get(props['data-node']);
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
  media = createMedia();
  vi.stubGlobal('window', new EventTarget());
  vi.stubGlobal('document', Object.assign(new EventTarget(), { hidden: false }));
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

it('pauses on a second click, card blur, window blur, document hide, scrolling and workspace changes', async () => {
  render();
  await act(async () => deliver([11], true));
  act(() => frame(11).onLoadedData({ currentTarget: media }));
  click(11);
  click(11);
  expect(button(11).props['aria-pressed']).toBe(false);
  for (const leave of [() => card(11).props.onBlur({ currentTarget: targets.get(11), relatedTarget: null }), () => window.dispatchEvent(new Event('blur')), () => {
    Object.assign(document, { hidden: true });
    document.dispatchEvent(new Event('visibilitychange'));
  }]) {
    click(11);
    act(leave);
    expect(button(11).props['aria-pressed']).toBe(false);
  }
  Object.assign(document, { hidden: false });
  click(11);
  act(() => deliver([11], false));
  expect(card(11).findAllByType('video')).toHaveLength(0);
  const plays = media.play.mock.calls.length;
  act(() => deliver([11], true));
  act(() => frame(11).onLoadedData({ currentTarget: media }));
  expect(button(11).props['aria-pressed']).toBe(false);
  expect(media.play).toHaveBeenCalledTimes(plays);
  click(11);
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
  expect(button(11).props.title).toBe('播放预览');
  expect(media.play).not.toHaveBeenCalled();
  expect(isFileLabelVideoPreviewSupported({ id: 11, libraryId: 42, parentId: 1, type: 'file', name: 'clip.avi' })).toBe(false);
});

it('keeps a single small poster through a short tab switch and waits for a fresh frame before offering play', async () => {
  render();
  await act(async () => deliver([11], true));
  media.seeking = true;
  act(() => frame(11).onLoadedData({ currentTarget: media }));
  expect(drawPoster).not.toHaveBeenCalled();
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
  expect(card(11).findAllByType('button')).toHaveLength(0);
  act(() => frame(11).onLoadedData({ currentTarget: media }));
  expect(canvas.props.style.visibility).toBe('hidden');
  expect(button(11).props['aria-pressed']).toBe(false);
  expect(media.play).toHaveBeenCalledTimes(plays);
  expect(drawPoster).toHaveBeenCalledOnce();
  act(() => frame(11).onError({ currentTarget: media }));
  expect(card(11).findAllByType('canvas')).toHaveLength(0);
  expect(card(11).findByType('i')).toBeDefined();
});

it('releases grid stills outside the viewport and when hidden preview retention expires', async () => {
  render();
  await act(async () => deliver([11, 12], true));
  media.clientWidth = 60;
  act(() => frame(11).onLoadedData({ currentTarget: media }));
  act(() => frame(12).onLoadedData({ currentTarget: media }));
  expect(drawPoster).toHaveBeenCalledWith(media, 0, 0, 60, 34);
  act(() => deliver([12], false));
  expect(card(12).findAllByType('canvas')).toHaveLength(0);
  act(() => renderer.update(<Grid active={false} retainPreviews />));
  expect(card(11).findByType('canvas').props.style.visibility).toBe('visible');
  act(() => renderer.update(<Grid active={false} retainPreviews={false} />));
  expect(renderer.root.findAllByType('canvas')).toHaveLength(0);
  act(() => renderer.update(<Grid />));
  expect(card(11).findByType('i')).toBeDefined();
});

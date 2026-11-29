import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { batchGetFileLinks } from '@/features/file-explorer/services/file.api';
import { isFileLabelVideoPreviewSupported, useFileLabelVideoSources } from '../hooks/useFileLabelVideoSources';
import { FileLabelVideoCard } from './FileLabelVideoCard';

vi.mock('@/features/file-explorer/services/file.api', () => ({ batchGetFileLinks: vi.fn() }));

const ids = [11, 12, 13, 14, 15, 16];
const targets = new Map(ids.map(id => [id, { id, focus: vi.fn() }]));
let renderer: ReactTestRenderer;
let deliver: (ids: readonly number[], visible: boolean) => void;
let media: ReturnType<typeof createMedia>;
function createMedia() {
  return { currentTime: 0.7, ended: false, play: vi.fn(async () => {}), pause: vi.fn(),
    removeAttribute: vi.fn(), load: vi.fn() };
}
function Grid({ active = true }: { active?: boolean }) {
  const sources = useFileLabelVideoSources(42, active);
  return <>{ids.map(id => <FileLabelVideoCard key={id} data-node={id} nodeId={id} sources={sources}
    selected={false} name={`Clip ${id}`} caption={`Clip ${id}`} fallback={<i />} />)}</>;
}
function render() {
  act(() => {
    renderer = create(<Grid />, { createNodeMock: ({ type, props }) => {
      if (type === 'button') return targets.get(props['data-node']);
      if (type === 'video') return media;
      return null;
    } });
  });
}
const button = (id: number) => renderer.root.findAllByType('button').find(card => card.props['data-node'] === id)!;
const click = (id: number) => act(() => button(id).props.onClick({ detail: 1, currentTarget: targets.get(id) }));
const frame = (id: number) => button(id).findByType('video').props;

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

it('batches visible links, limits concurrent first frames, and prioritizes the clicked card', async () => {
  render();
  expect(batchGetFileLinks).not.toHaveBeenCalled();
  await act(async () => deliver(ids, true));
  expect(vi.mocked(batchGetFileLinks).mock.calls).toEqual([[{ libraryId: 42, nodeIds: ids, expiry: 60 }]]);
  expect(renderer.root.findAllByType('video').map(item => item.props.src)).toEqual(['fixture://11', 'fixture://12', 'fixture://13']);
  click(16);
  expect(frame(16)).toMatchObject({ src: 'fixture://16', muted: true, preload: 'metadata' });
  expect(media.play).toHaveBeenCalledOnce();
  act(() => frame(16).onLoadedData({ currentTarget: media }));
  act(() => frame(11).onLoadedData({ currentTarget: media }));
  expect(frame(14).src).toBe('fixture://14');
  expect(button(15).findAllByType('video')).toHaveLength(0);
  act(() => deliver([12], false));
  expect(button(12).findAllByType('video')).toHaveLength(0);
  expect(frame(15).src).toBe('fixture://15');
  expect(media.removeAttribute).toHaveBeenCalledWith('src');
});

it('pauses on a second click, card blur, window blur, document hide, scrolling and workspace changes', async () => {
  render();
  await act(async () => deliver([11], true));
  click(11);
  click(11);
  expect(button(11).props['aria-pressed']).toBe(false);
  for (const leave of [() => button(11).props.onBlur(), () => window.dispatchEvent(new Event('blur')), () => {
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
  expect(button(11).findAllByType('video')).toHaveLength(0);
  const plays = media.play.mock.calls.length;
  act(() => deliver([11], true));
  expect(button(11).props['aria-pressed']).toBe(false);
  expect(media.play).toHaveBeenCalledTimes(plays);
  click(11);
  act(() => renderer.update(<Grid active={false} />));
  expect(renderer.root.findAllByType('video')).toHaveLength(0);
  expect(button(11).props['aria-pressed']).toBe(false);
});

it('ignores a late source for an invisible card and retries a failed or timed-out decoder on demand', async () => {
  vi.useFakeTimers();
  let resolve!: (value: Map<number, string>) => void;
  vi.mocked(batchGetFileLinks).mockImplementationOnce(() => new Promise(done => { resolve = done; }));
  render();
  act(() => deliver([11], true));
  click(11);
  act(() => deliver([11], false));
  await act(async () => resolve(new Map([[11, 'fixture://expired']])));
  expect(renderer.root.findAllByType('video')).toHaveLength(0);
  expect(media.play).not.toHaveBeenCalled();
  act(() => deliver([11], true));
  act(() => { vi.advanceTimersByTime(20_000); });
  expect(button(11).props.title).toContain('重试视频预览');
  await act(async () => { click(11); });
  expect(frame(11).src).toBe('fixture://11');
  act(() => frame(11).onError({ currentTarget: media }));
  expect(button(11).props['aria-pressed']).toBe(false);
  expect(button(11).findAllByType('video')).toHaveLength(0);
  expect(button(11).findByType('i')).toBeDefined();
  expect(isFileLabelVideoPreviewSupported({ id: 11, libraryId: 42, parentId: 1, type: 'file', name: 'clip.avi' })).toBe(false);
});

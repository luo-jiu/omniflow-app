import TestRenderer, { act } from 'react-test-renderer';
import { afterEach, expect, it, vi } from 'vitest';
import { AudioSpectrumVisualizer } from '.';

const readLevels = vi.hoisted(() => vi.fn<(levels: Float32Array, count: number) => boolean>());
vi.mock('@/features/file-viewer/services/global-audio-player', () => ({
  globalAudioPlayer: { getState: () => ({ src: 'track' }), readSpectrumLevels: readLevels },
}));

const colors = { primary: '#7546ae', mirrored: '#503577' };
const ring = (playing = true, enabled = true, url = 'track') => (
  <AudioSpectrumVisualizer colors={colors} shape="ring" enabled={enabled} isPlaying={playing} url={url} />
);
let renderer: TestRenderer.ReactTestRenderer;
afterEach(() => {
  act(() => renderer?.unmount());
  vi.unstubAllGlobals();
  readLevels.mockReset();
});

function mount(element = ring()) {
  let nextId = 0;
  const frames = new Map<number, FrameRequestCallback>();
  vi.stubGlobal('window', {
    devicePixelRatio: 2,
    requestAnimationFrame(frame: FrameRequestCallback) { frames.set(++nextId, frame); return nextId; },
    cancelAnimationFrame(id: number) { frames.delete(id); },
  });
  let resize!: (size: number) => void;
  vi.stubGlobal('ResizeObserver', class {
    constructor(callback: ResizeObserverCallback) {
      resize = size => callback([{ contentRect: { width: size, height: size } } as ResizeObserverEntry], this as unknown as ResizeObserver);
    }
    observe() {}
    disconnect() {}
  });
  const inner: number[] = [];
  const outer: number[] = [];
  const context = {
    clearRect() { inner.length = 0; outer.length = 0; },
    moveTo(x: number, y: number) { inner.push(Math.hypot(x, y)); },
    lineTo(x: number, y: number) { outer.push(Math.hypot(x, y)); },
    translate: vi.fn(), roundRect: vi.fn(), lineWidth: 0, lineCap: '', strokeStyle: '',
    beginPath() {}, stroke() {}, fill() {}, save() {}, restore() {},
  };
  const canvas = { width: 0, height: 0, clientWidth: 300, clientHeight: 300, getContext: () => context };
  act(() => {
    renderer = TestRenderer.create(element, { createNodeMock: node => node.type === 'canvas' ? canvas : null });
  });
  const tick = () => {
    const callbacks = [...frames.values()];
    frames.clear();
    callbacks.forEach(callback => callback(0));
  };
  return { canvas, context, inner, outer, frames, resize: (size: number) => resize(size), tick };
}

it('mirrors one real FFT read across both semicircles, staying outside the record and inside the ring', () => {
  readLevels.mockImplementation((levels, count) => {
    levels.fill(1, 0, count / 2);
    return true;
  });
  const { context, inner, outer, tick, canvas } = mount();
  expect(readLevels).toHaveBeenCalledOnce();
  expect(readLevels).toHaveBeenCalledWith(expect.any(Float32Array), 60);
  expect(context.translate).toHaveBeenCalledWith(300, 300);
  expect(context.lineCap).toBe('round');
  expect(context.strokeStyle).toBe(colors.primary);
  expect(outer).toHaveLength(120);
  const first = outer[0];
  for (let i = 0; i < 20; i++) tick();
  expect(outer[0]).toBeGreaterThan(first);
  expect(outer[0]).toBeCloseTo(outer[119]);
  expect(outer[0]).toBeGreaterThan(outer[59]);
  expect(Math.min(...inner) - context.lineWidth / 2).toBeCloseTo(canvas.width * 0.445);
  expect(Math.max(...outer) + context.lineWidth / 2).toBeCloseTo(canvas.width * 0.47);
});

it('settles on stationary dots after pause and resizes the idle ring without polling the player', () => {
  readLevels.mockImplementation(levels => { levels.fill(1); return true; });
  const { frames, tick, inner, outer, resize, canvas } = mount();
  act(() => renderer.update(ring(false)));
  expect(frames.size).toBe(1);
  for (let i = 0; i < 60; i++) tick();
  expect(frames.size).toBe(0);
  expect(outer[0] - inner[0]).toBeLessThan(1);
  resize(180);
  expect(canvas.width).toBe(360);
  expect(outer).toHaveLength(120);
  act(() => renderer.update(ring(true, false)));
  expect(outer).toHaveLength(120);
  expect(frames.size).toBe(0);
  expect(readLevels).toHaveBeenCalledOnce();
});

it('discards stale heights on track or shape changes and leaves only one animation loop', () => {
  readLevels.mockImplementation(levels => { levels.fill(1); return true; });
  const { context, frames, inner, outer } = mount();
  act(() => renderer.update(ring(true, true, 'other')));
  expect(outer[0] - inner[0]).toBeLessThan(1);
  expect(readLevels).toHaveBeenCalledOnce();
  act(() => renderer.update(<AudioSpectrumVisualizer colors={colors} enabled isPlaying url="track" />));
  expect(context.roundRect).toHaveBeenCalled();
  expect(outer).toHaveLength(0);
  expect(frames.size).toBe(1);
  act(() => renderer.unmount());
  expect(frames.size).toBe(0);
});

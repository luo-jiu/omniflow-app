import TestRenderer, { act } from 'react-test-renderer';
import { afterEach, expect, it, vi } from 'vitest';
import { ViewerInputContext } from '@/contexts/viewer-input.context';
import { AudioSpectrumVisualizer } from '.';

const readLevels = vi.hoisted(() => vi.fn<(levels: Float32Array, count: number, bands?: Float32Array) => boolean>());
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
  vi.stubGlobal('devicePixelRatio', 2);
  vi.stubGlobal('requestAnimationFrame', (frame: FrameRequestCallback) => {
    frames.set(++nextId, frame);
    return nextId;
  });
  vi.stubGlobal('cancelAnimationFrame', (id: number) => frames.delete(id));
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

it('uses the host clock, pixel ratio and observer when moving a canvas across windows', () => {
  const observe = vi.fn(), disconnect = vi.fn();
  const child = {
    devicePixelRatio: 1,
    performance: { now: vi.fn(() => 800) },
    requestAnimationFrame: vi.fn(() => 42),
    cancelAnimationFrame: vi.fn(),
    ResizeObserver: class { observe = observe; disconnect = disconnect; },
  };
  const childWindow = { document: { defaultView: child } } as unknown as Window;
  const render = (host: Window | null) => (
    <ViewerInputContext.Provider value={{ window: host, windowId: host ? 'aux' : 'main', focused: true }}>
      {ring()}
    </ViewerInputContext.Provider>
  );
  const { canvas, frames } = mount(render(null));
  const node = renderer.root.findByType('canvas');
  expect(canvas.width).toBe(600);
  expect(frames.size).toBe(1);
  act(() => renderer.update(render(childWindow)));
  expect(renderer.root.findByType('canvas')).toBe(node);
  expect(frames.size).toBe(0);
  expect(observe).toHaveBeenCalledWith(canvas);
  expect(canvas.width).toBe(300);
  expect(child.performance.now).toHaveBeenCalled();
  expect(child.requestAnimationFrame).toHaveBeenCalledOnce();
  act(() => renderer.update(render(null)));
  expect(child.cancelAnimationFrame).toHaveBeenCalledWith(42);
  expect(disconnect).toHaveBeenCalledOnce();
  expect(canvas.width).toBe(600);
  expect(frames.size).toBe(1);
});

it('mirrors one real FFT read across both semicircles, staying outside the record and inside the ring', () => {
  readLevels.mockImplementation((levels, count) => {
    levels.fill(1, 0, count / 2);
    return true;
  });
  const { context, inner, outer, tick, canvas } = mount();
  expect(readLevels).toHaveBeenCalledOnce();
  expect(readLevels).toHaveBeenCalledWith(expect.any(Float32Array), 60, undefined);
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

function sidebarMeter() {
  const heights = Array<string>(5).fill('');
  const children = heights.map((_, i) => ({ style: {
    getPropertyValue: () => heights[i],
    setProperty: (_name: string, value: string) => { heights[i] = value; },
  } }));
  const meterRef = { current: { children } as unknown as SVGSVGElement };
  const meter = (enabled = true, url = 'track') => <AudioSpectrumVisualizer shape="meter" meterRef={meterRef}
    colors={colors} enabled={enabled} isPlaying url={url} />;
  return { heights, meter };
}

it('samples the sidebar at most once per 50ms and settles on dots without live data in lyrics mode', () => {
  let now = 0;
  vi.stubGlobal('performance', { now: () => now });
  const { heights, meter } = sidebarMeter();
  readLevels.mockImplementation((_levels, count, bands) => {
    expect(count).toBe(0);
    bands!.set([0, 0, 1, 0, 0]);
    return true;
  });
  const { frames, tick } = mount(meter(true));
  expect(renderer.root.findAllByType('canvas')).toHaveLength(0);
  expect(heights).toEqual(['2px', '2px', '8px', '2px', '2px']);
  now = 16;
  tick();
  expect(readLevels).toHaveBeenCalledOnce();
  readLevels.mockReturnValue(false);
  now = 50;
  tick();
  expect(parseFloat(heights[2])).toBeLessThan(8);
  expect(parseFloat(heights[2])).toBeGreaterThan(2);
  now = 800;
  tick();
  expect(heights).toEqual(Array(5).fill('2px'));
  act(() => renderer.update(meter(false)));
  expect(frames.size).toBe(0);
});

it('lifts a brief treble attack independently of sustained bass and resets on a new source', () => {
  let now = 0;
  vi.stubGlobal('performance', { now: () => now });
  const { heights, meter } = sidebarMeter();
  const input = [0.8, 0.4, 0.3, 0.35, 0.25];
  readLevels.mockImplementation((_levels, _count, bands) => { bands!.set(input); return true; });
  const { tick } = mount(meter());
  const advance = () => { now += 50; tick(); };
  for (let i = 0; i < 20; i++) advance();
  const steady = heights.slice();
  input[4] = 0.6;
  advance();
  expect(heights.slice(0, 4)).toEqual(steady.slice(0, 4));
  expect(parseFloat(heights[4]) - parseFloat(steady[4])).toBeGreaterThan(4);
  input[4] = 0.25;
  advance();
  expect(parseFloat(heights[4])).toBeLessThan(7);
  act(() => renderer.update(meter(true, 'other')));
  expect(heights).toEqual(Array(5).fill('2px'));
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

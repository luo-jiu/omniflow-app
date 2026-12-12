import { afterEach, expect, it, vi } from 'vitest';
import { watchVideoFrame } from './video-media-artwork';

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

function fixture() {
  vi.useFakeTimers();
  const probe = { removeAttribute: vi.fn(), load: vi.fn(), duration: 9, currentTime: 0, onseeked: null as (() => void) | null };
  let pixels = new Uint8ClampedArray([0, 0, 0, 0]);
  const context = { drawImage: vi.fn(), getImageData: () => ({ data: pixels }) };
  const canvas = { getContext: () => context, toDataURL: () => `frame:${pixels.join(',')}` };
  vi.stubGlobal('document', { createElement: (tag: string) => tag === 'canvas' ? canvas : probe });
  const video = Object.assign(new EventTarget(), {
    videoWidth: 320, videoHeight: 180, readyState: 4, currentSrc: 'blob:fixture', currentTime: 1, paused: false,
  });
  const publish = vi.fn();
  watchVideoFrame(video as HTMLVideoElement, publish);
  return { video, publish, probe, paint: (values: number[]) => { pixels = new Uint8ClampedArray(values); } };
}

it('waits for a painted frame through an empty canvas and a black opening', () => {
  const { video, publish, paint } = fixture();
  paint([0, 0, 0, 255]);
  video.dispatchEvent(new Event('playing'));
  expect(publish).not.toHaveBeenCalled();
  paint([100, 75, 150, 255]);
  video.dispatchEvent(new Event('timeupdate'));
  expect(publish).toHaveBeenCalledWith('frame:100,75,150,255');
  vi.runAllTimers();
  expect(publish).toHaveBeenCalledOnce();
});

it('settles on an actually painted dark frame after the bounded sampling window', () => {
  const { video, publish, paint } = fixture();
  paint([0, 0, 0, 255]);
  video.dispatchEvent(new Event('playing'));
  vi.advanceTimersByTime(8000);
  expect(publish).toHaveBeenCalledWith('frame:0,0,0,255');
});

it('does not publish a transparent frame as a black JPEG', () => {
  const { publish } = fixture();
  vi.advanceTimersByTime(8000);
  expect(publish).not.toHaveBeenCalled();
});

import { expect, it, vi } from 'vitest';
import { restoreGalleryVideo, type GalleryVideoSelection } from './gallery-video-resume';

function mount(play = false) {
  const video = Object.assign(new EventTarget(), { currentTime: 0, duration: NaN, paused: true, play: vi.fn(async () => {}) });
  const selection = { id: 7, play, position: (pending: AbortController) =>
    Promise.resolve({ seconds: 3.25, resumeSignal: pending.signal }) };
  const pending: { current: GalleryVideoSelection | undefined } = { current: selection };
  const cancel = restoreGalleryVideo(video as unknown as HTMLVideoElement, selection, pending);
  return { video, pending, cancel };
}

it.each([true, false])('restores the selected video and plays only for explicit transport commands (%s)', async play => {
  const { video, cancel } = mount(play);
  await Promise.resolve();
  expect(video.currentTime).toBe(0);
  video.duration = 6;
  video.dispatchEvent(new Event('loadedmetadata'));
  await Promise.resolve();
  expect(video.currentTime).toBe(3.25);
  expect(video.play).toHaveBeenCalledTimes(play ? 1 : 0);
  cancel();
});

it.each(['seeking', 'play', 'mark', 'close'])('drops a pending resume superseded by %s', async action => {
  const { video, pending, cancel } = mount(true);
  await Promise.resolve();
  if (action === 'mark') pending.current = undefined;
  else if (action === 'close') cancel();
  else video.dispatchEvent(new Event(action));
  video.currentTime = 1.125;
  video.duration = 6;
  video.dispatchEvent(new Event('loadedmetadata'));
  await Promise.resolve();
  expect(video.currentTime).toBe(1.125);
  expect(video.play).not.toHaveBeenCalled();
  cancel();
});

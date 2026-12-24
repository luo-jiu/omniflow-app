import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { afterEach, expect, it, vi } from 'vitest';
import { LibraryWorkspaceControlsContext } from '@/contexts/library-workspace-controls.context';
import { useVideoAmbience } from './use-video-ambience';

let root: ReactTestRenderer | undefined;
afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  vi.restoreAllMocks();
});

function fixture() {
  const motion = Object.assign(new EventTarget(), { matches: false });
  const context = { globalAlpha: 1, drawImage: vi.fn() };
  const doc = Object.assign(new EventTarget(), {
    defaultView: { matchMedia: () => motion },
    hidden: false,
    createElement(tag: string) {
      expect(tag).toBe('canvas');
      return {
        parentNode: null as unknown, dataset: {}, setAttribute: vi.fn(),
        getContext: () => context, remove() { this.parentNode = null; },
      };
    },
  });
  const host = {
    ownerDocument: doc,
    appendChild: vi.fn((canvas: ReturnType<typeof doc.createElement>) => { canvas.parentNode = host; }),
  };
  const video = Object.assign(new EventTarget(), { readyState: 2, videoWidth: 1280, videoHeight: 720, seeking: false });
  const videoRef = { current: video as unknown as HTMLVideoElement };
  function Probe({ source }: { source: string | null }) {
    useVideoAmbience(videoRef, source);
    return null;
  }
  function render(source: string | null, granted = true) {
    const view = (
      <LibraryWorkspaceControlsContext.Provider value={{ workspaceBackdropHost: granted ? host as unknown as HTMLDivElement : null }}>
        <Probe source={source} />
      </LibraryWorkspaceControlsContext.Provider>
    );
    act(() => { if (root) root.update(view); else root = create(view); });
  }
  return { video, host, doc, motion, context, render };
}

it('borrows only the foreground video and detaches its canvas and listeners on handoff', () => {
  const { render, host, context, video } = fixture();
  render('first', false);
  expect(context.drawImage).not.toHaveBeenCalled();
  render('first');
  const canvas = host.appendChild.mock.calls[0][0];
  expect(canvas.parentNode).toBe(host);
  expect(context.drawImage.mock.calls[0][0]).toBe(video);
  render('first', false);
  expect(canvas.parentNode).toBeNull();
  video.dispatchEvent(new Event('seeked'));
  expect(context.drawImage).toHaveBeenCalledTimes(1);
  render('first');
  render(null);
  expect(host.appendChild.mock.calls[1][0].parentNode).toBeNull();
});

it('blends playback at a bounded rate and immediately replaces the frame after a seek', () => {
  const { render, context, video, doc } = fixture();
  const clock = vi.spyOn(performance, 'now').mockReturnValue(0);
  render('first');
  expect(context.globalAlpha).toBe(1);
  clock.mockReturnValue(100);
  video.dispatchEvent(new Event('timeupdate'));
  expect(context.drawImage).toHaveBeenCalledTimes(1);
  clock.mockReturnValue(300);
  video.dispatchEvent(new Event('timeupdate'));
  expect(context.globalAlpha).toBeLessThan(1);
  video.dispatchEvent(new Event('seeked'));
  expect(context.globalAlpha).toBe(1);
  doc.hidden = true;
  clock.mockReturnValue(600);
  video.dispatchEvent(new Event('timeupdate'));
  expect(context.drawImage).toHaveBeenCalledTimes(3);
});

it('repaints a paused first frame once it is presented and cancels pending work on handoff', () => {
  const { render, video, context } = fixture();
  const request = vi.fn<(_callback: () => void) => number>().mockReturnValue(42);
  const cancel = vi.fn();
  Object.assign(video, { requestVideoFrameCallback: request, cancelVideoFrameCallback: cancel });
  render('first');
  video.dispatchEvent(new Event('loadeddata'));
  expect(request).toHaveBeenCalledTimes(1);
  context.drawImage.mockClear();
  request.mock.calls[0][0]();
  expect(context.drawImage).toHaveBeenCalledTimes(1);
  expect(context.globalAlpha).toBe(1);
  video.dispatchEvent(new Event('timeupdate'));
  expect(request).toHaveBeenCalledTimes(1);
  render('second');
  expect(cancel).not.toHaveBeenCalled();
  render(null);
  expect(cancel).toHaveBeenCalledWith(42);
});

it('falls back to the window during source changes, reduced motion and missing frames', () => {
  const { render, host, motion, video, context } = fixture();
  render('first');
  video.readyState = 0;
  render('second');
  expect(host.appendChild.mock.calls[0][0].parentNode).toBeNull();
  expect(host.appendChild).toHaveBeenCalledTimes(1);
  motion.matches = true;
  video.readyState = 2;
  video.dispatchEvent(new Event('loadeddata'));
  expect(context.drawImage).toHaveBeenCalledTimes(1);
  motion.matches = false;
  motion.dispatchEvent(new Event('change'));
  const next = host.appendChild.mock.calls[1][0];
  expect(next.parentNode).toBe(host);
  context.drawImage.mockImplementationOnce(() => { throw new Error('frame unavailable'); });
  video.dispatchEvent(new Event('seeked'));
  expect(next.parentNode).toBeNull();
});

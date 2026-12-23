import { classifyVideoFrame, videoFrameSampleTimes } from '@/utils/video-frame';

export type VideoPosterVariant = 'list' | 'case';

// The printed face is just under 115 CSS px at maximum zoom. Keep a 2× crop
// so a wide or tall video never has to stretch a list-sized frame across it.
const CASE_EDGE = 256;
const LIST_EDGE = 40;

export function captureVideoPoster(url: string, variant: VideoPosterVariant, complete: (poster?: HTMLCanvasElement) => void) {
  const video = document.createElement('video');
  video.muted = true;
  video.preload = 'metadata';
  let stopped = false;
  let seekIndex = 0;
  let darkFrame: HTMLCanvasElement | undefined;
  const crossOrigin = /^https?:\/\//i.test(url) && URL.canParse(url) && new URL(url).origin !== globalThis.location?.origin;
  if (crossOrigin) video.crossOrigin = 'anonymous';

  function stop() {
    if (stopped) return;
    stopped = true;
    video.onloadedmetadata = video.onloadeddata = video.onseeked = video.onerror = null;
    video.removeAttribute('src');
    video.load();
  }
  function finish(poster?: HTMLCanvasElement) {
    stop();
    complete(poster);
  }
  function seekNextFrame() {
    if (seekIndex >= videoFrameSampleTimes.length || !Number.isFinite(video.duration) || video.duration <= 0) return false;
    const next = Math.min(videoFrameSampleTimes[seekIndex++], video.duration / 2);
    if (Math.abs(video.currentTime - next) < 0.001) return false;
    try {
      video.currentTime = next;
      return true;
    } catch { return false; }
  }
  video.onloadedmetadata = seekNextFrame;
  video.onloadeddata = video.onseeked = () => {
    if (stopped || video.seeking || !video.videoWidth || !video.videoHeight) return;
    const poster = document.createElement('canvas');
    const { videoWidth, videoHeight } = video;
    const side = Math.min(videoWidth, videoHeight);
    if (variant === 'case') {
      poster.width = poster.height = Math.min(CASE_EDGE, side);
    } else {
      const scale = Math.min(1, LIST_EDGE / Math.max(videoWidth, videoHeight));
      poster.width = Math.max(1, Math.round(videoWidth * scale));
      poster.height = Math.max(1, Math.round(videoHeight * scale));
    }
    const context = poster.getContext('2d', { willReadFrequently: true });
    if (!context) return finish();
    try {
      if (variant === 'case') {
        context.imageSmoothingQuality = 'high';
        context.drawImage(video, (videoWidth - side) / 2, (videoHeight - side) / 2, side, side,
          0, 0, poster.width, poster.height);
      } else {
        context.drawImage(video, 0, 0, poster.width, poster.height);
      }
      // A bucket may permit playback but prohibit reading pixels. The canvas
      // still displays the frame and can be drawn onto the row's own canvas.
      if (crossOrigin && !video.crossOrigin) return finish(poster);
      const frame = classifyVideoFrame(context, poster.width, poster.height);
      if (frame === 'visible') return finish(poster);
      if (frame === 'dark') darkFrame = poster;
    } catch (error) {
      if (error instanceof DOMException && error.name === 'SecurityError') return finish(poster);
      return finish(darkFrame);
    }
    if (!seekNextFrame()) finish(darkFrame);
  };
  video.onerror = () => {
    if (stopped) return;
    if (crossOrigin && video.crossOrigin === 'anonymous' && video.readyState === 0) {
      video.removeAttribute('crossorigin');
      seekIndex = 1;
      video.src = url;
      return;
    }
    finish(darkFrame);
  };
  video.src = url;
  return stop;
}

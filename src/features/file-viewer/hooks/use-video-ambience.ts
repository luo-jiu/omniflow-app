import { useEffect, type RefObject } from 'react';
import { useLibraryWorkspaceControls } from '@/contexts/library-workspace-controls.context';

// Borrow the current decoded frame. No second player, seeking or pixel readback
// (signed media can be displayed even when its canvas cannot be read).
function attachAmbience(host: HTMLElement, video: HTMLVideoElement) {
  const doc = host.ownerDocument;
  const motion = doc.defaultView?.matchMedia('(prefers-reduced-motion: reduce)');
  const canvas = doc.createElement('canvas');
  canvas.width = 24;
  canvas.height = 16;
  canvas.setAttribute('aria-hidden', 'true');
  canvas.dataset.workspaceAmbient = 'video';
  const context = canvas.getContext('2d');
  if (!context) return;

  // Blur before the window scales the tiny surface up. Overscan keeps the
  // edges filled and blending successive samples softens abrupt scene cuts.
  context.filter = 'blur(3px) saturate(1.35)';
  let lastPaint = -Infinity;
  let pendingFrame: number | undefined;
  function reset() {
    if (pendingFrame !== undefined) video.cancelVideoFrameCallback?.(pendingFrame);
    pendingFrame = undefined;
    canvas.remove();
    lastPaint = -Infinity;
  }
  const paint = (event?: Event) => {
    if (motion?.matches) return reset();
    if (doc.hidden || video.seeking || video.readyState < 2 || !video.videoWidth || !video.videoHeight) return;
    const now = performance.now();
    if (event?.type === 'timeupdate' && now - lastPaint < 250) return;
    context.globalAlpha = canvas.parentNode && event?.type === 'timeupdate' ? 0.3 : 1;
    try {
      context.drawImage(video, -5, -4, canvas.width + 10, canvas.height + 8);
    } catch {
      // A frame can disappear while switching sources. Leave the shell visible.
      return reset();
    }
    if (!canvas.parentNode) host.appendChild(canvas);
    lastPaint = now;
  };

  // Chromium can report loadeddata before a paused first frame is drawable.
  // Repaint once when it reaches the compositor, then rely on timeupdate.
  const firstFrame = () => {
    paint();
    if (pendingFrame !== undefined || motion?.matches || doc.hidden) return;
    pendingFrame = video.requestVideoFrameCallback?.(() => {
      pendingFrame = undefined;
      paint();
    });
  };
  const frameEvents = ['timeupdate', 'seeked', 'pause'];
  for (const name of frameEvents) video.addEventListener(name, paint);
  video.addEventListener('loadeddata', firstFrame);
  video.addEventListener('emptied', reset);
  video.addEventListener('error', reset);
  doc.addEventListener('visibilitychange', paint);
  motion?.addEventListener('change', paint);
  firstFrame();
  return () => {
    for (const name of frameEvents) video.removeEventListener(name, paint);
    video.removeEventListener('loadeddata', firstFrame);
    video.removeEventListener('emptied', reset);
    video.removeEventListener('error', reset);
    doc.removeEventListener('visibilitychange', paint);
    motion?.removeEventListener('change', paint);
    reset();
  };
}

/** Call after mounting the inline player. The workspace grants just the foreground pane a host. */
export function useVideoAmbience(videoRef: RefObject<HTMLVideoElement>, source: string | null) {
  const { workspaceBackdropHost } = useLibraryWorkspaceControls();
  useEffect(() => {
    if (workspaceBackdropHost && source && videoRef.current) {
      return attachAmbience(workspaceBackdropHost, videoRef.current);
    }
  }, [workspaceBackdropHost, source, videoRef]);
}

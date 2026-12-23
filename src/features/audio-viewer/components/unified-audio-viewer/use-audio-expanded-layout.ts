import { useLayoutEffect, useState, type RefObject } from 'react';
import { useViewerLayoutWindow } from '@/contexts/viewer-input.context';

export function useAudioExpandedLayout(
  rootRef: RefObject<HTMLDivElement | null>,
  enabled: boolean,
): boolean {
  const host = useViewerLayoutWindow();
  const [motionAllowed, setMotionAllowed] = useState(false);
  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!enabled || !root) return;

    const updateWindowOffset = () => {
      // Account for the workspace toolbar and tabs when locating the window's quarter line.
      root.style.setProperty('--audio-viewer-window-top', `${root.getBoundingClientRect().top}px`);
    };

    const reduced = host.matchMedia('(prefers-reduced-motion: reduce)');
    const updateMotion = () => setMotionAllowed(!reduced.matches && !host.document.hidden);
    updateMotion();
    reduced.addEventListener('change', updateMotion);
    host.document.addEventListener('visibilitychange', updateMotion);
    updateWindowOffset();
    const observer = new host.ResizeObserver(updateWindowOffset);
    observer.observe(root);
    host.addEventListener('resize', updateWindowOffset);

    return () => {
      observer.disconnect();
      host.removeEventListener('resize', updateWindowOffset);
      host.document.removeEventListener('visibilitychange', updateMotion);
      reduced.removeEventListener('change', updateMotion);
      root.style.removeProperty('--audio-viewer-window-top');
    };
  }, [enabled, host, rootRef]);
  return enabled && motionAllowed;
}

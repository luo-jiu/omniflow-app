import { useEffect, useRef, useState } from 'react';
import { cancelCapturedResourcePreview, probeCapturedVideoSize } from '../services/embedded-browser-resource.api';

// Root manifests and media samples share the sidebar's background read budget.
const waiting = new Set<() => void>();
let reading = 0;
export function scheduleVisibleCaptureRead(read: () => Promise<void>) {
  const start = () => {
    reading++;
    void read().finally(() => {
      reading--;
      const next = waiting.values().next().value;
      if (next) { waiting.delete(next); next(); }
    });
  };
  if (reading < 3) start();
  else waiting.add(start);
  return () => { waiting.delete(start); };
}

export function useVisibleCaptureRow(observe: boolean) {
  const row = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    if (!observe || !row.current || typeof IntersectionObserver === 'undefined') return;
    let current = true;
    const observer = new IntersectionObserver(([entry]) => {
      if (current) setVisible(entry.isIntersecting);
    });
    observer.observe(row.current);
    return () => { current = false; observer.disconnect(); setVisible(false); };
  }, [observe]);
  return { row, visible: observe && visible };
}

// The card is keyed by the source tab, capture identity and URL. Cache even an
// inconclusive sample for that row so scrolling cannot repeatedly fetch it.
export function useVisibleCapturedVideoSize(tabId: string, resourceId: string, enabled: boolean) {
  const [shortSide, setShortSide] = useState<number | null>();
  useEffect(() => {
    if (!enabled || shortSide !== undefined) return;
    let current = true;
    let requestId: string | undefined;
    const cancelWaiting = scheduleVisibleCaptureRead(async () => {
      requestId = crypto.randomUUID();
      try {
        const size = await probeCapturedVideoSize(tabId, resourceId, requestId);
        if (current) setShortSide(size && size.width > 0 && size.height > 0 ? Math.min(size.width, size.height) : null);
      } catch {
        if (current) setShortSide(null);
      } finally {
        requestId = undefined;
      }
    });
    return () => {
      current = false;
      cancelWaiting();
      if (requestId) void cancelCapturedResourcePreview(tabId, requestId).catch(() => {});
    };
  }, [enabled, resourceId, shortSide, tabId]);
  return shortSide ?? undefined;
}

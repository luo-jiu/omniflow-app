import type { BrowserDownloadsOverlayProps } from '@/service/overlay/types';
import { toBrowserDownloadDisplayItem } from '../components/browser-download-display';
import type { BrowserDownloadItem } from '../types';

export function buildBrowserDownloadsOverlayProps(
  items: BrowserDownloadItem[],
  anchor: Pick<DOMRect, 'right' | 'bottom'>,
): BrowserDownloadsOverlayProps {
  // The native overlay and the main renderer can have different CSS zoom.
  return {
    anchor: {
      rightFraction: anchor.right / Math.max(window.innerWidth, 1),
      bottomFraction: anchor.bottom / Math.max(window.innerHeight, 1),
    },
    items: items.map(toBrowserDownloadDisplayItem),
  };
}

import type { BrowserDownloadsOverlayProps } from '@/service/overlay/types';
import { toBrowserDownloadDisplayItem } from '../components/browser-download-display';
import type { BrowserDownloadItem } from '../types';

export function buildBrowserDownloadsOverlayProps(
  items: BrowserDownloadItem[],
  anchor: Pick<DOMRect, 'right' | 'bottom'>,
  viewport: Pick<Window, 'innerWidth' | 'innerHeight'> = window,
): BrowserDownloadsOverlayProps {
  // The native overlay and the main renderer can have different CSS zoom.
  return {
    anchor: {
      rightFraction: anchor.right / Math.max(viewport.innerWidth, 1),
      bottomFraction: anchor.bottom / Math.max(viewport.innerHeight, 1),
    },
    items: items.map(toBrowserDownloadDisplayItem),
  };
}

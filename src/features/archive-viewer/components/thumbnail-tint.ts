import type { SyntheticEvent } from 'react';

// This handler runs on decoded, same-origin thumbnail blobs only. Signed
// originals and video previews always keep the neutral theme surface.
const tints = new Map<string, string>();
const LIMIT = 256;
export function applyThumbnailTint({ currentTarget: image }: SyntheticEvent<HTMLImageElement>) {
  const url = image.currentSrc;
  const card = image.closest<HTMLElement>('.archive-card');
  if (!card || !url.startsWith('blob:') || !image.naturalWidth) return;
  let tint = tints.get(url);
  if (!tint) {
    const canvas = image.ownerDocument.createElement('canvas');
    canvas.width = canvas.height = 1;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return;
    try {
      ctx.drawImage(image, 0, 0, 1, 1);
      const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data;
      if (!a) return;
      tint = `rgb(${r} ${g} ${b})`;
    } catch { return; }
    if (tints.size >= LIMIT) tints.delete(tints.keys().next().value!);
    tints.set(url, tint);
  }
  card.style.setProperty('--archive-cover-color', tint);
  image.dataset.archiveTint = '';
}

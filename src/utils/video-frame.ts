export const videoFrameSampleTimes = [0.5, 2, 4] as const;

export function classifyVideoFrame(context: CanvasRenderingContext2D, width: number, height: number) {
  // Chromium can expose video dimensions before a frame is painted.
  const pixels = context.getImageData(0, 0, width, height).data;
  let painted = false;
  for (let i = 0; i < pixels.length; i += 4 * 7) {
    if (pixels[i + 3] === 0) continue;
    painted = true;
    if (Math.max(pixels[i], pixels[i + 1], pixels[i + 2]) > 12) return 'visible';
  }
  return painted ? 'dark' : 'empty';
}

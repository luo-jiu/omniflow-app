const MAX_RETAINED_THUMBNAILS = 40;
const MAX_RETAINED_BYTES = 64 * 1024 * 1024;

export function retainGalleryThumbnail(
  retained: Map<number, number>,
  nodeId: number,
  image: Pick<HTMLImageElement, 'naturalWidth' | 'naturalHeight'>,
): Map<number, number> {
  const estimatedBytes = image.naturalWidth * image.naturalHeight * 4;
  if (!(estimatedBytes > 0 && estimatedBytes <= MAX_RETAINED_BYTES) || retained.has(nodeId)) return retained;

  const next = new Map(retained);
  next.set(nodeId, estimatedBytes);
  let totalBytes = Array.from(next.values()).reduce((sum, bytes) => sum + bytes, 0);
  for (const [id, bytes] of next) {
    if (next.size <= MAX_RETAINED_THUMBNAILS && totalBytes <= MAX_RETAINED_BYTES) break;
    next.delete(id);
    totalBytes -= bytes;
  }
  return next;
}

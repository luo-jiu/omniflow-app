import { getFileLink } from '@/features/file-explorer/services/file.api';
import { fetchGalleryThumbnail } from './gallery-thumbnail.api';

export const MEDIA_COVER_LINK_MINUTES = 120;

export async function resolveLibraryMediaCover(libraryId: number, nodeId: number): Promise<string> {
  try {
    const thumbnail = await fetchGalleryThumbnail(libraryId, nodeId, 'cover');
    if (thumbnail) {
      return await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(reader.error);
        reader.readAsDataURL(thumbnail);
      });
    }
  } catch {
    // The original cover may still be available when thumbnail generation or reading fails.
  }
  return getFileLink(nodeId, libraryId, MEDIA_COVER_LINK_MINUTES);
}

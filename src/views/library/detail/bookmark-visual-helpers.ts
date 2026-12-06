import { getPersistableBookmarkIconUrl } from '@/features/embedded-browser/bookmarks/tree';

export type BookmarkIconDisplayEntry = {
  dataUrl: string;
  signature: string;
};

export function getBookmarkIconDisplaySignature(input: { iconUrl?: string | null; url?: string | null }) {
  return `${String(input.url || '').trim()}::${getPersistableBookmarkIconUrl(input.iconUrl)}`;
}

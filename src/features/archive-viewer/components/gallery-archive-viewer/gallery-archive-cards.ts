import type { ArchiveCardDTO } from '@/features/file-explorer/services/file.api';
import type { Translate } from '@/shared/i18n';

export interface GalleryArchiveCard {
  id: number;
  title: string;
  cardKind: 'album' | 'collection';
  imageCount?: number;
  videoCount?: number;
  albumCount?: number;
  coverNodeId?: number;
  coverUpdatedAt?: string;
  coverNode?: ArchiveCardDTO['coverNode'];
}

const count = (value?: number) => value !== undefined && Number.isSafeInteger(value) && value >= 0 ? value : undefined;

// The archive endpoint preserves directory order and classifies only direct GALLERY children.
export function galleryArchiveCards(items: readonly ArchiveCardDTO[]): GalleryArchiveCard[] {
  return items.filter(item => item.cardKind === 'media' || item.cardKind === 'collection').map(item => {
    const collection = item.cardKind === 'collection';
    const coverNodeId = count(item.coverNodeId) || undefined;
    const coverNode = item.coverNode?.id === coverNodeId ? item.coverNode : undefined;
    return {
      id: item.id,
      title: item.name,
      cardKind: collection ? 'collection' : 'album',
      albumCount: collection ? count(item.albumCount) : undefined,
      imageCount: collection ? undefined : count(item.imageCount),
      videoCount: collection ? undefined : count(item.videoCount),
      coverNodeId, coverNode, coverUpdatedAt: coverNode?.updatedAt,
    };
  });
}

export function galleryWorkDetails({ albumCount, imageCount, videoCount }: GalleryArchiveCard, t: Translate) {
  return [
    albumCount !== undefined && t('archive.card.albums', { count: albumCount }),
    imageCount !== undefined && t('archive.card.images', { count: imageCount }),
    videoCount !== undefined && t('archive.card.videos', { count: videoCount }),
  ].filter(Boolean).join(' · ');
}

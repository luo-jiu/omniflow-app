import { buildFileFullName } from '@/utils/fileTreeSettings';

export interface GalleryArchiveNode {
  id: number;
  name: string;
  ext?: string;
  mimeType?: string;
  type: number | string;
  builtInType?: string;
  archiveMode?: number;
  fileSize?: number;
}

export interface GalleryArchiveCard {
  id: number;
  title: string;
  cardKind: 'album' | 'collection';
  imageCount: number | null;
  videoCount: number | null;
  coverNode?: GalleryArchiveNode | null;
  coverUrl?: string | null;
  detailLoaded?: boolean;
  detailLoading?: boolean;
}

// 仅为这一层的图集目录建卡。相册内的媒体和封面按视口另行读取。
export function galleryArchiveCards(children: readonly GalleryArchiveNode[]): GalleryArchiveCard[] {
  return children.filter(node =>
    (String(node.type) === 'dir' || Number(node.type) === 0) && String(node.builtInType || '').trim().toUpperCase() === 'GALLERY',
  ).map(node => ({
    id: Number(node.id),
    title: buildFileFullName(String(node.name || ''), node.ext) || `gallery-${node.id}`,
    cardKind: Number(node.archiveMode ?? 0) === 1 ? 'collection' : 'album',
    imageCount: null,
    videoCount: null,
    coverNode: null,
    coverUrl: null,
    detailLoaded: false,
    detailLoading: false,
  }));
}

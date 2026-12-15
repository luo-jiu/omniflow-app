import { expect, it } from 'vitest';
import { galleryArchiveCards } from './gallery-archive-cards';

it('keeps direct albums and collections in listing order, leaving individual media inside their albums', () => {
  const cards = galleryArchiveCards([
    { id: 8, type: 'dir', name: '旅行', builtInType: 'GALLERY', archiveMode: 1 },
    { id: 4, type: 'file', name: '风景.jpg', mimeType: 'image/jpeg' },
    { id: 2, type: 0, name: '漫画', builtInType: 'COMIC' },
    { id: 3, type: 0, name: '秋天', builtInType: ' gallery ', archiveMode: 0 },
    { id: 9, type: 1, name: '片段.mp4', builtInType: 'GALLERY' },
    { id: 7, type: 'dir', name: '普通目录' },
  ]);
  expect(cards).toMatchObject([
    { id: 8, title: '旅行', cardKind: 'collection', detailLoaded: false },
    { id: 3, title: '秋天', cardKind: 'album', imageCount: null, videoCount: null, coverUrl: null },
  ]);
});

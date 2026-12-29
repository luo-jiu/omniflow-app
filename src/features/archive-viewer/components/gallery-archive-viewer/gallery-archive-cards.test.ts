import { expect, it } from 'vitest';
import { getTranslator } from '@/shared/i18n';
import { galleryArchiveCards, galleryWorkDetails } from './gallery-archive-cards';

it('keeps direct albums and collections in page order without treating child albums as images', () => {
  const coverNode = { id: 37, type: 'file' as const, name: '山脉', ext: 'heic', updatedAt: '2026-12-29T03:00:00Z' };
  const cards = galleryArchiveCards([
    { id: 8, name: '旅行', cardKind: 'collection', albumCount: 3, imageCount: 0, videoCount: 0, coverNodeId: 37, coverNode },
    { id: 4, name: '风景.jpg' },
    { id: 3, name: '秋天', cardKind: 'media', imageCount: 12, videoCount: 0 },
    { id: 9, name: '片段.mp4', cardKind: 'file' },
  ]);
  expect(cards).toMatchObject([
    { id: 8, title: '旅行', cardKind: 'collection', coverNode, coverUpdatedAt: coverNode.updatedAt },
    { id: 3, title: '秋天', cardKind: 'album', imageCount: 12, videoCount: 0 },
  ]);
  const zh = getTranslator('zh-CN');
  const en = getTranslator('en-US');
  expect(galleryWorkDetails(cards[0], zh)).toBe('3 个相册');
  expect(galleryWorkDetails(cards[1], zh)).toBe('12 图片 · 0 视频');
  expect(galleryWorkDetails(cards[0], en)).toBe('3 albums');
  expect(galleryWorkDetails(cards[1], en)).toBe('12 images · 0 videos');
});

it('leaves unknown facts blank and rejects metadata belonging to another cover', () => {
  const cards = galleryArchiveCards([
    { id: 8, name: 'Archive', cardKind: 'collection', albumCount: -1 },
    { id: 3, name: 'Album', cardKind: 'media', imageCount: NaN, videoCount: 1, coverNodeId: 9,
      coverNode: { id: 10, type: 'file', name: 'wrong.heic' } },
    { id: 5, name: 'Empty', cardKind: 'media' },
  ]);
  const en = getTranslator('en-US');
  expect(cards.map(card => galleryWorkDetails(card, en))).toEqual(['', '1 video', '']);
  expect(cards[1].coverNode).toBeUndefined();
});

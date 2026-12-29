import type { ArchiveCardDTO } from '@/features/file-explorer/services/file.api';
import type { Translate } from '@/shared/i18n';
import type {
  ComicArchiveCard,
  ComicArchiveCardKind,
} from './comic-archive-types';

function normalizeComicArchiveCardKind(input?: string | null): ComicArchiveCardKind {
  return String(input || '').trim().toLowerCase() === 'collection' ? 'collection' : 'media';
}

function positive(value?: number) {
  return value && Number.isSafeInteger(value) && value > 0 ? value : undefined;
}

export function mapComicArchiveCards(items: ArchiveCardDTO[]): ComicArchiveCard[] {
  return items.map(item => {
    const cardKind = normalizeComicArchiveCardKind(item.cardKind);
    return {
      id: Number(item.id),
      title: String(item.name || ''),
      sortOrder: Number(item.sortOrder ?? 0),
      cardKind,
      coverNodeId: positive(item.coverNodeId) ?? null,
      previewCoverNodeIds: cardKind === 'collection' ? item.previewCoverNodeIds : undefined,
      pageCount: cardKind === 'media' ? positive(item.pageCount) : undefined,
      chapterIndex: cardKind === 'media' ? positive(item.chapterIndex) : undefined,
      chapterCount: cardKind === 'collection' ? positive(item.chapterCount) : undefined,
    };
  });
}

/** Only the archive page verifies the full book. A saved anchor may describe a partial or older sequence. */
export function comicCardDetails(card: ComicArchiveCard, t: Translate) {
  if (card.cardKind === 'collection') {
    return {
      type: t('archive.card.collection'),
      facts: card.chapterCount ? t('activity-cards.comicChapters', { count: card.chapterCount }) : '',
    };
  }
  return {
    type: card.chapterIndex ? t('activity.chapter', { index: card.chapterIndex }) : undefined,
    facts: card.pageCount ? t('activity-cards.comicPages', { count: card.pageCount }) : '',
  };
}

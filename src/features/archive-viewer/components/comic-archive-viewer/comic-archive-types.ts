export type ComicArchiveCardKind = 'media' | 'collection';

export interface ComicArchiveCard {
  id: number;
  title: string;
  sortOrder: number;
  cardKind: ComicArchiveCardKind;
  coverNodeId: number | null;
  /** A present, empty list also means the server has checked the available covers. */
  previewCoverNodeIds?: readonly number[];
  pageCount?: number;
  chapterCount?: number;
  /** One-based position among the parent collection's books, independent of pagination. */
  chapterIndex?: number;
}

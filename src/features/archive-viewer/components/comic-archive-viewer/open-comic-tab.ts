import type { FileViewerTab } from '@/contexts/file-viewer.context';

/**
 * Only the explicit return path ties an open chapter to a collection.
 * With several chapters, the verified reading position breaks the tie.
 */
export function uniqueOpenComicChapter(tabs: readonly FileViewerTab[] | undefined, libraryId: number, collectionId: number) {
  let selected: FileViewerTab | undefined;
  for (const tab of tabs ?? []) {
    if (tab.libraryId !== libraryId || tab.fileType !== 'comic' || !tab.nodeId) continue;
    for (let parent = tab.returnTarget; parent?.fileType === 'comic_archive'; parent = parent.returnTarget) {
      if (parent.nodeId !== collectionId) continue;
      if (selected) return;
      selected = tab;
      break;
    }
  }
  return selected;
}

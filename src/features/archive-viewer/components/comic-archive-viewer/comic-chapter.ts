import type { FileViewerReturnTarget } from '@/contexts/file-viewer.context';
import { buildFileViewerReturnTarget } from '@/contexts/file-viewer-return-target';
import { queryLibraryNodeMetadata } from '@/features/file-labels/services/file-label-results.api';
import type { ActivitySummary } from '@/features/personal-activity';
import { activityScope, validId } from '@/features/personal-activity/services/activity.api';
import { loadActivitySummary } from '@/features/personal-activity/services/activity-cache';

export function resumableChapter(summary: ActivitySummary | undefined) {
  const id = summary?.chapterId;
  if (!validId(id) || summary?.anchor?.kind !== 'comic' || !validId(summary.anchor.page) || !validId(summary.itemId)) return;
  if (summary.sourceWorkId !== undefined && summary.sourceWorkId !== id) return;
  return id;
}

/** Only a deliberate open can follow a collection. Entering a browser or returning to it never redirects. */
export async function resolveComicChapter(
  libraryId: number, collectionId: number, collectionName: string, isCurrent: () => boolean,
  returnTarget?: FileViewerReturnTarget | null, expected?: ActivitySummary,
) {
  const scope = activityScope(libraryId);
  const current = () => scope === activityScope(libraryId) && isCurrent();
  if (!current()) return;
  // The explicit menu identifies the displayed chapter. A normal open instead
  // follows the latest verified position, even if the chapter order changed.
  const summary = await loadActivitySummary(libraryId, collectionId, undefined, true);
  const id = resumableChapter(summary);
  if (!current() || !summary || !id) return;
  if (expected && (id !== expected.chapterId || summary.itemId !== expected.itemId)) return;
  const chapter = await queryLibraryNodeMetadata(libraryId, id);
  if (!current() || !chapter || chapter.type !== 'dir'
    || chapter.archiveMode === 1 || chapter.builtInType !== 'COMIC') return;
  // A direct chapter carries an ordinal. Only the server's verified nested
  // projection can establish membership without an immediate parent match.
  if (chapter.parentId !== collectionId && (summary.sourceWorkId !== id || summary.anchor?.index)) return;
  const archive = buildFileViewerReturnTarget({
    fileUrl: 'comic-archive://library/' + libraryId + '/node/' + collectionId,
    fileName: collectionName, fileType: 'comic_archive', nodeId: collectionId, tabTypeLabel: 'COMIC-ARC', returnTarget,
  });
  return ['comic://library/' + libraryId + '/node/' + id, chapter.name, 'comic', id,
    { tabTypeLabel: 'COMIC', returnTarget: archive }] as const;
}

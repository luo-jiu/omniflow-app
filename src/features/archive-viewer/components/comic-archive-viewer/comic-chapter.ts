import { queryLibraryNodeMetadata } from '@/features/file-labels/services/file-label-results.api';
import type { ActivitySummary } from '@/features/personal-activity';
import { activityScope, queryActivity, validId } from '@/features/personal-activity/services/activity.api';

export function resumableChapter(summary: ActivitySummary | undefined) {
  const id = summary?.chapterId;
  if (!validId(id) || summary?.anchor?.kind !== 'comic' || !validId(summary.anchor.page)) return;
  if (summary.sourceWorkId !== undefined && summary.sourceWorkId !== id) return;
  return id;
}

/** Recheck identity only after an explicit click. Neither a chapter number nor a path identifies a book. */
export async function resolveComicChapter(libraryId: number, collectionId: number, summary: ActivitySummary) {
  const id = resumableChapter(summary);
  if (!id) return;
  const scope = activityScope(libraryId);
  const chapter = await queryLibraryNodeMetadata(libraryId, id);
  if (scope !== activityScope(libraryId) || !chapter || chapter.type !== 'dir'
    || chapter.archiveMode === 1 || chapter.builtInType !== 'COMIC') return;
  if (chapter.parentId === collectionId) return chapter;
  // A nested chapter cannot be verified from its immediate parent alone.
  if (summary.sourceWorkId !== id || !validId(summary.itemId) || summary.anchor?.index) return;
  const { summaries } = await queryActivity(libraryId, [collectionId], undefined, scope);
  const current = summaries[0];
  if (resumableChapter(current) === id && current.itemId === summary.itemId) return chapter;
}

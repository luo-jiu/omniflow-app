import type { BrowserBookmarkItem, MoveBrowserBookmarkPayload } from '@/features/embedded-browser/services/browser-bookmark.api';

export function indexBookmarks(roots: BrowserBookmarkItem[]) {
  const byId = new Map<number, { item: BrowserBookmarkItem; parentId: number | null }>();
  function visit(items: BrowserBookmarkItem[], parentId: number | null) {
    for (const item of items) {
      byId.set(item.id, { item, parentId });
      if (item.children?.length) visit(item.children, item.id);
    }
  }
  visit(roots, null);
  return byId;
}

type BookmarkIndex = ReturnType<typeof indexBookmarks>;

export function folderTrail(index: BookmarkIndex, id: number | null) {
  const trail: BrowserBookmarkItem[] = [];
  let entry = id === null ? undefined : index.get(id);
  while (entry) {
    if (entry.item.kind === 'folder') trail.unshift(entry.item);
    entry = entry.parentId === null ? undefined : index.get(entry.parentId);
  }
  return trail;
}

export function bookmarkFolderPath(bookmarks: BrowserBookmarkItem[], id: number | null) {
  return folderTrail(indexBookmarks(bookmarks), id);
}

export interface BookmarkDrop {
  id: number | null;
  position: 'inside' | 'before' | 'after';
}

export function dropPosition(kind: BrowserBookmarkItem['kind'], fraction: number): BookmarkDrop['position'] {
  if (kind === 'folder' && fraction >= 0.25 && fraction <= 0.75) return 'inside';
  return fraction < 0.5 ? 'before' : 'after';
}

export function bookmarkMoveTarget(index: BookmarkIndex, sourceId: number, drop: BookmarkDrop): MoveBrowserBookmarkPayload | null {
  if (!index.has(sourceId) || drop.id === sourceId) return null;
  const target = drop.id === null ? undefined : index.get(drop.id);
  if (drop.id !== null && !target) return null;
  if (drop.position === 'inside' && target && target.item.kind !== 'folder') return null;
  if (drop.position !== 'inside' && !target) return null;
  const parentId = drop.position === 'inside' ? drop.id : target!.parentId;
  if (folderTrail(index, parentId).some(folder => folder.id === sourceId)) return null;
  if (drop.position === 'before') return { parentId, beforeId: drop.id };
  if (drop.position === 'after') return { parentId, afterId: drop.id };
  return { parentId };
}

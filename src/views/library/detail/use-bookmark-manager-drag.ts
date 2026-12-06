import { useRef, useState, type DragEvent } from 'react';
import { useBrowserWindowFeedback } from '@/features/embedded-browser/browser-window-feedback';
import { moveBrowserBookmark, type BrowserBookmarkItem } from '@/features/embedded-browser/services/browser-bookmark.api';
import { useI18n } from '@/shared/i18n/react';
import { bookmarkMoveTarget, dropPosition, type BookmarkDrop, type indexBookmarks } from './bookmark-folder-navigation';

export function useBookmarkManagerDrag(index: ReturnType<typeof indexBookmarks>, reload?: () => Promise<void>) {
  const { t } = useI18n();
  const { toast } = useBrowserWindowFeedback();
  const dragged = useRef<number | null>(null);
  const moving = useRef(false);
  const [hover, setHover] = useState<BookmarkDrop | null>(null);

  function clear() {
    dragged.current = null;
    setHover(null);
  }

  function destination(id: number | null, getPosition: (event: DragEvent<HTMLElement>) => BookmarkDrop['position']) {
    if (!reload) return {};
    return {
      'data-drop': hover?.id === id ? hover.position : undefined,
      onDragOver(event: DragEvent<HTMLElement>) {
        if (dragged.current === null) return;
        event.stopPropagation();
        const drop = { id, position: getPosition(event) };
        if (!bookmarkMoveTarget(index, dragged.current, drop)) {
          setHover(null);
          return;
        }
        event.preventDefault();
        event.dataTransfer.dropEffect = 'move';
        if (hover?.id !== id || hover.position !== drop.position) setHover(drop);
      },
      onDragLeave(event: DragEvent<HTMLElement>) {
        if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
        setHover(previous => previous?.id === id ? null : previous);
      },
      async onDrop(event: DragEvent<HTMLElement>) {
        const source = dragged.current;
        if (source === null) return;
        event.preventDefault();
        event.stopPropagation();
        const payload = bookmarkMoveTarget(index, source, { id, position: getPosition(event) });
        clear();
        if (!payload || moving.current) return;
        moving.current = true;
        try {
          await moveBrowserBookmark(source, payload);
          await reload();
        } catch {
          toast.error(t('browser.bookmark.moveFailed'));
        } finally {
          moving.current = false;
        }
      },
    };
  }

  return {
    folder: (id: number | null) => destination(id, () => 'inside'),
    item(item: BrowserBookmarkItem, grid: boolean) {
      if (!reload) return {};
      return {
        draggable: true,
        onDragStart(event: DragEvent<HTMLElement>) {
          if (moving.current) { event.preventDefault(); return; }
          dragged.current = item.id;
          event.dataTransfer.effectAllowed = 'move';
          event.dataTransfer.setData('application/x-omniflow-bookmark', String(item.id));
        },
        onDragEnd: clear,
        ...destination(item.id, event => {
          const rect = event.currentTarget.getBoundingClientRect();
          const fraction = grid ? (event.clientX - rect.left) / rect.width : (event.clientY - rect.top) / rect.height;
          return dropPosition(item.kind, fraction);
        }),
      };
    },
  };
}

import { useI18n } from '@/shared/i18n/react';
import React from 'react';
import type { ContextMenuItem } from '@/components/ui/context-menu';
import { useBrowserWindowFeedback } from '@/features/embedded-browser/browser-window-feedback';
import { moveBrowserBookmark, type BrowserBookmarkItem } from '@/features/embedded-browser/services/browser-bookmark.api';
import { resolveVisibleBookmarkCount } from '@/features/embedded-browser/bookmarks/tree';
import { BOOKMARK_ITEM_MIN_WIDTH, BOOKMARK_TOOLBAR_INLINE_PADDING } from './layout-constants';
import { BookmarkToolbar } from './layout-styles';
import { BookmarkFolderIcon, BookmarkVisual } from './bookmark-visuals';
import type { ObserveBookmarkIcon } from './use-bookmark-favicon-loader';
import type { BookmarkIconDisplayEntry } from './bookmark-visual-helpers';
import BrowserBookmarkManagement from './BrowserBookmarkManagement';
import { BookmarkMenuPopup } from './BookmarkMenuPopup';
import { useBookmarkContextMenu, type BookmarkContextAction } from './useBookmarkContextMenu';

export interface BrowserBookmarkBarProps {
  bookmarks: BrowserBookmarkItem[];
  observeIcon?: ObserveBookmarkIcon;
  getDisplayIcon: (item: BrowserBookmarkItem) => BookmarkIconDisplayEntry | undefined;
  faviconCacheOwnerKey: string;
  reloadBookmarks: () => Promise<void>;
  invalidateDisplayIcon: (id: number) => void;
  currentPage: { url: string; title?: string; iconSourceUrl?: string | null };
  ownerDocument: Document;
  workspaceWindowId?: string;
  onOpen: (item: BrowserBookmarkItem) => void;
}

type BookmarkDropTarget = {
  bookmarkId: number | null;
  position: 'before' | 'after' | 'inside' | 'end';
} | null;

type BookmarkMenuDropTarget = {
  bookmarkId: number;
  parentId: number | null;
  position: 'before' | 'after' | 'inside';
} | null;

export default function BrowserBookmarkBar(props: BrowserBookmarkBarProps) {
  const { t } = useI18n();
  const { bookmarks, ownerDocument, onOpen, getDisplayIcon, observeIcon, faviconCacheOwnerKey, reloadBookmarks } = props;
  const ownerWindow = ownerDocument.defaultView;
  const { toast } = useBrowserWindowFeedback();
  const [folderMenu, setFolderMenu] = React.useState<{ id: number | 'overflow'; anchor: HTMLButtonElement } | null>(null);
  const openBookmarkContextMenu = useBookmarkContextMenu(props.workspaceWindowId);
  const [context, setContext] = React.useState<{ item: BrowserBookmarkItem | null; action: BookmarkContextAction } | null>(null);
  const dismissFolder = React.useCallback(() => setFolderMenu(null), []);
  const dismissContext = React.useCallback(() => setContext(null), []);
  const openContext = React.useCallback(async (event: React.MouseEvent, item: BrowserBookmarkItem | null) => {
    const action = await openBookmarkContextMenu(event, item);
    if (!action) return;
    setFolderMenu(null);
    setContext({ item, action });
  }, [openBookmarkContextMenu]);
  const toggleFolder = (id: number | 'overflow', anchor: HTMLButtonElement) => {
    setContext(null);
    setFolderMenu(previous => previous?.id === id ? null : { id, anchor });
  };
  const bookmarkToolbarRef = React.useRef<HTMLDivElement | null>(null);
  const bookmarkBarListRef = React.useRef<HTMLDivElement | null>(null);
  const bookmarkButtonRefMap = React.useRef<Map<number, HTMLButtonElement>>(new Map());
  const bookmarkMenuItemRefMap = React.useRef<Map<number, HTMLDivElement>>(new Map());
  const pendingBookmarkDragRef = React.useRef<{ bookmarkId: number; started: boolean } | null>(null);
  const bookmarkMouseMoveListenerRef = React.useRef<((event: MouseEvent) => void) | null>(null);
  const bookmarkMouseUpListenerRef = React.useRef<((event: MouseEvent) => void) | null>(null);
  const bookmarkClickBlockUntilRef = React.useRef(0);
  const pendingBookmarkMenuDragRef = React.useRef<{ bookmarkId: number; parentId: number | null; started: boolean } | null>(null);
  const bookmarkMenuMouseMoveListenerRef = React.useRef<((event: MouseEvent) => void) | null>(null);
  const bookmarkMenuMouseUpListenerRef = React.useRef<((event: MouseEvent) => void) | null>(null);
  const bookmarkMenuClickBlockUntilRef = React.useRef(0);
  const [toolbarWidth, setToolbarWidth] = React.useState<number | null>(null);
  const [measuredRow, setMeasuredRow] = React.useState<{
    bookmarks: BrowserBookmarkItem[];
    width: number;
    count: number;
  } | null>(null);
  // Only mount the prefix that could fit, even when the account has thousands of bookmarks.
  const candidateCount = toolbarWidth === null ? 1 : Math.ceil(toolbarWidth / BOOKMARK_ITEM_MIN_WIDTH);
  const measured = measuredRow?.bookmarks === bookmarks && measuredRow.width === toolbarWidth;
  const visibleBookmarkCount = measured ? measuredRow.count : Math.min(bookmarks.length, candidateCount);
  const [draggingBookmarkId, setDraggingBookmarkId] = React.useState<number | null>(null);
  const [bookmarkDropTarget, setBookmarkDropTarget] = React.useState<BookmarkDropTarget>(null);
  const [bookmarkMenuDropTarget, setBookmarkMenuDropTarget] = React.useState<BookmarkMenuDropTarget>(null);

  const detachBookmarkDragListeners = React.useCallback(() => {
    if (bookmarkMouseMoveListenerRef.current) {
      ownerWindow?.removeEventListener('mousemove', bookmarkMouseMoveListenerRef.current);
      bookmarkMouseMoveListenerRef.current = null;
    }
    if (bookmarkMouseUpListenerRef.current) {
      ownerWindow?.removeEventListener('mouseup', bookmarkMouseUpListenerRef.current);
      bookmarkMouseUpListenerRef.current = null;
    }
  }, [ownerWindow]);

  const clearBookmarkDragState = React.useCallback(() => {
    pendingBookmarkDragRef.current = null;
    setDraggingBookmarkId(null);
    setBookmarkDropTarget(null);
    detachBookmarkDragListeners();
  }, [detachBookmarkDragListeners]);

  const detachBookmarkMenuDragListeners = React.useCallback(() => {
    if (bookmarkMenuMouseMoveListenerRef.current) {
      ownerWindow?.removeEventListener('mousemove', bookmarkMenuMouseMoveListenerRef.current);
      bookmarkMenuMouseMoveListenerRef.current = null;
    }
    if (bookmarkMenuMouseUpListenerRef.current) {
      ownerWindow?.removeEventListener('mouseup', bookmarkMenuMouseUpListenerRef.current);
      bookmarkMenuMouseUpListenerRef.current = null;
    }
  }, [ownerWindow]);

  const clearBookmarkMenuDragState = React.useCallback(() => {
    pendingBookmarkMenuDragRef.current = null;
    setBookmarkMenuDropTarget(null);
    setBookmarkDropTarget(null);
    detachBookmarkMenuDragListeners();
  }, [detachBookmarkMenuDragListeners]);

  const resolveBookmarkDropTarget = React.useCallback((
    clientX: number,
    draggedBookmarkId: number,
  ): BookmarkDropTarget => {
    const visibleRoots = bookmarks.slice(0, Math.min(visibleBookmarkCount, bookmarks.length));
    const candidateItems = visibleRoots.filter((item) => item.id !== draggedBookmarkId);
    if (candidateItems.length === 0) {
      return null;
    }

    let nearest: { bookmarkId: number; distance: number; position: 'before' | 'after' | 'inside' } | null = null;
    for (const item of candidateItems) {
      const button = bookmarkButtonRefMap.current.get(item.id);
      if (!button) {
        continue;
      }
      const rect = button.getBoundingClientRect();
      const midpoint = rect.left + rect.width / 2;
      const folderInsideLeft = rect.left + rect.width * 0.28;
      const folderInsideRight = rect.right - rect.width * 0.28;
      const position: 'before' | 'after' | 'inside' = item.kind === 'folder' && clientX >= folderInsideLeft && clientX <= folderInsideRight
        ? 'inside'
        : (clientX < midpoint ? 'before' : 'after');
      const distance = position === 'inside'
        ? Math.abs(clientX - midpoint) * 0.25
        : (clientX >= rect.left && clientX <= rect.right
          ? Math.abs(clientX - midpoint) * 0.5
          : Math.min(Math.abs(clientX - rect.left), Math.abs(clientX - rect.right)) + rect.width / 2);
      if (!nearest || distance < nearest.distance) {
        nearest = { bookmarkId: item.id, distance, position };
      }
    }
    return nearest ? { bookmarkId: nearest.bookmarkId, position: nearest.position } : null;
  }, [bookmarks, visibleBookmarkCount]);

  const moveRootBookmark = React.useCallback(async (
    draggedBookmarkId: number,
    target: Exclude<BookmarkDropTarget, null>,
  ) => {
    try {
      await moveBrowserBookmark(draggedBookmarkId, {
        parentId: target.position === 'inside' ? target.bookmarkId : null,
        beforeId: target.position === 'before' ? target.bookmarkId : null,
        afterId: target.position === 'after' || target.position === 'end' ? target.bookmarkId : null,
      });
      await reloadBookmarks();
    } catch {
      toast.error(t('browser.bookmark.moveFailed'));
    }
  }, [reloadBookmarks, t, toast]);

  const resolveBookmarkBarDropTarget = React.useCallback((
    clientX: number,
    clientY: number,
    draggedBookmarkId: number,
  ): BookmarkDropTarget => {
    const container = bookmarkBarListRef.current;
    if (!container) {
      return null;
    }
    const rect = container.getBoundingClientRect();
    const verticalMargin = 16;
    const horizontalMargin = 12;
    if (
      clientY < rect.top - verticalMargin
      || clientY > rect.bottom + verticalMargin
      || clientX < rect.left - horizontalMargin
      || clientX > rect.right + horizontalMargin
    ) {
      return null;
    }

    const visibleRoots = bookmarks.slice(0, Math.min(visibleBookmarkCount, bookmarks.length));
    const candidateItems = visibleRoots.filter((item) => item.id !== draggedBookmarkId);
    if (!candidateItems.length) {
      return { bookmarkId: null, position: 'end' };
    }

    const nearest = resolveBookmarkDropTarget(clientX, draggedBookmarkId);
    if (nearest) {
      return nearest;
    }
    const lastVisible = candidateItems[candidateItems.length - 1];
    return {
      bookmarkId: lastVisible?.id ?? null,
      position: 'end',
    };
  }, [bookmarks, resolveBookmarkDropTarget, visibleBookmarkCount]);

  const resolveBookmarkMenuDropTarget = React.useCallback((
    clientX: number,
    clientY: number,
    parentId: number | null,
    siblings: BrowserBookmarkItem[],
    draggedBookmarkId: number,
  ): BookmarkMenuDropTarget => {
    const candidateItems = siblings.filter((item) => item.id !== draggedBookmarkId);
    if (!candidateItems.length) {
      return null;
    }
    let nearest: { bookmarkId: number; distance: number; position: 'before' | 'after' | 'inside' } | null = null;
    let minTop = Number.POSITIVE_INFINITY;
    let maxBottom = Number.NEGATIVE_INFINITY;
    let minLeft = Number.POSITIVE_INFINITY;
    let maxRight = Number.NEGATIVE_INFINITY;
    for (const item of candidateItems) {
      const element = bookmarkMenuItemRefMap.current.get(item.id);
      if (!element) {
        continue;
      }
      const rect = element.getBoundingClientRect();
      minTop = Math.min(minTop, rect.top);
      maxBottom = Math.max(maxBottom, rect.bottom);
      minLeft = Math.min(minLeft, rect.left);
      maxRight = Math.max(maxRight, rect.right);
      const midpoint = rect.top + rect.height / 2;
      const folderInsideLeft = rect.left + rect.width * 0.24;
      const folderInsideRight = rect.right - rect.width * 0.2;
      const position: 'before' | 'after' | 'inside' = item.kind === 'folder'
        && clientX >= folderInsideLeft
        && clientX <= folderInsideRight
        && clientY >= rect.top
        && clientY <= rect.bottom
        ? 'inside'
        : (clientY < midpoint ? 'before' : 'after');
      const distance = position === 'inside'
        ? Math.abs(clientY - midpoint) * 0.2
        : (clientY >= rect.top && clientY <= rect.bottom
          ? Math.abs(clientY - midpoint) * 0.5
          : Math.min(Math.abs(clientY - rect.top), Math.abs(clientY - rect.bottom)) + rect.height / 2);
      if (!nearest || distance < nearest.distance) {
        nearest = { bookmarkId: item.id, distance, position };
      }
    }
    if (!Number.isFinite(minTop) || !Number.isFinite(maxBottom) || !Number.isFinite(minLeft) || !Number.isFinite(maxRight)) {
      return null;
    }
    const verticalMargin = 10;
    const horizontalMargin = 16;
    if (
      clientY < minTop - verticalMargin
      || clientY > maxBottom + verticalMargin
      || clientX < minLeft - horizontalMargin
      || clientX > maxRight + horizontalMargin
    ) {
      return null;
    }
    return nearest ? { bookmarkId: nearest.bookmarkId, parentId, position: nearest.position } : null;
  }, []);

  const moveBookmarkWithinFolder = React.useCallback(async (
    draggedBookmarkId: number,
    target: Exclude<BookmarkMenuDropTarget, null>,
  ) => {
    try {
      await moveBrowserBookmark(draggedBookmarkId, {
        parentId: target.position === 'inside' ? target.bookmarkId : target.parentId,
        beforeId: target.position === 'before' ? target.bookmarkId : null,
        afterId: target.position === 'after' ? target.bookmarkId : null,
      });
      await reloadBookmarks();
    } catch {
      toast.error(t('browser.bookmark.moveFailed'));
    }
  }, [reloadBookmarks, t, toast]);

  const buildBookmarkFolderMenuItems = React.useCallback((items: BrowserBookmarkItem[], parentId: number | null = null): ContextMenuItem[] => {
    if (!items.length) {
      return [{ key: 'empty', type: 'title', label: t('browser.bookmark.emptyFolder') }];
    }
    return items.map((item) => {
      const renderDraggableItem = (content: React.ReactNode, onSelect?: () => void) => {
        const isDropTarget = bookmarkMenuDropTarget?.bookmarkId === item.id && bookmarkMenuDropTarget.parentId === parentId;
        const boxShadow = isDropTarget && bookmarkMenuDropTarget?.position !== 'inside'
          ? (bookmarkMenuDropTarget?.position === 'before'
            ? 'inset 0 2px 0 var(--semi-color-primary)'
            : 'inset 0 -2px 0 var(--semi-color-primary)')
          : undefined;
        const background = isDropTarget && bookmarkMenuDropTarget?.position === 'inside'
          ? 'var(--semi-color-primary-light-default)'
          : undefined;
        const border = isDropTarget && bookmarkMenuDropTarget?.position === 'inside'
          ? '1px solid var(--semi-color-primary)'
          : '1px solid transparent';
        return (
          <div
            ref={(element) => {
              if (element) {
                bookmarkMenuItemRefMap.current.set(item.id, element);
              } else {
                bookmarkMenuItemRefMap.current.delete(item.id);
              }
            }}
            style={{ background, border, borderRadius: 'var(--app-radius-medium)', boxShadow }}
            onContextMenu={event => openContext(event, item)}
            onClickCapture={() => {
              if (!onSelect) {
                return;
              }
              if (Date.now() < bookmarkMenuClickBlockUntilRef.current) {
                return;
              }
              onSelect();
            }}
            onClick={() => {
              // noop: click is handled in capture phase so the wrapped menu item
              // cannot swallow it before navigation fires.
            }}
            onMouseDown={(event) => {
              if (event.button !== 0) {
                return;
              }
              pendingBookmarkMenuDragRef.current = {
                bookmarkId: item.id,
                parentId,
                started: false,
              };
              setBookmarkMenuDropTarget(null);
              detachBookmarkMenuDragListeners();

              const handleMouseMove = (moveEvent: MouseEvent) => {
                const pending = pendingBookmarkMenuDragRef.current;
                if (!pending || pending.bookmarkId !== item.id) {
                  return;
                }
                if (!pending.started) {
                  if (Math.abs(moveEvent.clientY - event.clientY) < 6) {
                    return;
                  }
                  pending.started = true;
                  bookmarkMenuClickBlockUntilRef.current = Date.now() + 180;
                }
                const rootDropTarget = resolveBookmarkBarDropTarget(moveEvent.clientX, moveEvent.clientY, item.id);
                setBookmarkDropTarget(rootDropTarget);
                if (rootDropTarget) {
                  setBookmarkMenuDropTarget(null);
                  return;
                }
                setBookmarkMenuDropTarget(resolveBookmarkMenuDropTarget(moveEvent.clientX, moveEvent.clientY, parentId, items, item.id));
              };

              const handleMouseUp = (upEvent: MouseEvent) => {
                const pending = pendingBookmarkMenuDragRef.current;
                if (pending?.started) {
                  bookmarkMenuClickBlockUntilRef.current = Date.now() + 180;
                  const rootDropTarget = resolveBookmarkBarDropTarget(upEvent.clientX, upEvent.clientY, item.id);
                  if (rootDropTarget) {
                    void moveRootBookmark(item.id, rootDropTarget);
                    clearBookmarkMenuDragState();
                    return;
                  }
                  const finalDropTarget = resolveBookmarkMenuDropTarget(upEvent.clientX, upEvent.clientY, parentId, items, item.id);
                  if (finalDropTarget) {
                    void moveBookmarkWithinFolder(item.id, finalDropTarget);
                  }
                }
                clearBookmarkMenuDragState();
              };

              bookmarkMenuMouseMoveListenerRef.current = handleMouseMove;
              bookmarkMenuMouseUpListenerRef.current = handleMouseUp;
              ownerWindow?.addEventListener('mousemove', handleMouseMove);
              ownerWindow?.addEventListener('mouseup', handleMouseUp);
            }}
          >
            {content}
          </div>
        );
      };

      if (item.kind === 'folder') {
        return {
          key: `folder:${item.id}`,
          label: <span title={item.title || t('browser.bookmark.unnamedFolder')}>{item.title || t('browser.bookmark.unnamedFolder')}</span>,
          icon: <BookmarkVisual item={item} />,
          expandedIcon: <BookmarkVisual item={item} expanded />,
          children: buildBookmarkFolderMenuItems(item.children || [], item.id),
          render: renderDraggableItem,
        };
      }
      return {
        key: `url:${item.id}`,
        label: <span title={item.title || item.url || t('browser.bookmark.unnamedBookmark')}>{item.title || item.url || t('browser.bookmark.unnamedBookmark')}</span>,
        icon: <BookmarkVisual observeIcon={observeIcon} cacheOwnerKey={faviconCacheOwnerKey} displayIcon={getDisplayIcon(item)} item={item} />,
        render: (content) => renderDraggableItem(content, () => onOpen(item)),
      };
    });
  }, [
    bookmarkMenuDropTarget,
    t,
    clearBookmarkMenuDragState,
    detachBookmarkMenuDragListeners,
    faviconCacheOwnerKey,
    getDisplayIcon,
    observeIcon,
    moveBookmarkWithinFolder,
    moveRootBookmark,
    openContext,
    onOpen,
    ownerWindow,
    resolveBookmarkBarDropTarget,
    resolveBookmarkMenuDropTarget,
  ]);

  React.useEffect(() => {
    const cancelDrag = () => {
      clearBookmarkDragState();
      clearBookmarkMenuDragState();
    };
    ownerWindow?.addEventListener('blur', cancelDrag);
    return () => {
      ownerWindow?.removeEventListener('blur', cancelDrag);
      detachBookmarkDragListeners();
      detachBookmarkMenuDragListeners();
    };
  }, [clearBookmarkDragState, clearBookmarkMenuDragState, detachBookmarkDragListeners, detachBookmarkMenuDragListeners, ownerWindow]);

  React.useLayoutEffect(() => {
    const toolbar = bookmarkToolbarRef.current;
    if (!toolbar || !ownerWindow) return;
    setToolbarWidth(Math.max(0, toolbar.getBoundingClientRect().width - 2 * BOOKMARK_TOOLBAR_INLINE_PADDING));
    const observer = new ownerWindow.ResizeObserver(([entry]) => setToolbarWidth(entry.contentRect.width));
    observer.observe(toolbar);
    return () => observer.disconnect();
  }, [ownerWindow]);

  React.useLayoutEffect(() => {
    const list = bookmarkBarListRef.current;
    if (!list || toolbarWidth === null || measured) return;
    const widths = Array.from(list.children, button => button.getBoundingClientRect().width);
    setMeasuredRow({ bookmarks, width: toolbarWidth, count: resolveVisibleBookmarkCount(widths, toolbarWidth, bookmarks.length) });
  }, [bookmarks, measured, toolbarWidth]);

  const visibleBookmarks = bookmarks.slice(0, Math.min(visibleBookmarkCount, bookmarks.length));
  const overflowBookmarks = bookmarks.slice(visibleBookmarks.length);
  const openFolder = folderMenu && visibleBookmarks.find(item => item.id === folderMenu.id && item.kind === 'folder');
  const hasMenuAnchor = folderMenu?.id === 'overflow' ? overflowBookmarks.length > 0 : Boolean(openFolder);
  React.useLayoutEffect(() => {
    if (folderMenu && (!hasMenuAnchor || !folderMenu.anchor.isConnected)) dismissFolder();
  }, [folderMenu, hasMenuAnchor, dismissFolder]);

  const renderBookmarkButton = (item: BrowserBookmarkItem) => {
    const isFolder = item.kind === 'folder';
    const dropClass = bookmarkDropTarget?.bookmarkId === item.id && draggingBookmarkId !== item.id
      ? ` drop-${bookmarkDropTarget.position}`
      : '';
    return (
      <button
        key={item.id}
        ref={(element) => {
          if (element) {
            bookmarkButtonRefMap.current.set(item.id, element);
          } else {
            bookmarkButtonRefMap.current.delete(item.id);
          }
        }}
        type="button"
        className={`bookmark-item${draggingBookmarkId === item.id ? ' dragging' : ''}${dropClass}`}
        title={item.title}
        aria-haspopup={isFolder ? 'menu' : undefined}
        aria-expanded={isFolder ? folderMenu?.id === item.id : undefined}
        onContextMenu={event => openContext(event, item)}
        onMouseDown={(event) => {
          if (event.button !== 0) {
            return;
          }
          pendingBookmarkDragRef.current = {
            bookmarkId: item.id,
            started: false,
          };
          setBookmarkDropTarget(null);
          detachBookmarkDragListeners();

          const handleMouseMove = (moveEvent: MouseEvent) => {
            const pending = pendingBookmarkDragRef.current;
            if (!pending || pending.bookmarkId !== item.id) {
              return;
            }
            if (!pending.started) {
              if (Math.abs(moveEvent.clientX - event.clientX) < 6) {
                return;
              }
              pending.started = true;
              setDraggingBookmarkId(item.id);
              bookmarkClickBlockUntilRef.current = Date.now() + 180;
            }
            setBookmarkDropTarget(resolveBookmarkDropTarget(moveEvent.clientX, item.id));
          };

          const handleMouseUp = (upEvent: MouseEvent) => {
            const pending = pendingBookmarkDragRef.current;
            if (pending?.started) {
              bookmarkClickBlockUntilRef.current = Date.now() + 180;
              const finalDropTarget = resolveBookmarkDropTarget(upEvent.clientX, item.id);
              if (finalDropTarget) {
                void moveRootBookmark(item.id, finalDropTarget);
              }
            }
            clearBookmarkDragState();
          };

          bookmarkMouseMoveListenerRef.current = handleMouseMove;
          bookmarkMouseUpListenerRef.current = handleMouseUp;
          ownerWindow?.addEventListener('mousemove', handleMouseMove);
          ownerWindow?.addEventListener('mouseup', handleMouseUp);
        }}
        onClick={event => {
          if (Date.now() < bookmarkClickBlockUntilRef.current) {
            return;
          }
          if (isFolder) {
            toggleFolder(item.id, event.currentTarget);
          } else {
            onOpen(item);
          }
        }}
      >
        <BookmarkVisual observeIcon={observeIcon} cacheOwnerKey={faviconCacheOwnerKey} displayIcon={getDisplayIcon(item)} item={item} expanded={folderMenu?.id === item.id} />
        <span className="bookmark-title">{item.title || item.url || t('browser.bookmark.unnamed')}</span>
      </button>
    );
  };

  const folderItems = folderMenu?.id === 'overflow' ? overflowBookmarks : openFolder?.children ?? [];
  return <>
    <BookmarkToolbar ref={bookmarkToolbarRef} role="toolbar" aria-label={t('browser.bookmark.bar')}
      onContextMenu={event => openContext(event, null)}>
      <div ref={bookmarkBarListRef} className="bookmark-bar-list">
        {visibleBookmarks.map(renderBookmarkButton)}
      </div>
      {overflowBookmarks.length > 0 && (
        <button type="button" className="bookmark-more-btn" title={t('browser.bookmark.more')}
          aria-label={t('browser.bookmark.more')}
          aria-haspopup="menu" aria-expanded={folderMenu?.id === 'overflow'}
          onClick={event => toggleFolder('overflow', event.currentTarget)}>
          <BookmarkFolderIcon overflow expanded={folderMenu?.id === 'overflow'} />
        </button>
      )}
    </BookmarkToolbar>
    {folderMenu && hasMenuAnchor && <BookmarkMenuPopup
      ownerDocument={ownerDocument} anchor={folderMenu.anchor} alignEnd={folderMenu.id === 'overflow'}
      items={buildBookmarkFolderMenuItems(folderItems, folderMenu.id === 'overflow' ? null : folderMenu.id)}
      onClose={dismissFolder} />}
    <BrowserBookmarkManagement {...props} context={context} onCloseContext={dismissContext} />
  </>;
}

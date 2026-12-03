import { useI18n } from '@/shared/i18n/react';
import React from 'react';
import OutlineIcon from '@/components/ui/outline-icon';
import { Input, Modal } from '@douyinfe/semi-ui';
import { CompactSelect } from '@/components/ui/compact-select';
import type { ContextMenuItem } from '@/components/ui/context-menu';
import { getDocumentPopupContainer } from '@/utils/popup-container';
import { useBrowserWindowFeedback } from '@/features/embedded-browser/browser-window-feedback';
import {
  createBrowserBookmark, deleteBrowserBookmark, moveBrowserBookmark, updateBrowserBookmark,
  type BrowserBookmarkItem, type BrowserBookmarkKind,
} from '@/features/embedded-browser/services/browser-bookmark.api';
import {
  buildBookmarkParentOptions, collectBookmarkFolderIds, getDefaultBookmarkTitle,
  getPersistableBookmarkIconUrl, ROOT_BOOKMARK_PARENT_VALUE,
} from '@/features/embedded-browser/bookmarks/tree';
import { BookmarkManagerContent } from './layout-styles';
import { BookmarkVisual } from './bookmark-visuals';
import { getBookmarkManagerMeta } from './bookmark-visual-helpers';
import type { BrowserBookmarkBarProps } from './BrowserBookmarkBar';
import { BookmarkMenuPopup, type BookmarkMenuAnchor } from './BookmarkMenuPopup';

type BookmarkEditDraft = {
  item: BrowserBookmarkItem | null;
  kind: BrowserBookmarkKind;
  parentId: number | null;
  title: string;
  url: string;
  iconUrl: string;
} | null;

interface Props extends Omit<BrowserBookmarkBarProps, 'onOpen'> {
  context: { item: BrowserBookmarkItem | null; anchor: BookmarkMenuAnchor } | null;
  onCloseContext: () => void;
}

export default function BrowserBookmarkManagement({ bookmarks, currentPage, ownerDocument, context,
  onCloseContext, getDisplayIcon, invalidateDisplayIcon, faviconCacheOwnerKey, reloadBookmarks }: Props) {
  const { t } = useI18n();
  const { toast } = useBrowserWindowFeedback();
  const getPopupContainer = React.useCallback(() => getDocumentPopupContainer(ownerDocument), [ownerDocument]);
  const [bookmarkEditDraft, setBookmarkEditDraft] = React.useState<BookmarkEditDraft>(null);
  const [bookmarkManagerOpen, setBookmarkManagerOpen] = React.useState(false);
  const editing = Boolean(bookmarkEditDraft);
  React.useEffect(() => {
    if (!editing && !bookmarkManagerOpen) return;
    // Semi's default Escape listener binds to the renderer document, including for portaled modals.
    const handleEscape = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.key !== 'Escape') return;
      event.stopPropagation();
      if (editing) setBookmarkEditDraft(null);
      else setBookmarkManagerOpen(false);
    };
    ownerDocument.addEventListener('keydown', handleEscape);
    return () => ownerDocument.removeEventListener('keydown', handleEscape);
  }, [bookmarkManagerOpen, editing, ownerDocument]);
  const [collapsedBookmarkFolderIds, setCollapsedBookmarkFolderIds] = React.useState<number[]>([]);
  const bookmarkFolderIds = React.useMemo(() => collectBookmarkFolderIds(bookmarks), [bookmarks]);
  const bookmarkParentOptions = React.useMemo(
    () => buildBookmarkParentOptions(bookmarks, bookmarkEditDraft?.item ?? null, t)
      .map(option => ({ ...option, key: option.value })),
    [bookmarkEditDraft?.item, bookmarks, t],
  );
  React.useEffect(() => {
    setCollapsedBookmarkFolderIds((current) => current.filter((id) => bookmarkFolderIds.includes(id)));
  }, [bookmarkFolderIds]);

  const openBookmarkEdit = React.useCallback((item: BrowserBookmarkItem) => {
    setBookmarkEditDraft({
      item,
      kind: item.kind,
      parentId: item.parentId ?? null,
      title: item.title || '',
      url: item.url || '',
      iconUrl: getPersistableBookmarkIconUrl(item.iconUrl),
    });
  }, []);

  const openBookmarkCreate = React.useCallback((kind: BrowserBookmarkKind, parentId: number | null = null) => {
    const activeUrl = currentPage.url;
    if (parentId != null) {
      setCollapsedBookmarkFolderIds((current) => current.filter((id) => id !== parentId));
    }
    setBookmarkEditDraft({
      item: null,
      kind,
      parentId,
      title: kind === 'url' && activeUrl ? getDefaultBookmarkTitle(activeUrl, currentPage.title) : '',
      url: kind === 'url' ? activeUrl : '',
      iconUrl: kind === 'url' && activeUrl ? getPersistableBookmarkIconUrl(currentPage.iconSourceUrl) : '',
    });
  }, [currentPage]);

  const saveBookmarkEditDraft = React.useCallback(async () => {
    if (!bookmarkEditDraft) {
      return;
    }
    const title = bookmarkEditDraft.title.trim();
    if (!title) {
      toast.warning(t('browser.bookmark.nameRequired'));
      return;
    }
    const normalizedUrl = bookmarkEditDraft.url.trim();
    const normalizedIconUrl = getPersistableBookmarkIconUrl(bookmarkEditDraft.iconUrl);
    if (bookmarkEditDraft.kind === 'url' && !normalizedUrl) {
      toast.warning(t('browser.bookmark.urlRequired'));
      return;
    }
    const shouldInvalidateDisplayIcon = Boolean(
      bookmarkEditDraft.kind === 'url'
      && bookmarkEditDraft.item
      && (
        normalizedUrl !== String(bookmarkEditDraft.item.url || '').trim()
        || normalizedIconUrl !== getPersistableBookmarkIconUrl(bookmarkEditDraft.item.iconUrl)
      )
    );
    try {
      if (bookmarkEditDraft.item) {
        await updateBrowserBookmark(bookmarkEditDraft.item.id, {
          title,
          ...(bookmarkEditDraft.kind === 'url' ? { url: normalizedUrl } : {}),
          iconUrl: normalizedIconUrl,
        });
        const currentParentId = bookmarkEditDraft.item.parentId ?? null;
        if (bookmarkEditDraft.parentId !== currentParentId) {
          await moveBrowserBookmark(bookmarkEditDraft.item.id, {
            parentId: bookmarkEditDraft.parentId,
          });
        }
        toast.success(t('browser.bookmark.updated'));
      } else {
        await createBrowserBookmark({
          parentId: bookmarkEditDraft.parentId,
          kind: bookmarkEditDraft.kind,
          title,
          url: bookmarkEditDraft.kind === 'url' ? normalizedUrl : null,
          iconUrl: normalizedIconUrl || null,
        });
        toast.success(bookmarkEditDraft.kind === 'folder' ? t('browser.bookmark.folderCreated') : t('browser.bookmark.created'));
      }
      if (shouldInvalidateDisplayIcon && bookmarkEditDraft.item) {
        invalidateDisplayIcon(bookmarkEditDraft.item.id);
      }
      setBookmarkEditDraft(null);
      await reloadBookmarks();
    } catch {
      toast.error(t('browser.bookmark.saveFailed'));
    }
  }, [bookmarkEditDraft, invalidateDisplayIcon, reloadBookmarks, t, toast]);

  const removeBookmark = React.useCallback(async (item: BrowserBookmarkItem) => {
    try {
      await deleteBrowserBookmark(item.id);
      toast.success(t('browser.bookmark.deleted'));
      await reloadBookmarks();
    } catch {
      toast.error(t('browser.bookmark.deleteFailed'));
    }
  }, [reloadBookmarks, t, toast]);

  const buildBookmarkContextMenuItems = React.useCallback((item: BrowserBookmarkItem | null): ContextMenuItem[] => {
    const items: ContextMenuItem[] = [];
    if (item) {
      items.push({
        key: 'edit',
        label: t('browser.bookmark.edit'),
        icon: <OutlineIcon name="pencil" variant="rounded" inheritColor />,
        onClick: () => openBookmarkEdit(item),
      });
      if (item.kind === 'folder') {
        items.push({
          key: 'new-url-inside',
          label: t('browser.bookmark.add'),
          icon: <OutlineIcon name="star" inheritColor />,
          onClick: () => openBookmarkCreate('url', item.id),
        });
        items.push({
          key: 'new-folder-inside',
          label: t('browser.bookmark.addFolder'),
          icon: <OutlineIcon name="folder-plus" variant="rounded" inheritColor />,
          onClick: () => openBookmarkCreate('folder', item.id),
        });
      }
      items.push({ key: 'divider-item', type: 'divider' });
      items.push({
        key: 'delete',
        label: t('browser.bookmark.delete'),
        icon: <OutlineIcon name="trash" variant="rounded" inheritColor />,
        danger: true,
        onClick: () => {
          void removeBookmark(item);
        },
      });
    } else {
      items.push({
        key: 'new-url',
        label: t('browser.bookmark.add'),
        icon: <OutlineIcon name="star" inheritColor />,
        onClick: () => openBookmarkCreate('url'),
      });
      items.push({
        key: 'new-folder',
        label: t('browser.bookmark.addFolder'),
        icon: <OutlineIcon name="folder-plus" variant="rounded" inheritColor />,
        onClick: () => openBookmarkCreate('folder'),
      });
    }
    items.push({ key: 'divider-manager', type: 'divider' });
    items.push({
      key: 'manager',
      label: t('browser.bookmark.manage'),
      icon: <OutlineIcon name="list" inheritColor />,
      onClick: () => setBookmarkManagerOpen(true),
    });
    return items;
  }, [openBookmarkCreate, openBookmarkEdit, removeBookmark, t]);

  const toggleBookmarkFolderCollapsed = React.useCallback((folderId: number) => {
    setCollapsedBookmarkFolderIds((current) => (
      current.includes(folderId)
        ? current.filter((id) => id !== folderId)
        : [...current, folderId]
    ));
  }, []);

  const expandAllBookmarkFolders = React.useCallback(() => {
    setCollapsedBookmarkFolderIds([]);
  }, []);

  const collapseAllBookmarkFolders = React.useCallback(() => {
    setCollapsedBookmarkFolderIds(bookmarkFolderIds);
  }, [bookmarkFolderIds]);
  const moveBookmarkInManager = async (
    item: BrowserBookmarkItem,
    siblings: BrowserBookmarkItem[],
    index: number,
    direction: 'up' | 'down',
    parentId: number | null,
  ) => {
    const target = direction === 'up' ? siblings[index - 1] : siblings[index + 1];
    if (!target) {
      return;
    }
    try {
      await moveBrowserBookmark(item.id, {
        parentId,
        beforeId: direction === 'up' ? target.id : null,
        afterId: direction === 'down' ? target.id : null,
      });
      await reloadBookmarks();
    } catch {
      toast.error(t('browser.bookmark.moveFailed'));
    }
  };

  const renderBookmarkManagerRows = (
    items: BrowserBookmarkItem[],
    depth = 0,
    parentId: number | null = null,
  ): React.ReactNode => {
    if (!items.length && depth === 0) {
      return <div className="bookmark-manager-empty">{t('browser.bookmark.empty')}</div>;
    }
    return items.map((item, index) => (
      <React.Fragment key={item.id}>
        <div className="bookmark-manager-row" style={{ paddingLeft: 8 + depth * 18 }}>
          {item.kind === 'folder' ? (
            <button
              type="button"
              className="bookmark-manager-disclosure"
              aria-expanded={!collapsedBookmarkFolderIds.includes(item.id)}
              onClick={() => toggleBookmarkFolderCollapsed(item.id)}
              title={collapsedBookmarkFolderIds.includes(item.id) ? t('browser.bookmark.expandFolder') : t('browser.bookmark.collapseFolder')}
            >
              <span className={`bookmark-manager-disclosure-icon ${collapsedBookmarkFolderIds.includes(item.id) ? '' : 'expanded'}`}>
                <OutlineIcon name="chevron-right" inheritColor />
              </span>
            </button>
          ) : (
            <span className="bookmark-manager-disclosure placeholder" aria-hidden="true" />
          )}
          <BookmarkVisual cacheOwnerKey={faviconCacheOwnerKey} displayIcon={getDisplayIcon(item)} item={item} expanded={!collapsedBookmarkFolderIds.includes(item.id)} />
          <div className="bookmark-manager-body">
            <span className="bookmark-manager-title" title={item.title || item.url || ''}>
              {item.title || item.url || t('browser.bookmark.unnamed')}
            </span>
            <span className="bookmark-manager-meta" title={item.kind === 'folder' ? '' : item.url || ''}>
              {getBookmarkManagerMeta(item)}
            </span>
          </div>
          <span className="bookmark-manager-actions">
            {item.kind === 'folder' ? (
              <>
                <button
                  type="button"
                  className="bookmark-manager-action"
                  onClick={() => openBookmarkCreate('url', item.id)}
                >
                  {t('browser.bookmark.add')}
                </button>
                <button
                  type="button"
                  className="bookmark-manager-action"
                  onClick={() => openBookmarkCreate('folder', item.id)}
                >
                  {t('browser.bookmark.addFolder')}
                </button>
              </>
            ) : null}
            <button
              type="button"
              className="bookmark-manager-action"
              disabled={index === 0}
              onClick={() => {
                void moveBookmarkInManager(item, items, index, 'up', parentId);
              }}
            >
              {t('browser.bookmark.up')}
            </button>
            <button
              type="button"
              className="bookmark-manager-action"
              disabled={index >= items.length - 1}
              onClick={() => {
                void moveBookmarkInManager(item, items, index, 'down', parentId);
              }}
            >
              {t('browser.bookmark.down')}
            </button>
            <button
              type="button"
              className="bookmark-manager-action"
              onClick={() => openBookmarkEdit(item)}
            >
              {t('browser.bookmark.edit')}
            </button>
            <button
              type="button"
              className="bookmark-manager-action danger"
              onClick={() => {
                void removeBookmark(item);
              }}
            >
              {t('browser.bookmark.delete')}
            </button>
          </span>
        </div>
        {item.children?.length && !collapsedBookmarkFolderIds.includes(item.id)
          ? renderBookmarkManagerRows(item.children, depth + 1, item.id)
          : null}
      </React.Fragment>
    ));
  };

  return <>
    {context && <BookmarkMenuPopup ownerDocument={ownerDocument} anchor={context.anchor}
      items={buildBookmarkContextMenuItems(context.item)} onClose={onCloseContext} />}
    <Modal
      getPopupContainer={getPopupContainer}
      closeOnEsc={false}
      closeIcon={<OutlineIcon name="close" variant="rounded" inheritColor />}
      title={
        bookmarkEditDraft?.item
          ? (bookmarkEditDraft.kind === 'folder' ? t('browser.bookmark.editFolder') : t('browser.bookmark.editBookmark'))
          : (bookmarkEditDraft?.kind === 'folder' ? t('browser.bookmark.addFolder') : t('browser.bookmark.add'))
      }
      visible={Boolean(bookmarkEditDraft)}
      onCancel={() => setBookmarkEditDraft(null)}
      onOk={() => {
        void saveBookmarkEditDraft();
      }}
      okText={t('browser.bookmark.save')}
      cancelText={t('common.cancel')}
    >
      {bookmarkEditDraft ? (
        <form
          style={{ display: 'flex', flexDirection: 'column', gap: 12 }}
          onSubmit={(event) => {
            event.preventDefault();
            void saveBookmarkEditDraft();
          }}
        >
          <Input
            value={bookmarkEditDraft.title}
            placeholder={t('browser.bookmark.name')}
            onChange={(value) => setBookmarkEditDraft((draft) => draft ? { ...draft, title: value } : draft)}
          />
          <CompactSelect
            getPopupContainer={getPopupContainer}
            optionList={bookmarkParentOptions}
            value={bookmarkEditDraft.parentId == null ? ROOT_BOOKMARK_PARENT_VALUE : String(bookmarkEditDraft.parentId)}
            onChange={(value) => {
              const nextValue = String(value);
              setBookmarkEditDraft((draft) => draft ? {
                ...draft,
                parentId: nextValue === ROOT_BOOKMARK_PARENT_VALUE ? null : Number(nextValue),
              } : draft);
            }}
          />
          {bookmarkEditDraft.kind === 'url' ? (
            <>
              <Input
                value={bookmarkEditDraft.url}
                placeholder={t('browser.bookmark.url')}
                onChange={(value) => setBookmarkEditDraft((draft) => draft ? { ...draft, url: value } : draft)}
              />
              <Input
                value={bookmarkEditDraft.iconUrl}
                placeholder={t('browser.bookmark.icon')}
                onChange={(value) => setBookmarkEditDraft((draft) => draft ? { ...draft, iconUrl: value } : draft)}
              />
            </>
          ) : null}
        </form>
      ) : null}
    </Modal>
    <Modal
      getPopupContainer={getPopupContainer}
      closeOnEsc={false}
      closeIcon={<OutlineIcon name="close" variant="rounded" inheritColor />}
      title={t('browser.bookmark.manage')}
      visible={bookmarkManagerOpen}
      onCancel={() => setBookmarkManagerOpen(false)}
      footer={null}
      width={860}
    >
      <BookmarkManagerContent>
        <div className="bookmark-manager-toolbar">
          <div className="bookmark-manager-toolbar-actions">
            <button
              type="button"
              className="bookmark-manager-action"
              onClick={() => openBookmarkCreate('url')}
            >
              {t('browser.bookmark.add')}
            </button>
            <button
              type="button"
              className="bookmark-manager-action"
              onClick={() => openBookmarkCreate('folder')}
            >
              {t('browser.bookmark.addFolder')}
            </button>
          </div>
          <div className="bookmark-manager-toolbar-right">
            <button
              type="button"
              className="bookmark-manager-action"
              onClick={expandAllBookmarkFolders}
              disabled={!bookmarkFolderIds.length || collapsedBookmarkFolderIds.length === 0}
            >
              {t('browser.bookmark.expandAll')}
            </button>
            <button
              type="button"
              className="bookmark-manager-action"
              onClick={collapseAllBookmarkFolders}
              disabled={!bookmarkFolderIds.length || collapsedBookmarkFolderIds.length === bookmarkFolderIds.length}
            >
              {t('browser.bookmark.collapseAll')}
            </button>
          </div>
        </div>
        {renderBookmarkManagerRows(bookmarks)}
      </BookmarkManagerContent>
    </Modal>
  </>;
}

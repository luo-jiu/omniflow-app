import React from 'react';
import { IconArrowRight, IconEdit } from '@douyinfe/semi-icons';
import { Input, Modal, Select } from '@douyinfe/semi-ui';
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
    () => buildBookmarkParentOptions(bookmarks, bookmarkEditDraft?.item ?? null),
    [bookmarkEditDraft?.item, bookmarks],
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
      toast.warning('请输入书签名称');
      return;
    }
    const normalizedUrl = bookmarkEditDraft.url.trim();
    const normalizedIconUrl = getPersistableBookmarkIconUrl(bookmarkEditDraft.iconUrl);
    if (bookmarkEditDraft.kind === 'url' && !normalizedUrl) {
      toast.warning('请输入网址');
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
        toast.success('书签已更新');
      } else {
        await createBrowserBookmark({
          parentId: bookmarkEditDraft.parentId,
          kind: bookmarkEditDraft.kind,
          title,
          url: bookmarkEditDraft.kind === 'url' ? normalizedUrl : null,
          iconUrl: normalizedIconUrl || null,
        });
        toast.success(bookmarkEditDraft.kind === 'folder' ? '文件夹已创建' : '书签已创建');
      }
      if (shouldInvalidateDisplayIcon && bookmarkEditDraft.item) {
        invalidateDisplayIcon(bookmarkEditDraft.item.id);
      }
      setBookmarkEditDraft(null);
      await reloadBookmarks();
    } catch (error: any) {
      toast.error(error?.message || '书签保存失败');
    }
  }, [bookmarkEditDraft, invalidateDisplayIcon, reloadBookmarks, toast]);

  const removeBookmark = React.useCallback(async (item: BrowserBookmarkItem) => {
    try {
      await deleteBrowserBookmark(item.id);
      toast.success('书签已删除');
      await reloadBookmarks();
    } catch (error: any) {
      toast.error(error?.message || '书签删除失败');
    }
  }, [reloadBookmarks, toast]);

  const buildBookmarkContextMenuItems = React.useCallback((item: BrowserBookmarkItem | null): ContextMenuItem[] => {
    const items: ContextMenuItem[] = [];
    if (item) {
      items.push({
        key: 'edit',
        label: '编辑',
        icon: <IconEdit />,
        onClick: () => openBookmarkEdit(item),
      });
      if (item.kind === 'folder') {
        items.push({
          key: 'new-url-inside',
          label: '新建书签',
          onClick: () => openBookmarkCreate('url', item.id),
        });
        items.push({
          key: 'new-folder-inside',
          label: '新建文件夹',
          onClick: () => openBookmarkCreate('folder', item.id),
        });
      }
      items.push({ key: 'divider-item', type: 'divider' });
      items.push({
        key: 'delete',
        label: '删除',
        danger: true,
        onClick: () => {
          void removeBookmark(item);
        },
      });
    } else {
      items.push({
        key: 'new-url',
        label: '新建书签',
        onClick: () => openBookmarkCreate('url'),
      });
      items.push({
        key: 'new-folder',
        label: '新建文件夹',
        onClick: () => openBookmarkCreate('folder'),
      });
    }
    items.push({ key: 'divider-manager', type: 'divider' });
    items.push({
      key: 'manager',
      label: '书签管理',
      onClick: () => setBookmarkManagerOpen(true),
    });
    return items;
  }, [openBookmarkCreate, openBookmarkEdit, removeBookmark]);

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
    } catch (error: any) {
      toast.error(error?.message || '书签移动失败');
    }
  };

  const renderBookmarkManagerRows = (
    items: BrowserBookmarkItem[],
    depth = 0,
    parentId: number | null = null,
  ): React.ReactNode => {
    if (!items.length && depth === 0) {
      return <div className="bookmark-manager-empty">暂无书签</div>;
    }
    return items.map((item, index) => (
      <React.Fragment key={item.id}>
        <div className="bookmark-manager-row" style={{ paddingLeft: 8 + depth * 18 }}>
          {item.kind === 'folder' ? (
            <button
              type="button"
              className="bookmark-manager-disclosure"
              onClick={() => toggleBookmarkFolderCollapsed(item.id)}
              title={collapsedBookmarkFolderIds.includes(item.id) ? '展开文件夹' : '收起文件夹'}
            >
              <span className={`bookmark-manager-disclosure-icon ${collapsedBookmarkFolderIds.includes(item.id) ? '' : 'expanded'}`}>
                <IconArrowRight size="small" />
              </span>
            </button>
          ) : (
            <span className="bookmark-manager-disclosure placeholder" aria-hidden="true" />
          )}
          <BookmarkVisual cacheOwnerKey={faviconCacheOwnerKey} displayIcon={getDisplayIcon(item)} item={item} />
          <div className="bookmark-manager-body">
            <span className="bookmark-manager-title" title={item.title || item.url || ''}>
              {item.title || item.url || '未命名'}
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
                  新建书签
                </button>
                <button
                  type="button"
                  className="bookmark-manager-action"
                  onClick={() => openBookmarkCreate('folder', item.id)}
                >
                  新建文件夹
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
              上移
            </button>
            <button
              type="button"
              className="bookmark-manager-action"
              disabled={index >= items.length - 1}
              onClick={() => {
                void moveBookmarkInManager(item, items, index, 'down', parentId);
              }}
            >
              下移
            </button>
            <button
              type="button"
              className="bookmark-manager-action"
              onClick={() => openBookmarkEdit(item)}
            >
              编辑
            </button>
            <button
              type="button"
              className="bookmark-manager-action danger"
              onClick={() => {
                void removeBookmark(item);
              }}
            >
              删除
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
      title={
        bookmarkEditDraft?.item
          ? (bookmarkEditDraft.kind === 'folder' ? '编辑文件夹' : '编辑书签')
          : (bookmarkEditDraft?.kind === 'folder' ? '新建文件夹' : '新建书签')
      }
      visible={Boolean(bookmarkEditDraft)}
      onCancel={() => setBookmarkEditDraft(null)}
      onOk={() => {
        void saveBookmarkEditDraft();
      }}
      okText="保存"
      cancelText="取消"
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
            placeholder="名称"
            onChange={(value) => setBookmarkEditDraft((draft) => draft ? { ...draft, title: value } : draft)}
          />
          <Select
            getPopupContainer={getPopupContainer}
            value={bookmarkEditDraft.parentId == null ? ROOT_BOOKMARK_PARENT_VALUE : String(bookmarkEditDraft.parentId)}
            onChange={(value) => {
              const nextValue = String(value);
              setBookmarkEditDraft((draft) => draft ? {
                ...draft,
                parentId: nextValue === ROOT_BOOKMARK_PARENT_VALUE ? null : Number(nextValue),
              } : draft);
            }}
          >
            {bookmarkParentOptions.map((option) => (
              <Select.Option key={option.value} value={option.value}>
                {option.label}
              </Select.Option>
            ))}
          </Select>
          {bookmarkEditDraft.kind === 'url' ? (
            <>
              <Input
                value={bookmarkEditDraft.url}
                placeholder="网址"
                onChange={(value) => setBookmarkEditDraft((draft) => draft ? { ...draft, url: value } : draft)}
              />
              <Input
                value={bookmarkEditDraft.iconUrl}
                placeholder="图标地址"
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
      title="书签管理"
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
              新建书签
            </button>
            <button
              type="button"
              className="bookmark-manager-action"
              onClick={() => openBookmarkCreate('folder')}
            >
              新建文件夹
            </button>
          </div>
          <div className="bookmark-manager-toolbar-right">
            <button
              type="button"
              className="bookmark-manager-action"
              onClick={expandAllBookmarkFolders}
              disabled={!bookmarkFolderIds.length || collapsedBookmarkFolderIds.length === 0}
            >
              展开全部
            </button>
            <button
              type="button"
              className="bookmark-manager-action"
              onClick={collapseAllBookmarkFolders}
              disabled={!bookmarkFolderIds.length || collapsedBookmarkFolderIds.length === bookmarkFolderIds.length}
            >
              收起全部
            </button>
          </div>
        </div>
        {renderBookmarkManagerRows(bookmarks)}
      </BookmarkManagerContent>
    </Modal>
  </>;
}

import React from 'react';
import styled from 'styled-components';
import { BookmarkDialog } from './BookmarkDialog';
import OutlineIcon from '@/components/ui/outline-icon';
import { ThemeButton, ThemeInput } from '@/components/ui/theme-foundation';
import { useBrowserWindowFeedback } from '@/features/embedded-browser/browser-window-feedback';
import {
  getDefaultBookmarkTitle, getPersistableBookmarkIconUrl,
} from '@/features/embedded-browser/bookmarks/tree';
import {
  createBrowserBookmark, deleteBrowserBookmark, moveBrowserBookmark, updateBrowserBookmark,
  type BrowserBookmarkItem, type BrowserBookmarkKind,
} from '@/features/embedded-browser/services/browser-bookmark.api';
import { useI18n } from '@/shared/i18n/react';
import type { BrowserBookmarkBarProps } from './BrowserBookmarkBar';
import { BookmarkLocationPicker, BookmarkManagerDialog } from './BookmarkFolderBrowser';
import { bookmarkFolderPath } from './bookmark-folder-navigation';
import { BookmarkFolderIcon } from './bookmark-visuals';
import { useBookmarkContextMenu, type BookmarkContextAction } from './useBookmarkContextMenu';

interface BookmarkEditDraft {
  item: BrowserBookmarkItem | null;
  kind: BrowserBookmarkKind;
  parentId: number | null;
  title: string;
  url: string;
  iconUrl: string;
}

interface Props extends Omit<BrowserBookmarkBarProps, 'onOpen'> {
  context: { action: BookmarkContextAction; item: BrowserBookmarkItem | null } | null;
  onCloseContext: () => void;
}

const EditForm = styled.form`
  display: grid;
  grid-template-columns: max-content minmax(0, 1fr);
  gap: 8px 12px;
  align-items: center;
  font-size: 13px;
  label { color: var(--app-text-secondary); }
  input, button { min-height: 30px; }
`;

const LocationButton = styled(ThemeButton)`
  min-width: 0;
  justify-content: flex-start;
  span.path {
    flex: 1;
    text-align: start;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
`;

export default function BrowserBookmarkManagement({ bookmarks, currentPage, ownerDocument, context,
  onCloseContext, getDisplayIcon, observeIcon, invalidateDisplayIcon, faviconCacheOwnerKey,
  workspaceWindowId, reloadBookmarks }: Props) {
  const { t } = useI18n();
  const { toast } = useBrowserWindowFeedback();
  const openContextMenu = useBookmarkContextMenu(workspaceWindowId);
  const [draft, setDraft] = React.useState<BookmarkEditDraft | null>(null);
  const [managerOpen, setManagerOpen] = React.useState(false);
  const [pickingLocation, setPickingLocation] = React.useState(false);
  const [saving, setSaving] = React.useState(false);
  const saveInFlight = React.useRef(false);
  const fieldPrefix = React.useId();

  const edit = React.useCallback((item: BrowserBookmarkItem) => {
    setDraft({ item, kind: item.kind, parentId: item.parentId ?? null,
      title: item.title, url: item.url || '', iconUrl: getPersistableBookmarkIconUrl(item.iconUrl) });
  }, []);

  const create = React.useCallback((kind: BrowserBookmarkKind, parentId: number | null) => {
    const url = kind === 'url' ? currentPage.url : '';
    setDraft({ item: null, kind, parentId, url,
      title: url ? getDefaultBookmarkTitle(url, currentPage.title) : '',
      iconUrl: url ? getPersistableBookmarkIconUrl(currentPage.iconSourceUrl) : '' });
  }, [currentPage]);

  const runMenuAction = React.useCallback(async (
    action: BookmarkContextAction, item: BrowserBookmarkItem | null, currentFolder: number | null,
  ) => {
    const parentId = item?.kind === 'folder' ? item.id : currentFolder;
    switch (action) {
      case 'edit':
        if (item) edit(item);
        break;
      case 'add-bookmark': create('url', parentId); break;
      case 'add-folder': create('folder', parentId); break;
      case 'manage': setManagerOpen(true); break;
      case 'delete':
        if (!item) return;
        try {
          await deleteBrowserBookmark(item.id);
          toast.success(t('browser.bookmark.deleted'));
          await reloadBookmarks();
        } catch {
          toast.error(t('browser.bookmark.deleteFailed'));
        }
        break;
    }
  }, [create, edit, reloadBookmarks, t, toast]);

  const handledContext = React.useRef<Props['context']>(null);
  React.useEffect(() => {
    if (handledContext.current === context) return;
    handledContext.current = context;
    if (!context) return;
    onCloseContext();
    void runMenuAction(context.action, context.item, null);
  }, [context, onCloseContext, runMenuAction]);

  const save = async () => {
    if (!draft || saveInFlight.current) return;
    const { item, kind, parentId } = draft;
    const title = draft.title.trim();
    const url = draft.url.trim();
    const iconUrl = getPersistableBookmarkIconUrl(draft.iconUrl);
    if (!title || (kind === 'url' && !url)) {
      toast.warning(t(!title ? 'browser.bookmark.nameRequired' : 'browser.bookmark.urlRequired'));
      return;
    }
    saveInFlight.current = true;
    setSaving(true);
    let changed = false;
    try {
      if (item) {
        const updateUrl = kind === 'url' && url !== item.url;
        const updateIcon = kind === 'url' && iconUrl !== getPersistableBookmarkIconUrl(item.iconUrl);
        if (title !== item.title || updateUrl || updateIcon) {
          const updated = await updateBrowserBookmark(item.id, {
            ...(title !== item.title && { title }), ...(updateUrl && { url }), ...(updateIcon && { iconUrl }),
          });
          changed = true;
          // If moving fails, retry only the outstanding change.
          setDraft(previous => previous && { ...previous, item: updated });
          if (updateUrl || updateIcon) invalidateDisplayIcon(item.id);
        }
        if (parentId !== (item.parentId ?? null)) {
          await moveBrowserBookmark(item.id, { parentId });
          changed = true;
        }
      } else {
        await createBrowserBookmark({ parentId, kind, title, url: kind === 'url' ? url : null, iconUrl: iconUrl || null });
        changed = true;
      }
      setDraft(null);
      toast.success(t(item ? 'browser.bookmark.updated' : kind === 'folder' ? 'browser.bookmark.folderCreated' : 'browser.bookmark.created'));
    } catch {
      toast.error(t('browser.bookmark.saveFailed'));
    } finally {
      try {
        if (changed) await reloadBookmarks();
      } finally {
        saveInFlight.current = false;
        setSaving(false);
      }
    }
  };

  const parentId = draft?.parentId ?? null;
  const location = React.useMemo(() => {
    const trail = parentId === null ? [] : bookmarkFolderPath(bookmarks, parentId);
    return [t('browser.bookmark.bar'), ...trail.map(folder => folder.title || t('browser.bookmark.unnamedFolder'))].join(' / ');
  }, [bookmarks, parentId, t]);
  const renderField = (field: 'title' | 'url' | 'iconUrl', label: string) => (
    <React.Fragment key={field}>
      <label htmlFor={fieldPrefix + field}>{label}</label>
      <ThemeInput id={fieldPrefix + field} value={draft?.[field] ?? ''} data-bookmark-autofocus={field === 'title' ? true : undefined}
        disabled={saving} onChange={event => {
          const value = event.currentTarget.value;
          setDraft(previous => previous && { ...previous, [field]: value });
        }} />
    </React.Fragment>
  );

  return <>
    {managerOpen && <BookmarkManagerDialog bookmarks={bookmarks} ownerDocument={ownerDocument}
      faviconCacheOwnerKey={faviconCacheOwnerKey} observeIcon={observeIcon} getDisplayIcon={getDisplayIcon}
      reloadBookmarks={reloadBookmarks} onClose={() => setManagerOpen(false)}
      onEdit={edit} onCreate={create} onContextMenu={async (event, item, parentId) => {
        const action = await openContextMenu(event, item, true);
        if (action) await runMenuAction(action, item, parentId);
      }} />}
    {draft && <BookmarkDialog ownerDocument={ownerDocument} width={420} confirmLoading={saving}
      title={t(draft.item ? (draft.kind === 'folder' ? 'browser.bookmark.editFolder' : 'browser.bookmark.editBookmark')
        : (draft.kind === 'folder' ? 'browser.bookmark.addFolder' : 'browser.bookmark.add'))}
      onCancel={() => { if (!saveInFlight.current) setDraft(null); }} onOk={save}
      okText={t('browser.bookmark.save')}>
      <EditForm onSubmit={event => { event.preventDefault(); void save(); }}>
        {renderField('title', t('browser.bookmark.name'))}
        {draft.kind === 'url' && <>
          {renderField('url', t('browser.bookmark.url'))}
          {renderField('iconUrl', t('browser.bookmark.icon'))}
        </>}
        <label htmlFor={fieldPrefix + 'location'}>{t('browser.bookmark.location')}</label>
        <LocationButton id={fieldPrefix + 'location'} title={location} aria-haspopup="dialog" aria-describedby={fieldPrefix + 'path'}
          disabled={saving} onClick={() => setPickingLocation(true)}>
          <BookmarkFolderIcon expanded={false} />
          <span id={fieldPrefix + 'path'} className="path">{location}</span>
          <OutlineIcon name="chevron-right" inheritColor />
        </LocationButton>
        <button type="submit" hidden />
      </EditForm>
    </BookmarkDialog>}
    {draft && pickingLocation && <BookmarkLocationPicker
      bookmarks={bookmarks} ownerDocument={ownerDocument} initialParentId={draft.parentId}
      excludeFolderId={draft.item?.kind === 'folder' ? draft.item.id : undefined}
      onCancel={() => setPickingLocation(false)} onConfirm={parentId => {
        setDraft(previous => previous && { ...previous, parentId });
        setPickingLocation(false);
      }} />}
  </>;
}

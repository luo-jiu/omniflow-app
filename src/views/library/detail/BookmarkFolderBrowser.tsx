import { Fragment, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type MouseEvent } from 'react';
import { IconChevronRightStroked } from '@douyinfe/semi-icons';
import OutlineIcon from '@/components/ui/outline-icon';
import { ThemeButton } from '@/components/ui/theme-foundation';
import type { ListGridMode } from '@/components/ui/list-grid-switch';
import { useBrowserWindowFeedback } from '@/features/embedded-browser/browser-window-feedback';
import { getURLHost } from '@/features/embedded-browser/bookmarks/tree';
import type { BrowserBookmarkItem, BrowserBookmarkKind } from '@/features/embedded-browser/services/browser-bookmark.api';
import { PickerHeader } from '@/features/file-explorer/components/library-node-picker-modal/PickerControls';
import { PickerModal } from '@/features/file-explorer/components/library-node-picker-modal/style';
import { FileGridCaption } from '@/features/file-labels/components/FileGridCaption';
import { getFileLabelFolderArtwork } from '@/features/file-labels/components/FileLabelFolderArtwork';
import { PreviewSlot, ResultCard } from '@/features/file-labels/components/file-label-results.styles';
import { useI18n } from '@/shared/i18n/react';
import { BookmarkDialog } from './BookmarkDialog';
import type { BrowserBookmarkBarProps } from './BrowserBookmarkBar';
import { BookmarkVisual } from './bookmark-visuals';
import { BookmarkGrid, BookmarkPickerBody } from './bookmark-folder-browser.styles';
import { folderTrail, indexBookmarks } from './bookmark-folder-navigation';
import { useBookmarkManagerDrag } from './use-bookmark-manager-drag';


type SharedProps = Pick<BrowserBookmarkBarProps, 'bookmarks' | 'ownerDocument'>;
interface LocationProps extends SharedProps {
  initialParentId: number | null;
  excludeFolderId?: number;
  onCancel: () => void;
  onConfirm: (id: number | null) => void | Promise<void>;
}
interface ManagerProps extends Pick<BrowserBookmarkBarProps,
  'bookmarks' | 'ownerDocument' | 'faviconCacheOwnerKey' | 'getDisplayIcon' | 'observeIcon' | 'reloadBookmarks'> {
  onClose: () => void;
  onEdit: (item: BrowserBookmarkItem) => void;
  onCreate: (kind: BrowserBookmarkKind, parentId: number | null) => void;
  onContextMenu: (event: MouseEvent, item: BrowserBookmarkItem | null, parentId: number | null) => void;
}

export function BookmarkLocationPicker(props: LocationProps) {
  return <FolderBrowser {...props} picker={props} />;
}
export function BookmarkManagerDialog(props: ManagerProps) {
  return <FolderBrowser {...props} manager={props} />;
}

function FolderBrowser({ bookmarks, ownerDocument, picker, manager }: SharedProps & { picker?: LocationProps; manager?: ManagerProps }) {
  const { t } = useI18n();
  const { toast } = useBrowserWindowFeedback();
  const index = useMemo(() => indexBookmarks(bookmarks), [bookmarks]);
  const [mode, setMode] = useState<ListGridMode>(picker ? 'grid' : 'list');
  const [folderId, setFolderId] = useState<number | null>(picker?.initialParentId ?? null);
  const [selectedId, setSelectedId] = useState<number | null>(picker?.initialParentId ?? null);
  const [expanded, setExpanded] = useState(() => new Set(folderTrail(index, folderId).map(item => item.id)));
  const [submitting, setSubmitting] = useState(false);
  const confirmPending = useRef(false);
  const content = useRef<HTMLDivElement>(null);
  const trailElement = useRef<HTMLSpanElement>(null);
  const drag = useBookmarkManagerDrag(index, manager?.reloadBookmarks);
  const close = picker?.onCancel ?? manager?.onClose;
  const grid = mode === 'grid';
  const title = t(manager ? 'browser.bookmark.manage' : 'browser.bookmark.chooseLocation');

  const selected = selectedId === null ? undefined : index.get(selectedId);
  const selectedFolderId = selected?.item.kind === 'folder' ? selectedId : selected?.parentId ?? null;
  const currentFolder = folderId === null ? undefined : index.get(folderId)?.item;
  const currentId = currentFolder?.id ?? null;
  const breadcrumbId = selected ? selectedFolderId : currentId;
  const path = folderTrail(index, breadcrumbId);
  useLayoutEffect(() => {
    const trail = trailElement.current;
    if (trail) trail.scrollLeft = trail.scrollWidth;
  }, [breadcrumbId]);
  const destinationId = selected?.item.kind === 'folder' ? selectedId : currentId;
  const confirmable = (selectedId === null || Boolean(selected)) && (folderId === null || Boolean(currentFolder))
    && !folderTrail(index, destinationId).some(folder => folder.id === picker?.excludeFolderId);

  function visible(item: BrowserBookmarkItem) {
    return !picker || (item.kind === 'folder' && item.id !== picker.excludeFolderId);
  }
  function visit(id: number | null) {
    setFolderId(id);
    setSelectedId(id);
    const ancestors = folderTrail(index, id).map(item => item.id);
    setExpanded(previous => new Set([...previous, ...ancestors]));
    if (content.current) content.current.scrollTop = 0;
  }
  function toggle(id: number) {
    setExpanded(previous => {
      const next = new Set(previous);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  }
  function activate(item: BrowserBookmarkItem) {
    if (item.kind === 'folder') {
      if (grid) visit(item.id);
      else { setSelectedId(item.id); toggle(item.id); }
    } else manager?.onEdit(item);
  }
  function changeMode(value: ListGridMode) {
    visit(selected ? selectedFolderId : currentId);
    setMode(value);
  }
  async function confirm() {
    if (!picker || !confirmable || confirmPending.current) return;
    confirmPending.current = true;
    setSubmitting(true);
    try {
      await picker.onConfirm(destinationId);
    } catch {
      toast.error(t('browser.bookmark.moveFailed'));
    } finally {
      confirmPending.current = false;
      setSubmitting(false);
    }
  }
  function context(event: MouseEvent, item: BrowserBookmarkItem | null) {
    if (!manager) return;
    event.preventDefault();
    event.stopPropagation();
    if (item) setSelectedId(item.id);
    manager.onContextMenu(event, item, item ? index.get(item.id)?.parentId ?? null : (grid ? currentId : null));
  }

  const rows: { item: BrowserBookmarkItem; depth: number }[] = [];
  function addRows(items: BrowserBookmarkItem[], depth: number) {
    for (const item of items) {
      if (!visible(item)) continue;
      rows.push({ item, depth });
      if (!grid && expanded.has(item.id) && item.children) addRows(item.children, depth + 1);
    }
  }
  addRows(grid && currentFolder ? currentFolder.children ?? [] : bookmarks, 0);

  function keyDown(event: KeyboardEvent<HTMLElement>, item: BrowserBookmarkItem, position: number) {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    let focusId: number | undefined;
    switch (event.key) {
      case 'Enter': if (!event.repeat) activate(item); break;
      case ' ': setSelectedId(item.id); break;
      case 'Home': focusId = rows[0]?.item.id; break;
      case 'End': focusId = rows[rows.length - 1]?.item.id; break;
      case 'ArrowDown':
      case 'ArrowUp': {
        const gridElement = event.currentTarget.parentElement;
        const columns = grid && gridElement && ownerDocument.defaultView
          ? ownerDocument.defaultView.getComputedStyle(gridElement).gridTemplateColumns.trim().split(/\s+/).length : 1;
        focusId = rows[position + (event.key === 'ArrowDown' ? columns : -columns)]?.item.id;
        break;
      }
      case 'ArrowRight':
        if (grid) focusId = rows[position + 1]?.item.id;
        else if (item.kind === 'folder' && !expanded.has(item.id)) toggle(item.id);
        else if (item.children?.some(visible)) focusId = rows[position + 1]?.item.id;
        break;
      case 'ArrowLeft':
        if (grid) focusId = rows[position - 1]?.item.id;
        else if (expanded.has(item.id)) toggle(item.id);
        else focusId = index.get(item.id)?.parentId ?? undefined;
        break;
      default: return;
    }
    event.preventDefault();
    event.stopPropagation();
    if (focusId !== undefined) {
      setSelectedId(focusId);
      content.current?.querySelector<HTMLElement>(`[data-bookmark-entry="${focusId}"]`)?.focus();
    }
  }

  const tabStop = rows.some(row => row.item.id === selectedId) ? selectedId : rows[0]?.item.id;
  const entries = rows.map(({ item, depth }, position) => {
    const name = item.title || item.url || t(item.kind === 'folder' ? 'browser.bookmark.unnamedFolder' : 'browser.bookmark.unnamedBookmark');
    const selectedRow = item.id === selectedId;
    const expandable = !grid && Boolean(item.children?.some(visible));
    const open = expandable && expanded.has(item.id);
    const icon = <BookmarkVisual item={item} expanded={open} observeIcon={manager?.observeIcon}
      cacheOwnerKey={manager?.faviconCacheOwnerKey} displayIcon={manager?.getDisplayIcon(item)} />;
    const handlers = {
      'data-bookmark-entry': item.id,
      'aria-label': name,
      tabIndex: item.id === tabStop ? 0 : -1,
      title: item.url || name,
      onClick: () => setSelectedId(item.id),
      onDoubleClick: () => activate(item),
      onContextMenu: (event: MouseEvent) => context(event, item),
      onKeyDown: (event: KeyboardEvent<HTMLElement>) => keyDown(event, item, position),
      ...drag.item(item, grid),
    };
    if (grid) return (
      <ResultCard key={item.id} {...handlers} type="button" data-selected={selectedRow} aria-pressed={selectedRow}>
        <PreviewSlot aria-hidden="true">
          {item.kind === 'folder' ? getFileLabelFolderArtwork() : <span className="bookmark-tile-icon">{icon}</span>}
        </PreviewSlot>
        <FileGridCaption title={name} />
      </ResultCard>
    );
    return (
      <div key={item.id} {...handlers} role="treeitem" aria-level={depth + 1} aria-selected={selectedRow}
        aria-expanded={expandable ? open : undefined} className={`picker-row${selectedRow ? ' is-selected' : ''}`}
        style={{ '--picker-depth': depth } as CSSProperties}>
        {expandable ? <button type="button" className="picker-disclosure" data-expanded={open} tabIndex={-1}
          aria-label={t(open ? 'files.picker.collapse' : 'files.picker.expand', { name })}
          onDoubleClick={event => event.stopPropagation()}
          onClick={event => { event.stopPropagation(); setSelectedId(item.id); toggle(item.id); }}>
          <IconChevronRightStroked className="picker-disclosure-glyph" aria-hidden="true" />
        </button> : <span className="picker-disclosure" />}
        <span className="picker-icon" aria-hidden="true">{icon}</span>
        <span className="picker-name">{name}</span>
        {item.url && <span className="bookmark-host">{getURLHost(item.url)}</span>}
      </div>
    );
  });
  return (
    <PickerModal as={BookmarkDialog} ownerDocument={ownerDocument} width={manager ? 1040 : 700}
      title={<PickerHeader title={title} mode={mode} onModeChange={changeMode} disabled={submitting} />}
      onCancel={() => { if (!confirmPending.current) close?.(); }} onOk={picker ? confirm : undefined}
      okText={t('files.picker.confirm')} confirmDisabled={!confirmable} confirmLoading={submitting}>
      <BookmarkPickerBody $hasPathNavigation data-bookmark-manager={manager ? '' : undefined}>
        <div className="picker-location">
          <nav className="picker-path" aria-label={t('files.picker.selectedPath')}>
            <button type="button" className={`picker-crumb${path.length ? '' : ' picker-crumb-current'}`}
              aria-current={path.length ? undefined : 'location'} onClick={() => visit(null)} {...drag.folder(null)}>
              {t('browser.bookmark.bar')}
            </button>
            <span className="bookmark-trail" ref={trailElement}>
              {path.map((item, index) => {
                const label = item.title || t('browser.bookmark.unnamedFolder');
                const current = index === path.length - 1;
                return <Fragment key={item.id}>
                  <IconChevronRightStroked className="picker-crumb-separator" aria-hidden="true" />
                  <button type="button" className={`picker-crumb${current ? ' picker-crumb-current' : ''}`}
                    aria-current={current ? 'location' : undefined} title={label} onClick={() => visit(item.id)}
                    {...drag.folder(item.id)}>{label}</button>
                </Fragment>;
              })}
            </span>
          </nav>
          {manager && <span className="bookmark-tools">
            {(['url', 'folder'] as const).map(kind => {
              const label = t(kind === 'folder' ? 'browser.bookmark.addFolder' : 'browser.bookmark.add');
              return <ThemeButton type="button" key={kind} title={label} aria-label={label}
                onClick={() => manager.onCreate(kind, selected ? selectedFolderId : currentId)}>
                <OutlineIcon name={kind === 'folder' ? 'folder-plus' : 'star'} inheritColor />
              </ThemeButton>;
            })}
          </span>}
        </div>
        <div ref={content} className="picker-tree" role={grid ? 'group' : 'tree'} aria-label={title}
          onContextMenu={event => context(event, null)} {...drag.folder(grid ? currentId : null)}>
          {rows.length ? (grid ? <BookmarkGrid>{entries}</BookmarkGrid> : entries)
            : <div className="picker-status" role="status">{t(picker ? 'files.picker.noFolders' : 'browser.bookmark.emptyFolder')}</div>}
        </div>
      </BookmarkPickerBody>
    </PickerModal>
  );
}

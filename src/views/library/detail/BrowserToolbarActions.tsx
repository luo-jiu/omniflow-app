import { useI18n } from '@/shared/i18n/react';
import { useLayoutEffect, useRef, useState } from 'react';
import { openBrowserToolbarMenu } from '@/service/overlay/native-menu.api';
import OutlineIcon from '@/components/ui/outline-icon';
import MoreIcon from '@/components/ui/more-icon';
import { BrowserBookmarkSavedSurface } from './BrowserBookmarkSavedSurface';
import type { BrowserWorkspaceHost } from '@/shared/browser-workspace-host';
import type { BrowserBookmarkItem, BrowserBookmarkMatchResult } from '@/features/embedded-browser/services/browser-bookmark.api';
import type { BrowserTab } from './workspace-state';

export interface BrowserToolbarActionsProps {
  tab: BrowserTab | null;
  host?: BrowserWorkspaceHost;
  bookmarks: BrowserBookmarkItem[];
  bookmark: BrowserBookmarkMatchResult;
  onBookmark: (tab: BrowserTab, match: BrowserBookmarkMatchResult) => Promise<BrowserBookmarkItem | null>;
  onMoveBookmark: (id: number, parentId: number | null) => Promise<void>;
  onDownloadButton: (element: HTMLSpanElement | null) => void;
  captureVisible: boolean;
  onToggleCapture: () => void;
  onHistory: () => void;
  onSettings: () => void;
}

export default function BrowserToolbarActions({ tab, host, bookmark, bookmarks, onMoveBookmark, onBookmark, onDownloadButton,
  captureVisible, onToggleCapture, onHistory, onSettings }: BrowserToolbarActionsProps) {
  const { t } = useI18n();
  const workspaceWindowId = host?.windowId;
  const menuRequest = useRef<ReturnType<typeof openBrowserToolbarMenu>>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [menuError, setMenuError] = useState(false);
  useLayoutEffect(() => () => {
    const menu = menuRequest.current;
    menuRequest.current = null;
    void menu?.cancel().catch(() => {});
  }, [workspaceWindowId, tab?.id]);
  const openMenu = async (button: HTMLButtonElement) => {
    if (menuRequest.current) return;
    button.focus({ preventScroll: true });
    const { left: x, bottom: y } = button.getBoundingClientRect();
    const menu = openBrowserToolbarMenu({ x, y, workspaceWindowId });
    if (!menu) {
      setMenuError(true);
      return;
    }
    menuRequest.current = menu;
    setMenuError(false);
    setMenuOpen(true);
    try {
      const result = await menu.result;
      if (menuRequest.current !== menu) return;
      if (result.type === 'action') {
        if (result.key === 'history') onHistory();
        if (result.key === 'settings') onSettings();
      }
    } catch {
      if (menuRequest.current === menu) setMenuError(true);
    } finally {
      if (menuRequest.current === menu) {
        menuRequest.current = null;
        setMenuOpen(false);
      }
    }
  };
  const star = useRef<HTMLButtonElement>(null);
  const operation = useRef(0);
  const busy = useRef(false);
  const [saved, setSaved] = useState<BrowserBookmarkItem | null>(null);
  const [error, setError] = useState<'toggle' | 'move' | null>(null);
  useLayoutEffect(() => {
    setSaved(null);
    setError(null);
    busy.current = false;
    const revision = operation.current;
    return () => { operation.current = revision + 1; };
  }, [tab?.id, tab?.url, host]);
  const toggleBookmark = async () => {
    if (!tab?.url || busy.current) return;
    const revision = operation.current;
    busy.current = true;
    setError(null);
    try {
      const created = await onBookmark(tab, bookmark);
      if (operation.current === revision) setSaved(created);
    } catch {
      if (operation.current === revision) setError('toggle');
    } finally {
      if (operation.current === revision) busy.current = false;
    }
  };
  const errorText = error === 'move' ? t('browser.bookmark.moveFailed') : t('browser.toolbar.bookmarkFailed');
  return <>
    {error && <span role="alert" className="toolbar-bookmark-error" title={errorText}>{errorText}</span>}
    <button type="button" ref={star} className="toolbar-action-btn" onClick={() => void toggleBookmark()}
      title={bookmark.matched ? t('browser.toolbar.removeBookmark') : t('browser.toolbar.bookmark')} aria-pressed={bookmark.matched} disabled={!tab?.url}>
      <OutlineIcon name="star" selected={bookmark.matched} />
    </button>
    {saved && star.current && <BrowserBookmarkSavedSurface button={star.current} host={host} bookmarks={bookmarks}
      parentId={saved.parentId ?? null}
      onResult={result => {
        setSaved(null);
        star.current?.focus({ preventScroll: true });
        if (result.type !== 'move' || result.parentId === (saved.parentId ?? null)) return;
        const revision = operation.current;
        void onMoveBookmark(saved.id, result.parentId).catch(() => {
          if (revision === operation.current) setError('move');
        });
      }}
      onError={() => { setSaved(null); setError('toggle'); }} />}
    <span ref={onDownloadButton} style={{ display: 'contents' }} />
    <button type="button" className={`toolbar-action-btn ${captureVisible ? 'is-active' : ''}`}
      onClick={onToggleCapture} aria-pressed={captureVisible}
      title={captureVisible ? t('browser.toolbar.hideCapture') : t('browser.toolbar.showCapture')}>
      <OutlineIcon name="activity" selected={captureVisible} />
    </button>
    {menuError && <span role="alert" className="toolbar-bookmark-error">{t('browser.toolbar.menuFailed')}</span>}
    <button type="button" className="toolbar-action-btn" data-browser-toolbar-more=""
      aria-haspopup="menu" aria-expanded={menuOpen} aria-label={t('browser.toolbar.more')} title={t('browser.toolbar.more')}
      onClick={event => void openMenu(event.currentTarget)}
      onKeyDown={event => {
        if (event.key === 'ArrowDown' && !event.nativeEvent.isComposing) {
          event.preventDefault();
          void openMenu(event.currentTarget);
        }
      }}>
      <MoreIcon />
    </button>
  </>;
}

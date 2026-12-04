import { useI18n } from '@/shared/i18n/react';
import { useLayoutEffect, useRef, useState } from 'react';
import { openBrowserToolbarMenu } from '@/service/overlay/native-menu.api';
import OutlineIcon from '@/components/ui/outline-icon';
import MoreIcon from '@/components/ui/more-icon';
import type { BrowserBookmarkMatchResult } from '@/features/embedded-browser/services/browser-bookmark.api';
import type { BrowserTab } from './workspace-state';

export interface BrowserToolbarActionsProps {
  tab: BrowserTab | null;
  workspaceWindowId?: string;
  bookmark: BrowserBookmarkMatchResult;
  onBookmark: (tab: BrowserTab, match: BrowserBookmarkMatchResult) => Promise<void>;
  onDownloadButton: (element: HTMLSpanElement | null) => void;
  captureVisible: boolean;
  onToggleCapture: () => void;
  onHistory: () => void;
  onSettings: () => void;
}

export default function BrowserToolbarActions({ tab, workspaceWindowId, bookmark, onBookmark, onDownloadButton,
  captureVisible, onToggleCapture, onHistory, onSettings }: BrowserToolbarActionsProps) {
  const { t } = useI18n();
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
  const busy = useRef(false);
  const [error, setError] = useState(false);
  const toggleBookmark = async () => {
    if (!tab?.url || busy.current) return;
    busy.current = true;
    setError(false);
    try {
      await onBookmark(tab, bookmark);
    } catch {
      setError(true);
    } finally {
      busy.current = false;
    }
  };
  return <>
    {error && <span role="alert" className="toolbar-bookmark-error" title={t('browser.toolbar.bookmarkFailed')}>{t('browser.toolbar.bookmarkFailed')}</span>}
    <button type="button" className="toolbar-action-btn" onClick={() => void toggleBookmark()}
      title={bookmark.matched ? t('browser.toolbar.removeBookmark') : t('browser.toolbar.bookmark')} aria-pressed={bookmark.matched} disabled={!tab?.url}>
      <OutlineIcon name="star" selected={bookmark.matched} />
    </button>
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

import { useI18n } from '@/shared/i18n/react';
import { useRef, useState } from 'react';
import { getDesktopPlatform } from '@/platform';
import OutlineIcon from '@/components/ui/outline-icon';
import type { BrowserBookmarkMatchResult } from '@/features/embedded-browser/services/browser-bookmark.api';
import type { BrowserTab } from './workspace-state';

export interface BrowserToolbarActionsProps {
  tab: BrowserTab | null;
  bookmark: BrowserBookmarkMatchResult;
  onBookmark: (tab: BrowserTab, match: BrowserBookmarkMatchResult) => Promise<void>;
  onDownloadButton: (element: HTMLSpanElement | null) => void;
  captureVisible: boolean;
  onToggleCapture: () => void;
  onHistory: () => void;
  onSettings: () => void;
}

export default function BrowserToolbarActions({ tab, bookmark, onBookmark, onDownloadButton,
  captureVisible, onToggleCapture, onHistory, onSettings }: BrowserToolbarActionsProps) {
  const { t } = useI18n();
  const mac = getDesktopPlatform() === 'macos';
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
    <button type="button" className="toolbar-action-btn" onClick={onHistory}
      title={t('browser.history.shortcutHint', { shortcut: mac ? '⌘Y' : 'Ctrl+H' })}
      aria-label={t('browser.history.title')} aria-keyshortcuts={mac ? 'Meta+Y' : 'Control+H'}>
      <OutlineIcon name="recent-files" variant="rounded" />
    </button>
    <span ref={onDownloadButton} style={{ display: 'contents' }} />
    <button type="button" className={`toolbar-action-btn ${captureVisible ? 'is-active' : ''}`}
      onClick={onToggleCapture} aria-pressed={captureVisible}
      title={captureVisible ? t('browser.toolbar.hideCapture') : t('browser.toolbar.showCapture')}>
      <OutlineIcon name="activity" selected={captureVisible} />
    </button>
    <button type="button" className="toolbar-action-btn" onClick={onSettings} title={t('browser.toolbar.settings')} aria-label={t('browser.toolbar.settings')}>
      <OutlineIcon name="settings" variant="rounded" />
    </button>
  </>;
}

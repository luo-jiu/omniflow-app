import { useRef, useState } from 'react';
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
  onSettings: () => void;
}

export default function BrowserToolbarActions({ tab, bookmark, onBookmark, onDownloadButton,
  captureVisible, onToggleCapture, onSettings }: BrowserToolbarActionsProps) {
  const busy = useRef(false);
  const [error, setError] = useState('');
  const toggleBookmark = async () => {
    if (!tab?.url || busy.current) return;
    busy.current = true;
    setError('');
    try {
      await onBookmark(tab, bookmark);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '收藏操作失败');
    } finally {
      busy.current = false;
    }
  };
  return <>
    {error && <span role="alert" className="toolbar-bookmark-error" title={error}>{error}</span>}
    <button type="button" className="toolbar-action-btn" onClick={() => void toggleBookmark()}
      title={bookmark.matched ? '取消收藏' : '加入书签栏'} aria-pressed={bookmark.matched} disabled={!tab?.url}>
      <OutlineIcon name="star" selected={bookmark.matched} />
    </button>
    <span ref={onDownloadButton} style={{ display: 'contents' }} />
    <button type="button" className={`toolbar-action-btn ${captureVisible ? 'is-active' : ''}`}
      onClick={onToggleCapture} aria-pressed={captureVisible}
      title={captureVisible ? '折叠资源捕获面板' : '展开资源捕获面板'}>
      <OutlineIcon name="activity" selected={captureVisible} />
    </button>
    <button type="button" className="toolbar-action-btn" onClick={onSettings} title="浏览器设置" aria-label="浏览器设置">
      <OutlineIcon name="settings" />
    </button>
  </>;
}

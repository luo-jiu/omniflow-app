import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { BrowserBookmarkItem } from '@/features/embedded-browser/services/browser-bookmark.api';
import { openBrowserBookmarkSavedOverlay, type OverlaySession } from '@/service/overlay/overlay.api';
import type { BrowserBookmarkSavedResult } from '@/service/overlay/types';
import type { BrowserWorkspaceHost } from '@/shared/browser-workspace-host';
import { BrowserBookmarkSavedPopover } from './BrowserBookmarkSavedPopover';

function foldersOnly(bookmarks: BrowserBookmarkItem[]): BrowserBookmarkItem[] {
  return bookmarks.filter(item => item.kind === 'folder').map(({ id, kind, title, parentId, sortOrder, ownerUserId, children }) => ({
    id, kind, title, parentId, sortOrder, ownerUserId, children: foldersOnly(children ?? []),
  }));
}

export function BrowserBookmarkSavedSurface({ button, host, bookmarks, parentId, onResult, onError }: {
  button: HTMLButtonElement;
  host?: BrowserWorkspaceHost;
  bookmarks: BrowserBookmarkItem[];
  parentId: number | null;
  onResult: (result: BrowserBookmarkSavedResult) => void;
  onError: () => void;
}) {
  const viewport = button.ownerDocument.defaultView!;
  const [rect, setRect] = useState(() => button.getBoundingClientRect());
  useLayoutEffect(() => {
    const measure = () => setRect(button.getBoundingClientRect());
    const observer = new viewport.ResizeObserver(measure);
    observer.observe(button);
    const toolbar = button.closest('[role="toolbar"]');
    if (toolbar) observer.observe(toolbar);
    viewport.addEventListener('resize', measure);
    return () => { observer.disconnect(); viewport.removeEventListener('resize', measure); };
  }, [button, viewport]);
  const folders = useMemo(() => foldersOnly(bookmarks), [bookmarks]);
  const props = useMemo(() => ({
    anchor: { rightFraction: rect.right / viewport.innerWidth, bottomFraction: rect.bottom / viewport.innerHeight },
    folders, parentId,
  }), [rect, viewport, folders, parentId]);
  const latest = useRef({ props, onResult, onError });
  const session = useRef<OverlaySession<'browser-bookmark-saved'> | null>(null);
  useLayoutEffect(() => {
    const changed = latest.current.props !== props;
    latest.current = { props, onResult, onError };
    if (session.current && changed) void session.current.updateProps(props).catch(() => {});
  }, [props, onResult, onError]);
  useLayoutEffect(() => {
    if (!window.electronOverlay) return;
    const opened = openBrowserBookmarkSavedOverlay(host, latest.current.props);
    session.current = opened;
    void opened.result.then(result => {
      if (session.current !== opened) return;
      session.current = null;
      latest.current.onResult(result);
    }, () => {
      if (session.current !== opened) return;
      session.current = null;
      latest.current.onError();
    });
    return () => {
      if (session.current !== opened) return;
      session.current = null;
      void opened.cancel().catch(() => {});
    };
  }, [host]);
  if (window.electronOverlay) return null;
  return createPortal(<BrowserBookmarkSavedPopover props={props} ownerDocument={button.ownerDocument}
    onResolve={onResult} onCancel={() => onResult({ type: 'cancel' })} />, button.ownerDocument.body);
}

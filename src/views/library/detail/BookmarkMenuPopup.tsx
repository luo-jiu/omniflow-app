import React from 'react';
import { createPortal } from 'react-dom';
import ContextMenu, { type ContextMenuItem } from '@/components/ui/context-menu';
import { getDocumentPopupContainer } from '@/utils/popup-container';
import { BookmarkContextMenuLayer } from './layout-styles';

export type BookmarkMenuAnchor = HTMLButtonElement | { x: number; y: number };

interface Props {
  ownerDocument: Document;
  anchor: BookmarkMenuAnchor;
  alignEnd?: boolean;
  folder?: boolean;
  items: ContextMenuItem[];
  onClose: () => void;
}

export function BookmarkMenuPopup({ ownerDocument, anchor, alignEnd, folder, items, onClose }: Props) {
  const layer = React.useRef<HTMLDivElement>(null);
  const getSubmenuContainer = React.useCallback(() => layer.current ?? getDocumentPopupContainer(ownerDocument), [ownerDocument]);

  React.useLayoutEffect(() => {
    const element = layer.current;
    const ownerWindow = ownerDocument.defaultView;
    if (!element || !ownerWindow) return;
    const button = 'getBoundingClientRect' in anchor ? anchor : null;
    const position = () => {
      let left: number;
      let top: number;
      if ('getBoundingClientRect' in anchor) {
        if (!anchor.isConnected) {
          onClose();
          return;
        }
        const rect = anchor.getBoundingClientRect();
        left = alignEnd ? rect.right - element.offsetWidth : rect.left;
        top = rect.bottom + 6;
      } else {
        left = anchor.x;
        top = anchor.y;
      }
      element.style.left = Math.max(4, Math.min(left, ownerWindow.innerWidth - element.offsetWidth - 4)) + 'px';
      element.style.top = Math.max(4, Math.min(top, ownerWindow.innerHeight - element.offsetHeight - 4)) + 'px';
    };
    const outside = (event: PointerEvent) => {
      const path = event.composedPath();
      if (!path.includes(element) && !(button && path.includes(button))) onClose();
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
        button?.focus();
      }
    };
    position();
    const observer = new ownerWindow.ResizeObserver(position);
    observer.observe(element);
    ownerWindow.addEventListener('resize', position);
    ownerWindow.addEventListener('blur', onClose);
    ownerDocument.addEventListener('pointerdown', outside, true);
    ownerDocument.addEventListener('keydown', escape);
    return () => {
      observer.disconnect();
      ownerWindow.removeEventListener('resize', position);
      ownerWindow.removeEventListener('blur', onClose);
      ownerDocument.removeEventListener('pointerdown', outside, true);
      ownerDocument.removeEventListener('keydown', escape);
    };
  }, [alignEnd, anchor, onClose, ownerDocument]);

  return createPortal(
    <BookmarkContextMenuLayer ref={layer}>
      <ContextMenu items={items} onItemClick={onClose} getPopupContainer={getSubmenuContainer}
        className={folder ? 'directory-context-menu bookmark-folder-context-menu' : 'directory-context-menu'}
        style={{ maxHeight: 'calc(100vh - 8px)', overflowY: 'auto' }} />
    </BookmarkContextMenuLayer>, getDocumentPopupContainer(ownerDocument),
  );
}

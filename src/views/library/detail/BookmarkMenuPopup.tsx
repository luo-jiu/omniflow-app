import React from 'react';
import { createPortal } from 'react-dom';
import ContextMenu, { type ContextMenuItem } from '@/components/ui/context-menu';
import { getDocumentPopupContainer } from '@/utils/popup-container';
import { BookmarkContextMenuLayer } from './layout-styles';

interface Props {
  ownerDocument: Document;
  anchor: HTMLButtonElement;
  alignEnd?: boolean;
  items: ContextMenuItem[];
  onClose: () => void;
}

export function BookmarkMenuPopup({ ownerDocument, anchor, alignEnd, items, onClose }: Props) {
  const layer = React.useRef<HTMLDivElement>(null);
  const getSubmenuContainer = React.useCallback(() => layer.current ?? getDocumentPopupContainer(ownerDocument), [ownerDocument]);

  React.useLayoutEffect(() => {
    const element = layer.current;
    const ownerWindow = ownerDocument.defaultView;
    if (!element || !ownerWindow) return;
    const position = () => {
      if (!anchor.isConnected) {
        onClose();
        return;
      }
      const rect = anchor.getBoundingClientRect();
      const left = alignEnd ? rect.right - element.offsetWidth : rect.left;
      element.style.left = Math.max(4, Math.min(left, ownerWindow.innerWidth - element.offsetWidth - 4)) + 'px';
      element.style.setProperty('--bookmark-menu-top', `${rect.bottom + 6}px`);
    };
    const outside = (event: PointerEvent) => {
      const path = event.composedPath();
      if (!path.includes(element) && !path.includes(anchor)) onClose();
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
        anchor.focus();
      }
    };
    position();
    const observer = new ownerWindow.ResizeObserver(position);
    observer.observe(element);
    observer.observe(anchor);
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
    <BookmarkContextMenuLayer ref={layer} onContextMenu={event => {
      // Rows handle their own native menu. Keep unused space inside the popup local too.
      event.preventDefault();
      event.stopPropagation();
    }}>
      <ContextMenu items={items} onItemClick={onClose} getPopupContainer={getSubmenuContainer} anchorSubmenus
        className="directory-context-menu bookmark-folder-context-menu" />
    </BookmarkContextMenuLayer>, getDocumentPopupContainer(ownerDocument),
  );
}

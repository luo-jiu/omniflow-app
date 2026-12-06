import React from 'react';
import DirectoryContextMenu from '@/features/file-explorer/components/directory-tree/context-menu/DirectoryContextMenu';
import type {
  DirectoryContextMenuOverlayProps,
  DirectoryContextMenuResult,
} from '@/service/overlay/types';
import type { OverlayComponentProps } from '../registry';

export const DirectoryContextMenuOverlayAdapter: React.FC<
  OverlayComponentProps<DirectoryContextMenuOverlayProps, DirectoryContextMenuResult>
> = ({ props, onResolve, onCancel }) => {
  const rootRef = React.useRef<HTMLDivElement | null>(null);
  const menuRef = React.useRef<HTMLDivElement | null>(null);
  const { boundaryRect, position, x, y } = props;

  React.useLayoutEffect(() => {
    const menu = menuRef.current;
    if (!menu) return;
    const alignRight = position.endsWith('Right') || position.startsWith('right');
    const alignBottom = position.startsWith('top') || position.endsWith('Top');
    const placeMenu = () => {
      const left = Math.max(0, boundaryRect?.left ?? 0);
      const top = Math.max(0, boundaryRect?.top ?? 0);
      const right = Math.min(window.innerWidth, boundaryRect?.right ?? window.innerWidth);
      const bottom = Math.min(window.innerHeight, boundaryRect?.bottom ?? window.innerHeight);
      const availableWidth = Math.max(0, right - left);
      const availableHeight = Math.max(0, bottom - top);
      menu.style.left = `${left}px`;
      menu.style.top = `${top}px`;
      menu.style.maxWidth = `${availableWidth}px`;
      menu.style.maxHeight = `${availableHeight}px`;
      menu.style.overflow = menu.scrollHeight > availableHeight || menu.scrollWidth > availableWidth ? 'auto' : 'visible';
      const width = menu.offsetWidth;
      const height = menu.offsetHeight;
      menu.style.left = `${Math.max(left, Math.min(alignRight ? x - width : x, right - width))}px`;
      menu.style.top = `${Math.max(top, Math.min(alignBottom ? y - height : y, bottom - height))}px`;
    };
    placeMenu();
    window.addEventListener('resize', placeMenu);
    return () => window.removeEventListener('resize', placeMenu);
  }, [boundaryRect, position, x, y]);

  React.useEffect(() => {
    rootRef.current?.focus();
  }, []);

  React.useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onCancel();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [onCancel]);

  return (
    <div
      ref={rootRef}
      tabIndex={-1}
      role="presentation"
      onContextMenu={(event) => {
        event.preventDefault();
        if (event.target === event.currentTarget) {
          onCancel();
        }
      }}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) {
          onCancel();
        }
      }}
      style={{
        position: 'fixed',
        inset: 0,
        background: 'transparent',
        outline: 'none',
      }}
    >
      <div
        ref={menuRef}
        role="presentation"
        onContextMenu={(event) => event.stopPropagation()}
        onMouseDown={(event) => event.stopPropagation()}
        style={{ position: 'fixed' }}
      >
        <DirectoryContextMenu
          node={props.node}
          isFolder={props.isFolder}
          bulkSelection={props.bulkSelection}
          canCreateFileLabel={props.canCreateFileLabel}
          quickBuiltInTypes={props.quickBuiltInTypes}
          onAction={(action) => onResolve({ type: 'action', action })}
          boundaryRect={props.boundaryRect}
          pluginCommands={props.pluginCommands}
          checkedFileLabelPresets={props.checkedFileLabelPresets}
          fileLabelEntries={props.fileLabelEntries}
          tabMenu={props.tabMenu}
          submenuPreferredHorizontal={props.submenuPreferredHorizontal}
          getPopupContainer={() => document.body}
        />
      </div>
    </div>
  );
};

import React from 'react';
import ContextMenu, { type ContextMenuItem } from '@/components/ui/context-menu';
import type { OverlayBoundaryRect } from '@/components/ui/context-menu/overlay';
import { getDirectoryBuiltInIcon } from '@/features/file-explorer/utils/file-node-icon';
import type { DirectoryContextMenuNodeSnapshot, WorkspaceTabMenu } from '@/service/overlay/types';
import { buildDirectoryMenuItems, type DirectoryMenuItem } from './directory-menu-items';

interface DirectoryContextMenuProps {
  node: DirectoryContextMenuNodeSnapshot | null;
  isFolder: boolean;
  onAction: (action: string, node: DirectoryContextMenuNodeSnapshot | null) => void;
  onClose?: () => void;
  boundaryRect?: OverlayBoundaryRect | null;
  deleteCount?: number;
  pluginCommands?: Array<{ id: string; title: string }>;
  tabMenu?: WorkspaceTabMenu;
  submenuPreferredHorizontal?: 'left' | 'right';
  getPopupContainer?: () => HTMLElement;
}

const BUILT_IN_MENU_ICON_SIZE = 13;

function createBuiltInMenuIcon(builtInType: string, archiveMode = 0): React.ReactNode {
  const icon = getDirectoryBuiltInIcon(builtInType, archiveMode, false);
  if (!React.isValidElement<React.ImgHTMLAttributes<HTMLImageElement>>(icon)) {
    return icon;
  }
  return React.cloneElement(icon, {
    width: BUILT_IN_MENU_ICON_SIZE,
    height: BUILT_IN_MENU_ICON_SIZE,
    style: {
      ...(icon.props.style || {}),
      display: 'block',
      width: BUILT_IN_MENU_ICON_SIZE,
      height: BUILT_IN_MENU_ICON_SIZE,
      objectFit: 'contain',
      marginRight: 0,
      flex: '0 0 auto',
    },
  });
}

function createTrailingBuiltInTypeLabel(text: string, icon: React.ReactNode): React.ReactNode {
  return (
    <span
      style={{
        display: 'inline-flex',
        width: '100%',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 7,
      }}
    >
      <span>{text}</span>
      <span
        style={{
          display: 'inline-flex',
          width: BUILT_IN_MENU_ICON_SIZE,
          height: BUILT_IN_MENU_ICON_SIZE,
          alignItems: 'center',
          justifyContent: 'center',
          flexShrink: 0,
        }}
      >
        {icon}
      </span>
    </span>
  );
}

function toOverlayMenuItem(item: DirectoryMenuItem, onAction: (action: string) => void): ContextMenuItem {
  if ('type' in item) return item;
  if ('children' in item) {
    return { ...item, children: item.children.map(child => toOverlayMenuItem(child, onAction)) };
  }
  const label = item.checked ? `${item.label}（当前）` : item.label;
  const icon = item.icon && item.icon !== 'DEF' ? createBuiltInMenuIcon(item.icon, item.archiveMode) : undefined;
  const trailing = item.iconPlacement === 'trailing';
  return {
    key: item.key,
    label: trailing && icon ? createTrailingBuiltInTypeLabel(label, icon) : label,
    icon: trailing ? undefined : icon,
    danger: item.danger,
    disabled: item.disabled,
    onClick: () => onAction(item.action),
  };
}

const DirectoryContextMenu: React.FC<DirectoryContextMenuProps> = ({
  node,
  isFolder,
  onAction,
  onClose,
  boundaryRect,
  pluginCommands,
  tabMenu,
  submenuPreferredHorizontal = 'left',
  getPopupContainer,
}) => {
  const items = buildDirectoryMenuItems({ node, isFolder, pluginCommands, tabMenu });
  return (
    <ContextMenu
      items={items.map(item => toOverlayMenuItem(item, action => onAction(action, node)))}
      className="directory-context-menu"
      onItemClick={onClose}
      submenuPosition="auto"
      submenuPreferredHorizontal={submenuPreferredHorizontal}
      boundaryRect={boundaryRect}
      getPopupContainer={getPopupContainer}
    />
  );
};

export default DirectoryContextMenu;

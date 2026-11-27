import React from 'react';
import styled from 'styled-components';
import ContextMenu, { type ContextMenuItem } from '@/components/ui/context-menu';
import type { OverlayBoundaryRect } from '@/components/ui/context-menu/overlay';
import { getDirectoryBuiltInIcon } from '@/features/file-explorer/utils/file-node-icon';
import type { DirectoryContextMenuNodeSnapshot, WorkspaceTabMenu } from '@/service/overlay/types';
import { DIRECTORY_MENU_ICON_SIZE } from '@/shared/directory-menu';
import {
  DIRECTORY_MENU_ACTION_ICON_STROKE_WIDTH,
  DIRECTORY_MENU_ACTION_ICON_VIEW_BOX,
  DIRECTORY_MENU_ACTION_PATHS,
  type DirectoryMenuActionIcon,
} from '@/shared/directory-menu-action-icons';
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

const TRAILING_TYPE_ICON_SIZE = 13;

const DirectoryMenu = styled(ContextMenu)`
  && .menu-item-icon:has(> .directory-menu-action-icon, > img.tree-file-type-icon) {
    width: ${DIRECTORY_MENU_ICON_SIZE}px;
    height: ${DIRECTORY_MENU_ICON_SIZE}px;
    flex-basis: ${DIRECTORY_MENU_ICON_SIZE}px;
  }

  .directory-menu-action-icon {
    display: block;
    flex: none;
  }
`;

function createDirectoryActionIcon(name?: DirectoryMenuActionIcon): React.ReactNode {
  if (!name) return undefined;
  return (
    <svg
      className="directory-menu-action-icon"
      width={DIRECTORY_MENU_ICON_SIZE}
      height={DIRECTORY_MENU_ICON_SIZE}
      viewBox={DIRECTORY_MENU_ACTION_ICON_VIEW_BOX}
      fill="none"
      stroke="currentColor"
      strokeWidth={DIRECTORY_MENU_ACTION_ICON_STROKE_WIDTH}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {DIRECTORY_MENU_ACTION_PATHS[name].map(path => <path key={path} d={path} />)}
    </svg>
  );
}

function createBuiltInMenuIcon(builtInType: string, archiveMode: number | undefined, size: number): React.ReactNode {
  const icon = getDirectoryBuiltInIcon(builtInType, archiveMode, false);
  if (!React.isValidElement<React.ImgHTMLAttributes<HTMLImageElement>>(icon)) {
    return icon;
  }
  return React.cloneElement(icon, {
    width: size,
    height: size,
    style: {
      ...(icon.props.style || {}),
      display: 'block',
      width: size,
      height: size,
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
          width: TRAILING_TYPE_ICON_SIZE,
          height: TRAILING_TYPE_ICON_SIZE,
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
  const actionIcon = createDirectoryActionIcon(item.actionIcon);
  if ('children' in item) {
    return {
      key: item.key,
      label: item.label,
      icon: actionIcon,
      children: item.children.map(child => toOverlayMenuItem(child, onAction)),
    };
  }
  const label = item.checked ? `${item.label}（当前）` : item.label;
  const trailing = item.iconPlacement === 'trailing';
  const icon = item.icon
    ? createBuiltInMenuIcon(item.icon, item.archiveMode, trailing ? TRAILING_TYPE_ICON_SIZE : DIRECTORY_MENU_ICON_SIZE)
    : undefined;
  return {
    key: item.key,
    label: trailing && icon ? createTrailingBuiltInTypeLabel(label, icon) : label,
    icon: actionIcon ?? (trailing ? undefined : icon),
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
    <DirectoryMenu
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

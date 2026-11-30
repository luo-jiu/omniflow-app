import React from 'react';
import styled from 'styled-components';
import ContextMenu, { type ContextMenuItem } from '@/components/ui/context-menu';
import MenuActionIcon from '@/components/ui/context-menu/menu-action-icon';
import type { OverlayBoundaryRect } from '@/components/ui/context-menu/overlay';
import { getDirectoryBuiltInIcon } from '@/features/file-explorer/utils/file-node-icon';
import type { DirectoryContextMenuNodeSnapshot, WorkspaceTabMenu } from '@/service/overlay/types';
import { DIRECTORY_MENU_ICON_SIZE, type FileLabelPaletteEntry } from '@/shared/directory-menu';
import { getFileLabelPresetAction, type FileLabelPresetKey } from '@/shared/file-label-presets';
import { buildDirectoryMenuItems, type DirectoryMenuStandardItem } from './directory-menu-items';

interface DirectoryContextMenuProps {
  node: DirectoryContextMenuNodeSnapshot | null;
  isFolder: boolean;
  canCreateFileLabel?: boolean;
  onAction: (action: string, node: DirectoryContextMenuNodeSnapshot | null) => void;
  onClose?: () => void;
  boundaryRect?: OverlayBoundaryRect | null;
  pluginCommands?: Array<{ id: string; title: string }>;
  fileLabelEntries?: readonly FileLabelPaletteEntry[];
  checkedFileLabelPresets?: readonly FileLabelPresetKey[];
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

function createTrailingIconLabel(text: string, icon: React.ReactNode): React.ReactNode {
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

function toOverlayMenuItem(item: DirectoryMenuStandardItem, onAction: (action: string) => void): ContextMenuItem {
  if ('type' in item) return item;
  const actionIcon = item.actionIcon && <MenuActionIcon name={item.actionIcon} />;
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
    label: trailing && icon ? createTrailingIconLabel(label, icon) : label,
    icon: actionIcon ?? (trailing ? undefined : icon),
    danger: item.danger,
    disabled: item.disabled,
    onClick: () => onAction(item.action),
  };
}

const DirectoryContextMenu: React.FC<DirectoryContextMenuProps> = ({
  node,
  isFolder,
  canCreateFileLabel,
  onAction,
  onClose,
  boundaryRect,
  pluginCommands,
  fileLabelEntries,
  checkedFileLabelPresets,
  tabMenu,
  submenuPreferredHorizontal = 'left',
  getPopupContainer,
}) => {
  const select = (action: string) => onAction(action, node);
  const entries = buildDirectoryMenuItems({ node, isFolder, pluginCommands, tabMenu, fileLabelEntries, checkedFileLabelPresets, canCreateFileLabel });
  const items = entries.map((item): ContextMenuItem => {
    if ('type' in item && item.type === 'file-label-palette') {
      return 'entries' in item ? { ...item, onSelect: select }
        : { ...item, onSelect: (presetKey: FileLabelPresetKey) => select(getFileLabelPresetAction(presetKey)) };
    }
    return toOverlayMenuItem(item, select);
  });
  return (
    <DirectoryMenu
      items={items}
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

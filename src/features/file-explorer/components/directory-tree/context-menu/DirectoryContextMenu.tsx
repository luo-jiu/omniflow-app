import React, { useContext } from 'react';
import styled from 'styled-components';
import ContextMenu, { type ContextMenuItem } from '@/components/ui/context-menu';
import MenuActionIcon from '@/components/ui/context-menu/menu-action-icon';
import { MenuPaletteRow } from '@/components/ui/context-menu/menu-palette-row';
import type { OverlayBoundaryRect } from '@/components/ui/context-menu/overlay';
import { interactiveItemStyles } from '@/components/ui/theme-foundation-styles';
import { AppearanceViewContext } from '@/features/appearance/appearance.context';
import { resolveDirectoryMenuIconTheme } from '@/features/appearance/node-icon-assets';
import { getDirectoryBuiltInIcon } from '@/features/file-explorer/utils/file-node-icon';
import type { DirectoryContextMenuNodeSnapshot, DirectoryMenuBulkSelection, WorkspaceTabMenu } from '@/service/overlay/types';
import { DIRECTORY_MENU_ICON_SIZE, DIRECTORY_MENU_TYPE_OUTLINE_SIZE, FILE_LABEL_PALETTE_LIMIT, getDirectoryArchiveIconColor, type DirectoryMenuIconTheme, type FileLabelPaletteEntry, type NativeBuiltInTypePaletteItem } from '@/shared/directory-menu';
import { getFileLabelPresetAction, type FileLabelPresetKey } from '@/shared/file-label-presets';
import type { Translate } from '@/shared/i18n';
import { useI18n } from '@/shared/i18n/react';
import { buildDirectoryMenuItems, resolveDirectoryMenuAction, type DirectoryMenuStandardItem } from './directory-menu-items';

interface DirectoryContextMenuProps {
  node: DirectoryContextMenuNodeSnapshot | null;
  isFolder: boolean;
  bulkSelection?: DirectoryMenuBulkSelection;
  canCreateFileLabel?: boolean;
  quickBuiltInTypes?: boolean;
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
  &.quick-built-in-types { --menu-palette-slots: ${FILE_LABEL_PALETTE_LIMIT}; }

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

const TypeChoices = styled(MenuPaletteRow)`
  button {
    position: relative;
    display: grid;
    place-items: center;
    height: 25px;
    padding: 0;
    border: 0;
    border-radius: var(--app-radius-small);
    background: transparent;
    color: var(--app-text);
    cursor: pointer;
    ${interactiveItemStyles}
  }

  button[aria-checked='true']::after {
    content: '';
    position: absolute;
    box-sizing: border-box;
    width: ${DIRECTORY_MENU_TYPE_OUTLINE_SIZE}px;
    height: ${DIRECTORY_MENU_TYPE_OUTLINE_SIZE}px;
    border: 1px solid color-mix(in srgb, var(--app-text) 45%, transparent);
    border-radius: 5px;
    pointer-events: none;
  }

  button:disabled img { opacity: 0.45; }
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

function BuiltInTypePalette({ entries, onSelect }: {
  entries: NativeBuiltInTypePaletteItem['entries'];
  onSelect: (key: string) => void;
}) {
  const { t } = useI18n();
  return (
    <TypeChoices role="group" aria-label={t('files.menu.builtInType')} onKeyDown={event => {
      if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
      const choices = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('button:enabled'));
      const current = choices.indexOf(event.target as HTMLButtonElement);
      if (current < 0) return;
      event.preventDefault();
      event.stopPropagation();
      const step = event.key === 'ArrowLeft' ? -1 : 1;
      choices[(current + step + choices.length) % choices.length].focus();
    }}>
      {entries.map(entry => (
        <button key={entry.key} type="button" role="menuitemradio" aria-label={entry.label}
          title={entry.checked ? t('files.menu.currentChoice', { label: entry.label }) : entry.label} aria-checked={entry.checked}
          disabled={entry.disabled} onClick={() => onSelect(entry.key)}>
          <span aria-hidden="true">{createBuiltInMenuIcon(entry.icon, undefined, DIRECTORY_MENU_ICON_SIZE)}</span>
        </button>
      ))}
    </TypeChoices>
  );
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

function toOverlayMenuItem(item: DirectoryMenuStandardItem, onAction: (action: string) => void, iconTheme: DirectoryMenuIconTheme, t: Translate): ContextMenuItem {
  if ('type' in item) return item;
  if ('children' in item) {
    return {
      key: item.key,
      label: item.label,
      icon: item.actionIcon && <MenuActionIcon name={item.actionIcon} />,
      children: item.children.map(child => toOverlayMenuItem(child, onAction, iconTheme, t)),
    };
  }
  const label = item.checked ? t('files.menu.currentChoice', { label: item.label }) : item.label;
  const trailing = item.iconPlacement === 'trailing';
  const icon = item.icon
    ? createBuiltInMenuIcon(item.icon, item.archiveMode, trailing ? TRAILING_TYPE_ICON_SIZE : DIRECTORY_MENU_ICON_SIZE)
    : undefined;
  const actionIcon = item.actionIcon && <MenuActionIcon
    name={item.actionIcon}
    stroke={item.archiveIconType ? getDirectoryArchiveIconColor(item.archiveIconType, iconTheme) : undefined}
  />;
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
  bulkSelection,
  canCreateFileLabel,
  quickBuiltInTypes,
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
  const iconTheme = resolveDirectoryMenuIconTheme(useContext(AppearanceViewContext));
  const { locale, t } = useI18n();
  const select = (action: string) => onAction(action, node);
  const entries = buildDirectoryMenuItems({ node, isFolder, bulkSelection, pluginCommands, tabMenu, fileLabelEntries, checkedFileLabelPresets, canCreateFileLabel, quickBuiltInTypes }, locale);
  const items = entries.map((item): ContextMenuItem => {
    if ('type' in item && item.type === 'built-in-type-palette') {
      return {
        key: item.key,
        label: t('files.menu.builtInType'),
        render: () => <BuiltInTypePalette entries={item.entries} onSelect={key => {
          const action = resolveDirectoryMenuAction(entries, key);
          if (action) {
            select(action);
            onClose?.();
          }
        }} />,
      };
    }
    if ('type' in item && item.type === 'file-label-palette') {
      return 'entries' in item ? { ...item, onSelect: select }
        : { ...item, onSelect: (presetKey: FileLabelPresetKey) => select(getFileLabelPresetAction(presetKey)) };
    }
    return toOverlayMenuItem(item, select, iconTheme, t);
  });
  return (
    <DirectoryMenu
      items={items}
      className={quickBuiltInTypes ? 'directory-context-menu quick-built-in-types' : 'directory-context-menu'}
      onItemClick={onClose}
      submenuPosition="auto"
      submenuPreferredHorizontal={submenuPreferredHorizontal}
      boundaryRect={boundaryRect}
      getPopupContainer={getPopupContainer}
    />
  );
};

export default DirectoryContextMenu;

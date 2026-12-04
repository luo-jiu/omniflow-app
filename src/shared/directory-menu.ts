import type { DirectoryMenuActionIcon } from './directory-menu-action-icons';
import { FILE_LABEL_PRESETS, formatFileLabelPresetName, getFileLabelPresetAction, type FileLabelPresetKey } from './file-label-presets';
import { DEFAULT_LOCALE, type AppLocale } from './i18n/locale';
import { getMinimalFolderAccent } from './minimal-node-icons';

export { ROUNDED_OUTLINE_ICON_SIZE as DIRECTORY_MENU_ICON_SIZE } from './rounded-outline-icons';
export const DIRECTORY_MENU_TYPE_OUTLINE_SIZE = 20;

export const DIRECTORY_MENU_OPEN_CHANNEL = 'directory-menu:open';
export const DIRECTORY_MENU_CANCEL_CHANNEL = 'directory-menu:cancel';

export const DIRECTORY_MENU_FOLDER_ICONS = ['DEF', 'COMIC', 'ASMR', 'VIDEO', 'AUDIO', 'GALLERY'] as const;
export type DirectoryMenuIcon = typeof DIRECTORY_MENU_FOLDER_ICONS[number];
export type ArchiveFolderIconType = Exclude<DirectoryMenuIcon, 'DEF'>;
export interface BuiltInTypePaletteEntry {
  key: string;
  label: string;
  icon: DirectoryMenuIcon;
  checked: boolean;
  disabled?: boolean;
}

export interface NativeBuiltInTypePaletteItem {
  key: 'quick-built-in-types';
  type: 'built-in-type-palette';
  entries: readonly BuiltInTypePaletteEntry[];
}

export const MINIMAL_DIRECTORY_MENU_ICON_STYLES = {
  'minimal-light': { mode: 'light', style: 'original' },
  'minimal-dark': { mode: 'dark', style: 'original' },
  'minimal-colored-outline-light': { mode: 'light', style: 'colored-outline' },
  'minimal-colored-outline-dark': { mode: 'dark', style: 'colored-outline' },
  'minimal-soft-fill-light': { mode: 'light', style: 'soft-fill' },
  'minimal-soft-fill-dark': { mode: 'dark', style: 'soft-fill' },
  'minimal-full-fill-light': { mode: 'light', style: 'full-fill' },
  'minimal-full-fill-dark': { mode: 'dark', style: 'full-fill' },
  'minimal-inner-tint-light': { mode: 'light', style: 'inner-tint' },
  'minimal-inner-tint-dark': { mode: 'dark', style: 'inner-tint' },
} as const;
type MinimalDirectoryMenuIconTheme = keyof typeof MINIMAL_DIRECTORY_MENU_ICON_STYLES;
export const DIRECTORY_MENU_ICON_THEMES = [
  'material', 'outline',
  ...Object.keys(MINIMAL_DIRECTORY_MENU_ICON_STYLES) as MinimalDirectoryMenuIconTheme[],
] as const;
export type DirectoryMenuIconTheme = typeof DIRECTORY_MENU_ICON_THEMES[number];

// Match the primary color of each built-in folder SVG in the two static icon sets.
const FOLDER_ICON_ACCENTS = {
  material: { COMIC: '#009688', ASMR: '#f48fb1', VIDEO: '#0288d1', AUDIO: '#ef5350', GALLERY: '#5c6bc0' },
  outline: { COMIC: '#9370cc', ASMR: '#c777b7', VIDEO: '#549bcc', AUDIO: '#64a878', GALLERY: '#b98853' },
} as const;

export function getDirectoryArchiveIconColor(type: ArchiveFolderIconType, theme: DirectoryMenuIconTheme): string {
  if (theme === 'material' || theme === 'outline') return FOLDER_ICON_ACCENTS[theme][type];
  return getMinimalFolderAccent(type.toLowerCase() as Lowercase<ArchiveFolderIconType>, MINIMAL_DIRECTORY_MENU_ICON_STYLES[theme].mode);
}

export const FILE_LABEL_PALETTE_LIMIT = FILE_LABEL_PRESETS.length;

export interface FileLabelPaletteEntry {
  key: string;
  name: string;
  color: string;
  presetKey?: FileLabelPresetKey;
  /** This name belongs to a virtual preset and can be formatted from the preset key. */
  nameFromPreset?: true;
  checked: boolean;
}

export type NativeFileLabelPaletteItem = {
  key: 'quick-file-label-colors';
  type: 'file-label-palette';
} & ({ entries: readonly FileLabelPaletteEntry[] } | { checkedPresets: readonly FileLabelPresetKey[] });

export function getFileLabelPaletteEntries(item: NativeFileLabelPaletteItem, locale: AppLocale = DEFAULT_LOCALE): readonly FileLabelPaletteEntry[] {
  if ('entries' in item) return item.entries.map(entry => (
    entry.nameFromPreset && entry.presetKey
      ? { ...entry, name: formatFileLabelPresetName(entry.presetKey, locale) }
      : entry
  ));
  return FILE_LABEL_PRESETS.map(({ presetKey, color }) => ({
    key: getFileLabelPresetAction(presetKey),
    presetKey,
    name: formatFileLabelPresetName(presetKey, locale),
    color,
    checked: item.checkedPresets.includes(presetKey),
  }));
}

export type NativeDirectoryMenuItem =
  | { key: string; type: 'divider' }
  | NativeBuiltInTypePaletteItem
  | NativeFileLabelPaletteItem
  | { key: string; label: string; children: NativeDirectoryMenuItem[]; actionIcon?: DirectoryMenuActionIcon }
  | {
    key: string;
    label: string;
    checked?: boolean;
    disabled?: boolean;
    icon?: DirectoryMenuIcon;
    actionIcon?: DirectoryMenuActionIcon;
    archiveIconType?: ArchiveFolderIconType;
  };

export interface NativeMenuAnchor {
  workspaceWindowId?: string;
  requestId: string;
  x: number;
  y: number;
}

export interface NativeDirectoryMenuRequest extends NativeMenuAnchor {
  iconTheme: DirectoryMenuIconTheme;
  items: NativeDirectoryMenuItem[];
}

export type NativeDirectoryMenuResult = { type: 'action'; key: string } | { type: 'cancel' };

export interface BrowserToolbarMenuBridge {
  open(anchor: NativeMenuAnchor): Promise<NativeDirectoryMenuResult>;
  cancel(requestId: string): Promise<boolean>;
}

export interface NativeDirectoryMenuBridge {
  open(request: NativeDirectoryMenuRequest): Promise<NativeDirectoryMenuResult>;
  cancel(requestId: string): Promise<boolean>;
}

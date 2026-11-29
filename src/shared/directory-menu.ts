import type { DirectoryMenuActionIcon } from './directory-menu-action-icons';
import type { FileLabelPresetKey } from './file-label-presets';

export { ROUNDED_OUTLINE_ICON_SIZE as DIRECTORY_MENU_ICON_SIZE } from './rounded-outline-icons';

export const DIRECTORY_MENU_OPEN_CHANNEL = 'directory-menu:open';
export const DIRECTORY_MENU_CANCEL_CHANNEL = 'directory-menu:cancel';

export const DIRECTORY_MENU_FOLDER_ICONS = ['DEF', 'COMIC', 'ASMR', 'VIDEO', 'AUDIO', 'GALLERY'] as const;
export type DirectoryMenuIcon = typeof DIRECTORY_MENU_FOLDER_ICONS[number];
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

export interface NativeFileLabelPaletteItem {
  key: 'quick-file-label-colors';
  type: 'file-label-palette';
  checkedPresets: readonly FileLabelPresetKey[];
}

export type NativeDirectoryMenuItem =
  | { key: string; type: 'divider' }
  | NativeFileLabelPaletteItem
  | { key: string; label: string; children: NativeDirectoryMenuItem[]; actionIcon?: DirectoryMenuActionIcon }
  | { key: string; label: string; checked?: boolean; disabled?: boolean; icon?: DirectoryMenuIcon; actionIcon?: DirectoryMenuActionIcon };

export interface NativeDirectoryMenuRequest {
  requestId: string;
  x: number;
  y: number;
  iconTheme: DirectoryMenuIconTheme;
  items: NativeDirectoryMenuItem[];
}

export type NativeDirectoryMenuResult = { type: 'action'; key: string } | { type: 'cancel' };

export interface NativeDirectoryMenuBridge {
  open(request: NativeDirectoryMenuRequest): Promise<NativeDirectoryMenuResult>;
  cancel(requestId: string): Promise<boolean>;
}

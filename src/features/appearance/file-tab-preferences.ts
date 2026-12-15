import type { ThemeSelection } from './theme-state';

export const DEFAULT_FILE_TAB_TRANSPARENCY = 15;
export const MAX_FILE_TAB_TRANSPARENCY = 50;
export const DEFAULT_SHOW_INACTIVE_FILE_TAB_BACKGROUND = true;

type FileTabPreferences = Pick<ThemeSelection, 'fileTabTransparency' | 'showInactiveFileTabBackground'>;

// A missing or malformed tab preference must not discard the rest of a saved theme.
export function normalizeFileTabPreferences(selection: FileTabPreferences): Required<FileTabPreferences> {
  const { fileTabTransparency, showInactiveFileTabBackground } = selection;
  return {
    fileTabTransparency: typeof fileTabTransparency === 'number' && Number.isInteger(fileTabTransparency)
      && fileTabTransparency >= 0 && fileTabTransparency <= MAX_FILE_TAB_TRANSPARENCY
      ? fileTabTransparency : DEFAULT_FILE_TAB_TRANSPARENCY,
    showInactiveFileTabBackground: typeof showInactiveFileTabBackground === 'boolean'
      ? showInactiveFileTabBackground : DEFAULT_SHOW_INACTIVE_FILE_TAB_BACKGROUND,
  };
}

export function fileTabVariables(selection: FileTabPreferences) {
  const { fileTabTransparency, showInactiveFileTabBackground } = normalizeFileTabPreferences(selection);
  const opacity = `${100 - fileTabTransparency}%`;
  return {
    '--app-file-tab-opacity': opacity,
    '--app-inactive-file-tab-opacity': showInactiveFileTabBackground ? opacity : '0%',
    '--app-inactive-file-tab-filter': showInactiveFileTabBackground ? 'blur(4px)' : 'none',
  };
}

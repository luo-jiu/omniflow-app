import type { ThemeMode } from '@/contexts/theme.context';
import { DEFAULT_LOCALE, isAppLocale, type AppLocale } from './i18n/locale';

export const USER_PREFERENCES_EXT_KEY = 'omniflowPreferencesV1';

export type AppLanguage = AppLocale;

export type UserPreferences = {
  theme?: ThemeMode;
  language?: AppLanguage;
  fileTreeShowSuffix?: boolean;
  autoImportEnabled?: boolean;
  autoImportWatchDirectory?: string;
};

export type ResolvedUserPreferences = {
  theme: ThemeMode;
  language: AppLanguage;
  fileTreeShowSuffix: boolean;
  autoImportEnabled: boolean;
  autoImportWatchDirectory: string;
};

export const DEFAULT_USER_PREFERENCES: ResolvedUserPreferences = {
  theme: 'system',
  language: DEFAULT_LOCALE,
  fileTreeShowSuffix: true,
  autoImportEnabled: false,
  autoImportWatchDirectory: '',
};

function isThemeMode(value: unknown): value is ThemeMode {
  return value === 'light' || value === 'system' || value === 'dark';
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function normalizeWatchDirectory(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function readRawPreferences(ext: string | null | undefined): Record<string, unknown> {
  const raw = parseUserExt(ext)[USER_PREFERENCES_EXT_KEY];
  return isRecord(raw) ? raw : {};
}

export function readRawUserLanguage(ext: string | null | undefined): unknown {
  return readRawPreferences(ext).language;
}

export function parseUserPreferencesFromExt(ext: string | null | undefined): UserPreferences {
  const rawPreferences = readRawPreferences(ext);

  const preferences: UserPreferences = {};

  if (isThemeMode(rawPreferences.theme)) {
    preferences.theme = rawPreferences.theme;
  }
  if (isAppLocale(rawPreferences.language)) {
    preferences.language = rawPreferences.language;
  }
  if (typeof rawPreferences.fileTreeShowSuffix === 'boolean') {
    preferences.fileTreeShowSuffix = rawPreferences.fileTreeShowSuffix;
  }
  if (typeof rawPreferences.autoImportEnabled === 'boolean') {
    preferences.autoImportEnabled = rawPreferences.autoImportEnabled;
  }
  if (typeof rawPreferences.autoImportWatchDirectory === 'string') {
    preferences.autoImportWatchDirectory = normalizeWatchDirectory(rawPreferences.autoImportWatchDirectory);
  }

  return preferences;
}

export function resolveUserPreferences(ext: string | null | undefined): ResolvedUserPreferences {
  const preferences = parseUserPreferencesFromExt(ext);
  return {
    ...DEFAULT_USER_PREFERENCES,
    ...preferences,
  };
}

export function mergeUserPreferencesIntoExt(
  ext: string | null | undefined,
  patch: UserPreferences,
): string {
  const extObject = parseUserExt(ext);
  const currentPreferences = readRawPreferences(ext);
  const nextPreferences = {
    ...currentPreferences,
    ...patch,
  };

  extObject[USER_PREFERENCES_EXT_KEY] = nextPreferences;
  return JSON.stringify(extObject);
}

export function parseUserExt(ext: string | null | undefined): Record<string, unknown> {
  if (!ext || typeof ext !== 'string') {
    return {};
  }
  try {
    const parsed = JSON.parse(ext);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
    return {};
  } catch {
    return {};
  }
}

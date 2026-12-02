export const APP_LOCALES = ['zh-CN', 'en-US'] as const;
export type AppLocale = (typeof APP_LOCALES)[number];
export const DEFAULT_LOCALE: AppLocale = 'zh-CN';

export const APP_LOCALE_NAMES: Readonly<Record<AppLocale, string>> = {
  'zh-CN': '简体中文',
  'en-US': 'English (US)',
};

export function isAppLocale(value: unknown): value is AppLocale {
  return value === 'zh-CN' || value === 'en-US';
}

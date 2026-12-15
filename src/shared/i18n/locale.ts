import names from './locale-names.json';

export type AppLocale = keyof typeof names;
export const APP_LOCALE_NAMES = Object.freeze(names);
export const APP_LOCALES = Object.freeze(Object.keys(names) as AppLocale[]);
export const DEFAULT_LOCALE: AppLocale = 'zh-CN';

export function isAppLocale(value: unknown): value is AppLocale {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(APP_LOCALE_NAMES, value);
}

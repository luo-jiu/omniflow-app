/// <reference lib="es2021.intl" />

import type { AppLocale } from './locale';

function cachedFormatter<Options extends object, Formatter>(
  create: (locale: AppLocale, options?: Options) => Formatter,
) {
  const cache = new Map<string, Formatter>();
  return (locale: AppLocale, options?: Options) => {
    const optionEntries = Object.entries(options ?? {})
      .filter(([, value]) => value !== undefined)
      .sort(([left], [right]) => left < right ? -1 : left > right ? 1 : 0);
    const key = JSON.stringify([locale, optionEntries]);
    const existing = cache.get(key);
    if (existing) return existing;
    const formatter = create(locale, options);
    cache.set(key, formatter);
    return formatter;
  };
}

export const getDateTimeFormatter = cachedFormatter((locale, options?: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat(locale, options));
export const getNumberFormatter = cachedFormatter((locale, options?: Intl.NumberFormatOptions) =>
  new Intl.NumberFormat(locale, options));
export const getRelativeTimeFormatter = cachedFormatter((locale, options?: Intl.RelativeTimeFormatOptions) =>
  new Intl.RelativeTimeFormat(locale, options));
export const getListFormatter = cachedFormatter((locale, options?: Intl.ListFormatOptions) =>
  new Intl.ListFormat(locale, options));
